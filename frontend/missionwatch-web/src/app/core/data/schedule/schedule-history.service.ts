import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, map, Observable, of, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { CACHE_POLICY, SCHEDULE_HISTORY_URL } from '../../config';
import { LaunchSnapshot, ScheduleDataset, TrackedLaunch } from '../../models';
import { RequestCache } from '../cache/request-cache';
import { DataSourceError, toDataSourceError } from '../errors';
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

/** dataset.json: every launch, with observations as [observedAt, scheduledTime, statusId, precision]. */
export function mapDataset(body: unknown): ScheduleDataset {
  const d = body as { schema?: number; source?: string; launches?: unknown } | null;
  if (d?.schema !== 1 || !Array.isArray(d.launches)) {
    throw new DataSourceError('invalid-response', SCHEDULE_SOURCE, 'Unexpected schedule dataset');
  }
  const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const launches = d.launches.flatMap((l): TrackedLaunch[] => {
    if (!text(l?.id) || !text(l.name) || !Array.isArray(l.observations)) return [];
    const snapshots: LaunchSnapshot[] = l.observations.flatMap((o: unknown): LaunchSnapshot[] => {
      if (!Array.isArray(o)) return [];
      const [observedAt, scheduledTime, statusId, precision] = o;
      const status = mapStatus({ id: statusId, name: '', abbrev: '' });
      if (!status || !Date.parse(observedAt) || Number.isNaN(Date.parse(scheduledTime))) return [];
      return [
        {
          observedAt,
          scheduledTime,
          status,
          source: d.source ?? '',
          timePrecision: text(precision),
        },
      ];
    });
    if (!snapshots.length) return [];
    snapshots.sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    return [
      {
        id: l.id,
        name: l.name,
        provider: text(l.provider),
        vehicle: text(l.vehicle),
        snapshots,
      },
    ];
  });
  return { launches };
}

/**
 * Schedule changes recorded by the "Collect launch schedules" GitHub workflow. Only used when
 * launches come straight from Launch Library 2: the backend and the demo data bring their own.
 */
@Injectable({ providedIn: 'root' })
export class ScheduleHistoryService {
  private readonly http = inject(HttpClient);
  private readonly cache = inject(RequestCache);

  /** Everything recorded so far, or null when no dataset is available. Not kept in localStorage. */
  dataset(): Observable<ScheduleDataset | null> {
    if (environment.dataSource !== 'll2') return of(null);
    return this.http.get<unknown>(`${SCHEDULE_HISTORY_URL}/dataset.json`).pipe(
      map(mapDataset),
      catchError((err: unknown) =>
        err instanceof HttpErrorResponse && err.status === 404
          ? of(null)
          : throwError(() => toDataSourceError(err, SCHEDULE_SOURCE)),
      ),
    );
  }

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
