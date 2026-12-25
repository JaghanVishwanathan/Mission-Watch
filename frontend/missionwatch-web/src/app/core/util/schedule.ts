import { LaunchSnapshot } from '../models';

export interface ScheduleChange extends LaunchSnapshot {
  /** Shift relative to the previous observation in ms; null for the first observation. */
  deltaMs: number | null;
  /** The shift in words, no more exact than the two dates allow. */
  shift: string;
  statusChanged: boolean;
  isOriginal: boolean;
  isLatest: boolean;
}

/**
 * Orders snapshots by observation time and annotates each with how it differs from the
 * previous one. Describes *what* changed only — causes are never inferred (FR-07).
 */
export function scheduleChanges(
  snapshots: readonly LaunchSnapshot[] | undefined,
): ScheduleChange[] {
  if (!snapshots?.length) return [];
  const ordered = [...snapshots].sort((a, b) => a.observedAt.localeCompare(b.observedAt));

  return ordered.map((snap, i) => {
    const prev = ordered[i - 1];
    return {
      ...snap,
      deltaMs: prev ? Date.parse(snap.scheduledTime) - Date.parse(prev.scheduledTime) : null,
      shift: describeShift(prev, snap),
      statusChanged: prev ? prev.status !== snap.status : false,
      isOriginal: i === 0,
      isLatest: i === ordered.length - 1,
    };
  });
}

const DAY_MS = 86_400_000;
const EXACT = new Set(['', 'second', 'minute', 'hour']);
const WITHIN_A_DAY = new Set([...EXACT, 'day', 'morning', 'afternoon']);

/**
 * Compares two observations without claiming more than the source knew. "March" becoming
 * "14 March, 10:00" is a more precise date, not a two-week delay.
 */
export function describeShift(prev: LaunchSnapshot | undefined, next: LaunchSnapshot): string {
  if (!prev) return formatShift(null);
  const a = prev.timePrecision?.toLowerCase() ?? '';
  const b = next.timePrecision?.toLowerCase() ?? '';
  const from = Date.parse(prev.scheduledTime);
  const to = Date.parse(next.scheduledTime);

  if (EXACT.has(a) && EXACT.has(b)) return formatShift(to - from);
  if (WITHIN_A_DAY.has(a) && WITHIN_A_DAY.has(b)) {
    const days = Math.floor(to / DAY_MS) - Math.floor(from / DAY_MS);
    if (days || a === b) return formatShift(days * DAY_MS);
    return 'Precision changed';
  }
  if (a !== b) return 'Precision changed';
  return to === from ? 'No change' : 'Date changed';
}

/**
 * How many days the launch moved, or null when either date is not known to the day.
 * Fractions are kept when both times are exact; otherwise whole UTC days are compared.
 */
export function movedDays(prev: LaunchSnapshot, next: LaunchSnapshot): number | null {
  const a = prev.timePrecision?.toLowerCase() ?? '';
  const b = next.timePrecision?.toLowerCase() ?? '';
  if (!WITHIN_A_DAY.has(a) || !WITHIN_A_DAY.has(b)) return null;
  const from = Date.parse(prev.scheduledTime);
  const to = Date.parse(next.scheduledTime);
  if (EXACT.has(a) && EXACT.has(b)) return (to - from) / DAY_MS;
  return Math.floor(to / DAY_MS) - Math.floor(from / DAY_MS);
}

/** Whether the source knew this date at least to the day. */
export function isDated(snapshot: LaunchSnapshot): boolean {
  return WITHIN_A_DAY.has(snapshot.timePrecision?.toLowerCase() ?? '');
}

/** "+2d 4h", "-6h", "No change". */
export function formatShift(deltaMs: number | null): string {
  if (deltaMs === null) return 'First observation';
  if (deltaMs === 0) return 'No change';
  const sign = deltaMs > 0 ? '+' : '−';
  const totalHours = Math.round(Math.abs(deltaMs) / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const parts = [days ? `${days}d` : '', hours ? `${hours}h` : ''].filter(Boolean);
  return `${sign}${parts.join(' ') || '<1h'}`;
}
