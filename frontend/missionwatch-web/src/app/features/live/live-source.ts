import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';
import { catchError, map, Observable, of, switchMap, throwError, timeout } from 'rxjs';
import { LIVE_DATA } from '../../core/config';
import { LiveConfig, loadLiveConfig, parseLiveConfig } from './live-config';

/**
 * Where /live gets its settings. The admin dashboard publishes them to the `live-data` branch,
 * which needs no redeploy. Until something is published, or when GitHub cannot be reached, the
 * file shipped with the site (public/config/live-missions.json) is used.
 */

const API_URL = `https://api.github.com/repos/${LIVE_DATA.owner}/${LIVE_DATA.repo}/contents/${LIVE_DATA.path}?ref=${LIVE_DATA.branch}`;
const RAW_URL = `https://raw.githubusercontent.com/${LIVE_DATA.owner}/${LIVE_DATA.repo}/${LIVE_DATA.branch}/${LIVE_DATA.path}`;

/** Opening the page never waits longer than this for published settings. */
const OPEN_TIMEOUT_MS = 3000;

/** GitHub allows 60 anonymous API reads per hour; this uses 40 of them. */
export const LIVE_POLL_MS = 90_000;

/**
 * The published settings, or undefined when there are none or they cannot be read. The API is
 * current to the minute; the raw file (up to 5 minutes old) covers the API's rate limit.
 */
export function loadPublished(http: HttpClient): Observable<LiveConfig | undefined> {
  const raw$ = http.get<unknown>(RAW_URL);
  return http
    .get<unknown>(API_URL, { headers: { Accept: 'application/vnd.github.raw+json' } })
    .pipe(
      catchError((err: unknown) =>
        err instanceof HttpErrorResponse && err.status === 404 ? throwError(() => err) : raw$,
      ),
      map((json) => (hasMissions(json) ? parseLiveConfig(json) : undefined)),
      catchError(() => of(undefined)),
    );
}

function hasMissions(json: unknown): boolean {
  const missions = (json as { missions?: unknown } | null)?.missions;
  return Array.isArray(missions) && missions.length > 0;
}

export function loadBestConfig(http: HttpClient): Observable<LiveConfig> {
  return loadPublished(http).pipe(
    timeout({ first: OPEN_TIMEOUT_MS, with: () => of(undefined) }),
    switchMap((published) => (published ? of(published) : loadLiveConfig(http))),
  );
}

/** Route resolver: the /live page opens with its configuration already loaded. */
export const liveConfigResolver: ResolveFn<LiveConfig> = () => loadBestConfig(inject(HttpClient));
