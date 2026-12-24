import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ScheduleHistoryService } from './schedule-history.service';

const observation = (overrides = {}) => ({
  observedAt: '2026-12-01T00:00:00Z',
  scheduledTime: '2027-03-01T00:00:00Z',
  status: { id: 2, abbrev: 'TBD' },
  precision: 'Month',
  sourceUpdatedAt: null,
  ...overrides,
});

describe('ScheduleHistoryService', () => {
  let service: ScheduleHistoryService;
  let http: HttpTestingController;
  const request = () => http.expectOne((r) => r.url.endsWith('/launches/abc.json'));

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ScheduleHistoryService);
    http = TestBed.inject(HttpTestingController);
  });

  it('maps observations and drops unreadable ones', async () => {
    const result = firstValueFrom(service.history('abc'));
    request().flush({
      schema: 1,
      source: 'LL2',
      observations: [observation(), observation({ scheduledTime: 'soon' })],
    });
    expect(await result).toEqual([
      {
        observedAt: '2026-12-01T00:00:00Z',
        scheduledTime: '2027-03-01T00:00:00Z',
        status: 'tbd',
        source: 'LL2',
        timePrecision: 'Month',
      },
    ]);
  });

  it('treats 404 as "nothing recorded" and remembers it', async () => {
    const result = firstValueFrom(service.history('abc'));
    request().flush('', { status: 404, statusText: 'Not Found' });
    expect(await result).toEqual([]);
    expect(await firstValueFrom(service.history('abc'))).toEqual([]);
    http.verify();
  });

  it('reports other failures and unexpected content', async () => {
    const down = firstValueFrom(service.history('abc'));
    request().flush('', { status: 503, statusText: 'Unavailable' });
    await expect(down).rejects.toMatchObject({ kind: 'unavailable' });

    const odd = firstValueFrom(service.history('abc'));
    request().flush({ schema: 2 });
    await expect(odd).rejects.toMatchObject({ kind: 'invalid-response' });
  });
});
