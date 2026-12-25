import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Meta } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { describeError, LAUNCH_DATA } from '../../core/data';
import { ThemeService } from '../../core/state/theme.service';
import { formatLaunchTime } from '../../core/util/launch-time';
import { Countdown } from '../../shared/ui/countdown';
import { Icon } from '../../shared/ui/icon';
import { loadLiveConfig, parseLiveConfig } from '../live/live-config';
import { launchTarget, loadLaunch } from '../live/live-launch';
import {
  ConfiguredEvent,
  LiveMissionConfig,
  StreamConfig,
  TimelineEvent,
  TimelineOverride,
} from '../live/live.models';
import {
  activeOverride,
  applyOverride,
  buildTimeline,
  EVENT_STATUS_LABEL,
} from '../live/live-util';
import { GitHubService, PublishConflict, Revision } from './github.service';
import {
  eventNow,
  formatOffset,
  holdNow,
  KNOWN_CHANNELS,
  MAX_STREAMS,
  moveItem,
  newStream,
  parseOffset,
  resumeNow,
  streamProblems,
  withName,
  withPlatform,
} from './live-draft';

type Auth = 'checking' | 'signed-out' | 'signed-in';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Admin dashboard for Live Mission Control. Opens only at a hidden address (app.routes.ts) and
 * works only with the owner's GitHub token. Stream and mission edits are a draft until
 * "Publish"; timeline controls publish at once, without the draft.
 */
@Component({
  selector: 'mw-admin',
  imports: [Countdown, DatePipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'warnUnsaved($event)' },
  templateUrl: './admin.html',
  styleUrl: './admin.scss',
})
export class Admin {
  private readonly github = inject(GitHubService);
  private readonly http = inject(HttpClient);
  private readonly data = inject(LAUNCH_DATA);

  // ── Sign-in ──
  protected readonly auth = signal<Auth>('checking');
  protected readonly login = signal('');
  protected readonly authError = signal('');

  // ── Settings: what is published, and the draft being edited ──
  private readonly published = signal<LiveMissionConfig[]>([]);
  private readonly revision = signal<Revision>({ branchExists: false });
  protected readonly missions = signal<LiveMissionConfig[]>([]);
  protected readonly neverPublished = computed(() => !this.revision().sha);
  protected readonly loaded = signal(false);
  protected readonly loadError = signal('');
  private readonly selectedId = signal('');
  protected readonly mission = computed(
    () => this.missions().find((m) => m.id === this.selectedId()) ?? this.missions()[0],
  );
  private readonly liveMission = computed(() =>
    this.published().find((m) => m.id === this.mission()?.id),
  );

  protected readonly busy = signal(false);
  protected readonly notice = signal('');
  protected readonly error = signal('');
  protected readonly conflict = signal(false);
  protected readonly dirty = computed(() => !same(this.missions(), this.published()));
  protected readonly problems = computed(() =>
    Object.fromEntries((this.mission()?.streams ?? []).map((s) => [s.id, streamProblems(s)])),
  );
  /** Rows of the event editor whose time cannot be read. */
  protected readonly badTimes = signal<ReadonlySet<string>>(new Set());
  protected readonly invalid = computed(
    () =>
      this.missions().some(
        (m) =>
          m.streams.some((s) => Object.keys(streamProblems(s)).length) ||
          m.events?.some((e) => !e.title.trim()),
      ) || this.badTimes().size > 0,
  );

  protected readonly maxStreams = MAX_STREAMS;
  protected readonly counts = Array.from({ length: MAX_STREAMS }, (_, i) => i + 1);
  protected readonly channels = {
    youtube: Object.keys(KNOWN_CHANNELS.youtube),
    x: Object.keys(KNOWN_CHANNELS.x),
  };

  // ── Launch and timeline, as viewers see them (from the published settings) ──
  private readonly now = signal(Date.now());
  protected readonly upcoming = rxResource({
    params: () => (this.loaded() ? true : undefined),
    stream: () => this.data.getUpcoming(),
  });
  private readonly target = computed(
    () => {
      const m = this.liveMission();
      return m && launchTarget(m, this.now());
    },
    { equal: same },
  );
  protected readonly launch = rxResource({
    params: () => this.target(),
    stream: ({ params }) => loadLaunch(this.data, params),
  });
  protected readonly l = computed(() =>
    this.launch.hasValue() ? (this.launch.value().data ?? undefined) : undefined,
  );
  protected readonly override = computed(() => {
    const m = this.liveMission();
    const o = m && activeOverride(m, this.now());
    const id = this.l()?.id;
    return o?.launchId && id && o.launchId !== id ? undefined : o;
  });
  protected readonly t0 = computed(
    () => this.override()?.t0 ?? this.l()?.scheduledTime ?? this.liveMission()?.launch.fallbackT0,
  );
  private readonly timeline = computed(() => {
    const l = this.l();
    const m = this.liveMission();
    const override = this.override();
    if (!m) return { events: [] as TimelineEvent[], currentId: undefined };
    const events = buildTimeline({
      missionId: m.id,
      t0: this.t0(),
      launchStatus: l?.status,
      milestones: l?.milestones,
      configured: m.events,
      source: 'Launch Library 2',
      updatedAt: '',
      now: this.now(),
    });
    return override
      ? applyOverride(events, override, this.now())
      : { events, currentId: undefined };
  });
  protected readonly events = computed(() => this.timeline().events);
  protected readonly currentId = computed(() => this.timeline().currentId);
  protected readonly syncClock = signal(true);

  protected readonly statusLabel = EVENT_STATUS_LABEL;
  protected readonly formatOffset = formatOffset;
  protected readonly formatLaunchTime = formatLaunchTime;
  protected readonly describeError = describeError;

  constructor() {
    // This page is outside the site shell, which normally applies the saved theme.
    inject(ThemeService);
    const meta = inject(Meta);
    meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    const tick = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      meta.removeTag('name="robots"');
    });
    if (this.github.token()) void this.enter(this.github.token());
    else this.auth.set('signed-out');
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected warnUnsaved(event: BeforeUnloadEvent): void {
    if (this.dirty()) event.preventDefault();
  }

  // ── Sign-in ──
  protected signIn(event: Event, token: string): void {
    event.preventDefault();
    if (token.trim()) void this.enter(token.trim());
  }

  private async enter(token: string): Promise<void> {
    this.auth.set('checking');
    this.authError.set('');
    try {
      this.login.set(await this.github.verify(token));
    } catch (e) {
      this.github.signOut();
      this.authError.set((e as Error).message);
      this.auth.set('signed-out');
      return;
    }
    this.github.signIn(token);
    this.auth.set('signed-in');
    await this.reload();
  }

  protected signOut(): void {
    if (this.dirty() && !confirm('You have unpublished changes. Sign out anyway?')) return;
    this.github.signOut();
    this.setSettings([], { branchExists: false });
    this.loaded.set(false);
    this.auth.set('signed-out');
  }

  // ── Load and publish ──
  protected async reload(): Promise<void> {
    this.loadError.set('');
    this.error.set('');
    this.conflict.set(false);
    this.busy.set(true);
    try {
      const { json, revision } = await this.github.read();
      const config = json ? parseLiveConfig(json) : await firstValueFrom(loadLiveConfig(this.http));
      this.setSettings(config.missions, revision);
      this.loaded.set(true);
    } catch (e) {
      this.loadError.set(`The live settings could not be loaded. ${(e as Error).message}`);
    } finally {
      this.busy.set(false);
    }
  }

  private setSettings(missions: LiveMissionConfig[], revision: Revision): void {
    this.published.set(missions);
    this.missions.set(missions);
    this.revision.set(revision);
    this.badTimes.set(new Set());
  }

  protected async publish(): Promise<void> {
    if (this.invalid() || !this.dirty()) return;
    const missions = this.missions().map((m) => ({
      ...m,
      streams: m.streams.map((s) => ({ ...s, broadcaster: s.broadcaster.trim() })),
    }));
    if (await this.save(missions, 'Update live streams')) this.missions.set(missions);
  }

  protected discard(): void {
    this.missions.set(this.published());
    this.badTimes.set(new Set());
  }

  /** Publishes the given missions. The draft is left alone. */
  private async save(missions: LiveMissionConfig[], message: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      this.revision.set(await this.github.publish({ missions }, message, this.revision()));
      this.published.set(missions);
      this.notice.set('Published. Viewers see it within about 3 minutes.');
      return true;
    } catch (e) {
      this.conflict.set(e instanceof PublishConflict);
      this.error.set((e as Error).message);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  // ── Mission ──
  protected select(id: string): void {
    this.selectedId.set(id);
  }

  protected patchMission(patch: Partial<LiveMissionConfig>): void {
    const id = this.mission().id;
    this.missions.update((all) => all.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  /** Another launch needs its own timeline correction, so the current one is dropped. */
  protected setLaunch(patch: Partial<LiveMissionConfig['launch']>): void {
    this.patchMission({ launch: { ...this.mission().launch, ...patch }, timeline: undefined });
  }

  // ── Streams ──
  protected setCount(count: number): void {
    const streams = this.mission().streams.slice(0, count);
    while (streams.length < count) streams.push(newStream(streams.map((s) => s.id)));
    this.patchMission({ streams });
  }

  protected removeStream(id: string): void {
    this.patchMission({ streams: this.mission().streams.filter((s) => s.id !== id) });
  }

  protected moveStream(index: number, delta: -1 | 1): void {
    this.patchMission({ streams: moveItem(this.mission().streams, index, index + delta) });
  }

  protected rename(s: StreamConfig, name: string): void {
    this.replaceStream(withName(s, name));
  }

  protected setPlatform(s: StreamConfig, platform: string): void {
    this.replaceStream(withPlatform(s, platform === 'x' ? 'x' : 'youtube'));
  }

  protected patchStream(s: StreamConfig, patch: Record<string, string>): void {
    this.replaceStream({ ...s, ...patch } as StreamConfig);
  }

  private replaceStream(next: StreamConfig): void {
    this.patchMission({
      streams: this.mission().streams.map((s) => (s.id === next.id ? next : s)),
    });
  }

  // ── Timeline controls: published at once ──
  protected setNow(event: TimelineEvent): void {
    const o = eventNow(event, this.l()?.id, this.syncClock(), Date.now());
    void this.saveOverride(o, `Timeline: ${event.title} now`);
  }

  protected toggleHold(): void {
    const o = this.override();
    const now = Date.now();
    if (o?.hold) return void this.saveOverride(resumeNow(o, now), 'Timeline: resume count');
    const events = this.events();
    const passed = events.filter((e) => e.plannedAt && Date.parse(e.plannedAt) <= now).at(-1);
    const current = events.find((e) => e.id === this.currentId()) ?? passed;
    void this.saveOverride(holdNow(current, this.l()?.id, this.t0(), now), 'Timeline: hold');
  }

  protected clearOverride(): void {
    void this.saveOverride(undefined, 'Timeline: back to automatic');
  }

  private async saveOverride(
    timeline: TimelineOverride | undefined,
    message: string,
  ): Promise<void> {
    const id = this.mission().id;
    const apply = (all: LiveMissionConfig[]) =>
      all.map((m) => (m.id === id ? { ...m, timeline } : m));
    if (await this.save(apply(this.published()), message)) this.missions.update(apply);
  }

  // ── Event editor: part of the draft ──
  protected customiseEvents(): void {
    const events = this.events().map((e): ConfiguredEvent => ({
      id: e.id,
      title: e.title,
      offsetSeconds: e.offsetSeconds,
      ...(e.offsetSeconds === undefined && e.plannedAt ? { plannedAt: e.plannedAt } : {}),
    }));
    this.patchMission({ events });
  }

  protected useSourceEvents(): void {
    this.badTimes.set(new Set());
    this.patchMission({ events: [] });
  }

  protected addEvent(): void {
    const events = this.mission().events ?? [];
    let n = events.length + 1;
    while (events.some((e) => e.id === `event-${n}`)) n++;
    this.patchMission({ events: [...events, { id: `event-${n}`, title: '', offsetSeconds: 0 }] });
  }

  protected patchEvent(id: string, patch: Partial<ConfiguredEvent>): void {
    this.patchMission({
      events: this.mission().events?.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    });
  }

  protected removeEvent(id: string): void {
    this.markTime(id, true);
    this.patchMission({ events: this.mission().events?.filter((e) => e.id !== id) });
  }

  protected setEventTime(id: string, text: string): void {
    const offsetSeconds = parseOffset(text);
    this.markTime(id, offsetSeconds !== undefined);
    if (offsetSeconds !== undefined) this.patchEvent(id, { offsetSeconds, plannedAt: undefined });
  }

  private markTime(id: string, ok: boolean): void {
    this.badTimes.update((bad) => {
      const next = new Set(bad);
      if (ok) next.delete(id);
      else next.add(id);
      return next;
    });
  }
}
