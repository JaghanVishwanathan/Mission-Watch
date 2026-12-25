import { LaunchSnapshot, LaunchStatus, TrackedLaunch } from '../models';
import { describeShift, isDated, movedDays } from './schedule';
import { Interval, wilson } from './statistics';

const DAY_MS = 86_400_000;

/** The question a prediction would answer: is a dated launch postponed within this many days? */
export const WINDOW_DAYS = 7;
/**
 * A postponement is a move of at least half a day, so a scrub to "same time tomorrow, a few
 * minutes earlier" counts and a change of launch window on the day does not.
 */
export const POSTPONED_DAYS = 0.5;
/** Below this many finished cases a group's share is withheld. */
export const MIN_CASES = 10;
/** The least data worth training on. Reasons are in docs/prediction-plan.md. */
export const MODEL_TARGETS = { cases: 300, postponed: 50, days: 180 } as const;

const NOT_LAUNCHED = new Set<LaunchStatus>(['go', 'tbc', 'tbd', 'hold']);

export type CaseResult = 'postponed' | 'kept' | 'unclear' | 'waiting';

/**
 * Follows a launch for seven days from the first time its date was known to the day.
 * `waiting`: the seven days are not over. `unclear`: the date became vague again, so the move
 * cannot be measured. Only what was observed inside the window is used.
 */
export function classify(launch: TrackedLaunch, observedThrough: number): CaseResult | null {
  const start = launch.snapshots.findIndex((s) => isDated(s) && NOT_LAUNCHED.has(s.status));
  if (start < 0) return null;
  const first = launch.snapshots[start];
  const end = Date.parse(first.observedAt) + WINDOW_DAYS * DAY_MS;
  let vague = false;
  for (const s of launch.snapshots.slice(start + 1)) {
    if (Date.parse(s.observedAt) > end) break;
    const moved = movedDays(first, s);
    if (moved !== null && moved >= POSTPONED_DAYS) return 'postponed';
    if (!NOT_LAUNCHED.has(s.status)) return 'kept';
    vague ||= moved === null;
  }
  if (observedThrough < end) return 'waiting';
  return vague ? 'unclear' : 'kept';
}

export interface PostponementGroup {
  name: string;
  tracked: number;
  /** Launches whose seven days are over with a clear result. */
  cases: number;
  postponed: number;
  /** Null below MIN_CASES. */
  rate: number | null;
  interval: Interval | null;
}

export interface RecentChange {
  launchId: string;
  name: string;
  from: LaunchSnapshot;
  to: LaunchSnapshot;
  shift: string;
}

export interface Bucket {
  label: string;
  count: number;
}

export interface ScheduleAnalysis {
  tracked: number;
  observations: number;
  /** First and last observation, ISO. */
  from?: string;
  through?: string;
  days: number;
  launchesChanged: number;
  changes: { later: number; earlier: number; precision: number; status: number };
  results: Record<CaseResult, number>;
  overall: PostponementGroup;
  byProvider: PostponementGroup[];
  byVehicle: PostponementGroup[];
  /** Size of every measurable date move. */
  moves: Bucket[];
  /** How exactly the date of each coming launch is known. */
  certainty: Bucket[];
  recent: RecentChange[];
}

const MOVE_BUCKETS: [string, (days: number) => boolean][] = [
  ['Earlier', (d) => d < 0],
  ['Later, under 12 h', (d) => d > 0 && d < POSTPONED_DAYS],
  ['12 h to 2 days', (d) => d >= POSTPONED_DAYS && d <= 2],
  ['2 to 7 days', (d) => d > 2 && d <= 7],
  ['1 to 4 weeks', (d) => d > 7 && d <= 28],
  ['Over 4 weeks', (d) => d > 28],
];

const CERTAINTY = ['Exact time', 'Day', 'Month', 'Quarter', 'Half-year or year', 'Not stated'];

export function certaintyOf(precision: string | undefined): string {
  const p = precision?.toLowerCase() ?? '';
  if (!p) return 'Not stated';
  if (['second', 'minute', 'hour'].includes(p)) return 'Exact time';
  if (['day', 'morning', 'afternoon'].includes(p)) return 'Day';
  if (p === 'month') return 'Month';
  if (p.startsWith('quarter')) return 'Quarter';
  return p.includes('year') ? 'Half-year or year' : 'Not stated';
}

function group(name: string, results: (CaseResult | null)[]): PostponementGroup {
  const postponed = results.filter((r) => r === 'postponed').length;
  const cases = postponed + results.filter((r) => r === 'kept').length;
  const enough = cases >= MIN_CASES;
  return {
    name,
    tracked: results.length,
    cases,
    postponed,
    rate: enough ? postponed / cases : null,
    interval: enough ? wilson(postponed, cases) : null,
  };
}

function groupsBy(
  rows: { launch: TrackedLaunch; result: CaseResult | null }[],
  keyOf: (l: TrackedLaunch) => string | undefined,
): PostponementGroup[] {
  const groups = new Map<string, (CaseResult | null)[]>();
  for (const { launch, result } of rows) {
    const key = keyOf(launch);
    if (key) groups.set(key, [...(groups.get(key) ?? []), result]);
  }
  return [...groups]
    .map(([name, results]) => group(name, results))
    .sort((a, b) => b.cases - a.cases || b.tracked - a.tracked || a.name.localeCompare(b.name));
}

/**
 * Describes the recorded schedules. Everything is measured up to the last observation, not
 * "now", so a collector that stopped cannot make launches look punctual.
 */
export function analyseSchedules(launches: readonly TrackedLaunch[]): ScheduleAnalysis {
  const all = launches.flatMap((l) => l.snapshots.map((s) => s.observedAt)).sort();
  const from = all[0];
  const through = all.at(-1);
  const end = through ? Date.parse(through) : 0;

  const changes = { later: 0, earlier: 0, precision: 0, status: 0 };
  const results: Record<CaseResult, number> = { postponed: 0, kept: 0, unclear: 0, waiting: 0 };
  const recent: RecentChange[] = [];
  const moves: number[] = [];
  for (const l of launches) {
    l.snapshots.slice(1).forEach((to, i) => {
      const prev = l.snapshots[i];
      const days = movedDays(prev, to);
      if (days) {
        moves.push(days);
        changes[days > 0 ? 'later' : 'earlier']++;
      }
      if (prev.timePrecision !== to.timePrecision) changes.precision++;
      if (prev.status !== to.status) changes.status++;
      recent.push({
        launchId: l.id,
        name: l.name,
        from: prev,
        to,
        shift: describeShift(prev, to),
      });
    });
  }

  const rows = launches.map((launch) => ({ launch, result: classify(launch, end) }));
  for (const { result } of rows) if (result) results[result]++;

  const coming = launches
    .map((l) => l.snapshots.at(-1)!)
    .filter((s) => NOT_LAUNCHED.has(s.status) && Date.parse(s.scheduledTime) >= end - DAY_MS)
    .map((s) => certaintyOf(s.timePrecision));

  return {
    tracked: launches.length,
    observations: all.length,
    from,
    through,
    days: from ? Math.floor((end - Date.parse(from)) / DAY_MS) : 0,
    launchesChanged: launches.filter((l) => l.snapshots.length > 1).length,
    changes,
    results,
    overall: group(
      'All launches',
      rows.map((r) => r.result),
    ),
    byProvider: groupsBy(rows, (l) => l.provider),
    byVehicle: groupsBy(rows, (l) => l.vehicle),
    moves: MOVE_BUCKETS.map(([label, fits]) => ({ label, count: moves.filter(fits).length })),
    certainty: CERTAINTY.map((label) => ({
      label,
      count: coming.filter((c) => c === label).length,
    })).filter((b) => b.count || b.label !== 'Not stated'),
    recent: recent.sort((a, b) => b.to.observedAt.localeCompare(a.to.observedAt)).slice(0, 10),
  };
}
