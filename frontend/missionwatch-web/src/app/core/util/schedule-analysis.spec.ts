import { LaunchSnapshot, TrackedLaunch } from '../models';
import { rocketReliability, successByPeriod } from './reliability';
import { analyseSchedules, certaintyOf, classify, MIN_CASES } from './schedule-analysis';
import { wilson } from './statistics';

const snap = (observedAt: string, scheduledTime: string, over: Partial<LaunchSnapshot> = {}) =>
  ({
    observedAt: `2027-01-${observedAt}T00:00:00Z`,
    scheduledTime: scheduledTime.includes('T') ? scheduledTime : `${scheduledTime}T10:00:00Z`,
    status: 'go',
    source: 'LL2',
    timePrecision: 'Minute',
    ...over,
  }) as LaunchSnapshot;
const launch = (snapshots: LaunchSnapshot[], over: Partial<TrackedLaunch> = {}): TrackedLaunch => ({
  id: 'a',
  name: 'A',
  provider: 'P',
  vehicle: 'V',
  snapshots,
  ...over,
});
const at = (day: string) => Date.parse(`2027-01-${day}T00:00:00Z`);

describe('classify', () => {
  const first = snap('01', '2027-01-20');

  it('waits until seven days were observed', () => {
    expect(classify(launch([first]), at('07'))).toBe('waiting');
    expect(classify(launch([first]), at('08'))).toBe('kept');
  });

  it('counts a scrub to the next day, but not a new window on the same day', () => {
    const nextDay = snap('02', '2027-01-21T09:40:00Z');
    const sameDay = snap('02', '2027-01-20T14:00:00Z');
    expect(classify(launch([first, nextDay]), at('09'))).toBe('postponed');
    expect(classify(launch([first, sameDay]), at('09'))).toBe('kept');
  });

  it('adds up several small moves', () => {
    const steps = ['16', '23'].map((h, i) => snap(`0${i + 2}`, `2027-01-20T${h}:00:00Z`));
    expect(classify(launch([first, ...steps]), at('09'))).toBe('postponed');
  });

  it('ignores what happened after the window', () => {
    expect(classify(launch([first, snap('10', '2027-02-20')]), at('12'))).toBe('kept');
  });

  it('starts when the date is first known to the day', () => {
    const month = snap('01', '2027-01-31', { timePrecision: 'Month' });
    expect(classify(launch([month]), at('30'))).toBeNull();
    expect(classify(launch([month, snap('05', '2027-02-10')]), at('11'))).toBe('waiting');
  });

  it('is unclear when the date became vague again, and settled once launched', () => {
    const vague = snap('02', '2027-03-31', { timePrecision: 'Month' });
    expect(classify(launch([first, vague]), at('09'))).toBe('unclear');
    const flown = snap('03', '2027-01-20', { status: 'success' });
    expect(classify(launch([first, flown]), at('04'))).toBe('kept');
  });
});

describe('analyseSchedules', () => {
  it('handles an empty dataset', () => {
    expect(analyseSchedules([])).toMatchObject({ tracked: 0, days: 0, recent: [] });
  });

  it('counts changes, sizes and coming dates', () => {
    const a = analyseSchedules([
      launch([snap('01', '2027-01-20'), snap('03', '2027-01-25', { status: 'tbc' })]),
      launch([snap('01', '2027-01-20'), snap('02', '2027-01-19')], { id: 'b' }),
      launch([snap('01', '2027-03-31', { timePrecision: 'Quarter 1', status: 'tbd' })]),
    ]);
    expect(a.changes).toEqual({ later: 1, earlier: 1, precision: 0, status: 1 });
    expect(a.moves.filter((m) => m.count)).toEqual([
      { label: 'Earlier', count: 1 },
      { label: '2 to 7 days', count: 1 },
    ]);
    expect(a.certainty).toContainEqual({ label: 'Quarter', count: 1 });
    expect(a.certainty).toContainEqual({ label: 'Exact time', count: 2 });
    expect(a.recent.map((r) => r.shift)).toEqual(['+5d', '−1d']);
    expect(a.results).toEqual({ postponed: 1, kept: 0, unclear: 0, waiting: 1 });
  });

  it('withholds shares of small groups', () => {
    const moved = () => launch([snap('01', '2027-01-20'), snap('02', '2027-01-25')]);
    const few = analyseSchedules(Array.from({ length: MIN_CASES - 1 }, moved));
    expect(few.overall).toMatchObject({ cases: MIN_CASES - 1, rate: null, interval: null });
    const enough = analyseSchedules(Array.from({ length: MIN_CASES }, moved));
    expect(enough.byProvider[0]).toMatchObject({ name: 'P', rate: 1 });
    expect(enough.byProvider[0].interval!.low).toBeLessThan(0.8);
  });

  it('groups precisions', () => {
    expect(
      ['Hour', 'Morning', 'Month', 'Quarter 2', 'Fiscal Year', undefined].map(certaintyOf),
    ).toEqual(['Exact time', 'Day', 'Month', 'Quarter', 'Half-year or year', 'Not stated']);
  });
});

describe('statistics', () => {
  it('matches a published Wilson interval', () => {
    const { low, high } = wilson(8, 10);
    expect(low).toBeCloseTo(0.4902, 3);
    expect(high).toBeCloseTo(0.9433, 3);
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });

  const record = (time: string, status: string, vehicle = 'Falcon 9') =>
    ({
      time,
      status,
      vehicle,
      providerId: '',
      providerName: '',
      siteId: '',
      siteName: '',
    }) as never;

  it('rates rockets with enough launches since a year', () => {
    const rows = rocketReliability(
      [
        record('2020-01-01', 'success'),
        record('2021-01-01', 'partial-failure'),
        record('2010-01-01', 'failure'),
        record('2021-01-01', 'success', 'Rare'),
      ],
      2018,
      2,
    );
    expect(rows).toMatchObject([{ name: 'Falcon 9', launches: 2, successes: 1, rate: 0.5 }]);
  });

  it('groups years into periods and names a running one honestly', () => {
    const rows = successByPeriod([
      record('1957-10-04', 'success'),
      record('1959-01-01', 'failure'),
      record('2025-01-01', 'success'),
      record('2026-01-01', 'success'),
    ]);
    expect(rows.map((r) => [r.label, r.rate])).toEqual([
      ['1955–59', 0.5],
      ['2025–26', 1],
    ]);
  });
});
