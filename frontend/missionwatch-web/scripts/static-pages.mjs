#!/usr/bin/env node
/**
 * Prepares the built site for GitHub Pages, which has no rewrites: without a file for it, every
 * inner page is served by 404.html with status 404, so search engines and link previews skip it.
 *
 * Writes <page>.html for each fixed page (GitHub Pages serves it at /<page>) with its own title,
 * description and link preview, plus 404.html (the app shell, for mission pages), sitemap.xml
 * and robots.txt.
 *
 * Usage: node scripts/static-pages.mjs <dist folder>
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE = 'https://missionwatch.jaghan.com';

/** `listed: false` keeps a personal page, which is empty for everyone else, out of search. */
export const PAGES = [
  {
    path: '',
    title: 'MissionWatch: rocket launches, live coverage and analytics',
    description:
      'Follow upcoming rocket launches with live countdowns, watch broadcasts side by side, and explore every orbital launch since 1957.',
  },
  {
    path: 'live',
    title: 'Live Mission Control · MissionWatch',
    description: 'Launch broadcasts side by side, with a mission countdown and timeline.',
  },
  {
    path: 'launches',
    title: 'Launch Explorer · MissionWatch',
    description: 'Search and filter upcoming and recent rocket launches.',
  },
  {
    path: 'globe',
    title: 'Mission Globe · MissionWatch',
    description: 'Upcoming launches on a 3D globe, down to the launch pad.',
  },
  {
    path: 'analytics',
    title: 'Analytics · MissionWatch',
    description: 'Launch cadence, providers and outcomes for every orbital launch since 1957.',
  },
  {
    path: 'intelligence',
    title: 'Launch Intelligence · MissionWatch',
    description: 'How launch dates move, how certain they are and how reliable rockets have been.',
  },
  {
    path: 'about/data-sources',
    title: 'Data sources · MissionWatch',
    description: 'Where MissionWatch data comes from, how fresh it is and what it cannot tell you.',
  },
  {
    path: 'watchlist',
    title: 'Watchlist · MissionWatch',
    description: 'The launches you follow, saved in your browser.',
    listed: false,
  },
  {
    path: 'notifications',
    title: 'Notifications · MissionWatch',
    description: 'Date and status changes of the launches you follow.',
    listed: false,
  },
];

const escape = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Replaces exactly one match, so a changed index.html fails the build instead of the previews. */
function replaceOne(html, pattern, value) {
  if ((html.match(new RegExp(pattern, 'g')) ?? []).length !== 1) {
    throw new Error(`index.html: expected exactly one match for ${pattern}`);
  }
  return html.replace(pattern, () => value);
}

export function renderPage(index, page) {
  const url = `${SITE}/${page.path}`;
  const title = escape(page.title);
  const description = escape(page.description);
  let html = replaceOne(index, /<title>[^<]*<\/title>/, `<title>${title}</title>`);
  html = replaceOne(
    html,
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${description}">`,
  );
  html = replaceOne(
    html,
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:title" content="${title}">`,
  );
  html = replaceOne(
    html,
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:description" content="${description}">`,
  );
  const extra = [
    `<meta property="og:url" content="${url}">`,
    `<link rel="canonical" href="${url}">`,
    ...(page.listed === false ? ['<meta name="robots" content="noindex">'] : []),
  ];
  return replaceOne(html, /<\/head>/, `${extra.join('')}</head>`);
}

export function sitemap() {
  const urls = PAGES.filter((p) => p.listed !== false).map(
    (p) => `  <url><loc>${SITE}/${p.path}</loc></url>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

export async function writePages(dist) {
  const index = await readFile(join(dist, 'index.html'), 'utf8');
  const pages = PAGES.map((p) => [`${p.path || 'index'}.html`, renderPage(index, p)]);
  for (const [name, content] of [
    ['404.html', index],
    ['sitemap.xml', sitemap()],
    ['robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`],
    ...pages,
  ]) {
    const file = join(dist, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  return pages.length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dist = process.argv[2];
  if (!dist) {
    console.error('Usage: static-pages.mjs <dist folder>');
    process.exit(1);
  }
  console.log(`${await writePages(dist)} pages written.`);
}
