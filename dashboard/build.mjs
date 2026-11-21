#!/usr/bin/env node
/**
 * Bundles dashboard/src into one offline file: dashboard/index.html
 * Usage: node dashboard/build.mjs [--check]
 *   --check  fails when the bundle contains network APIs or remote URLs in executable positions.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, 'src');

export const JS_ORDER = [
  'util', 'motion', 'csv', 'zip', 'xlsx', 'importer', 'calendar', 'planner', 'analytics', 'feedback', 'pdf', 'charts', 'report',
  'ui-planner', 'ui-import', 'ui-settings', 'ui-analysis', 'ui-report', 'ui-method', 'app'
];

async function readOptional(file) {
  try { return await fs.readFile(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

async function main() {
  const check = process.argv.includes('--check');
  const template = await fs.readFile(path.join(src, 'index.template.html'), 'utf8');

  const cssParts = [await fs.readFile(path.join(src, 'styles.css'), 'utf8')];
  const cssDir = path.join(src, 'css');
  const cssFiles = (await fs.readdir(cssDir).catch(() => [])).filter((f) => f.endsWith('.css')).sort();
  for (const f of cssFiles) cssParts.push(`/* ---- css/${f} ---- */\n` + await fs.readFile(path.join(cssDir, f), 'utf8'));

  const jsParts = [];
  const missing = [];
  for (const name of JS_ORDER) {
    const code = await readOptional(path.join(src, `${name}.js`));
    if (code == null) { missing.push(name); continue; }
    jsParts.push(`/* ---- ${name}.js ---- */\n${code}`);
  }
  if (missing.length) console.warn(`[build] ontbrekende modules (overgeslagen): ${missing.join(', ')}`);

  const css = cssParts.join('\n').replace(/<\/style/gi, '<\\/style');
  const js = jsParts.join('\n').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  const html = template.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);

  if (check) {
    const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /\bWebSocket\b/, /sendBeacon/, /\beval\s*\(/, /new\s+Function\s*\(/,
      /<script[^>]+src=/i, /<link[^>]+href=/i, /@import\s/, /url\(\s*['"]?https?:/i];
    const hits = banned.filter((re) => re.test(html)).map(String);
    if (hits.length) { console.error('[build --check] verboden patronen gevonden:', hits.join(' ')); process.exit(1); }
  }

  await fs.writeFile(path.join(here, 'index.html'), html, 'utf8');
  console.log(`[build] index.html geschreven (${(html.length / 1024).toFixed(0)} KiB, ${jsParts.length} modules, ${cssFiles.length + 1} css-bestanden)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
