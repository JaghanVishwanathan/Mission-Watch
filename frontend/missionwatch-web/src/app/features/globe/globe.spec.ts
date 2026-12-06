import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { LAUNCH_DATA, LaunchDataSource } from '../../core/data';
import { DataResponse, Launch } from '../../core/models';
import { makeLaunch } from '../../core/testing/fixtures';
import { Globe } from './globe';
import { GLOBE_RENDERER, GlobeMarker, GlobeRenderer, GlobeTarget } from './globe-renderer';

const META = { source: 'Test', lastRefresh: new Date().toISOString(), warnings: [], isMock: false };

class FakeRenderer implements GlobeRenderer {
  markers: GlobeMarker[] = [];
  focuses: { target: GlobeTarget; animate: boolean }[] = [];
  select?: (id: string) => void;
  spinning = false;
  destroyed = false;
  constructor(private readonly fail = false) {}
  init(): Promise<void> {
    return this.fail ? Promise.reject(new Error('no WebGL')) : Promise.resolve();
  }
  setMarkers(m: GlobeMarker[]): void {
    this.markers = m;
  }
  focus(target: GlobeTarget, animate: boolean): void {
    this.focuses.push({ target, animate });
  }
  setIdleSpin(on: boolean): void {
    this.spinning = on;
  }
  onSelect(handler: (id: string) => void): void {
    this.select = handler;
  }
  destroy(): void {
    this.destroyed = true;
  }
}

const cape = {
  id: 'cape',
  name: 'SLC-40',
  location: 'Cape Canaveral',
  latitude: 28.56,
  longitude: -80.58,
};
const vandenberg = {
  id: 'vsfb',
  name: 'SLC-4E',
  location: 'Vandenberg',
  timeZone: 'America/Los_Angeles',
  latitude: 34.63,
  longitude: -120.61,
};

const starlink = makeLaunch({
  id: 'starlink',
  missionName: 'Starlink Group 1',
  site: cape,
  scheduledTime: '2026-12-01T10:00:00Z',
});
const gps = makeLaunch({
  id: 'gps',
  missionName: 'GPS III',
  site: cape,
  scheduledTime: '2026-12-03T10:00:00Z',
});
const sentinel = makeLaunch({
  id: 'sentinel',
  missionName: 'Sentinel',
  site: vandenberg,
  scheduledTime: '2026-12-02T10:00:00Z',
});

async function setup(url: string, renderer = new FakeRenderer()) {
  const data: Partial<LaunchDataSource> = {
    getUpcoming: () => of<DataResponse<Launch[]>>({ data: [starlink, gps, sentinel], meta: META }),
    getPrevious: () => of<DataResponse<Launch[]>>({ data: [], meta: META }),
    getLaunch: (id: string) =>
      of<DataResponse<Launch | null>>({
        data: [starlink, gps, sentinel].find((l) => l.id === id) ?? null,
        meta: META,
      }),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: 'globe', component: Globe }], withComponentInputBinding()),
      { provide: LAUNCH_DATA, useValue: data },
      { provide: GLOBE_RENDERER, useValue: () => Promise.resolve(renderer) },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  await harness.fixture.whenStable();
  harness.detectChanges();
  return {
    harness,
    renderer,
    el: harness.routeNativeElement as HTMLElement,
    router: TestBed.inject(Router),
  };
}

const buttons = (el: HTMLElement, selector: string) => [
  ...el.querySelectorAll<HTMLButtonElement>(selector),
];

const cardNames = (el: HTMLElement) =>
  buttons(el, 'button.card').map((b) => b.querySelector('.card-name')?.textContent?.trim());

async function settle(harness: RouterTestingHarness) {
  await harness.fixture.whenStable();
  harness.detectChanges();
}

describe('Globe', () => {
  it('lists launches as cards and sends their sites to the globe as markers', async () => {
    const { el, renderer } = await setup('/globe');
    expect(cardNames(el)).toEqual(['Starlink Group 1', 'GPS III', 'Sentinel']);
    expect(renderer.markers.map((m) => [m.id, m.count])).toEqual([
      ['cape', 2],
      ['vsfb', 1],
    ]);
  });

  it('opens the next launch by default and flies to its pad', async () => {
    const { el, renderer } = await setup('/globe');
    expect(el.querySelector('#sel-title')?.textContent).toContain('Starlink Group 1');
    expect(el.querySelector('.kicker')?.textContent).toContain('Launch 1 of 3');
    expect(renderer.markers.find((m) => m.id === 'cape')?.selected).toBe(true);
    expect(renderer.focuses.at(-1)?.target).toMatchObject({
      latitude: 28.56,
      longitude: -80.58,
      tilt: true,
    });
    expect(renderer.spinning).toBe(false);
  });

  it('clicking a marker opens that site’s next launch', async () => {
    const { el, renderer, harness, router } = await setup('/globe');
    renderer.select!('vsfb');
    await settle(harness);
    expect(router.url).toBe('/globe?launch=sentinel');
    expect(el.querySelector('#sel-title')?.textContent).toContain('Sentinel');
    expect(renderer.focuses.at(-1)?.target).toMatchObject({ latitude: 34.63 });
  });

  it('selecting a card puts it in the URL and shows the mission link', async () => {
    const { el, harness, router } = await setup('/globe');
    buttons(el, 'button.card')[1].click();
    await settle(harness);
    expect(router.url).toBe('/globe?launch=gps');
    expect(el.querySelector('button.card[aria-current="true"]')?.textContent).toContain('GPS III');
    expect(el.querySelector('.panel a.cta')?.getAttribute('href')).toBe('/launches/gps');
  });

  it('steps through launches with next and previous', async () => {
    const { el, harness, router } = await setup('/globe');
    const prev = el.querySelector<HTMLButtonElement>('[aria-label="Previous launch"]')!;
    const next = el.querySelector<HTMLButtonElement>('[aria-label="Next launch"]')!;
    expect(prev.disabled).toBe(true);
    next.click();
    await settle(harness);
    expect(router.url).toBe('/globe?launch=gps');
    next.click();
    await settle(harness);
    expect(router.url).toBe('/globe?launch=sentinel');
    expect(next.disabled).toBe(true);
  });

  it('closing the panel returns to the spinning world view', async () => {
    const { el, harness, renderer } = await setup('/globe?launch=gps');
    el.querySelector<HTMLButtonElement>('[aria-label="Close launch panel"]')!.click();
    await settle(harness);
    expect(el.querySelector('.panel')).toBeNull();
    expect(renderer.focuses.at(-1)?.target.heightKm).toBeGreaterThan(10_000);
    expect(renderer.spinning).toBe(true);
  });

  it('opens a launch linked from a mission page and focuses its pad', async () => {
    const { el, renderer } = await setup('/globe?launch=gps');
    expect(el.querySelector('#sel-title')?.textContent).toContain('GPS III');
    expect(renderer.focuses.at(-1)?.target).toMatchObject({ latitude: 28.56, longitude: -80.58 });
  });

  it('switches the launch window between your time and pad time', async () => {
    const { el, harness } = await setup('/globe?launch=sentinel');
    const tabs = buttons(el, '.tabs button');
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Your time', 'Pad time']);
    tabs[1].click();
    harness.detectChanges();
    // 10:00Z is 02:00 in Los Angeles (UTC-8 in December).
    expect(el.querySelector('.rows li.target .r-time')?.textContent).toBe('02:00');
    expect(el.querySelector('.zone')?.textContent).toContain('UTC-8');
  });

  it('keeps the cards usable when the 3D globe cannot start', async () => {
    const { el } = await setup('/globe', new FakeRenderer(true));
    expect(el.textContent).toContain('WebGL is unavailable');
    expect(buttons(el, 'button.card').length).toBe(3);
  });

  it('filters launches by text', async () => {
    const { el } = await setup('/globe?q=sentinel');
    expect(cardNames(el)).toEqual(['Sentinel']);
  });
});
