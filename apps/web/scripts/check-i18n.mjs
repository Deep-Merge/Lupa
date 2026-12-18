/**
 * i18n check: every literal key passed to a translator exists in both catalogues.
 * The en catalogue is typed against es, so the two always hold the same keys; this catches
 * keys used in code that neither has. Run: npm run check:i18n (Node 22+, strips TS types).
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = path.join(import.meta.dirname, '..', 'src');
const load = async (f) => (await import(pathToFileURL(path.join(src, 'i18n', f)).href)).default;
const cats = { es: await load('es.ts'), en: await load('en.ts') };
const get = (o, k) => k.split('.').reduce((a, x) => (a == null ? a : a[x]), o);

const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name) && !p.includes(`${path.sep}i18n${path.sep}`)) files.push(p); } };
walk(src);

let missing = 0, checked = 0;
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  const vars = {};
  for (const m of text.matchAll(/const (\w+) = (?:useTranslations|await getTranslations)\('([\w.]+)'\)/g)) (vars[m[1]] ??= new Set()).add(m[2]);
  for (const m of text.matchAll(/\b(\w+)(?:\.(?:rich|has))?\('([\w.]+)'/g)) {
    const [, v, key] = m;
    if (!vars[v] || /^\w+\.has\(/.test(m[0])) continue;
    checked++;
    for (const [lang, cat] of Object.entries(cats)) {
      if ([...vars[v]].every((ns) => get(cat, `${ns}.${key}`) === undefined)) {
        console.log(`${lang}  ${path.relative(src, f)}  ${[...vars[v]].join('|')}.${key}`);
        missing++;
      }
    }
  }
}
console.log(`i18n: ${checked} keys checked in ${files.length} files, ${missing} missing.`);
process.exit(missing ? 1 : 0);
