import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { describeError, LAUNCH_DATA, matchesText } from '../../core/data';
import { Launch } from '../../core/models';
import { formatLaunchTime } from '../../core/util/launch-time';
import { Countdown } from '../../shared/ui/countdown';
import { ErrorState } from '../../shared/ui/error-state';
import { FreshnessIndicator } from '../../shared/ui/freshness-indicator';
import { Icon } from '../../shared/ui/icon';
import { Skeleton } from '../../shared/ui/skeleton';
import { StatusBadge } from '../../shared/ui/status-badge';
import { GLOBE_RENDERER, GlobeRenderer } from './globe-renderer';
import {
  dayAndTime,
  groupBySite,
  isKnownTimeZone,
  launchForSite,
  launchWindowRows,
  utcOffsetLabel,
} from './globe-util';

type Mode = 'upcoming' | 'recent';
type Clock = 'yours' | 'pad';

const WORLD_VIEW_KM = 20_000;
/** Close-up of the pad, seen at an angle. */
const PAD_VIEW_KM = 3.2;
const LIST_LIMIT = 50;

/**
 * Mission Globe (FR-04), laid out like a race-calendar map: the globe fills the page, a panel
 * shows the selected launch, and a rail of launch cards runs along the bottom. Launch sites come
 * from the active launch data source; the 3D engine sits behind GLOBE_RENDERER and loads only on
 * this page. The cards and panel are the keyboard and screen-reader way to do everything the
 * globe does.
 */
@Component({
  selector: 'mw-globe',
  imports: [RouterLink, Countdown, ErrorState, FreshnessIndicator, Icon, Skeleton, StatusBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './globe.html',
  styleUrl: './globe.scss',
  host: { '(keydown)': 'onKey($event)' },
})
export class Globe {
  private readonly data = inject(LAUNCH_DATA);
  private readonly router = inject(Router);
  private readonly createRenderer = inject(GLOBE_RENDERER);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  // ── URL state (shareable views) ──
  readonly modeParam = input<string>(undefined, { alias: 'mode' });
  readonly launchParam = input<string>(undefined, { alias: 'launch' });
  readonly queryParam = input<string>(undefined, { alias: 'q' });

  protected readonly mode = computed<Mode>(() =>
    this.modeParam() === 'recent' ? 'recent' : 'upcoming',
  );
  protected readonly text = linkedSignal(() => this.queryParam() ?? '');
  protected readonly clock = signal<Clock>('yours');

  // ── Data ──
  protected readonly list = rxResource({
    params: () => this.mode(),
    stream: ({ params }) =>
      params === 'recent' ? this.data.getPrevious(LIST_LIMIT) : this.data.getUpcoming(LIST_LIMIT),
  });

  /** A launch opened by link (e.g. from a mission page) may not be in the current list. */
  protected readonly detail = rxResource({
    params: () => this.launchParam(),
    stream: ({ params }) => (params ? this.data.getLaunch(params) : of(undefined)),
  });

  protected readonly listError = computed(() => {
    const err = this.list.error();
    return err ? describeError(err) : undefined;
  });

  private readonly launches = computed<Launch[]>(() =>
    this.list.hasValue() ? this.list.value().data : [],
  );
  protected readonly filtered = computed(() => {
    const t = this.text().trim();
    return t ? this.launches().filter((l) => matchesText(l, t)) : this.launches();
  });
  private readonly grouping = computed(() => groupBySite(this.filtered()));

  /**
   * Like a race calendar, the next launch opens by default. Closing the panel dismisses that
   * default until the mode changes.
   */
  private readonly dismissed = linkedSignal({ source: this.mode, computation: () => false });
  protected readonly selectedId = computed<string | undefined>(
    () => this.launchParam() ?? (this.dismissed() ? undefined : this.filtered()[0]?.id),
  );
  protected readonly selectedLaunch = computed<Launch | undefined>(() => {
    const id = this.selectedId();
    if (!id) return undefined;
    const full = this.detail.hasValue() ? this.detail.value()?.data : undefined;
    return (full?.id === id ? full : undefined) ?? this.launches().find((l) => l.id === id);
  });
  protected readonly selectedIndex = computed(() =>
    this.filtered().findIndex((l) => l.id === this.selectedId()),
  );

  // ── Panel view model ──
  protected readonly past = computed(() => this.mode() === 'recent');
  protected readonly exactTime = computed(() => {
    const p = this.selectedLaunch()?.timePrecision?.toLowerCase();
    return !p || p === 'second' || p === 'minute';
  });
  protected readonly padZone = computed(() => {
    const zone = this.selectedLaunch()?.site.timeZone;
    return isKnownTimeZone(zone) ? zone : undefined;
  });
  /** The zone times are shown in: the viewer's (undefined) or the pad's. */
  private readonly zone = computed(() => (this.clock() === 'pad' ? this.padZone() : undefined));
  protected readonly offsets = computed(() => {
    const l = this.selectedLaunch();
    if (!l) return { yours: '', pad: '' };
    return {
      yours: utcOffsetLabel(l.scheduledTime),
      pad: this.padZone() ? utcOffsetLabel(l.scheduledTime, this.padZone()) : '',
    };
  });
  protected readonly windowRows = computed(() => {
    const l = this.selectedLaunch();
    if (!l) return [];
    const zone = this.zone();
    return launchWindowRows(l, this.past()).map((r) => ({ ...r, ...dayAndTime(r.iso, zone) }));
  });
  /** Short NET date for the stats grid; the window rows below carry the times. */
  protected readonly netDay = computed(() => {
    const l = this.selectedLaunch();
    return l ? dayAndTime(l.scheduledTime, this.zone()).day : '';
  });
  protected readonly hasCoordinates = computed(() => {
    const s = this.selectedLaunch()?.site;
    return s?.latitude !== undefined && s.longitude !== undefined;
  });

  // ── Globe ──
  private readonly canvas = viewChild<ElementRef<HTMLElement>>('canvas');
  private renderer?: GlobeRenderer;
  protected readonly globeState = signal<'loading' | 'ready' | 'unavailable'>('loading');
  private readonly reducedMotion =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  protected readonly formatLaunchTime = formatLaunchTime;

  constructor() {
    afterNextRender(() => void this.startGlobe());
    inject(DestroyRef).onDestroy(() => this.renderer?.destroy());

    // Markers follow the filtered sites and the selection.
    effect(() => {
      const sites = this.grouping().sites;
      const selectedSite = this.selectedLaunch()?.site.id;
      if (this.globeState() !== 'ready') return;
      this.renderer?.setMarkers(
        sites.map((s) => ({
          id: s.id,
          label: s.name,
          latitude: s.latitude,
          longitude: s.longitude,
          count: s.launches.length,
          selected: s.id === selectedSite,
        })),
      );
    });

    // The camera flies to the selected launch's pad, or back out to the world.
    effect(() => {
      const site = this.selectedLaunch()?.site;
      if (this.globeState() !== 'ready') return;
      const onPad = site?.latitude !== undefined && site.longitude !== undefined;
      this.renderer?.focus(
        onPad
          ? {
              latitude: site.latitude!,
              longitude: site.longitude!,
              heightKm: PAD_VIEW_KM,
              tilt: true,
            }
          : { latitude: 20, longitude: -40, heightKm: WORLD_VIEW_KM },
        !this.reducedMotion,
      );
      this.renderer?.setIdleSpin(!onPad && !this.reducedMotion);
    });

    // Keep the selected card in view.
    effect(() => {
      const id = this.selectedId();
      if (!id) return;
      queueMicrotask(() => {
        const card = this.host.nativeElement.querySelector<HTMLElement>(
          `[data-launch-id="${CSS.escape(id)}"]`,
        );
        card?.scrollIntoView?.({
          behavior: this.reducedMotion ? 'auto' : 'smooth',
          block: 'nearest',
          inline: 'center',
        });
      });
    });
  }

  private async startGlobe(): Promise<void> {
    const el = this.canvas()?.nativeElement;
    if (!el) return;
    try {
      const renderer = await this.createRenderer();
      await renderer.init(el);
      renderer.onSelect((siteId) => this.selectSite(siteId));
      this.renderer = renderer;
      this.globeState.set('ready');
    } catch (err) {
      console.warn('Mission Globe: 3D view unavailable', err);
      this.globeState.set('unavailable');
    }
  }

  // ── Actions ──
  protected setMode(mode: Mode): void {
    this.navigate({ mode: mode === 'upcoming' ? null : mode, launch: null });
  }

  protected setText(value: string): void {
    this.text.set(value);
    this.navigate({ q: value.trim() || null });
  }

  protected selectSite(siteId: string): void {
    const site = this.grouping().sites.find((s) => s.id === siteId);
    if (site) this.selectLaunch(launchForSite(site, this.mode()).id);
  }

  protected selectLaunch(id: string): void {
    this.navigate({ launch: id });
  }

  protected step(delta: number): void {
    const list = this.filtered();
    if (!list.length) return;
    const i = this.selectedIndex();
    const next = i < 0 ? 0 : Math.min(list.length - 1, Math.max(0, i + delta));
    this.selectLaunch(list[next].id);
  }

  protected close(): void {
    this.dismissed.set(true);
    this.navigate({ launch: null });
  }

  protected onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, [role="tablist"]')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      this.step(event.key === 'ArrowLeft' ? -1 : 1);
    } else if (event.key === 'Escape' && this.selectedId()) {
      this.close();
    }
  }

  private navigate(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
