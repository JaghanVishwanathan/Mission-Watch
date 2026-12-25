import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PAGES, renderPage, writePages } from './static-pages.mjs';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('covers every fixed route of the app', async () => {
  const routes = await read('../src/app/app.routes.ts');
  const paths = [...routes.matchAll(/^\s*path: '([^']*)'/gm)].map((m) => m[1]);
  const fixed = new Set(paths.filter((p) => !p.includes(':') && p !== '**'));
  assert.deepEqual(new Set(PAGES.map((p) => p.path)), fixed);
});

test('gives a page its own title, description and address', async () => {
  const page = { path: 'x', title: 'A & "B"', description: 'C $& D', listed: false };
  const html = renderPage(await read('../src/index.html'), page);
  assert.match(html, /<title>A &amp; &quot;B&quot;<\/title>/);
  assert.match(html, /property="og:title" content="A &amp; &quot;B&quot;"/);
  assert.equal(html.split('C $&amp; D').length, 3);
  assert.match(html, /rel="canonical" href="https:\/\/missionwatch\.jaghan\.com\/x"/);
  assert.match(html, /name="robots" content="noindex"/);
});

test('fails when index.html lost a tag it needs', () => {
  assert.throws(() => renderPage('<head><title>x</title></head>', PAGES[0]), /exactly one/);
});

test('writes the pages, and a 404 page that claims no address', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'mw-pages-'));
  t.after(() => rm(dir, { recursive: true }));
  await writeFile(join(dir, 'index.html'), await read('../src/index.html'));
  await writePages(dir);
  assert.match(await readFile(join(dir, 'about/data-sources.html'), 'utf8'), /Data sources/);
  assert.doesNotMatch(await readFile(join(dir, '404.html'), 'utf8'), /canonical/);
  const map = await readFile(join(dir, 'sitemap.xml'), 'utf8');
  assert.match(map, /\/launches</);
  assert.doesNotMatch(map, /watchlist/);
});
