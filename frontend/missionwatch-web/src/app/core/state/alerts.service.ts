import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { catchError, from, map, mergeMap, of } from 'rxjs';
import { ScheduleHistoryService } from '../data/schedule/schedule-history.service';
import { Launch, LaunchSnapshot, UPCOMING_STATUSES } from '../models';
import { launchAlerts } from '../util/alerts';
import { WatchlistService } from './watchlist.service';

const READ_KEY = 'mw-alerts-read';
const READ_LIMIT = 1000;
const FIRST_LOAD_MS = 2_000;
const REFRESH_MS = 15 * 60_000;

function storedRead(): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(READ_KEY) ?? '[]');
    return new Set(Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * Turns the recorded schedule history of followed launches into alerts. Works while the site is
 * open: there is no server to send anything. Never calls Launch Library 2.
 */
@Injectable({ providedIn: 'root' })
export class AlertsService {
  private readonly watchlist = inject(WatchlistService);
  private readonly schedule = inject(ScheduleHistoryService);

  private readonly histories = signal<Readonly<Record<string, LaunchSnapshot[]>>>({});
  private readonly read = signal<ReadonlySet<string>>(storedRead());
  private readonly now = signal(Date.now());
  private readonly started = signal(false);
  /** True when the history of some followed launch could not be loaded. */
  readonly incomplete = signal(false);

  /** Followed launches with the newest time and status known, soonest first. */
  readonly launches = computed<Launch[]>(() =>
    this.watchlist
      .entries()
      .map((e) => {
        const latest = (this.histories()[e.id] ?? []).reduce<LaunchSnapshot | undefined>(
          (a, b) => (!a || b.observedAt > a.observedAt ? b : a),
          undefined,
        );
        return latest && Date.parse(latest.observedAt) > Date.parse(e.savedAt)
          ? {
              ...e.launch,
              scheduledTime: latest.scheduledTime,
              timePrecision: latest.timePrecision,
              status: latest.status,
            }
          : e.launch;
      })
      .sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime)),
  );

  /** Newest first. */
  readonly alerts = computed(() => {
    const launches = new Map(this.launches().map((l) => [l.id, l]));
    return this.watchlist
      .entries()
      .flatMap((e) => {
        const l = launches.get(e.id)!;
        const alerts = launchAlerts(
          {
            id: e.id,
            followedAt: e.followedAt,
            mission: l.missionName,
            scheduledTime: l.scheduledTime,
            timePrecision: l.timePrecision,
          },
          this.histories()[e.id] ?? [],
          this.now(),
        );
        return UPCOMING_STATUSES.includes(l.status)
          ? alerts
          : alerts.filter((a) => a.kind !== 'reminder');
      })
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((a) => ({ ...a, read: this.read().has(a.id) }));
  });
  readonly unread = computed(() => this.alerts().filter((a) => !a.read).length);

  private readonly ids = computed(() => this.watchlist.entries().map((e) => e.id), {
    equal: (a, b) => a.join() === b.join(),
  });

  constructor() {
    // The page being opened loads first.
    const first = setTimeout(() => this.started.set(true), FIRST_LOAD_MS);
    const refresh = setInterval(() => this.load(this.ids()), REFRESH_MS);
    const clock = setInterval(() => this.now.set(Date.now()), 60_000);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(first);
      clearInterval(refresh);
      clearInterval(clock);
    });
    effect(() => {
      if (!this.started()) return;
      const known = untracked(this.histories);
      this.load(this.ids().filter((id) => !known[id]));
    });
  }

  markRead(ids: readonly string[]): void {
    const next = [...new Set([...this.read(), ...ids])].slice(-READ_LIMIT);
    this.read.set(new Set(next));
    try {
      localStorage.setItem(READ_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable: read state lasts until the page is closed.
    }
  }

  private load(ids: readonly string[]): void {
    if (!ids.length) return;
    let failed = false;
    from(ids)
      .pipe(
        mergeMap(
          (id) =>
            this.schedule.history(id).pipe(
              map((history) => ({ id, history })),
              catchError(() => {
                failed = true;
                return of(undefined);
              }),
            ),
          4,
        ),
      )
      .subscribe({
        next: (r) => r && this.histories.update((all) => ({ ...all, [r.id]: r.history })),
        complete: () => this.incomplete.set(failed),
      });
  }
}
