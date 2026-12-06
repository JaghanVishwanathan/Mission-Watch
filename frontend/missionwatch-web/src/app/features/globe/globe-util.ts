import { Launch } from '../../core/models';

/**
 * Pure grouping for the Mission Globe (FR-04). Nothing here touches the map engine, so it is unit-tested
 * directly.
 */

export interface LaunchSiteGroup {
  id: string;
  name: string;
  location: string;
  latitude: number;
  longitude: number;
  /** Launches at this site, soonest first. */
  launches: Launch[];
}

export interface SiteGrouping {
  sites: LaunchSiteGroup[];
  /** Launches left off the globe because the source gave no coordinates (never guessed). */
  withoutCoordinates: number;
}

const isCoordinate = (v: number | undefined, limit: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit;

/** Groups launches by pad. Sites are ordered by their next launch time. */
export function groupBySite(launches: readonly Launch[]): SiteGrouping {
  const byId = new Map<string, LaunchSiteGroup>();
  let withoutCoordinates = 0;
  for (const launch of launches) {
    const { site } = launch;
    if (!isCoordinate(site.latitude, 90) || !isCoordinate(site.longitude, 180)) {
      withoutCoordinates++;
      continue;
    }
    let group = byId.get(site.id);
    if (!group) {
      group = {
        id: site.id,
        name: site.name,
        location: site.location,
        latitude: site.latitude,
        longitude: site.longitude,
        launches: [],
      };
      byId.set(site.id, group);
    }
    group.launches.push(launch);
  }
  const time = (l: Launch) => Date.parse(l.scheduledTime);
  const sites = [...byId.values()];
  for (const s of sites) s.launches.sort((a, b) => time(a) - time(b));
  sites.sort((a, b) => time(a.launches[0]) - time(b.launches[0]));
  return { sites, withoutCoordinates };
}

/** Picks the launch a site marker opens: the next one when browsing upcoming, else the latest. */
export function launchForSite(site: LaunchSiteGroup, mode: 'upcoming' | 'recent'): Launch {
  return mode === 'upcoming' ? site.launches[0] : site.launches.at(-1)!;
}

export interface WindowRow {
  label: string;
  iso: string;
  /** The target liftoff time (NET), highlighted like the race row in a weekend schedule. */
  target: boolean;
}

/**
 * The launch window as schedule rows: window open, target liftoff, window close. Rows that would
 * repeat the target time are dropped, so an instantaneous window is a single row.
 */
export function launchWindowRows(launch: Launch, past: boolean): WindowRow[] {
  const net = launch.scheduledTime;
  const same = (iso: string | undefined) => !iso || Date.parse(iso) === Date.parse(net);
  const rows: WindowRow[] = [];
  if (!same(launch.windowStart))
    rows.push({ label: 'Window opens', iso: launch.windowStart!, target: false });
  rows.push({ label: past ? 'Liftoff' : 'Target liftoff', iso: net, target: true });
  if (!same(launch.windowEnd))
    rows.push({ label: 'Window closes', iso: launch.windowEnd!, target: false });
  return rows.sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso));
}

/** Day and clock time of an instant in a time zone (the viewer's when omitted). */
export function dayAndTime(iso: string, timeZone?: string): { day: string; time: string } {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
  }).format(date);
  const time = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date);
  return { day, time };
}

/** "UTC+5:30" style offset of a time zone at an instant (the viewer's zone when omitted). */
export function utcOffsetLabel(iso: string, timeZone?: string): string {
  try {
    const name =
      new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
        .formatToParts(new Date(iso))
        .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    return name.replace(/^GMT(?:[+-]0)?$/, 'UTC').replace('GMT', 'UTC');
  } catch {
    return 'UTC';
  }
}

/** True when the zone is a valid IANA name this browser knows. */
export function isKnownTimeZone(timeZone: string | undefined): timeZone is string {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Map zoom for a camera distance, so the page can keep thinking in kilometres. Anchored so the
 * world view (20,000 km) is zoom ~2.2; each halving of the distance is one zoom level.
 */
export function zoomForHeightKm(heightKm: number): number {
  const zoom = Math.log2(90_000 / Math.max(heightKm, 0.01));
  return Math.min(18, Math.max(0, zoom));
}
