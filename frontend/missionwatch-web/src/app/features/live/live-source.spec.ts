import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { loadBestConfig, loadPublished } from './live-source';

describe('published live settings', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;
  const api = () => ctrl.expectOne((r) => r.url.startsWith('https://api.github.com/'));
  const raw = () => ctrl.expectOne((r) => r.url.startsWith('https://raw.githubusercontent.com/'));
  const file = (id: string) => ({ missions: [{ id, launch: {}, streams: [] }] });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
  });
  afterEach(() => ctrl.verify());

  it('reads the API, and the raw file when the API is rate limited', async () => {
    const first = firstValueFrom(loadPublished(http));
    api().flush(file('a'));
    expect((await first)?.missions[0].id).toBe('a');

    const second = firstValueFrom(loadPublished(http));
    api().flush('', { status: 403, statusText: 'rate limited' });
    raw().flush(file('b'));
    expect((await second)?.missions[0].id).toBe('b');
  });

  it('uses the shipped file when nothing is published', async () => {
    const result = firstValueFrom(loadBestConfig(http));
    api().flush('', { status: 404, statusText: 'Not Found' });
    ctrl.expectOne((r) => r.url === 'config/live-missions.json').flush(file('shipped'));
    expect((await result).missions[0].id).toBe('shipped');
  });
});
