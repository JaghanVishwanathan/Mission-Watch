import { applyOverride, activeOverride, buildTimeline, OVERRIDE_TTL_MS } from '../live/live-util';
import { TimelineOverride } from '../live/live.models';
import {
  eventNow,
  holdNow,
  moveItem,
  newStream,
  parseOffset,
  resumeNow,
  streamProblems,
  withName,
  withPlatform,
} from './live-draft';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const MIN = 60_000;
const timeline = (t0: string, now = NOW) =>
  buildTimeline({
    missionId: 'm',
    t0,
    milestones: [
      { id: 'load', name: 'Prop load', offsetSeconds: -2100, estimated: false },
      { id: 'liftoff', name: 'Liftoff', offsetSeconds: 0, estimated: false },
      { id: 'meco', name: 'MECO', offsetSeconds: 150, estimated: false },
    ],
    source: 's',
    updatedAt: '',
    now,
  });
const statuses = (o: TimelineOverride, t0: string, now = NOW) => {
  const r = applyOverride(timeline(t0, now), o, now);
  return [r.currentId, ...r.events.map((e) => e.status)];
};

describe('timeline override', () => {
  // The launch data still says liftoff is an hour away.
  const wrongT0 = new Date(NOW + 60 * MIN).toISOString();

  it('marks the chosen event as current, earlier ones done and later ones ahead', () => {
    const o = eventNow(timeline(wrongT0)[1], 'L', false, NOW);
    expect(o.t0).toBeUndefined();
    expect(statuses(o, wrongT0)).toEqual(['liftoff', 'completed', 'active', 'planned']);
    // Without a corrected clock it stays until the next click.
    expect(statuses(o, wrongT0, NOW + 90 * MIN)[0]).toBe('liftoff');
  });

  it('moves T-0 to match and lets the clock advance the current event', () => {
    const o = eventNow(timeline(wrongT0)[0], 'L', true, NOW);
    expect(o.t0).toBe('2026-12-24T12:35:00.000Z');
    expect(statuses(o, o.t0!)[0]).toBe('load');
    expect(statuses(o, o.t0!, NOW + 36 * MIN)).toEqual([
      'liftoff',
      'completed',
      'active',
      'imminent',
    ]);
  });

  it('holds the clock and resumes from the same reading', () => {
    const t0 = new Date(NOW + 10 * MIN).toISOString();
    const held = holdNow(timeline(t0)[0], 'L', t0, NOW);
    expect(held.holdOffsetSeconds).toBe(-600);
    expect(statuses(held, t0, NOW + 30 * MIN)).toEqual(['load', 'active', 'delayed', 'delayed']);
    const resumed = resumeNow(held, NOW + 30 * MIN);
    expect(resumed.hold).toBeUndefined();
    expect(resumed.t0).toBe('2026-12-24T12:40:00.000Z');
  });

  it('finds the event by title when the source renumbers its events', () => {
    const o = { ...eventNow(timeline(wrongT0)[1], 'L', false, NOW), currentId: 'load' };
    expect(statuses(o, wrongT0)[0]).toBe('liftoff');
  });

  it('expires, and never applies to another configured launch', () => {
    const o = eventNow(timeline(wrongT0)[1], 'L', true, NOW);
    expect(activeOverride({ launch: {}, timeline: o }, NOW)).toBe(o);
    expect(activeOverride({ launch: {}, timeline: o }, NOW + OVERRIDE_TTL_MS)).toBeUndefined();
    expect(activeOverride({ launch: { ll2LaunchId: 'M' }, timeline: o }, NOW)).toBeUndefined();
  });
});

describe('stream draft', () => {
  it('fills in the page of a known channel but keeps a typed one', () => {
    const s = newStream(['stream-1']);
    expect(s.id).toBe('stream-2');
    const named = withName(s, 'NASASpaceflight');
    expect(named).toMatchObject({ channelUrl: 'https://www.youtube.com/@NASASpaceflight/live' });
    expect(streamProblems(named)).toEqual({});
    const custom = { ...named, channelUrl: 'https://example.com' } as typeof named;
    expect(withName(custom, 'NASA')).toMatchObject({ channelUrl: 'https://example.com' });
  });

  it('explains wrong links and changes platform cleanly', () => {
    const s = { ...newStream([]), video: 'https://www.youtube.com/@NASA' };
    expect(Object.keys(streamProblems(s))).toEqual(['name', 'video', 'page']);
    const x = withPlatform(withName(s, 'SpaceX'), 'x');
    expect(x).toMatchObject({ platform: 'x', broadcaster: 'SpaceX', postUrl: '' });
    expect('video' in x).toBe(false);
    expect(streamProblems(x)).toEqual({});
  });

  it('reads event times and reorders', () => {
    expect(['T-35:00', '-0:05', '+1:12:30', '2:30', 'T+00:00'].map(parseOffset)).toEqual([
      -2100, -5, 4350, 150, 0,
    ]);
    expect(['soon', '5', '1:75', ''].map(parseOffset)).toEqual(Array(4).fill(undefined));
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
  });
});
