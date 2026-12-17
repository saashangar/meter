// Puts the landing's HTML inside dist/index.html, so the page reads in full
// before (or without) any JavaScript. Runs after `vite build` and the SSR build.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEnv } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const env = loadEnv('production', root, '');
const site = env.SITE_URL;
if (!site) throw new Error('Missing required environment variable SITE_URL (see .env.example)');
if (!/^https?:\/\/[^/]+$/.test(site)) throw new Error(`SITE_URL must be an origin with no path or trailing slash, got ${site}`);

const { render } = await import(pathToFileURL(`${root}node_modules/.cache/landing-ssr/entry-server.js`).href);
const page = `${root}dist/index.html`;
const html = readFileSync(page, 'utf8');
if (!html.includes('<!--landing-->')) throw new Error('dist/index.html has no <!--landing--> slot: was it prerendered already?');
writeFileSync(page, html.replace('<!--landing-->', render()).replaceAll('%SITE_URL%', site));
console.log(`prerendered dist/index.html for ${site}`);
