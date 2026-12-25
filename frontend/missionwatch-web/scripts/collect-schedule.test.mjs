import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { appendIfChanged, collect, toObservation } from './collect-schedule.mjs';

const T1 = '2026-12-01T00:00:00Z';
const T2 = '2026-12-02T00:00:00Z';

const ll2 = (overrides = {}) => ({
  id: 'abc-1',
  name: 'Falcon 9 | Test',
  net: '2027-03-14T10:00:00Z',
  net_precision: { id: 1, name: 'Minute' },
  status: { id: 1, abbrev: 'Go' },
  last_updated: '2026-11-30T09:00:00Z',
  launch_service_provider: { name: 'SpaceX' },
  rocket: { configuration: { name: 'Falcon 9' } },
  pad: { location: { name: 'Cape Canaveral' } },
  mission: { type: 'Communications', orbit: { abbrev: 'LEO' } },
  ...overrides,
});
const first = () => appendIfChanged(undefined, toObservation(ll2(), T1));

test('records the first observation', () => {
  assert.deepEqual(first().observations, [
    {
      observedAt: T1,
      scheduledTime: '2027-03-14T10:00:00Z',
      status: { id: 1, abbrev: 'Go' },
      precision: 'Minute',
      sourceUpdatedAt: '2026-11-30T09:00:00Z',
    },
  ]);
});

test('ignores a repeat, even when only last_updated moved', () => {
  const again = toObservation(ll2({ last_updated: '2026-12-01T12:00:00Z' }), T2);
  assert.equal(appendIfChanged(first(), again), null);
});

test('appends time, status and precision changes and keeps earlier observations', () => {
  for (const change of [
    { net: '2027-03-15T10:00:00Z' },
    { status: { id: 5, abbrev: 'Hold' } },
    { net_precision: { id: 5, name: 'Day' } },
  ]) {
    const next = appendIfChanged(first(), toObservation(ll2(change), T2));
    assert.equal(next.observations.length, 2);
    assert.deepEqual(next.observations[0], first().observations[0]);
  }
});

test('a renamed launch updates its name without a new observation', () => {
  const next = appendIfChanged(first(), toObservation(ll2({ name: 'Falcon 9 | Named' }), T2));
  assert.equal(next.name, 'Falcon 9 | Named');
  assert.equal(next.observations.length, 1);
});

test('adds launch details to files recorded without them, keeping the observations', () => {
  const { details, ...old } = first();
  assert.deepEqual(details, {
    vehicle: 'Falcon 9',
    site: 'Cape Canaveral',
    missionType: 'Communications',
    orbit: 'LEO',
  });
  const next = appendIfChanged(old, toObservation(ll2(), T2));
  assert.deepEqual(next.details, details);
  assert.deepEqual(next.observations, old.observations);
  assert.equal(toObservation(ll2({ mission: null }), T1).details.orbit, null);
});

test('rejects incomplete records and ids that are not safe file names', () => {
  assert.equal(toObservation(null, T1), null);
  for (const bad of [{ id: '../evil' }, { net: null }, { net: 'soon' }, { status: null }]) {
    assert.equal(toObservation(ll2(bad), T1), null);
  }
});

test('collect: writes files and a report, reruns change nothing, damaged history is kept', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'mw-schedule-'));
  t.after(() => rm(dir, { recursive: true }));
  const page = { results: [ll2(), ll2({ id: 'abc-2' }), ll2({ id: 'bad', net: null })] };

  assert.deepEqual(await collect(page, dir, T1), { changed: 2, skipped: 1, seen: 2 });
  assert.deepEqual(await readdir(join(dir, 'launches')), ['abc-1.json', 'abc-2.json']);
  assert.match(await readFile(join(dir, 'README.md'), 'utf8'), /Launches tracked \| 2 /);
  const dataset = JSON.parse(await readFile(join(dir, 'dataset.json'), 'utf8'));
  assert.deepEqual(
    dataset.launches.map((l) => l.id),
    ['abc-1', 'abc-2'],
  );
  assert.equal(dataset.launches[0].vehicle, 'Falcon 9');
  assert.deepEqual(dataset.launches[0].observations, [[T1, '2027-03-14T10:00:00Z', 1, 'Minute']]);
  assert.equal((await collect(page, dir, T2)).changed, 0);

  const file = join(dir, 'launches', 'abc-1.json');
  await writeFile(file, '{"schema":1');
  await assert.rejects(collect(page, dir, T2));
  assert.equal(await readFile(file, 'utf8'), '{"schema":1');
});

test('collect: an unexpected response is an error', async () => {
  await assert.rejects(collect({ detail: 'nope' }, 'unused', T1), /unexpected/);
});
