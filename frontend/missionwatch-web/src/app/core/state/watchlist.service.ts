import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Launch } from '../models';

const STORAGE_KEY = 'mw-watchlist';
export const WATCHLIST_LIMIT = 50;

export interface WatchlistEntry {
  id: string;
  followedAt: string;
  /** When the saved copy was last true at its source. */
  savedAt: string;
  /** Enough of the launch to show it without a request. */
  launch: Launch;
}

function savedCopy(l: Launch): Launch {
  return {
    id: l.id,
    externalId: l.externalId,
    name: l.name,
    missionName: l.missionName,
    scheduledTime: l.scheduledTime,
    timePrecision: l.timePrecision,
    status: l.status,
    provider: l.provider,
    rocket: { id: l.rocket.id, name: l.rocket.name, providerId: l.rocket.providerId },
    site: l.site,
    thumbnailUrl: l.thumbnailUrl ?? l.imageUrl,
    lastUpdated: l.lastUpdated,
  };
}

function isEntry(e: unknown): e is WatchlistEntry {
  const x = e as WatchlistEntry | null;
  return !!(
    x &&
    typeof x.id === 'string' &&
    Date.parse(x.followedAt) &&
    Date.parse(x.savedAt) &&
    x.launch?.missionName &&
    Date.parse(x.launch.scheduledTime) &&
    x.launch.status &&
    x.launch.provider?.name &&
    x.launch.rocket?.name &&
    x.launch.site?.name
  );
}

/** Launches followed in this browser. Nothing is sent anywhere. */
@Injectable({ providedIn: 'root' })
export class WatchlistService {
  private readonly items = signal<WatchlistEntry[]>(this.read());
  readonly entries = this.items.asReadonly();
  readonly full = computed(() => this.items().length >= WATCHLIST_LIMIT);
  private readonly ids = computed(() => new Set(this.items().map((e) => e.id)));

  constructor() {
    const win = inject(DOCUMENT).defaultView;
    // Fires only for changes made in other tabs. A null key means everything was cleared.
    const sync = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) this.items.set(this.read());
    };
    win?.addEventListener('storage', sync);
    inject(DestroyRef).onDestroy(() => win?.removeEventListener('storage', sync));
  }

  isFollowing(id: string): boolean {
    return this.ids().has(id);
  }

  toggle(launch: Launch): void {
    if (this.isFollowing(launch.id)) {
      this.save(this.items().filter((e) => e.id !== launch.id));
    } else if (!this.full()) {
      const now = new Date().toISOString();
      this.save([
        ...this.items(),
        { id: launch.id, followedAt: now, savedAt: now, launch: savedCopy(launch) },
      ]);
    }
  }

  clear(): void {
    this.save([]);
  }

  /** Updates saved copies from launches fetched at `fetchedAt`, unless they are newer. */
  refresh(launches: readonly Launch[], fetchedAt: string): void {
    let changed = false;
    const next = this.items().map((e) => {
      const l = launches.find((x) => x.id === e.id);
      if (!l || Date.parse(fetchedAt) <= Date.parse(e.savedAt)) return e;
      changed = true;
      return { ...e, savedAt: fetchedAt, launch: savedCopy(l) };
    });
    if (changed) this.save(next);
  }

  private read(): WatchlistEntry[] {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      return Array.isArray(stored) ? stored.filter(isEntry).slice(0, WATCHLIST_LIMIT) : [];
    } catch {
      return [];
    }
  }

  private save(entries: WatchlistEntry[]): void {
    this.items.set(entries);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // Storage blocked or full: the list lasts until the page is closed.
    }
  }
}
