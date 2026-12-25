import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ScheduleHistoryService } from '../data/schedule/schedule-history.service';
import { LaunchSnapshot } from '../models';
import { makeLaunch } from '../testing/fixtures';
import { launchAlerts } from '../util/alerts';
import { canAddToCalendar, launchCalendar } from '../util/calendar';
import { AlertsService } from './alerts.service';
import { WATCHLIST_LIMIT, WatchlistService } from './watchlist.service';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const snap = (
  observedAt: string,
  scheduledTime: string,
  extra: Partial<LaunchSnapshot> = {},
): LaunchSnapshot => ({ observedAt, scheduledTime, status: 'go', source: 'LL2', ...extra });

beforeEach(() => localStorage.clear());

describe('WatchlistService', () => {
  const fresh = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(WatchlistService);
  };

  it('remembers followed launches and stops at the limit', () => {
    const list = fresh();
    const launch = makeLaunch({ description: 'long text' });
    list.toggle(launch);
    expect(fresh().isFollowing(launch.id)).toBe(true);
    expect(localStorage.getItem('mw-watchlist')).not.toContain('long text');

    const again = fresh();
    while (!again.full()) again.toggle(makeLaunch());
    again.toggle(makeLaunch());
    expect(again.entries().length).toBe(WATCHLIST_LIMIT);
    again.toggle(launch);
    expect(again.isFollowing(launch.id)).toBe(false);
  });

  it('survives damaged storage and follows changes from other tabs', () => {
    localStorage.setItem('mw-watchlist', '[{"id":"x"},null]');
    expect(fresh().entries()).toEqual([]);
    localStorage.setItem('mw-watchlist', '{oops');
    const list = fresh();
    expect(list.entries()).toEqual([]);
    list.toggle(makeLaunch());
    localStorage.removeItem('mw-watchlist');
    window.dispatchEvent(new StorageEvent('storage', { key: 'mw-watchlist' }));
    expect(list.entries()).toEqual([]);
  });

  it('refreshes saved copies only from newer data', () => {
    const list = fresh();
    const launch = makeLaunch();
    list.toggle(launch);
    const moved = { ...launch, scheduledTime: '2026-02-02T00:00:00.000Z' };
    list.refresh([moved], '2020-01-01T00:00:00Z');
    expect(list.entries()[0].launch.scheduledTime).toBe(launch.scheduledTime);
    list.refresh([moved], new Date(Date.now() + 1000).toISOString());
    expect(list.entries()[0].launch.scheduledTime).toBe(moved.scheduledTime);
  });
});

describe('launchAlerts', () => {
  const followed = {
    id: 'L',
    followedAt: '2026-12-10T00:00:00Z',
    mission: 'Demo',
    scheduledTime: '2027-01-05T10:00:00Z',
  };

  it('reports each change since following once, with the status, and no cause', () => {
    const history = [
      snap('2026-12-01T00:00:00Z', '2026-12-30T10:00:00Z'),
      snap('2026-12-05T00:00:00Z', '2027-01-01T10:00:00Z'),
      snap('2026-12-15T00:00:00Z', '2027-01-03T10:00:00Z', { status: 'hold' }),
    ];
    const alerts = launchAlerts(followed, history, NOW);
    expect(alerts.map((a) => a.id)).toEqual(['L:2026-12-15T00:00:00Z']);
    expect(alerts[0].text).toContain('(+2d)');
    expect(alerts[0].text).toContain('Status: Go → On hold.');
  });

  it('does not report the first observation', () => {
    expect(
      launchAlerts(followed, [snap('2026-12-15T00:00:00Z', '2027-01-05T10:00:00Z')], NOW),
    ).toEqual([]);
  });

  it('reminds within 24 hours of an exact time only', () => {
    const soon = { ...followed, scheduledTime: '2026-12-25T10:00:00Z' };
    expect(launchAlerts(soon, [], NOW).map((a) => a.kind)).toEqual(['reminder']);
    expect(launchAlerts({ ...soon, timePrecision: 'Day' }, [], NOW)).toEqual([]);
    expect(launchAlerts(soon, [], Date.parse('2026-12-25T11:00:00Z'))).toEqual([]);
  });
});

describe('AlertsService', () => {
  it('counts unread alerts, remembers read ones and shows the newest date', () => {
    vi.useFakeTimers();
    try {
      const launch = makeLaunch({ scheduledTime: '2099-01-01T10:00:00.000Z' });
      const later = new Date(Date.now() + 60_000).toISOString();
      const setup = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [
            {
              provide: ScheduleHistoryService,
              useValue: {
                history: () =>
                  of([
                    snap('2020-01-01T00:00:00Z', launch.scheduledTime),
                    snap(later, '2099-01-03T10:00:00.000Z'),
                  ]),
              },
            },
          ],
        });
        return TestBed.inject(AlertsService);
      };
      let alerts = setup();
      TestBed.inject(WatchlistService).toggle(launch);
      vi.advanceTimersByTime(3000);
      TestBed.tick();
      expect(alerts.unread()).toBe(1);
      expect(alerts.launches()[0].scheduledTime).toBe('2099-01-03T10:00:00.000Z');

      alerts.markRead(alerts.alerts().map((a) => a.id));
      expect(alerts.unread()).toBe(0);
      alerts = setup();
      vi.advanceTimersByTime(3000);
      TestBed.tick();
      expect(alerts.alerts().length).toBe(1);
      expect(alerts.unread()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('launchCalendar', () => {
  const launch = makeLaunch({ id: 'abc', missionName: 'Été, one; two '.repeat(6) });

  it('writes a timed event with escaped, folded lines', () => {
    const ics = launchCalendar(launch, 'https://example.com/l/abc', NOW)!;
    expect(ics).toContain('DTSTART:20260101T120000Z\r\nDTEND:20260101T130000Z');
    expect(ics).toContain('TRIGGER:-PT30M');
    expect(ics).toContain('Été\\, one\\; two');
    const bytes = (s: string) => new TextEncoder().encode(s).length;
    expect(Math.max(...ics.split('\r\n').map(bytes))).toBeLessThanOrEqual(75);
  });

  it('uses an all-day event for a date without a time, and nothing for a vaguer one', () => {
    const ics = launchCalendar({ ...launch, timePrecision: 'Day' }, 'https://e.com', NOW)!;
    expect(ics).toContain('DTSTART;VALUE=DATE:20260101\r\nDTEND;VALUE=DATE:20260102');
    expect(ics).not.toContain('VALARM');
    expect(canAddToCalendar({ ...launch, timePrecision: 'Month' })).toBe(false);
    expect(launchCalendar({ ...launch, timePrecision: 'Month' }, 'https://e.com')).toBeUndefined();
  });
});
