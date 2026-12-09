// Houdt per feedproduct de prijs per dag bij in data/prijshistorie.json.
// Draait elke nacht na fetch-feeds.mjs. Alleen wijzigingen worden opgeslagen: [datum, prijs, van-prijs].
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const FILE = path.join(ROOT, 'data/prijshistorie.json');
const KEEP_DAYS = 120;
const hist = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { sinds: null, prijzen: {} };
let changed = 0;
for (const f of ['bol-kat.json', 'zooplus-kat.json']) {
  const p = path.join(ROOT, 'data/feed', f);
  if (!fs.existsSync(p)) continue;
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  const day = String(d.fetched || new Date().toISOString()).slice(0, 10);
  for (const r of d.products || []) {
    if (!r.id || !r.price) continue;
    const s = (hist.prijzen[r.id] ??= []);
    const last = s[s.length - 1];
    const old = r.price_old || null;
    if (last && last[0] === day) { if (last[1] !== r.price || last[2] !== old) { last[1] = r.price; last[2] = old; changed++; } continue; }
    if (last && last[1] === r.price && last[2] === old) continue;
    s.push([day, r.price, old]); changed++;
  }
}
// oude punten opruimen, maar het laatste punt vóór de grens bewaren (dat is de prijs aan het begin van de periode)
const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
for (const [id, s] of Object.entries(hist.prijzen)) {
  let i = 0; while (i < s.length - 1 && s[i + 1][0] <= cutoff) i++;
  if (i) hist.prijzen[id] = s.slice(i);
}
hist.sinds = Object.values(hist.prijzen).reduce((m, s) => (s.length && (!m || s[0][0] < m) ? s[0][0] : m), null);
fs.writeFileSync(FILE, JSON.stringify(hist));
console.log(`prijshistorie: ${changed} wijzigingen, ${Object.keys(hist.prijzen).length} producten`);
