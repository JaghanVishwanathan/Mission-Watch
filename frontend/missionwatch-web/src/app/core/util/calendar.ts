import { Launch } from '../models';

const TIMED = new Set(['', 'second', 'minute', 'hour']);
const ALL_DAY = new Set(['day', 'morning', 'afternoon']);

const kind = (l: Launch) => {
  const p = l.timePrecision?.toLowerCase() ?? '';
  return TIMED.has(p) ? 'timed' : ALL_DAY.has(p) ? 'all-day' : undefined;
};

/** A date known only to the week or month cannot be put in a calendar honestly. */
export const canAddToCalendar = (l: Launch): boolean => kind(l) !== undefined;

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escapeText = (s: string) => s.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');

/** Lines are limited to 75 bytes; longer ones continue after a space (RFC 5545 §3.1). */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = '';
  let size = 0;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (size + bytes > 75) {
      out += '\r\n ';
      size = 1;
    }
    out += ch;
    size += bytes;
  }
  return out;
}

/** An iCalendar file for the launch, or undefined when its date is too vague. */
export function launchCalendar(l: Launch, url: string, now = Date.now()): string | undefined {
  const type = kind(l);
  if (!type) return undefined;
  const t0 = Date.parse(l.scheduledTime);
  const day = (ms: number) => stamp(ms).slice(0, 8);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MissionWatch//Launches//EN',
    'BEGIN:VEVENT',
    `UID:${l.id}@missionwatch`,
    `DTSTAMP:${stamp(now)}`,
    ...(type === 'timed'
      ? [`DTSTART:${stamp(t0)}`, `DTEND:${stamp(t0 + 3_600_000)}`]
      : [`DTSTART;VALUE=DATE:${day(t0)}`, `DTEND;VALUE=DATE:${day(t0 + 86_400_000)}`]),
    `SUMMARY:${escapeText(`Launch: ${l.missionName} (${l.rocket.name})`)}`,
    `LOCATION:${escapeText(`${l.site.name}, ${l.site.location}`)}`,
    `DESCRIPTION:${escapeText(`No earlier than this time. Launch dates often change; check ${url}`)}`,
    `URL:${url}`,
    ...(type === 'timed'
      ? [
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          'DESCRIPTION:Launch in 30 minutes',
          'TRIGGER:-PT30M',
          'END:VALARM',
        ]
      : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Offers the launch as an .ics file, which any calendar app can open. */
export function downloadCalendar(l: Launch): void {
  const text = launchCalendar(l, `${location.origin}/launches/${encodeURIComponent(l.id)}`);
  if (!text) return;
  const href = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = href;
  a.download = `${l.missionName.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'launch'}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
