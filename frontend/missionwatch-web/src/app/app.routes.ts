import { Routes, UrlMatchResult, UrlSegment } from '@angular/router';
import { provideEchartsCore } from 'ngx-echarts';
import { Shell } from './layout/shell';
import { ADMIN_PATH_HASH, adminHash } from './features/admin/admin-hash';
import { PLANNED } from './features/placeholder/planned-features';
import { liveConfigResolver } from './features/live/live-source';

const placeholder = () => import('./features/placeholder/placeholder').then((m) => m.Placeholder);

/** Matches only the hidden admin address, compared by hash. */
export function adminMatcher(url: UrlSegment[]): UrlMatchResult | null {
  return url.length === 1 && adminHash(url[0].path) === ADMIN_PATH_HASH ? { consumed: url } : null;
}

/** Every feature is lazy-loaded so each page ships as its own chunk (NFR-01). */
export const routes: Routes = [
  {
    matcher: adminMatcher,
    title: 'Admin',
    loadComponent: () => import('./features/admin/admin').then((m) => m.Admin),
  },
  {
    path: '',
    component: Shell,
    children: [
      {
        path: '',
        title: 'Dashboard',
        loadComponent: () => import('./features/home/home').then((m) => m.Home),
      },
      {
        path: 'launches',
        title: 'Launch Explorer',
        loadComponent: () => import('./features/explorer/explorer').then((m) => m.Explorer),
      },
      {
        path: 'launches/:id',
        title: 'Mission details',
        loadComponent: () =>
          import('./features/mission-detail/mission-detail').then((m) => m.MissionDetail),
      },
      {
        path: 'analytics',
        title: 'Analytics',
        // ECharts (tree-shaken) is fetched only when this route is visited.
        providers: [
          provideEchartsCore({
            echarts: () => import('./features/analytics/echarts-setup').then((m) => m.echarts),
          }),
        ],
        loadComponent: () => import('./features/analytics/analytics').then((m) => m.Analytics),
      },
      {
        path: 'live',
        title: 'Live Mission Control',
        // Streams published from the admin dashboard, or public/config/live-missions.json.
        resolve: { liveConfig: liveConfigResolver },
        loadComponent: () => import('./features/live/live').then((m) => m.Live),
      },
      {
        path: 'globe',
        title: 'Mission Globe',
        // MapLibre GL loads only from inside this chunk, when the globe is first shown.
        loadComponent: () => import('./features/globe/globe').then((m) => m.Globe),
      },
      {
        path: 'intelligence',
        title: 'Launch Intelligence',
        loadComponent: placeholder,
        data: { feature: PLANNED.intelligence },
      },
      {
        path: 'watchlist',
        title: 'Watchlist',
        loadComponent: () => import('./features/watchlist/watchlist').then((m) => m.Watchlist),
      },
      {
        path: 'notifications',
        title: 'Notifications',
        loadComponent: () =>
          import('./features/notifications/notifications').then((m) => m.Notifications),
      },
      {
        path: 'about/data-sources',
        title: 'Data sources',
        loadComponent: () =>
          import('./features/data-sources/data-sources').then((m) => m.DataSources),
      },
      {
        path: '**',
        title: 'Not found',
        loadComponent: () => import('./features/not-found/not-found').then((m) => m.NotFound),
      },
    ],
  },
];
