import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { describeError, LAUNCH_DATA } from '../../core/data';
import { DataMeta, DataResponse, Launch } from '../../core/models';
import { formatOffset } from '../../core/util/time';
import { Countdown } from '../../shared/ui/countdown';
import { FreshnessIndicator } from '../../shared/ui/freshness-indicator';
import { Icon } from '../../shared/ui/icon';
import { Skeleton } from '../../shared/ui/skeleton';
import { CommunityPanel, ChatSource, XDiscussion } from './community-panel';
import { FALLBACK_MISSION, LiveConfig } from './live-config';
import { launchTarget, loadLaunch } from './live-launch';
import { LIVE_POLL_MS, loadPublished } from './live-source';
import { LiveMissionConfig, StreamStatus } from './live.models';
import {
  activeOverride,
  applyOverride,
  buildTimeline,
  Coverage,
  coverageOf,
  xBroadcastStatus,
  parseXBroadcastId,
  parseXPostId,
  parseYoutubeId,
  safeHttpsUrl,
} from './live-util';
import * as layoutOps from './live-layout';
import { LayoutMode } from './live-layout';
import { MissionTimeline } from './mission-timeline';
import { StreamCard } from './stream-card';
import { XBroadcast } from './x-broadcast';
import { XPost } from './x-post';
import { YoutubePlayer } from './youtube-player';

const CONSENT_KEY = 'mw-live-consent';
/** Launch data is re-requested this often; the shared cache decides whether it hits the network. */
const REFRESH_MS = 10 * 60_000;

interface StreamView {
  id: string;
  kind: 'youtube' | 'x';
  broadcaster: string;
  platform: 'YouTube' | 'X';
  videoId?: string;
  postId?: string;
  broadcastId?: string;
  scheduledStart?: string;
  externalUrl?: string;
  externalLabel: string;
  /** Why nothing can be embedded, when no usable link is configured. */
  missing?: string;
}

/** Published settings are re-read while watching, so equal values must not trigger updates. */
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Changes when a card must load a different video or post. */
const mediaKey = (v: StreamView) => [v.id, v.videoId, v.broadcastId, v.postId].join('|');

const COVERAGE_LABEL: Record<Coverage, string> = {
  live: 'Coverage live',
  scheduled: 'Coverage scheduled',
  unverified: 'Coverage available',
  none: 'No coverage available',
};

function readConsent(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === 'yes';
  } catch {
    return false;
  }
}

function toView(s: LiveMissionConfig['streams'][number]): StreamView {
  if (s.platform === 'youtube') {
    const videoId = parseYoutubeId(s.video);
    return {
      id: s.id,
      kind: 'youtube',
      broadcaster: s.broadcaster,
      platform: 'YouTube',
      videoId,
      scheduledStart: s.scheduledStart,
      externalUrl: videoId
        ? `https://www.youtube.com/watch?v=${videoId}`
        : safeHttpsUrl(s.channelUrl),
      externalLabel: videoId ? 'Watch on YouTube' : 'Open channel',
      missing: videoId
        ? undefined
        : s.video
          ? 'The configured YouTube link is not valid.'
          : 'No stream has been announced for this mission yet.',
    };
  }
  const postId = parseXPostId(s.postUrl);
  const broadcastId = parseXBroadcastId(s.broadcastUrl);
  return {
    id: s.id,
    kind: 'x',
    broadcaster: s.broadcaster,
    platform: 'X',
    postId,
    broadcastId,
    scheduledStart: s.scheduledStart,
    externalUrl:
      safeHttpsUrl(s.broadcastUrl) ?? safeHttpsUrl(s.postUrl) ?? safeHttpsUrl(s.profileUrl),
    externalLabel: s.broadcastUrl || s.postUrl ? 'Watch on X' : 'Open SpaceX on X',
    missing:
      postId || broadcastId
        ? undefined
        : s.broadcastUrl
          ? 'The configured X broadcast link is not valid.'
          : 'No broadcast has been set for this mission yet.',
  };
}

function initialStatus(v: StreamView, consented: boolean, now: number): StreamStatus {
  const upcoming = !!v.scheduledStart && Date.parse(v.scheduledStart) > now;
  if (!v.videoId && !v.postId && !v.broadcastId) {
    return upcoming
      ? { state: 'SCHEDULED', detail: 'Broadcast expected. The link is not published yet.' }
      : { state: 'UNAVAILABLE', detail: v.missing };
  }
  if (!consented)
    return {
      state: upcoming ? 'SCHEDULED' : 'UNKNOWN',
      detail: `Not loaded: ${v.platform} content is off.`,
    };
  return { state: 'LOADING' };
}

@Component({
  selector: 'mw-live',
  imports: [
    DatePipe,
    RouterLink,
    CommunityPanel,
    Countdown,
    FreshnessIndicator,
    Icon,
    MissionTimeline,
    Skeleton,
    StreamCard,
    XBroadcast,
    XPost,
    YoutubePlayer,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './live.html',
  styleUrl: './live.scss',
})
export class Live {
  private readonly data = inject(LAUNCH_DATA);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);

  /** `?mission=` query parameter. */
  readonly missionParam = input<string>(undefined, { alias: 'mission' });

  /** Resolved by the route (see live-source.ts), then kept current while the page is open. */
  readonly liveConfig = input<LiveConfig>({ missions: [FALLBACK_MISSION], problems: [] });

  private readonly config = linkedSignal(() => this.liveConfig(), { equal: sameJson });
  protected readonly missions = computed(() => this.config().missions);
  protected readonly configProblems = computed(() => this.config().problems);
  protected readonly mission = computed(
    () => this.missions().find((m) => m.id === this.missionParam()) ?? this.missions()[0],
  );

  // ── Consent (NFR-008): nothing from YouTube or X loads until the viewer allows it ──
  protected readonly consented = signal(readConsent());

  protected setConsent(value: boolean): void {
    this.consented.set(value);
    try {
      if (value) localStorage.setItem(CONSENT_KEY, 'yes');
      else localStorage.removeItem(CONSENT_KEY);
    } catch {
      // Storage unavailable: the choice lasts for this visit only.
    }
  }

  // ── Streams ──
  protected readonly streams = computed(() => this.mission().streams.map(toView), {
    equal: sameJson,
  });
  /** Cards in page order. Changing it would reload videos, so positions are set with CSS. */
  private readonly cardOrder = linkedSignal<string[], string[]>({
    source: () => this.streams().map((s) => s.id),
    computation: (ids, prev) => layoutOps.stableOrder(ids, prev?.value),
  });
  protected readonly cards = computed(() => {
    const byId = new Map(this.streams().map((s) => [s.id, s]));
    return this.cardOrder().flatMap((id) => byId.get(id) ?? []);
  });
  protected readonly mediaKey = mediaKey;
  protected readonly statuses = linkedSignal<
    { views: StreamView[]; consented: boolean },
    Record<string, StreamStatus>
  >({
    source: () => ({ views: this.streams(), consented: this.consented() }),
    // A player reports its state once, so cards whose video did not change keep theirs.
    computation: ({ views, consented }, prev) => {
      const before = new Set(
        prev?.source.consented === consented ? prev.source.views.map(mediaKey) : [],
      );
      return Object.fromEntries(
        views.map((v) => [
          v.id,
          (before.has(mediaKey(v)) && prev?.value[v.id]) || initialStatus(v, consented, Date.now()),
        ]),
      );
    },
  });
  /** What the players report, plus what the launch time says about X broadcasts. */
  protected readonly shownStatuses = computed(
    () => {
      const reported = this.statuses();
      return Object.fromEntries(
        this.streams().map((v) => [
          v.id,
          v.broadcastId ? xBroadcastStatus(reported[v.id], this.t0(), this.now()) : reported[v.id],
        ]),
      );
    },
    { equal: sameJson },
  );
  protected readonly coverage = computed(() =>
    coverageOf(this.streams().map((v) => this.shownStatuses()[v.id]?.state ?? 'UNKNOWN')),
  );
  protected readonly coverageLabel = computed(() => COVERAGE_LABEL[this.coverage()]);

  protected setStatus(id: string, status: StreamStatus): void {
    this.statuses.update((all) => ({ ...all, [id]: status }));
  }

  /** Stream IDs whose audio the app can control (YouTube only; X has its own player). */
  protected readonly audioSources = computed(() =>
    this.streams().filter((v) => v.kind === 'youtube' && v.videoId),
  );
  /** 'none' keeps every controllable player muted (muted start-up, SRS §5.3). */
  protected readonly audio = linkedSignal<{ mission: string; ids: string[] }, string>({
    source: () => ({
      mission: this.mission().id,
      ids: this.audioSources().map((s) => s.id),
    }),
    computation: ({ mission, ids }, prev) =>
      prev?.source.mission === mission && ids.includes(prev.value) ? prev.value : 'none',
  });

  // ── Layout: focus (one main + two side tiles, floating chat) or 2×2 grid ──
  private readonly savedLayout = layoutOps.readLayout();
  protected readonly layout = signal<LayoutMode>(
    this.savedLayout.mode === 'grid' ? 'grid' : 'focus',
  );
  /** Set once the viewer moves a tile; until then the published order is followed. */
  private readonly arranged = signal(this.savedLayout.arranged === true);
  /** Stream IDs by position; position 0 is the main tile. */
  protected readonly order = linkedSignal<StreamView[], string[]>({
    source: () => this.streams(),
    computation: (streams, prev) =>
      layoutOps.initialOrder(
        streams.map((s) => s.id),
        new Set(streams.filter((s) => s.videoId || s.broadcastId || s.postId).map((s) => s.id)),
        untracked(this.arranged) ? (prev?.value ?? this.savedLayout.order) : undefined,
      ),
  });
  /** Starts minimised so the popup never covers the side videos until the viewer opens it. */
  protected readonly chatOpen = signal(this.savedLayout.chatOpen === true);

  protected areaOf(id: string): string {
    return layoutOps.areaOf(this.order(), id);
  }
  protected positionOf(id: string): number {
    return this.order().indexOf(id);
  }
  protected makeMain(id: string): void {
    this.arranged.set(true);
    this.order.update((o) => layoutOps.makeMain(o, id));
  }
  protected move(id: string, delta: -1 | 1): void {
    this.arranged.set(true);
    this.order.update((o) => layoutOps.move(o, id, delta));
  }

  // ── Launch data and timeline ──
  private readonly now = signal(Date.now());
  /** Manual correction from the admin dashboard, if one applies. */
  private readonly missionOverride = computed(() => activeOverride(this.mission(), this.now()));
  private readonly target = computed(() => launchTarget(this.mission(), this.now()), {
    equal: sameJson,
  });
  protected readonly launch = rxResource({
    params: () => this.target(),
    stream: ({ params }) => loadLaunch(this.data, params),
  });

  /** Last good response for this mission, kept while a refresh fails (SRS §4.3). */
  private readonly lastGood = linkedSignal<
    { mission: string; value?: DataResponse<Launch | null> },
    DataResponse<Launch | null> | undefined
  >({
    source: () => ({
      mission: this.mission().id,
      value: this.launch.hasValue() ? this.launch.value() : undefined,
    }),
    computation: (s, prev) =>
      s.value ?? (prev && prev.source.mission === s.mission ? prev.value : undefined),
  });

  protected readonly l = computed(() => this.lastGood()?.data ?? undefined);
  protected readonly meta = computed<DataMeta | undefined>(() => {
    const m = this.lastGood()?.meta;
    return m && this.launch.error() ? { ...m, stale: true } : m;
  });
  protected readonly loadError = computed(() => {
    const err = this.launch.error();
    return err ? describeError(err) : undefined;
  });

  protected readonly missionName = computed(
    () => this.mission().name || this.l()?.missionName || 'Next mission',
  );
  protected readonly vehicle = computed(() => this.mission().vehicle || this.l()?.rocket.name);

  protected readonly override = computed(() => {
    const o = this.missionOverride();
    const launchId = this.l()?.id;
    return o?.launchId && launchId && o.launchId !== launchId ? undefined : o;
  });

  /** T-0: a manual correction, then the live source, then the configured fallback. */
  protected readonly t0 = computed(() => {
    const corrected = this.override()?.t0;
    if (corrected) return corrected;
    const fallback = this.mission().launch.fallbackT0;
    const t =
      this.l()?.scheduledTime ??
      (fallback && !Number.isNaN(Date.parse(fallback)) ? fallback : undefined);
    return t;
  });
  protected readonly t0FromFallback = computed(
    () => !this.override()?.t0 && !this.l()?.scheduledTime && !!this.t0(),
  );
  /** Clock reading shown instead of the countdown while the count is held. */
  protected readonly heldAt = computed(() => {
    const o = this.override();
    if (!o?.hold) return undefined;
    return o.holdOffsetSeconds === undefined ? '' : formatOffset(o.holdOffsetSeconds);
  });
  /** Inexact NETs ("Month") get no ticking countdown, which would imply false precision. */
  protected readonly exactT0 = computed(() => {
    if (this.override()?.t0) return true;
    const p = this.l()?.timePrecision?.toLowerCase();
    return !p || p === 'second' || p === 'minute';
  });

  private readonly timeline = computed(() => {
    const l = this.l();
    const override = this.override();
    const events = buildTimeline({
      missionId: this.mission().id,
      t0: this.t0(),
      launchStatus: l?.status,
      milestones: l?.milestones,
      configured: this.mission().events,
      source: this.meta()?.source ?? 'Mission Watch',
      updatedAt: this.meta()?.lastRefresh ?? new Date(this.now()).toISOString(),
      now: this.now(),
    });
    return override ? applyOverride(events, override, this.now()) : { events };
  });
  protected readonly events = computed(() => this.timeline().events);
  protected readonly manual = computed(() => !!this.override());
  /** The next event still ahead of the clock, highlighted on the arc and in the list. */
  protected readonly currentEventId = computed(
    () =>
      this.timeline().currentId ??
      this.events().find((e) => e.plannedAt && Date.parse(e.plannedAt) > this.now())?.id,
  );

  // ── Community ──
  protected readonly chatSources = computed<ChatSource[]>(() =>
    this.streams()
      .filter((v) => v.kind === 'youtube')
      .map((v) => ({
        id: v.id,
        broadcaster: v.broadcaster,
        videoId: v.videoId,
        state: this.shownStatuses()[v.id]?.state ?? 'UNKNOWN',
        watchUrl: v.externalUrl ?? 'https://www.youtube.com',
      })),
  );
  protected readonly xDiscussion = computed<XDiscussion>(() => {
    const cfg = this.mission().streams.find((s) => s.platform === 'x');
    const postUrl = safeHttpsUrl(this.mission().xDiscussionUrl) ?? safeHttpsUrl(cfg?.postUrl);
    return {
      postId: parseXPostId(postUrl),
      postUrl,
      broadcastUrl: safeHttpsUrl(cfg?.broadcastUrl),
      profileUrl: safeHttpsUrl(cfg?.profileUrl) ?? 'https://x.com/SpaceX',
    };
  });

  constructor() {
    const tick = setInterval(() => this.now.set(Date.now()), 1000);
    const refresh = setInterval(() => this.launch.reload(), REFRESH_MS);
    const poll = setInterval(() => this.readPublished(), LIVE_POLL_MS);
    effect(() =>
      layoutOps.writeLayout({
        mode: this.layout(),
        order: this.order(),
        arranged: this.arranged(),
        chatOpen: this.chatOpen(),
      }),
    );
    this.destroyRef.onDestroy(() => {
      clearInterval(tick);
      clearInterval(refresh);
      clearInterval(poll);
    });
  }

  protected selectMission(id: string): void {
    this.router.navigate([], { queryParams: { mission: id }, queryParamsHandling: 'merge' });
  }

  /** Picks up changes published while the page is open. Failures keep the current settings. */
  private readPublished(): void {
    if (document.hidden) return;
    loadPublished(this.http)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((published) => {
        if (published) this.config.set(published);
      });
  }
}
