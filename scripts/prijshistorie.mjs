// Prijsgeschiedenis per EAN (bol.com, straks ook Zooplus): elke dag de prijs vastleggen,
// zodat we eerlijk kunnen zeggen of een prijs nu laag of hoog is. Alleen wijzigingen worden bewaard.
// Bestand: data/feed/prijshistorie.json  { start, bijgewerkt, ean: { "<ean>": [["2026-11-18", 12.99], ...] } }
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const FILE = new URL('../data/feed/prijshistorie.json', import.meta.url);

export function laad() {
  return existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { start: null, bijgewerkt: null, ean: {} };
}

// voeg één dag toe; products = [{ ean, price }]
export function voegToe(h, datum, products) {
  for (const p of products) {
    const ean = String(p.ean || '').replace(/^0+/, '');
    const prijs = Number(p.price);
    if (!ean || !(prijs > 0)) continue;
    const rij = (h.ean[ean] ||= []);
    const laatste = rij[rij.length - 1];
    if (laatste && laatste[0] >= datum) continue;
    if (!laatste || laatste[1] !== prijs) rij.push([datum, prijs]);
  }
  if (!h.start || datum < h.start) h.start = datum;
  if (!h.bijgewerkt || datum > h.bijgewerkt) h.bijgewerkt = datum;
  return h;
}

export function bewaar(h) { writeFileSync(FILE, JSON.stringify(h)); }
