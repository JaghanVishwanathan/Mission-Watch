import { makeLaunch } from '../../core/testing/fixtures';
import {
  dayAndTime,
  groupBySite,
  isKnownTimeZone,
  launchWindowRows,
  utcOffsetLabel,
  zoomForHeightKm,
} from './globe-util';

describe('groupBySite', () => {
  it('groups launches by pad, soonest site first, and skips missing coordinates', () => {
    const pad = (id: string, latitude?: number, longitude?: number) => ({
      id,
      name: `Pad ${id}`,
      location: 'Somewhere',
      latitude,
      longitude,
    });
    const { sites, withoutCoordinates } = groupBySite([
      makeLaunch({ site: pad('b', 10, 20), scheduledTime: '2026-12-05T00:00:00Z' }),
      makeLaunch({ site: pad('a', 28.5, -80.6), scheduledTime: '2026-12-03T00:00:00Z' }),
      makeLaunch({ site: pad('a', 28.5, -80.6), scheduledTime: '2026-12-01T00:00:00Z' }),
      makeLaunch({ site: pad('c') }),
      makeLaunch({ site: pad('d', 95, 0) }),
    ]);
    expect(sites.map((s) => s.id)).toEqual(['a', 'b']);
    expect(sites[0].launches.map((l) => l.scheduledTime)).toEqual([
      '2026-12-01T00:00:00Z',
      '2026-12-03T00:00:00Z',
    ]);
    expect(withoutCoordinates).toBe(2);
  });

  it('returns no sites for no launches', () => {
    expect(groupBySite([])).toEqual({ sites: [], withoutCoordinates: 0 });
  });
});

describe('launchWindowRows', () => {
  it('lists window open, target and window close in time order', () => {
    const rows = launchWindowRows(
      makeLaunch({
        scheduledTime: '2026-12-10T12:00:00Z',
        windowStart: '2026-12-10T11:30:00Z',
        windowEnd: '2026-12-10T13:00:00Z',
      }),
      false,
    );
    expect(rows.map((r) => [r.label, r.target])).toEqual([
      ['Window opens', false],
      ['Target liftoff', true],
      ['Window closes', false],
    ]);
  });

  it('shows an instantaneous window as one liftoff row', () => {
    const t = '2026-12-10T12:00:00Z';
    const rows = launchWindowRows(
      makeLaunch({ scheduledTime: t, windowStart: t, windowEnd: t }),
      true,
    );
    expect(rows).toEqual([{ label: 'Liftoff', iso: t, target: true }]);
  });
});

describe('time zone helpers', () => {
  it('formats in the pad time zone and labels the offset', () => {
    const iso = '2026-12-06T14:30:00Z';
    expect(dayAndTime(iso, 'Asia/Kolkata').time).toBe('20:00');
    expect(dayAndTime(iso, 'UTC').time).toBe('14:30');
    expect(utcOffsetLabel(iso, 'Asia/Kolkata')).toBe('UTC+5:30');
    expect(utcOffsetLabel(iso, 'America/New_York')).toBe('UTC-5');
    expect(utcOffsetLabel(iso, 'UTC')).toBe('UTC');
  });

  it('only accepts real time zone names', () => {
    expect(isKnownTimeZone('America/Los_Angeles')).toBe(true);
    expect(isKnownTimeZone('Mars/Jezero')).toBe(false);
    expect(isKnownTimeZone(undefined)).toBe(false);
  });
});

describe('zoomForHeightKm', () => {
  it('maps the world view and a pad close-up to sensible zooms', () => {
    expect(zoomForHeightKm(20_000)).toBeCloseTo(2.17, 1);
    expect(zoomForHeightKm(2)).toBeGreaterThan(15);
    expect(zoomForHeightKm(2)).toBeLessThan(16);
  });

  it('zooms in as the distance shrinks, within map limits', () => {
    expect(zoomForHeightKm(100)).toBeGreaterThan(zoomForHeightKm(1000));
    expect(zoomForHeightKm(1e9)).toBe(0);
    expect(zoomForHeightKm(0)).toBe(18);
  });
});
