// Opruimen na de spam-update (17 dec 2026): alleen de beste-lijstjes, de kennisbank over katten
// en de vertrouwenspagina's blijven bestaan. Alle andere pagina's (productpagina's, merkpagina's,
// de vergelijker en de losse -kattenbrokken-pagina's) worden uit dist/ gehaald en geven een 410.
// Links ernaartoe worden gewone tekst, en ze verdwijnen uit sitemaps, schema en llms.txt.
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'node-html-parser';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist');

// Wat blijft. Alles wat hier niet onder valt, gaat weg.
const KEEP_TOP = new Set(['', 'wat-is-goed-kattenvoer', 'kattenvoer-prijsonderzoek-2026', 'hoe-wij-scoren', 'over-mij', 'contact', 'privacy', 'kennisbank']);
const KEEP_KENNISBANK = new Set(['', 'hoeveel-kattenvoer-per-dag', 'kat-overzetten-op-ander-voer', 'kattenvoer-etiket-lezen', 'kosten-kattenvoer-per-maand', 'natvoer-of-droogvoer']);
const keep = (url) => {
  const parts = url.replace(/^\/|\/$/g, '').split('/');
  const top = parts[0] || '';
  if (top.startsWith('beste-')) return parts.length === 1;
  if (!KEEP_TOP.has(top)) return false;
  if (top === 'kennisbank') return parts.length <= 2 && KEEP_KENNISBANK.has(parts[1] || '');
  return parts.length === 1;
};

// Alle pagina's in dist/ opzoeken
const pagesDirs = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
  if (!e.isDirectory()) return;
  const full = path.join(d, e.name);
  if (fs.existsSync(path.join(full, 'index.html'))) pagesDirs.push(full);
  walk(full);
});
walk(DIST);
const urlOf = (dir) => '/' + path.relative(DIST, dir).split(path.sep).join('/') + '/';
const gone = pagesDirs.map(urlOf).filter((u) => !keep(u));
const goneSet = new Set(gone);
for (const u of gone) fs.rmSync(path.join(DIST, u, 'index.html'));
// Lege mappen opruimen
const rmEmpty = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) rmEmpty(path.join(d, e.name)); if (d !== DIST && !fs.readdirSync(d).length) fs.rmdirSync(d); };
rmEmpty(DIST);

const isGone = (href) => {
  if (!href || !href.startsWith('/') || href.startsWith('//')) return false;
  const p = href.split(/[?#]/)[0];
  if (/\.[a-z0-9]+$/i.test(p)) return false; // bestanden (afbeeldingen, json, css)
  const u = p.endsWith('/') ? p : p + '/';
  return goneSet.has(u) || u.startsWith('/kattenvoer/') || u.startsWith('/merken/');
};
const ABS = /^https:\/\/beste-kattenvoer\.nl/;

// Links in de pagina's die blijven: tekst laten staan, link weghalen
let unlinked = 0;
const scrubLd = (v) => {
  if (Array.isArray(v)) return v.map(scrubLd).filter((x) => x !== undefined);
  if (v && typeof v === 'object') {
    for (const k of ['url', 'item', '@id']) if (typeof v[k] === 'string' && isGone(v[k].replace(ABS, ''))) {
      if (v['@type'] === 'ListItem' || k === '@id') return undefined; delete v[k];
    }
    for (const k of Object.keys(v)) { const r = scrubLd(v[k]); if (r === undefined) delete v[k]; else v[k] = r; }
    if (Array.isArray(v.itemListElement)) v.itemListElement.forEach((it, i) => { it.position = i + 1; });
  }
  return v;
};
const keptFiles = pagesDirs.map(urlOf).filter(keep).map((u) => path.join(DIST, u, 'index.html')).concat([path.join(DIST, 'index.html'), path.join(DIST, '404.html')]).filter((f) => fs.existsSync(f));
for (const f of keptFiles) {
  const root = parse(fs.readFileSync(f, 'utf8'), { comment: true, blockTextElements: { script: true, style: true, pre: true } });
  for (const a of root.querySelectorAll('a')) {
    if (!isGone((a.getAttribute('href') || '').replace(ABS, ''))) continue;
    unlinked++;
    const li = a.parentNode;
    if (li && li.tagName === 'LI' && li.text.trim() === a.text.trim()) { li.remove(); continue; }
    a.replaceWith(a.innerHTML);
  }
  for (const l of root.querySelectorAll('link')) if (isGone((l.getAttribute('href') || '').replace(ABS, ''))) l.remove();
  for (const s of root.querySelectorAll('script[type="application/ld+json"]')) {
    try { s.set_content(JSON.stringify(scrubLd(JSON.parse(s.textContent)))); } catch { /* laten staan */ }
  }
  // Lege lijsten (bijv. "Lees ook" waar alles weg is) weghalen
  for (const ul of root.querySelectorAll('ul')) if (!ul.querySelector('li')) ul.remove();
  fs.writeFileSync(f, root.toString());
}

// Sitemaps
for (const sm of ['sitemap.xml', 'sitemap-beste.xml']) {
  const p = path.join(DIST, sm);
  if (!fs.existsSync(p)) continue;
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/<url><loc>([^<]+)<\/loc>.*?<\/url>\n?/g, (m, loc) => isGone(loc.replace(ABS, '')) ? '' : m));
}
// llms.txt: regels naar verdwenen pagina's weg; llms-full.txt: hele secties weg
const llms = path.join(DIST, 'llms.txt');
if (fs.existsSync(llms)) fs.writeFileSync(llms, fs.readFileSync(llms, 'utf8').split('\n').filter((l) => !/\]\(https:\/\/beste-kattenvoer\.nl\/(kattenvoer|merken)\//.test(l) && !gone.some((u) => l.includes(`](https://beste-kattenvoer.nl${u})`))).join('\n').replace(/\n## Productanalyses[\s\S]*$/, '\n'));
const full = path.join(DIST, 'llms-full.txt');
if (fs.existsSync(full)) {
  const [head, ...secs] = fs.readFileSync(full, 'utf8').split(/\n(?=# )/);
  fs.writeFileSync(full, [head, ...secs.filter((s) => { const m = s.match(/^URL: (\S+)/m); return !m || !isGone(m[1].replace(ABS, '')); })].join('\n')
    .replace(/\[([^\]]+)\]\((https:\/\/beste-kattenvoer\.nl)?(\/(?:kattenvoer|merken)\/[^)]*)\)/g, '$1'));
}

// _redirects: regels vanaf verdwenen URL's zijn overbodig (de 410 gaat voor); regels naar verdwenen
// pagina's worden een 410 voor de oude URL.
const red = path.join(DIST, '_redirects');
const extraGone = [];
if (fs.existsSync(red)) {
  const out = fs.readFileSync(red, 'utf8').split('\n').filter((l) => {
    const [from, to] = l.trim().split(/\s+/);
    if (!from || l.startsWith('#')) return true;
    if (isGone(from)) return false;
    if (to && isGone(to)) { extraGone.push(from.endsWith('/') ? from : from + '/'); return false; }
    return true;
  });
  fs.writeFileSync(red, out.join('\n').replace(/(#[^\n]*\n)(?=#|\s*$)/g, '') + '\n');
}

// _routes.json: de Pages Function (functions/_middleware.js) draait alleen op verdwenen URL's
const singles = [...new Set([...gone, ...extraGone])].filter((u) => !u.startsWith('/kattenvoer/') && !u.startsWith('/merken/'));
const include = ['/kattenvoer/*', '/merken/*', ...singles.flatMap((u) => [u.replace(/\/$/, ''), u + '*'])];
fs.writeFileSync(path.join(DIST, '_routes.json'), JSON.stringify({ version: 1, include, exclude: [] }, null, 1));
fs.writeFileSync(path.join(ROOT, 'functions/gone.js'), '// Gemaakt door src/prune.mjs\nexport default ' + JSON.stringify(singles, null, 1) + ';\n');

// Build-manifest: alleen pagina's die nog bestaan
const man = path.join(DIST, 'build-manifest.json');
if (fs.existsSync(man)) { const m = JSON.parse(fs.readFileSync(man, 'utf8')); m.pages = m.pages.filter((x) => fs.existsSync(path.join(DIST, x.file))); fs.writeFileSync(man, JSON.stringify(m)); }

const left = pagesDirs.length - gone.length;
console.log(`✓ opgeruimd: ${gone.length} pagina's weg (410), ${left} blijven, ${unlinked} interne links ontkoppeld`);
if (include.length > 100) { console.error(`_routes.json heeft ${include.length} regels, maximaal 100`); process.exitCode = 1; }
