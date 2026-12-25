import { Observable, of, switchMap } from 'rxjs';
import { LaunchDataSource } from '../../core/data';
import { DataResponse, Launch } from '../../core/models';
import { LiveMissionConfig } from './live.models';
import { activeOverride } from './live-util';

/** Which launch a mission shows: a specific one, or a provider's next. */
export interface LaunchTarget {
  ll2LaunchId?: string;
  nextFromProvider?: string;
}

/**
 * While a timeline override is active the page stays on its launch. Otherwise it would jump to
 * the provider's next launch as soon as this one leaves the upcoming list.
 */
export function launchTarget(mission: LiveMissionConfig, now: number): LaunchTarget {
  const { ll2LaunchId, nextFromProvider } = mission.launch;
  return {
    ll2LaunchId: ll2LaunchId ?? activeOverride(mission, now)?.launchId,
    nextFromProvider,
  };
}

export function loadLaunch(
  data: LaunchDataSource,
  target: LaunchTarget,
): Observable<DataResponse<Launch | null>> {
  if (target.ll2LaunchId) return data.getLaunch(target.ll2LaunchId);
  const provider = target.nextFromProvider?.trim().toLowerCase();
  if (!provider) return of(configOnly());
  return data.getUpcoming().pipe(
    switchMap((res) => {
      const next = res.data.find((l) =>
        `${l.provider.name} ${l.provider.abbrev ?? ''}`.toLowerCase().includes(provider),
      );
      return next
        ? data.getLaunch(next.id)
        : of<DataResponse<Launch | null>>({ data: null, meta: res.meta });
    }),
  );
}

function configOnly(): DataResponse<Launch | null> {
  return {
    data: null,
    meta: {
      source: 'Mission configuration',
      lastRefresh: new Date().toISOString(),
      warnings: [],
      isMock: false,
    },
  };
}
