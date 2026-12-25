#!/usr/bin/env node
/**
 * Records how launch schedules change over time (SRS FR-07).
 *
 * Launch Library 2 overwrites a launch's date when it moves, so earlier dates are lost unless
 * someone writes them down. This script reads the upcoming launches once and appends an
 * observation to a launch's file only when its time, status or date precision changed.
 * .github/workflows/collect-schedule.yml runs it on a schedule and commits the result to the
 * `schedule-data` branch. Mission pages read the launch files; Launch Intelligence reads
 * dataset.json, which holds every launch in one compact file.
 *
 * Usage: node scripts/collect-schedule.mjs --out <dir> [--from-file <ll2-response.json>]
 *
 * LL2 allows about 15 anonymous requests per hour, so use --from-file with a saved response
 * when developing.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// hide_recent_previous is left out on purpose: launches from the last day stay in the list,
// so their final status is usually recorded too.
const LL2_URL = 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?mode=normal&limit=100';
const SOURCE = 'Launch Library 2 (The Space Devs)';

/** Ids become file names, so only plain id characters are accepted. */
const ID = /^[A-Za-z0-9-]{1,64}$/;

const toTime = (value) => {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? null : new Date(ms).toISOString().replace('.000Z', 'Z');
};

const text = (value) => (typeof value === 'string' && value.trim()) || null;

/** LL2 record → { id, name, provider, details, observation }, or null when a required field is missing. */
export function toObservation(raw, observedAt) {
  const scheduledTime = toTime(raw?.net);
  if (!ID.test(raw?.id ?? '') || !raw.name || !scheduledTime) return null;
  if (!Number.isInteger(raw.status?.id)) return null;
  return {
    id: raw.id,
    name: raw.name,
    provider: raw.launch_service_provider?.name ?? null,
    // The latest known values. Earlier ones are in the branch's commits.
    details: {
      vehicle: text(raw.rocket?.configuration?.name),
      site: text(raw.pad?.location?.name),
      missionType: text(raw.mission?.type),
      orbit: text(raw.mission?.orbit?.abbrev),
    },
    observation: {
      observedAt,
      scheduledTime,
      status: { id: raw.status.id, abbrev: raw.status.abbrev ?? '' },
      precision: raw.net_precision?.name ?? null,
      sourceUpdatedAt: toTime(raw.last_updated),
    },
  };
}

/** Returns the launch's updated file content, or null when nothing changed. */
export function appendIfChanged(existing, record) {
  const { id, name, provider, details, observation } = record;
  const observations = existing?.observations ?? [];
  const last = observations.at(-1);
  const same =
    last &&
    last.scheduledTime === observation.scheduledTime &&
    last.status.id === observation.status.id &&
    last.precision === observation.precision;
  const described =
    existing?.name === name &&
    existing.provider === provider &&
    JSON.stringify(existing.details) === JSON.stringify(details);
  if (same && described) return null;
  return {
    schema: 1,
    id,
    name,
    provider,
    details,
    source: SOURCE,
    observations: same ? observations : [...observations, observation],
  };
}

/** Every launch in one file, one launch per line so the branch's diffs stay readable. */
export function buildDataset(files) {
  const lines = [...files]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map(({ id, name, provider, details, observations }) =>
      JSON.stringify({
        id,
        name,
        provider,
        ...details,
        observations: observations.map((o) => [
          o.observedAt,
          o.scheduledTime,
          o.status.id,
          o.precision,
        ]),
      }),
    );
  const head = JSON.stringify({
    schema: 1,
    source: SOURCE,
    columns: ['observedAt', 'scheduledTime', 'statusId', 'precision'],
  });
  return `${head.slice(0, -1)},"launches":[\n${lines.join(',\n')}\n]}\n`;
}

/** The data quality report shown on the branch's front page. */
export function buildReport(files, skipped) {
  const all = files.flatMap((f) => f.observations);
  const times = all.map((o) => o.observedAt).sort();
  const pairs = files.flatMap((f) => f.observations.slice(1).map((o, i) => [f.observations[i], o]));
  const count = (changed) => pairs.filter(([a, b]) => changed(a, b)).length;
  return `# MissionWatch schedule history

Observed launch schedules, one file per launch in \`launches/\` and all of them together in
\`dataset.json\`. Written automatically by the
"Collect launch schedules" workflow; do not edit by hand.

| | |
|---|---|
| Launches tracked | ${files.length} |
| Observations | ${all.length} |
| Launches with at least one change | ${files.filter((f) => f.observations.length > 1).length} |
| Scheduled time changes | ${count((a, b) => a.scheduledTime !== b.scheduledTime)} |
| Status changes | ${count((a, b) => a.status.id !== b.status.id)} |
| Date precision changes | ${count((a, b) => a.precision !== b.precision)} |
| First observation | ${times[0] ?? '-'} |
| Latest change recorded | ${times.at(-1) ?? '-'} |
| Invalid records skipped in the latest changed run | ${skipped} |

- An observation is added only when the time, status or date precision differs from the last one.
- \`observedAt\` is when MissionWatch saw the value, not when the provider decided it.
- A changed date is not always a postponement: read it together with \`precision\`.
- Reasons for a change are not recorded and must not be inferred.
- Coverage: the nearest 100 upcoming launches. GitHub decides when the scheduled job really runs,
  often only every few hours, so several changes in between are recorded as one.
- Rocket, site, mission type and orbit are the latest known values.

Data: [Launch Library 2](https://thespacedevs.com/llapi) by The Space Devs.
`;
}

/** Applies one LL2 response to the data folder. Returns what happened. */
export async function collect(page, outDir, observedAt) {
  if (!Array.isArray(page?.results) || !page.results.length) {
    throw new Error('Launch Library 2 returned an unexpected list response.');
  }
  const records = page.results.map((r) => toObservation(r, observedAt)).filter(Boolean);
  const skipped = page.results.length - records.length;
  if (!records.length) throw new Error('No launch record passed validation.');

  const dir = join(outDir, 'launches');
  await mkdir(dir, { recursive: true });
  let changed = 0;
  for (const record of records) {
    const file = join(dir, `${record.id}.json`);
    const next = appendIfChanged(await readLaunch(file), record);
    if (!next) continue;
    await writeFile(file, `${JSON.stringify(next, null, 2)}\n`);
    changed++;
  }

  if (changed) {
    const names = (await readdir(dir)).filter((n) => n.endsWith('.json'));
    const files = await Promise.all(names.map((n) => readLaunch(join(dir, n))));
    await writeFile(join(outDir, 'dataset.json'), buildDataset(files));
    await writeFile(join(outDir, 'README.md'), buildReport(files, skipped));
  }
  return { changed, skipped, seen: records.length };
}

/** Missing file → undefined. A damaged file throws, so history is never silently replaced. */
async function readLaunch(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return undefined;
    throw err;
  }
  const data = JSON.parse(text);
  if (data.schema !== 1 || !Array.isArray(data.observations)) {
    throw new Error(`Unexpected content in ${file}`);
  }
  return data;
}

/** Returns undefined for temporary failures (rate limit, outage): the next run tries again. */
async function fetchPage() {
  let res;
  try {
    res = await fetch(LL2_URL, {
      headers: { 'User-Agent': 'MissionWatch schedule collector' },
      signal: AbortSignal.timeout(60_000),
    });
    if (res.ok) return JSON.parse(await res.text());
  } catch (err) {
    if (err instanceof SyntaxError) throw err;
    console.log(`::warning::Launch Library 2 could not be reached (${err.message}).`);
    return undefined;
  }
  if (res.status !== 429 && res.status < 500) {
    throw new Error(`Launch Library 2 answered with HTTP ${res.status}.`);
  }
  console.log(`::warning::Launch Library 2 answered with HTTP ${res.status}; nothing recorded.`);
  return undefined;
}

async function main() {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, 'from-file': { type: 'string' } },
  });
  if (!values.out) throw new Error('Usage: collect-schedule.mjs --out <dir> [--from-file <json>]');

  const page = values['from-file']
    ? JSON.parse(await readFile(values['from-file'], 'utf8'))
    : await fetchPage();
  if (!page) return;

  const observedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const { changed, skipped, seen } = await collect(page, values.out, observedAt);
  console.log(`${seen} launches read, ${changed} changed, ${skipped} skipped.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
