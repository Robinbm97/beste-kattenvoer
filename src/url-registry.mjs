// Vast URL-register voor productpagina's (data/product-urls.json).
//
// Waarom: de product-id komt uit merk + productnaam van de feed, met een hash erachter. Verandert bol.com of
// Zooplus de titel, of valt de groepering net anders uit, dan krijgt hetzelfde voer een nieuwe id en dus een
// nieuwe URL. De oude URL werd dan een 404 (33 tot 60 per dagelijkse feed-update, december 2026).
//
// Hoe: het register onthoudt per gepubliceerde product-URL de EAN-codes. Bij elke build:
//  1. krijgt een product de URL die het register al voor één van zijn EAN's kent (de URL blijft dus staan);
//  2. krijgt een URL uit het register die niet meer bestaat, maar waarvan een EAN nu bij een ander product
//     hoort, een 301 naar dat product;
//  3. blijft een URL waarvan het voer echt uit de feeds is verdwenen een 404. Dat is het eerlijke antwoord:
//     een doorverwijzing naar een merkpagina ziet Google toch als soft 404.
//
// Het register groeit alleen in de dagelijkse feed-workflow (URL_REGISTRY_WRITE=1), zodat een build op
// Cloudflare Pages nooit iets hoeft terug te schrijven.
import fs from 'node:fs';
import path from 'node:path';

const normEan = (e) => String(e || '').replace(/\D/g, '').replace(/^0+/, '');

export function loadRegistry(root) {
  const file = path.join(root, 'data/product-urls.json');
  try { return { file, reg: JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return { file, reg: { urls: {} } }; }
}

// products: alle producten uit de catalogus (id wordt hier zo nodig aangepast)
// hasPage: welke producten een eigen pagina krijgen
// today: datum van de feed (JJJJ-MM-DD)
export function applyRegistry(root, products, hasPage, today) {
  const { file, reg } = loadRegistry(root);
  reg.urls ??= {};
  const eansOf = (p) => [...new Set([p.ean, ...(p.variants || []).map((v) => v.ean)].map(normEan).filter((e) => e.length >= 8))];
  const eanToIds = new Map();
  for (const [id, r] of Object.entries(reg.urls)) for (const e of r.eans || []) { if (!eanToIds.has(e)) eanToIds.set(e, []); eanToIds.get(e).push(id); }

  // 1. bestaande URL hergebruiken. Eerst de producten met een pagina, en daarbinnen het product dat de meeste
  //    EAN's met een geregistreerde URL deelt, zodat bij twijfel het 'echte' product de URL houdt.
  const claimed = new Set();
  const page = products.filter(hasPage);
  const cands = page.map((p) => {
    const votes = new Map();
    for (const e of eansOf(p)) for (const id of eanToIds.get(e) || []) votes.set(id, (votes.get(id) || 0) + 1);
    // Is de id uit de feed al een bekende URL, dan blijft die staan: een live URL verplaatsen we nooit.
    if (reg.urls[p.id]) votes.set(p.id, (votes.get(p.id) || 0) + 1000);
    // bij gelijke stand wint de URL die het laatst live stond: dat is de URL die Google nu kent
    return { p, votes: [...votes].sort((a, b) => b[1] - a[1] || (reg.urls[b[0]].last || '').localeCompare(reg.urls[a[0]].last || '') || (reg.urls[a[0]].first || '').localeCompare(reg.urls[b[0]].first || '')) };
  }).sort((a, b) => (b.votes[0]?.[1] || 0) - (a.votes[0]?.[1] || 0));
  let kept = 0;
  for (const { p, votes } of cands) {
    const pick = votes.find(([id]) => !claimed.has(id));
    if (pick && pick[0] !== p.id) { p.idFeed = p.id; p.id = pick[0]; kept++; }
    if (claimed.has(p.id)) { let n = 2; while (claimed.has(`${p.id}-${n}`)) n++; p.id = `${p.id}-${n}`; }
    claimed.add(p.id);
  }
  // producten zonder pagina mogen geen id van een pagina 'lenen'
  for (const p of products) if (!hasPage(p) && claimed.has(p.id)) p.id = `${p.id}-x`;

  // 2. register bijwerken met wat er vandaag gepubliceerd is
  for (const p of page) {
    const r = (reg.urls[p.id] ??= { eans: [], brand: p.brandSlug || '', first: today });
    r.eans = [...new Set([...(r.eans || []), ...eansOf(p)])].sort();
    r.last = today;
  }

  // 3. doorverwijzingen voor URL's die niet meer bestaan
  const live = new Map();
  for (const p of page) for (const e of eansOf(p)) if (!live.has(e)) live.set(e, p.id);
  const redirects = [];
  let gone = 0;
  for (const [id, r] of Object.entries(reg.urls)) {
    if (claimed.has(id)) continue;
    const to = (r.eans || []).map((e) => live.get(e)).find(Boolean);
    if (to && to !== id) redirects.push({ from: id, to, last: r.last || '' }); else gone++;
  }
  redirects.sort((a, b) => b.last.localeCompare(a.last)); // nieuwste eerst: die vallen niet weg bij de limiet

  if (process.env.URL_REGISTRY_WRITE) {
    const sorted = Object.fromEntries(Object.entries(reg.urls).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(file, JSON.stringify({ about: 'Vaste product-URL\'s per EAN. Wordt bijgewerkt door de feed-workflow, zie src/url-registry.mjs.', urls: sorted }, null, 0).replace(/\},"/g, '},\n"') + '\n');
  }
  console.log(`url-register: ${Object.keys(reg.urls).length} bekende URL's, ${kept} producten hielden hun oude URL, ${redirects.length} doorverwijzingen, ${gone} echt verdwenen (404)`);
  return { redirects };
}
