// Haalt kattenvoer en kattensnacks op uit de bol Marketing Catalog API (Zooplus staat als
// momentopname in data/feed/zooplus-kat.json). Schrijft compacte JSON
// naar data/feed/. Draait dagelijks in GitHub Actions (zie .github/workflows/feeds.yml).
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';

const OUT = new URL('../data/feed/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const clean = (s = '', n = 600) => String(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

async function bol() {
  const id = process.env.BOL_CLIENT_ID, secret = process.env.BOL_CLIENT_SECRET;
  if (!id || !secret) { console.log('bol: geen BOL_CLIENT_ID/BOL_CLIENT_SECRET, overslaan'); return null; }
  const tr = await fetch('https://login.bol.com/token?grant_type=client_credentials', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), Accept: 'application/json' },
  });
  if (!tr.ok) throw new Error('bol token HTTP ' + tr.status);
  const { access_token } = await tr.json();
  const api = async (path, params) => {
    const u = new URL('https://api.bol.com/marketing/catalog/v1' + path);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    for (let t = 0; t < 4; t++) {
      const r = await fetch(u, { headers: { Authorization: 'Bearer ' + access_token, 'Accept-Language': 'nl', Accept: 'application/json' } });
      if (r.status === 429) { await new Promise((s) => setTimeout(s, 2000 * (t + 1))); continue; }
      if (!r.ok) throw new Error(`bol ${path} HTTP ${r.status}`);
      return r.json();
    }
    throw new Error('bol rate limit');
  };
  // Categorie-ID's opzoeken via een zoekopdracht
  const s = await api('/products/search', { 'search-term': 'kattenvoer', 'country-code': 'NL', 'include-relevant-categories': 'true', 'page-size': '1' });
  const cats = (s.allRelevantCategories || s.relevantCategories || []);
  const flat = [];
  const walk = (c) => { for (const x of c || []) { flat.push(x); walk(x.subcategories); } };
  walk(cats);
  const pick = (re) => (flat.find((c) => re.test(c.categoryName || c.name || '')) || {}).categoryId || (flat.find((c) => re.test(c.categoryName || c.name || '')) || {}).id;
  const targets = [
    ['droog', pick(/^Brokken$/i)],
    ['nat', pick(/^Natvoer$/i)],
    ['snack', pick(/^Kattensnacks$/i)],
  ].filter((t) => t[1]);
  if (!targets.length) targets.push(['voer', pick(/kattenvoer/i)]);
  console.log('bol categorieën:', JSON.stringify(targets), 'gevonden:', flat.slice(0, 15).map((c) => `${c.categoryName || c.name}=${c.categoryId || c.id}`).join(', '));
  const out = []; const seen = new Set();
  for (const [type, catId] of targets) {
    const pages = type === 'snack' ? 8 : 20;
    for (let page = 1; page <= pages; page++) {
      const r = await api('/products/lists/popular', { 'country-code': 'NL', 'category-id': String(catId), page: String(page), 'page-size': '50', 'include-image': 'true', 'include-offer': 'true', 'include-rating': 'true' });
      for (const [n, p] of (r.results || []).entries()) {
        if (seen.has(p.ean)) continue; seen.add(p.ean);
        out.push({
          id: 'bol-' + p.ean, shop: 'bol.com', type, rank: (page - 1) * 50 + n + 1,
          title: p.title, ean: String(p.ean), url: p.url,
          image: (p.image && p.image.url) || '',
          price: p.offer ? Number(p.offer.price) : null,
          price_old: p.offer && p.offer.strikethroughPrice ? Number(p.offer.strikethroughPrice) : null,
          delivery: p.offer ? p.offer.deliveryDescription || '' : '',
          rating: p.rating != null ? Number(p.rating) : null,
          desc: clean(p.description),
          gpc: (p.gpc || []).map((g) => g.name).join(' > '),
        });
      }
      if (!r.results || r.results.length < 50) break;
    }
  }
  await specs(api, out.map((p) => p.ean));
  return out;
}

// Etiketgegevens (analytische bestanddelen, vocht, samenstelling) per EAN, met cache van 30 dagen
async function specs(api, eans) {
  const file = new URL('bol-specs.json', OUT);
  const cache = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const now = Date.now();
  const hasNut = (c) => /(eiwit|prote)[^0-9]{0,25}\d/i.test(c.ana || '');
  const todo = [...new Set(eans)].filter((e) => !cache[e] || now - (cache[e].t || 0) > 30 * 864e5 || (!hasNut(cache[e]) && !cache[e].v2));
  console.log('bol specs: in cache', Object.keys(cache).length, 'op te halen', todo.length);
  let done = 0;
  const worker = async () => {
    while (todo.length) {
      const ean = todo.shift();
      try {
        const j = await api('/products/' + ean, { 'country-code': 'NL', 'include-specifications': 'true' });
        const all = {};
        for (const g of j.specificationGroups || []) for (const sp of g.specifications || []) all[sp.name] = (sp.values || []).join(' / ');
        const pick = (re) => { const k = Object.keys(all).find((n) => re.test(n)); return k ? all[k] : ''; };
        const desc = String(j.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        const sam = (desc.match(/(?:samenstelling|ingredi[eë]nten)\s*:\s*(.{20,700}?)(?=analytische|toevoegingsmiddelen|voedingsadvies|$)/i) || [])[1] || pick(/samenstelling|ingredi/i);
        cache[ean] = {
          t: now,
          ana: (() => { const a = pick(/analytische/i); const fromDesc = (desc.match(/analytische bestanddelen\s*:?\s*(.{10,400}?)(?=toevoegingsmiddelen|voedingsadvies|samenstelling|$)/i) || [])[1] || (desc.match(/((?:ruw\s*)?eiwit\w*\s*:?\s*\d.{10,300}?)(?=toevoegingsmiddelen|voedingsadvies|samenstelling|$)/i) || [])[1] || ''; return (/(eiwit|prote)[^0-9]{0,25}\d/i.test(a) ? a : fromDesc || a).slice(0, 500); })(),
          v2: 1,
          vocht: pick(/vochtgehalte/i),
          sam: String(sam || '').slice(0, 600),
          doel: pick(/speciaal voedingsdoel/i),
          leeftijd: pick(/leeftijd dier/i),
          fabrikant: pick(/fabrikant naam/i),
          vlees: pick(/type vlees/i),
        };
      } catch (e) { cache[ean] = { t: now, err: String(e.message).slice(0, 80) }; }
      if (++done % 200 === 0) { console.log('specs', done); writeFileSync(file, JSON.stringify(cache)); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  writeFileSync(file, JSON.stringify(cache));
  const ok = Object.values(cache).filter((c) => c.ana).length;
  console.log('bol specs klaar: met analytische bestanddelen', ok, 'van', Object.keys(cache).length);
}

const now = new Date().toISOString();
try {
  const b = await bol();
  if (b) { writeFileSync(new URL('bol-kat.json', OUT), JSON.stringify({ fetched: now, count: b.length, products: b })); console.log('bol:', b.length, 'kattenproducten'); }
} catch (e) { console.error('bol mislukt:', e.message); }
