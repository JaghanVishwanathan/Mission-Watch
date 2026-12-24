import { LaunchSnapshot } from '../models';
import { formatLaunchTime } from './launch-time';
import { scheduleChanges } from './schedule';
import { STATUS_INFO } from './status';

export interface LaunchAlert {
  /** Stable, so an alert is never repeated and stays read. */
  id: string;
  launchId: string;
  kind: 'schedule' | 'reminder';
  mission: string;
  text: string;
  at: string;
}

export interface Followed {
  id: string;
  followedAt: string;
  mission: string;
  scheduledTime: string;
  timePrecision?: string;
}

export const REMINDER_MS = 24 * 3_600_000;
const EXACT = new Set(['', 'second', 'minute', 'hour']);

/**
 * Alerts for one followed launch: every change recorded since it was followed, and a reminder
 * during the last 24 hours before an exact launch time. States what changed, never why (FR-07).
 */
export function launchAlerts(
  launch: Followed,
  history: readonly LaunchSnapshot[],
  now: number,
): LaunchAlert[] {
  const base = { launchId: launch.id, mission: launch.mission };
  const alerts: LaunchAlert[] = [];
  let status: LaunchSnapshot['status'] | undefined;

  for (const c of scheduleChanges(history)) {
    const previous = status;
    status = c.status;
    if (c.isOriginal || Date.parse(c.observedAt) <= Date.parse(launch.followedAt)) continue;
    const parts: string[] = [];
    if (c.shift !== 'No change') {
      parts.push(`Now ${formatLaunchTime(c.scheduledTime, c.timePrecision)} (${c.shift}).`);
    }
    if (c.statusChanged && previous) {
      parts.push(`Status: ${STATUS_INFO[previous].label} → ${STATUS_INFO[c.status].label}.`);
    }
    if (!parts.length) continue;
    alerts.push({
      ...base,
      id: `${launch.id}:${c.observedAt}`,
      kind: 'schedule',
      text: parts.join(' '),
      at: c.observedAt,
    });
  }

  const t0 = Date.parse(launch.scheduledTime);
  const exact = EXACT.has(launch.timePrecision?.toLowerCase() ?? '');
  if (exact && t0 > now && t0 - now <= REMINDER_MS) {
    alerts.push({
      ...base,
      id: `${launch.id}:reminder:${launch.scheduledTime}`,
      kind: 'reminder',
      text: `Launches within 24 hours: ${formatLaunchTime(launch.scheduledTime, launch.timePrecision)}.`,
      at: new Date(t0 - REMINDER_MS).toISOString(),
    });
  }
  return alerts;
}
