import { AnalyticsRecord } from '../models';
import { Interval, wilson } from './statistics';

export interface RocketReliability {
  name: string;
  launches: number;
  successes: number;
  rate: number;
  interval: Interval;
}

/** Success share per rocket since a year, most-flown first. Small samples are left out. */
export function rocketReliability(
  records: readonly AnalyticsRecord[],
  fromYear: number,
  minLaunches: number,
): RocketReliability[] {
  const counts = new Map<string, { launches: number; successes: number }>();
  for (const r of records) {
    if (!r.vehicle || Number(r.time.slice(0, 4)) < fromYear) continue;
    const c = counts.get(r.vehicle) ?? { launches: 0, successes: 0 };
    c.launches++;
    if (r.status === 'success') c.successes++;
    counts.set(r.vehicle, c);
  }
  return [...counts]
    .filter(([, c]) => c.launches >= minLaunches)
    .map(([name, c]) => ({
      name,
      ...c,
      rate: c.successes / c.launches,
      interval: wilson(c.successes, c.launches),
    }))
    .sort((a, b) => b.launches - a.launches);
}

export interface PeriodRate {
  label: string;
  launches: number;
  successes: number;
  rate: number;
}

/** Success share per five calendar years, so single bad years do not dominate the trend. */
export function successByPeriod(records: readonly AnalyticsRecord[], span = 5): PeriodRate[] {
  const periods = new Map<number, { launches: number; successes: number; last: number }>();
  for (const r of records) {
    const year = Number(r.time.slice(0, 4));
    const start = year - (year % span);
    const p = periods.get(start) ?? { launches: 0, successes: 0, last: year };
    p.launches++;
    if (r.status === 'success') p.successes++;
    p.last = Math.max(p.last, year);
    periods.set(start, p);
  }
  return [...periods]
    .sort((a, b) => a[0] - b[0])
    .map(([start, p]) => ({
      label: p.last === start ? `${start}` : `${start}–${String(p.last).slice(2)}`,
      launches: p.launches,
      successes: p.successes,
      rate: p.successes / p.launches,
    }));
}
