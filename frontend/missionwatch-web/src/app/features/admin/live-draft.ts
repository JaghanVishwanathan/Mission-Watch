import { formatOffset } from '../../core/util/time';
import { StreamConfig, TimelineEvent, TimelineOverride } from '../live/live.models';
import { parseXBroadcastId, parseXPostId, parseYoutubeId, safeHttpsUrl } from '../live/live-util';

export const MAX_STREAMS = 6;

/** Suggested when typing a channel name; choosing one fills in its page. */
export const KNOWN_CHANNELS: Record<StreamConfig['platform'], Record<string, string>> = {
  youtube: {
    'Spaceflight Now': 'https://www.youtube.com/@SpaceflightNowVideo/live',
    NASASpaceflight: 'https://www.youtube.com/@NASASpaceflight/live',
    'Everyday Astronaut': 'https://www.youtube.com/@EverydayAstronaut/live',
    NASA: 'https://www.youtube.com/@NASA/live',
    SpaceX: 'https://www.youtube.com/@SpaceX/live',
  },
  x: { SpaceX: 'https://x.com/SpaceX' },
};

export function newStream(taken: string[]): StreamConfig {
  let n = 1;
  while (taken.includes(`stream-${n}`)) n++;
  return { platform: 'youtube', id: `stream-${n}`, broadcaster: '', video: '', channelUrl: '' };
}

/** Changes the platform, keeping the name; links of the other platform would not work. */
export function withPlatform(s: StreamConfig, platform: StreamConfig['platform']): StreamConfig {
  if (s.platform === platform) return s;
  const base = { id: s.id, broadcaster: s.broadcaster, scheduledStart: s.scheduledStart };
  const page = KNOWN_CHANNELS[platform][s.broadcaster] ?? '';
  return platform === 'youtube'
    ? { ...base, platform, video: '', channelUrl: page }
    : { ...base, platform, broadcastUrl: '', postUrl: '', profileUrl: page };
}

/** Renames the stream and fills in a known channel's page unless another one was typed. */
export function withName(s: StreamConfig, broadcaster: string): StreamConfig {
  const known = KNOWN_CHANNELS[s.platform];
  const page = s.platform === 'youtube' ? s.channelUrl : s.profileUrl;
  const replace = !page || Object.values(known).includes(page);
  const next = replace ? (known[broadcaster.trim()] ?? page) : page;
  return s.platform === 'youtube'
    ? { ...s, broadcaster, channelUrl: next }
    : { ...s, broadcaster, profileUrl: next };
}

export type StreamField = 'name' | 'video' | 'broadcast' | 'post' | 'page';

/** What must be fixed before publishing, by field. An empty link is fine: "not announced yet". */
export function streamProblems(s: StreamConfig): Partial<Record<StreamField, string>> {
  const problems: Partial<Record<StreamField, string>> = {};
  if (!s.broadcaster.trim()) problems.name = 'Enter the channel name.';
  if (s.platform === 'youtube') {
    if (s.video.trim() && !parseYoutubeId(s.video)) {
      problems.video = 'This is not a YouTube video link. Channel links go in "Channel page".';
    }
    if (!safeHttpsUrl(s.channelUrl)) problems.page = 'Enter a link starting with https://';
  } else {
    if (s.broadcastUrl?.trim() && !parseXBroadcastId(s.broadcastUrl)) {
      problems.broadcast = 'Expected a link like https://x.com/i/broadcasts/…';
    }
    if (s.postUrl.trim() && !parseXPostId(s.postUrl)) {
      problems.post = 'Expected a link like https://x.com/name/status/…';
    }
    if (!safeHttpsUrl(s.profileUrl)) problems.page = 'Enter a link starting with https://';
  }
  return problems;
}

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (to < 0 || to >= next.length) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** "T-35:00", "-35:00", "+1:12:30" or "2:30" (after liftoff) → seconds. */
export function parseOffset(text: string): number | undefined {
  const m = /^T?\s*([+\-−]?)\s*(?:(\d{1,3}):)?(\d{1,3}):([0-5]\d)$/i.exec(text.trim());
  if (!m) return undefined;
  const seconds = Number(m[2] ?? 0) * 3600 + Number(m[3]) * 60 + Number(m[4]);
  return m[1] && m[1] !== '+' && seconds ? -seconds : seconds;
}

export { formatOffset };

/** "This event is happening now." With `syncClock`, T-0 moves so the countdown agrees. */
export function eventNow(
  event: TimelineEvent,
  launchId: string | undefined,
  syncClock: boolean,
  now: number,
): TimelineOverride {
  return {
    setAt: new Date(now).toISOString(),
    launchId,
    currentId: event.id,
    currentTitle: event.title,
    t0:
      syncClock && event.offsetSeconds !== undefined
        ? new Date(now - event.offsetSeconds * 1000).toISOString()
        : undefined,
  };
}

/** Stops the clock at its current reading. */
export function holdNow(
  current: TimelineEvent | undefined,
  launchId: string | undefined,
  t0: string | undefined,
  now: number,
): TimelineOverride {
  return {
    setAt: new Date(now).toISOString(),
    launchId,
    currentId: current?.id,
    currentTitle: current?.title,
    hold: true,
    holdOffsetSeconds: t0 ? Math.round((now - Date.parse(t0)) / 1000) : undefined,
  };
}

/** Continues from the reading at which the hold began. */
export function resumeNow(held: TimelineOverride, now: number): TimelineOverride {
  return {
    ...held,
    setAt: new Date(now).toISOString(),
    hold: undefined,
    holdOffsetSeconds: undefined,
    t0:
      held.holdOffsetSeconds === undefined
        ? undefined
        : new Date(now - held.holdOffsetSeconds * 1000).toISOString(),
  };
}
