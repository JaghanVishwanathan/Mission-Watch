import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, map, Observable, of, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { CACHE_POLICY, SCHEDULE_HISTORY_URL } from '../../config';
import { LaunchSnapshot } from '../../models';
import { RequestCache } from '../cache/request-cache';
import { DataSourceError } from '../errors';
import { mapStatus } from '../ll2/ll2-mapper';

export const SCHEDULE_SOURCE = 'MissionWatch schedule history';

/** Shape written by scripts/collect-schedule.mjs (schema 1). */
interface ScheduleFile {
  schema: 1;
  source: string;
  observations: {
    observedAt: string;
    scheduledTime: string;
    status: { id: number; abbrev: string };
    precision: string | null;
  }[];
}

export function mapScheduleFile(file: unknown): LaunchSnapshot[] {
  const f = file as ScheduleFile | null;
  if (f?.schema !== 1 || !Array.isArray(f.observations)) {
    throw new DataSourceError('invalid-response', SCHEDULE_SOURCE, 'Unexpected schedule file');
  }
  return f.observations.flatMap((o) => {
    const status = mapStatus(o.status && { ...o.status, name: o.status.abbrev });
    if (!status || Number.isNaN(Date.parse(o.scheduledTime)) || !Date.parse(o.observedAt))
      return [];
    return {
      observedAt: o.observedAt,
      scheduledTime: o.scheduledTime,
      status,
      source: f.source,
      timePrecision: o.precision ?? undefined,
    };
  });
}

/**
 * Schedule changes recorded by the "Collect launch schedules" GitHub workflow. Only used when
 * launches come straight from Launch Library 2: the backend and the demo data bring their own.
 */
@Injectable({ providedIn: 'root' })
export class ScheduleHistoryService {
  private readonly http = inject(HttpClient);
  private readonly cache = inject(RequestCache);

  /** Emits an empty list when nothing has been recorded for the launch. */
  history(launchId: string): Observable<LaunchSnapshot[]> {
    if (environment.dataSource !== 'll2') return of([]);
    return this.cache
      .get(
        `schedule:${launchId}`,
        { ...CACHE_POLICY.schedule, source: SCHEDULE_SOURCE },
        (): Observable<LaunchSnapshot[]> =>
          this.http
            .get<unknown>(`${SCHEDULE_HISTORY_URL}/launches/${encodeURIComponent(launchId)}.json`)
            .pipe(
              map(mapScheduleFile),
              catchError((err: unknown) =>
                err instanceof HttpErrorResponse && err.status === 404
                  ? of([])
                  : throwError(() => err),
              ),
            ),
      )
      .pipe(map((r) => r.value));
  }
}
