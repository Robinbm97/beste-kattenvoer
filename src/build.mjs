// Statische generator voor beste-kattenvoer.nl
// content/pages/**/*.md + content/brands.yaml + data/feed/*.json → dist/
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import yaml from 'js-yaml';
import { marked } from 'marked';
import { loadCatalog, tiers, budgetClass, gramsFor, GRAMS_PER_DAY, slug } from './catalog.mjs';
import { buildRankings, animalSources } from './rankings.mjs';
import { applyRegistry } from './url-registry.mjs';
import { firstIngredient, meatFirst, vagueMeat, KCAL_DAY, OPEN_LABEL, labelCheck, nameClaim, energySplit, perMcal, mgPer100kcal } from './nutrition.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist');
const readYaml = (f) => yaml.load(fs.readFileSync(path.join(ROOT, 'content', f), 'utf8'));
const site = readYaml('site.yaml');
const brands = readYaml('brands.yaml');
const images = readYaml('images.yaml');
const extSources = readYaml('sources.yaml');
// Eigen notities per product (sleutel: EAN of product-id). Zonder eigen notitie blijft een productpagina uit de index.
const productNotes = fs.existsSync(path.join(ROOT, 'content/product-notes.yaml')) ? (readYaml('product-notes.yaml') || {}) : {};
const words = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;
const MIN_NOTE_WORDS = 60;
const cat = loadCatalog(ROOT);
const ALL = cat.products;
// Vaste product-URL's: zie src/url-registry.mjs. Moet vóór alles wat p.id gebruikt.
const REG = applyRegistry(ROOT, ALL, (p) => p.score && p.ppd && (p.form === 'droog' || p.form === 'nat'), String(cat.fetched || new Date().toISOString()).slice(0, 10));
const T = tiers(ALL);
const FOOD = ALL.filter((p) => ['droog', 'nat', 'vers'].includes(p.form) && p.ppk && p.inStock);
// Normale prijs: de mediaan per dag over de afgelopen 30 dagen (uit data/prijshistorie.json), vanaf 14 dagen geschiedenis.
const HIST0 = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/prijshistorie.json'), 'utf8')).prijzen || {}; } catch { return {}; } })();
const TODAY0 = String(cat.fetched || new Date().toISOString()).slice(0, 10);
const normalPrice = (v) => {
  const h = (HIST0[v.id] || []).filter((x) => x[0] < TODAY0); if (!h.length) return null;
  const t1 = Date.parse(TODAY0), t0 = t1 - 30 * 864e5; const daily = [];
  for (let t = Math.max(t0, Date.parse(h[0][0])); t < t1; t += 864e5) { let pr = null; for (const x of h) { if (Date.parse(x[0]) <= t) pr = x[1]; else break; } if (pr != null) daily.push(pr); }
  if (daily.length < 14) return null;
  daily.sort((a, b) => a - b); return daily[Math.floor(daily.length / 2)];
};
// Eerlijke korting: geen opgeblazen van-prijs (max. 50% korting), niet duurder per kilo dan een andere verpakking of winkel van hetzelfde voer,
// en (als er genoeg geschiedenis is) minstens 5% onder de normale prijs van de afgelopen 30 dagen.
const fairDeal = (p, v) => { if (v.price_old > v.price * 2) return false; const np = normalPrice(v); if (np != null && v.price > np * 0.95) return false; const o = p.variants.filter((x) => x !== v && x.ppk && x.in_stock !== false).map((x) => x.ppk); return !v.ppk || !o.length || v.ppk <= Math.min(...o) * 1.15; };
for (const p of ALL) { const ds = p.variants.filter((v) => v.price_old && v.price_old > v.price * 1.04 && v.in_stock !== false && fairDeal(p, v)).map((v) => ({ v, d: 1 - v.price / v.price_old })); const b = ds.sort((a, c) => c.d - a.d)[0]; p.korting = b ? b.d : 0; p.kortingV = b ? b.v : null; }
// automatische merkpagina's voor merken met genoeg etiketdata die nog geen eigen review hebben
{
  const has = (b, name) => new RegExp(b.match || b.name, 'i').test(name);
  const byBrand = {};
  for (const p of ALL) (byBrand[p.brand] ??= []).push(p);
  for (const [name, xs] of Object.entries(byBrand)) {
    const sc = xs.filter((p) => p.score && (p.form === 'droog' || p.form === 'nat'));
    if (sc.length < 3 || brands.some((b) => has(b, name)) || /^(kattenvoer|natural|veterinary|pets|2x|bf)$/i.test(name)) continue;
    const avg = sc.reduce((a, p) => a + p.score.total, 0) / sc.length;
    brands.push({ slug: slug(name), name, match: '^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', auto: true, score: +avg.toFixed(1) });
  }
}
const CHECKED = cat.fetched ? cat.fetched.slice(0, 10) : site.data_checked;
const ZOO_DATE = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/feed/zooplus-kat.json'), 'utf8')).fetched.slice(0, 10); } catch { return CHECKED; } })();
const BOL_SITE_ID = String(site.bol?.site_id || '');

// ---------- helpers ----------
const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nlDate = (d) => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
const isoDate = (d) => new Date(d).toISOString().slice(0, 10);
const eur = (n) => '€' + Number(n).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur0 = (n) => '€' + Math.round(n).toLocaleString('nl-NL');
const abs = (u) => site.url + u;
const score = (n) => Number(n).toFixed(1).replace('.', ',');
const nf = (n) => Number(n).toLocaleString('nl-NL');
// Eigen foto's staan in static/foto/ (src begint met '/'): die gaan zonder Unsplash-parameters de pagina in.
const imgUrl = (k, w = 1200, h = 0) => images[k].src.startsWith('/') ? images[k].src : images[k].src + `?auto=format&fit=crop&w=${w}${h ? '&h=' + h : ''}&q=70`;
const formLabel = { droog: 'Droogvoer', nat: 'Natvoer', vers: 'Vers vlees', snack: 'Snack', melk: 'Kattenmelk', overig: 'Overig' };
const stageLabel = { kitten: 'Kitten', adult: 'Volwassen', senior: 'Senior' };
const flagLabel = { graanvrij: 'Graanvrij', gesteriliseerd: 'Gesteriliseerd', gewicht: 'Light', gevoelig: 'Gevoelige maag', urinewegen: 'Urinewegen', haarballen: 'Haarballen', bio: 'Biologisch', binnenkat: 'Binnenkat', aanvullend: 'Aanvullend voer', dieet: 'Dieetvoer' };
// ---------- indexeringspoort ----------
// Een automatisch opgebouwde productpagina mag pas de index in als:
//  1. de data volledig is (echte samenstelling, alle analytische bestanddelen, vocht niet geschat), en
//  2. er een eigen notitie van Robin bij staat van minstens MIN_NOTE_WORDS woorden (ervaring, foto, verpakking bekeken).
// Anders blijft de pagina bestaan voor bezoekers en de vergelijker, maar met noindex en buiten de sitemap.
const noteFor = (p) => productNotes[p.ean] || productNotes[String(p.ean || '').replace(/^0+/, '')] || productNotes[p.id] || null;
const INDEX_PRODUCT = (p) => { const n = noteFor(p); return !!(p.complete && n && words(n.tekst) >= MIN_NOTE_WORDS); };
const brandBySlug = Object.fromEntries(brands.map((b) => [b.slug, b]));
const AUTO_INDEX = new Set(site.merken_auto_index || []);
const brandFor = (p) => brands.find((b) => b.match ? new RegExp(b.match, 'i').test(p.brand) : slug(p.brand) === b.slug);

const affUrl = (v, p) => {
  if (v.shop === 'Zooplus') return `https://www.awin1.com/cread.php?awinmid=${site.awin?.zooplus || ''}&awinaffid=${site.awin?.publisher_id || ''}&clickref=bkv&clickref2=${encodeURIComponent(p.id.slice(0, 40))}&ued=${encodeURIComponent(v.url)}`;
  if (v.shop === 'bol.com') return `https://partner.bol.com/click/click?p=2&t=url&s=${BOL_SITE_ID}&f=TXL&url=${encodeURIComponent(v.url)}&name=${encodeURIComponent(p.name)}&subid=bkv-${p.id.slice(0, 40)}`;
  return String(v.link || v.url || '');
};
const cta = (p, v = p.best, label, cls = 'btn') => `<a class="${cls}" href="${esc(affUrl(v, p))}" rel="sponsored nofollow noopener" target="_blank" data-out="${esc(p.id)}">${esc(label || `Bekijk bij ${v.shop}`)}</a>`;

// Zooplus via Awin: links naar merk- en categoriepagina's op zooplus.nl (paden staan in brands.yaml en in de frontmatter)
const AWIN_ID = String(site.awin?.publisher_id || '');
const ZOOPLUS_MID = String(site.awin?.zooplus || '');
const zooUrl = (pad, ref) => `https://www.awin1.com/cread.php?awinmid=${ZOOPLUS_MID}&awinaffid=${AWIN_ID}&clickref=bkv&clickref2=${encodeURIComponent(ref)}&ued=${encodeURIComponent('https://www.zooplus.nl/shop/katten/' + pad)}`;
const zooBox = (links, titel, ref, brandName) => {
  const xs = Object.entries(links || {}).filter(([, pad]) => pad);
  // laagste kiloprijs bij Zooplus per soort, zodat er een prijs bij de knop staat
  const zmin = (form) => { if (!brandName) return null; const ks = ALL.filter((p) => p.brand === brandName && (form === 'alle' ? ['droog', 'nat'].includes(p.form) : p.form === form) && !p.flags.includes('aanvullend')).flatMap((p) => p.variants.filter((v) => v.shop === 'Zooplus' && v.ppk && v.in_stock !== false).map((v) => v.ppk)); return ks.length ? Math.min(...ks) : null; };
  if (!AWIN_ID || !ZOOPLUS_MID || !xs.length) return '';
  const label = (k) => ({ droog: 'droogvoer', nat: 'natvoer' }[k] ? `${{ droog: 'Droogvoer', nat: 'Natvoer' }[k]} bij Zooplus` : 'Bekijk bij Zooplus');
  return `<aside class="zoo"><p class="zoo-t">${esc(titel)}</p><p class="zoo-a">${xs.map(([k, pad]) => { const m = zmin(k); return `<a class="btn btn-sm" href="${esc(zooUrl(pad, ref))}" rel="sponsored nofollow noopener" target="_blank" data-out="zooplus-${esc(ref)}">${esc(label(k))}${m ? ` · vanaf ${eur(m)}/kg` : ''}</a>`; }).join('')}</p><p class="fine">Partnerlink: koop je via Zooplus, dan krijg ik een kleine vergoeding. Jij betaalt niets extra.</p></aside>`;
};

// ---------- productkaart ----------
// Een segment telt als ruis als er na het weghalen van woorden als 'kattenvoer', 'multipack' en gewichten
// minder dan twee echte woorden overblijven. Zo blijft 'Whiskas - 1+ Adult Vis Selectie in Gelei' staan.
const segNoise = (seg) => { const c = seg.replace(/\b(kattenvoer|kattenbrokken|kattenbrokjes|brokjes|brokken|natvoer|droogvoer|natte voeding|multipack|voordeelverpakking|voordeelpak|voordeel|kat|katten)\b/gi, ' ').replace(/\b\d+\s*x\s*\d+([.,]\d+)?\s*(g|gr|gram|kg|ml)\b/gi, ' ').replace(/\b\d+([.,]\d+)?\s*(kg|gr|gram|g|ml|stuks)\b/gi, ' ').replace(/\b\d+x\b/gi, ' '); return (c.match(/[a-zà-ÿ]{3,}/gi) || []).length < 2; };
const shortOf = (name) => name.replace(/^\d+x\s+/i, '').replace(/^\d+([.,]\d+)?\s*(g|gr|kg)\s+/i, '').replace(/\s*\([^)]*$/, '').split(/\s+[-–|]\s+/).filter((seg, i) => i === 0 || !segNoise(seg)).join(' - ').replace(/\s*-\s*\d+([.,]\d+)?\s*(x\b|kg\b|g\b|gr\b|gram\b|stuks\b|x\d).*$/i, '').replace(/\s+\d+\s*x\s*\d.*$/i, '').replace(/\s+\d+([.,]\d+)?\s*(kg|gr|gram|g)\b.*$/i, '').replace(/[\s,]*\([^)]*$/, '').replace(/[\s,'-]+$/, '').trim();
for (const p of ALL) p.short = shortOf(p.name) || p.name;
const HASPAGE = (p) => p.score && p.ppd && (p.form === 'droog' || p.form === 'nat');
// merkpagina die in Google mag (eigen oordeel, of in merken_auto_index): daar linken kaarten en lijsten naartoe
const brandPageOf = (p) => { const b = brandFor(p); return b && (!b.auto || AUTO_INDEX.has(b.slug)) ? `/merken/${b.slug}/` : null; };
// Veterinair dieetvoer (nier, urinary, maag-darm) heeft bewust weinig eiwit of fosfor. Mijn score beloont eiwit,
// dus die zou dit voer onterecht onderaan zetten. Daarom tonen we bij dieetvoer geen score, maar een label.
const DIEET = (p) => p.flags.includes('dieet');
const DIEET_LABEL = 'Dieetvoer: alleen op advies van je dierenarts';
const brandLink = (p) => { const u = brandPageOf(p); return u ? `<a href="${u}">${esc(p.brand)}</a>` : esc(p.brand); };
const purl = (p) => `/kattenvoer/${p.id}/`;
const pct = (n) => String(Math.round(n)).replace('.', ',') + '%';
const pct1 = (n) => Number(n).toFixed(1).replace('.', ',') + '%';
const perDay = (p) => p.ppd != null ? eur(p.ppd) : '–';
const packLabel = (v) => v.grams ? (v.grams >= 1000 ? `${nf(+(v.grams / 1000).toFixed(2))} kg` : `${nf(Math.round(v.grams))} gram`) : '';
// goedkoopste aanbod per winkel (op prijs per kilo), zodat bol.com en Zooplus naast elkaar staan
function shopOffers(p) {
  // Eerlijk vergelijken: bij elke winkel de verpakking die qua gewicht het dichtst bij de referentie ligt
  // (de voordeligste verpakking bij bol.com, of anders de voordeligste overall). Een dubbelpak van 24 kg naast
  // een zak van 7 kg zetten, maakt de totaalprijs onvergelijkbaar.
  const vs = p.variants.filter((v) => v.in_stock !== false && v.price);
  if (!vs.length) return [];
  const byPpk = (a, b) => (a.ppk ?? 1e9) - (b.ppk ?? 1e9);
  const ref = vs.filter((v) => v.shop === 'bol.com').sort(byPpk)[0] || [...vs].sort(byPpk)[0];
  const dist = (v) => (v.grams && ref.grams ? Math.abs(Math.log(v.grams / ref.grams)) : 9);
  const by = { [ref.shop]: ref };
  for (const v of vs) { if (v.shop === ref.shop) continue; const cur = by[v.shop]; if (!cur || dist(v) < dist(cur) - 1e-9 || (Math.abs(dist(v) - dist(cur)) < 1e-9 && byPpk(v, cur) < 0)) by[v.shop] = v; }
  return Object.values(by).sort(byPpk);
}
const ppdOf = (p, v) => (v.ppk && p.gpd ? (v.ppk * p.gpd) / 1000 : v.ppk && GRAMS_PER_DAY[p.form] ? (v.ppk * GRAMS_PER_DAY[p.form]) / 1000 : null);
function offerRows(p, cls = '') {
  const os = shopOffers(p);
  if (os.length < 2) return '';
  return `<div class="shops ${cls}">${os.map((v, i) => `<a class="shop${i === 0 ? ' is-cheap' : ''}" href="${esc(affUrl(v, p))}" rel="sponsored nofollow noopener" target="_blank" data-out="${esc(p.id)}"><span class="shop-n">${esc(v.shop)}${i === 0 ? ' <i>voordeligst</i>' : ''}</span><span class="shop-p"><b>${eur(v.price)}</b> voor ${esc(packLabel(v) || 'de verpakking')}</span><span class="shop-k">${v.ppk ? `${eur(v.ppk)} per kilo` : ''}${ppdOf(p, v) ? ` · ${eur(ppdOf(p, v))} per dag` : ''}</span><span class="shop-go">Bekijk</span></a>`).join('')}</div>`;
}
function card(p, opts = {}) {
  const v = p.best;
  const bc = budgetClass(p, T);
  const tags = [p.stage !== 'adult' ? stageLabel[p.stage] : '', p.flags.includes('graanvrij') ? 'Graanvrij' : '', bc === 'budget' ? 'Voordelig' : ''].filter(Boolean).slice(0, 2);
  if (p.korting >= 0.1) tags.unshift(`${Math.round(p.korting * 100)}% korting`);
  const warn = p.flags.includes('aanvullend') ? `<p class="card-warn">Aanvullend voer, geen complete maaltijd</p>` : DIEET(p) ? `<p class="card-warn">${DIEET_LABEL}</p>` : '';
  const T2 = opts.tag || 'h3';
  const name = HASPAGE(p) ? `<a href="${purl(p)}">${esc(p.short)}</a>` : esc(p.short);
  const stats = p.form === 'snack'
    ? `<div class="pstats"><div><b>${eur(v.price)}</b><span>${esc(packLabel(v) || 'per stuk')}</span></div></div>`
    : `<div class="pstats">${p.score && DIEET(p) ? `<div class="st-score"><b>–</b><span>dieetvoer</span></div><div><b>${pct(p.nut.pDM)}</b><span>eiwit*</span></div>` : p.score ? `<div class="st-score"><b>${score(p.score.total)}</b><span>score</span></div><div><b>${pct(p.nut.pDM)}</b><span>eiwit*</span></div>` : ''}<div><b>${perDay(p)}</b><span>per dag</span></div>${!p.score && p.ppk ? `<div><b>${eur(p.ppk)}</b><span>per kilo</span></div>` : ''}</div>`;
  return `<article class="pcard${opts.pick ? ' is-pick' : ''}">
<div class="pcard-img"><img src="${esc(p.image)}" alt="${esc(p.short)}" loading="lazy" width="300" height="300"></div>
<div class="pcard-body">${opts.pick ? `<p class="pick-tag">${esc(opts.pick)}</p>` : ''}<p class="pcard-brand">${brandLink(p)} · ${formLabel[p.form]}</p>
<${T2} class="pcard-name">${name}</${T2}>
${stats}${warn}${opts.why || ''}
<p class="pmeta">${offerRows(p) ? '' : `<b>${eur(v.price)}</b> voor ${packLabel(v) || 'de verpakking'}${p.ppk ? ` · ${eur(p.ppk)} per kilo` : ''}`}${tags.length ? ` <span class="ptags">${tags.map((t) => `<i>${esc(t)}</i>`).join('')}</span>` : ''}</p>
${offerRows(p) || cta(p, v, `Bekijk bij ${v.shop}`, 'btn btn-buy')}</div></article>`;
}

// selectie op basis van filters (shortcode [[lijst ...]])
function select(q) {
  let xs = (q.form === 'snack' ? ALL.filter((p) => p.form === 'snack' && p.inStock) : FOOD).slice();
  if (q.form && q.form !== 'snack') xs = xs.filter((p) => q.form.split(',').includes(p.form));
  if (q.stage) xs = xs.filter((p) => p.stage === q.stage);
  if (q.flag) for (const f of q.flag.split(',')) xs = xs.filter((p) => p.flags.includes(f));
  if (q.not) for (const f of q.not.split(',')) xs = xs.filter((p) => !p.flags.includes(f));
  if (q.brand) { const bs = q.brand.split(','); xs = xs.filter((p) => bs.some((b) => { const B = brandBySlug[b]; return B ? new RegExp(B.match || B.name, 'i').test(p.brand) : slug(p.brand) === b; })); }
  if (q.zoek) { const re = new RegExp(q.zoek, 'i'); xs = xs.filter((p) => re.test(p.name)); }
  if (q.class) xs = xs.filter((p) => budgetClass(p, T) === q.class);
  if (q.max) xs = xs.filter((p) => p.ppd <= Number(q.max));
  if (q.korting) xs = xs.filter((p) => p.korting >= Number(q.korting) / 100);
  if (q.mingram) xs = xs.filter((p) => p.variants.some((v) => v.grams >= Number(q.mingram)));
  if (q.minscore) xs = xs.filter((p) => p.score && p.score.total >= Number(q.minscore));
  if (q.maxscore) xs = xs.filter((p) => p.score && p.score.total <= Number(q.maxscore));
  if (q.mineiwit) xs = xs.filter((p) => p.nut && p.nut.pDM >= Number(q.mineiwit));
  if (q.maxeiwit) xs = xs.filter((p) => p.nut && p.nut.pDM <= Number(q.maxeiwit));
  if (q.score || ['score', 'eiwit', 'weinigeiwit', 'kh', 'p100', 'p100duur', 'populair'].includes(q.sort)) xs = xs.filter((p) => p.score);
  if (!q.flag || !q.flag.includes('aanvullend')) xs = xs.filter((p) => !p.flags.includes('aanvullend') && (q.dieet === 'ja' || q.dieet === 'alleen' || !p.flags.includes('dieet')));
  if (q.dieet === 'alleen') xs = xs.filter((p) => p.flags.includes('dieet'));
  const sorts = { ppd: (a, b) => a.ppd - b.ppd, ppk: (a, b) => a.ppk - b.ppk, duur: (a, b) => b.ppk - a.ppk, prijs: (a, b) => a.best.price - b.best.price, naam: (a, b) => a.name.localeCompare(b.name, 'nl'), score: (a, b) => b.score.total - a.score.total, eiwit: (a, b) => b.nut.pDM - a.nut.pDM, weinigeiwit: (a, b) => a.nut.pDM - b.nut.pDM, p100: (a, b) => a.p100 - b.p100, p100duur: (a, b) => b.p100 - a.p100, populair: (a, b) => (a.bolRank || 9999) - (b.bolRank || 9999), korting: (a, b) => b.korting - a.korting, kh: (a, b) => b.nut.nfeDM - a.nut.nfeDM };
  xs.sort(sorts[q.sort || 'ppd'] || sorts.ppd);
  // max één product per merk, tenzij merk opgegeven
  if ((!q.brand || q.permerk === 'ja') && q.permerk !== 'nee') { const seen = new Set(); xs = xs.filter((p) => !seen.has(p.brand) && seen.add(p.brand)); }
  return xs.slice(0, Number(q.n || 6));
}
const parseArgs = (s) => Object.fromEntries([...s.matchAll(/(\w+)=("([^"]*)"|\S+)/g)].map((m) => [m[1], m[3] ?? m[2]]));
const grid = (xs, opts = {}) => xs.length ? `<div class="pgrid">${xs.map((p) => card(p, opts)).join('')}</div><p class="fine">*Eiwit reken ik zonder het water, anders kun je nat en droog niet eerlijk vergelijken. De prijs per dag is een schatting voor een volwassen kat van 4 kilo die alleen dit voer eet. Ken ik de voedingswaarden, dan reken ik met de energie van het voer en ${KCAL_DAY} kcal per dag, anders met ${GRAMS_PER_DAY.droog} gram droogvoer of ${GRAMS_PER_DAY.nat} gram natvoer. Prijzen van bol.com van ${nlDate(CHECKED)} en van Zooplus van ${nlDate(ZOO_DATE)}. Wat de webshop zegt, is leidend. Partnerlinks: koop je via een knop, dan krijg ik een kleine vergoeding van de webshop. Jij betaalt hetzelfde.</p>` : '<p class="fine">Op dit moment staat er niets in de feed dat aan deze filters voldoet.</p>';

// ---------- live samenvatting van de aanbiedingen van één merk: [[dealinfo brand=felix]] ----------
function dealInfo(q) {
  const B = brandBySlug[q.brand]; const re = B ? new RegExp(B.match || B.name, 'i') : null;
  const xs = FOOD.filter((p) => (re ? re.test(p.brand) : slug(p.brand) === q.brand) && p.korting >= 0.05 && p.kortingV && !p.flags.includes('aanvullend') && !p.flags.includes('dieet'));
  const nm = B ? B.name : q.brand;
  if (!xs.length) return `Op ${nlDate(CHECKED)} staat er geen ${nm}-voer met noemenswaardige korting bij bol.com of Zooplus.`;
  const bol = xs.filter((p) => p.kortingV.shop === 'bol.com').length, zoo = xs.length - bol;
  const top = xs.slice().sort((a, b) => b.korting - a.korting)[0];
  const nat = xs.filter((p) => p.form === 'nat').length, droog = xs.filter((p) => p.form === 'droog').length;
  return `Op ${nlDate(CHECKED)} zie ik ${xs.length} soorten ${nm} met minstens 5% korting: ${bol} bij bol.com en ${zoo} bij Zooplus, ${droog && nat ? `${droog} keer droogvoer en ${nat} keer natvoer` : droog ? 'allemaal droogvoer' : 'allemaal natvoer'}. De grootste korting is ${Math.round(top.korting * 100)}% op ${esc(top.short || top.name)} bij ${top.kortingV.shop}${top.score ? `, een voer dat bij mij een ${score(top.score.total)} scoort` : ''}.`;
}
// ---------- prijsgeschiedenis (data/prijshistorie.json, elke nacht aangevuld door scripts/prijshistorie.mjs) ----------
const HIST = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/prijshistorie.json'), 'utf8')); } catch { return { prijzen: {} }; } })();
const histOf = (v) => {
  const today = String(CHECKED).slice(0, 10);
  const h = (HIST.prijzen[v.id] || []).filter((x) => x[0] <= today).map((x) => x.slice());
  if (!h.length || h[h.length - 1][1] !== v.price) h.push([today, v.price, v.price_old || null]);
  const days = h.length ? (Date.parse(today) - Date.parse(h[0][0])) / 864e5 : 0;
  const prices = h.map((x) => x[1]);
  return { h, days, min: Math.min(...prices), max: Math.max(...prices), today };
};
const lowestBadge = (v) => { const i = histOf(v); const np = normalPrice(v); return i.days >= 7 && i.h.length >= 2 && v.price <= i.min + 0.005 && np != null && v.price <= np * 0.95 ? `Laagste prijs in ${Math.round(i.days / 7)} weken` : ''; };
// trappenlijn: prijs blijft gelijk tot de volgende wijziging
const stepPath = (i, W, H, pad, lo, hi) => {
  const t0 = Date.parse(i.h[0][0]), t1 = Math.max(Date.parse(i.today), t0 + 864e5);
  const X = (d) => pad + ((Date.parse(d) - t0) / (t1 - t0)) * (W - 2 * pad), Y = (p) => hi === lo ? H / 2 : pad + (1 - (p - lo) / (hi - lo)) * (H - 2 * pad);
  let d = '';
  i.h.forEach((x, k) => { const nx = X(x[0]), ny = Y(x[1]); d += k === 0 ? `M${nx.toFixed(1)},${ny.toFixed(1)}` : `H${nx.toFixed(1)}V${ny.toFixed(1)}`; });
  d += `H${(W - pad).toFixed(1)}`;
  return { d, X, Y, endY: Y(i.h[i.h.length - 1][1]) };
};
function sparkline(v) {
  const i = histOf(v); if (i.days < 3 || i.h.length < 2) return '<span class="fine">nieuw</span>';
  const W = 96, H = 30, pad = 3, sp = stepPath(i, W, H, pad, i.min, i.max);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Prijs de afgelopen ${Math.round(i.days)} dagen: van ${eur(i.h[0][1])} naar ${eur(v.price)}, laagste ${eur(i.min)}"><path d="${sp.d}" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="${W - pad}" cy="${sp.endY.toFixed(1)}" r="2.6" fill="currentColor"/></svg>`;
}
function priceChart(p, v, opts = {}) {
  const i = histOf(v); if (i.days < 7 || i.h.length < 2) return '';
  const np = normalPrice(v), old = v.price_old && v.price_old > v.price ? v.price_old : null;
  const W = 520, H = 250, padL = 70, padR = 14, padT = 22, padB = 40;
  const lo = Math.min(i.min, v.price, np || Infinity) * 0.96, hi = Math.max(i.max, old || 0, np || 0) * 1.04;
  const t0 = Date.parse(i.h[0][0]), t1 = Math.max(Date.parse(i.today), t0 + 864e5);
  const X = (d) => padL + ((Date.parse(d) - t0) / (t1 - t0)) * (W - padL - padR), Y = (q) => padT + (1 - (q - lo) / (hi - lo)) * (H - padT - padB);
  let d = '', pts = [];
  i.h.forEach((x, k) => { const nx = X(x[0]), ny = Y(x[1]); if (k === 0) d = `M${nx.toFixed(1)},${ny.toFixed(1)}`; else { d += `H${nx.toFixed(1)}V${ny.toFixed(1)}`; pts.push([nx, ny, x[1], x[0]]); } });
  d += `H${(W - padR).toFixed(1)}`;
  const area = `${d}V${(H - padB).toFixed(1)}H${padL}Z`;
  const dd = (x) => new Date(x).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
  const mid = new Date((t0 + t1) / 2).toISOString().slice(0, 10);
  const name = dispName(p);
  const vsNormal = np ? Math.round((1 - v.price / np) * 100) : null;
  const lbl = `Prijs van ${name} bij ${v.shop} van ${dd(i.h[0][0])} tot vandaag: tussen ${eur(i.min)} en ${eur(i.max)}${np ? `, normaal ${eur(np)}` : ''}, nu ${eur(v.price)}.`;
  const line = (q, cls, txt, anchor = 'end') => `<line x1="${padL}" x2="${W - padR}" y1="${Y(q).toFixed(1)}" y2="${Y(q).toFixed(1)}" class="${cls}"/><text x="${anchor === 'end' ? W - padR : padL + 6}" y="${(Y(q) - 6).toFixed(1)}" text-anchor="${anchor}" class="pc-t ${cls}-t">${txt}</text>`;
  const story = vsNormal != null && vsNormal >= 5 ? `Normaal kost dit ${eur(np)}, nu betaal je ${eur(v.price)}. Dat is ${vsNormal}% minder dan wat het de afgelopen weken meestal kostte${v.price <= i.min + 0.005 ? ', en de laagste prijs die ik sinds ' + dd(i.h[0][0]) + ' heb gezien' : ''}.${v.price > i.min + 0.005 ? ` Wel was hij sinds ${dd(i.h[0][0])} al eens ${eur(i.min)}, dus het kan nog goedkoper.` : ''}`
    : np ? `Normaal kost dit ${eur(np)}. De prijs van nu wijkt daar weinig van af, dus de korting op het prijskaartje zegt hier niet zoveel.`
    : `Ik volg deze prijs sinds ${dd(i.h[0][0])}. ${v.price <= i.min + 0.005 ? 'Zo laag heb ik hem in die tijd niet eerder gezien.' : `Hij was in die tijd al eens ${eur(i.min)}.`}`;
  return `<figure class="pchart"><figcaption><b>${esc(name)}</b><span>${esc(v.shop)} · ${esc(packLabel(v) || 'verpakking')}${vsNormal != null && vsNormal >= 5 ? ` · <em class="pc-pill">${vsNormal}% onder normaal</em>` : ''}</span></figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(lbl)}">
<path d="${area}" class="pc-area"/>
${old ? line(old, 'pc-old', `van-prijs ${eur(old)}`) : ''}${np ? line(np, 'pc-norm', `normaal ${eur(np)}`, 'start') : ''}
<path d="${d}" class="pc-line"/>${pts.map((q) => `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="3" class="pc-pt"><title>${dd(q[3])}: ${eur(q[2])}</title></circle>`).join('')}
<circle cx="${W - padR}" cy="${Y(v.price).toFixed(1)}" r="6" class="pc-dot"/>
<text x="${W - padR - 10}" y="${(Y(v.price) + (Y(v.price) > H - padB - 24 ? -12 : 22)).toFixed(1)}" text-anchor="end" class="pc-now">nu ${eur(v.price)}</text>
<line x1="${padL}" x2="${W - padR}" y1="${H - padB}" y2="${H - padB}" class="pc-axis"/>
<text x="${padL}" y="${H - 10}" class="pc-t">${dd(i.h[0][0])}</text><text x="${X(mid).toFixed(1)}" y="${H - 10}" text-anchor="middle" class="pc-t">${dd(mid)}</text><text x="${W - padR}" y="${H - 10}" text-anchor="end" class="pc-t">vandaag</text>
<text x="${padL - 8}" y="${(Y(i.max) + 4).toFixed(1)}" text-anchor="end" class="pc-t">${eur(i.max)}</text><text x="${padL - 8}" y="${(Y(i.min) + 4).toFixed(1)}" text-anchor="end" class="pc-t">${eur(i.min)}</text></svg>
<p class="pc-story">${story}${old && i.max < old * 0.95 ? ` De doorgestreepte prijs van ${eur(old)} heb ik in die weken nergens gezien.` : ''}</p></figure>`;
}
// leesbare naam: valt de korte naam terug op alleen het merk, gebruik dan de opgeschoonde titel
const dispName = (p) => { const s0 = p.short || p.name; return s0.replace(/[^a-z]/gi, '').length > String(p.brand).replace(/[^a-z]/gi, '').length + 3 ? s0 : (shortOf(String(p.best && p.best.title || p.name)) || s0); };
// ---------- de aanbiedingslijst bovenaan: telling in de kop, lijst en prijsgrafiek ----------
const dealRows = (q) => {
  const ms = Number(q.minscore ?? 6);
  const aanv = q.aanvullend === 'ja';
  const base = aanv ? ALL.filter((p) => p.flags.includes('aanvullend') && p.ppk && p.inStock) : FOOD;
  let xs = base.filter((p) => p.korting >= Number(q.korting || 5) / 100 && p.kortingV && (aanv || ms <= 0 || (p.score && p.score.total >= ms)) && (aanv || !p.flags.includes('aanvullend')) && (q.dieet === 'ja' || !p.flags.includes('dieet')));
  if (q.brand) { const bs = q.brand.split(','); xs = xs.filter((p) => bs.some((b) => { const B = brandBySlug[b]; return B ? new RegExp(B.match || B.name, 'i').test(p.brand) : slug(p.brand) === b; })); }
  if (q.form) xs = xs.filter((p) => q.form.split(',').includes(p.form));
  if (q.zoek) { const re = new RegExp(q.zoek, 'i'); xs = xs.filter((p) => re.test(p.name)); }
  if (q.shop) xs = xs.filter((p) => p.kortingV.shop === q.shop);
  if (q.mingram) xs = xs.filter((p) => p.kortingV.grams >= Number(q.mingram));
  xs.sort((a, b) => b.korting - a.korting || (b.score ? b.score.total : 0) - (a.score ? a.score.total : 0));
  const seen = new Set();
  return xs.filter((p) => { const k = (p.brand + ' ' + (p.short || p.name)).toLowerCase(); return !seen.has(k) && seen.add(k); });
};
function dealCount(p) {
  const xs = dealRows(parseArgs(p.deallijst)); const n = xs.length, lab = p.deal_label || 'kattenvoer', na = p.deal_na || '';
  if (!n) return `Deze week zie ik geen ${lab} met echte korting bij bol.com of Zooplus${na}. De lijst wordt elke nacht opnieuw opgebouwd.`;
  const ks = xs.map((x) => Math.round(x.korting * 100)), lo = Math.min(...ks), hi = Math.max(...ks);
  return n === 1 ? `Deze week is er 1 ${lab} aanbieding bij bol.com en Zooplus${na}, met ${hi}% korting.` : `Deze week zijn er ${n} ${lab} aanbiedingen bij bol.com en Zooplus${na}, met ${lo === hi ? `${hi}%` : `${lo}% tot ${hi}%`} korting.`;
}
function dealTop(p) {
  const q = parseArgs(p.deallijst); const all = dealRows(q); const n = Number(q.n || 60);
  const lab = p.deal_label || 'kattenvoer';
  const head = `<h2>Alle ${esc(lab)} aanbiedingen van deze week</h2><p class="q-intro deal-count">Bovenaan staat de grootste korting. Alles in deze lijst is minstens 5% goedkoper dan wat het de afgelopen dertig dagen normaal kostte, en je koopt het nergens goedkoper per kilo in een andere verpakking.</p>`;
  if (!all.length) return head;
  const table = dealsTable({ ...q, n, spark: 'ja', titel: q.titel || `${p.deal_label || 'Kattenvoer'} in de aanbieding` });
  const charts = all.filter((x) => histOf(x.kortingV).days >= 7 && histOf(x.kortingV).h.length >= 2).slice(0, 3).map((x) => priceChart(x, x.kortingV)).filter(Boolean);
  const intro = `<p>Een doorgestreepte prijs zegt weinig als je niet weet wat iets normaal kost. Daarom houd ik sinds ${new Date(HIST.sinds || CHECKED).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })} elke dag de prijzen bij. De groene lijn is de prijs, de gestippelde groene lijn wat het voer meestal kost, en de paarse stippellijn de van-prijs van de winkel.</p>`;
  return `<section class="deal-top">${head}${table}${charts.length ? `<h2>Zo bewoog de prijs van de grootste deals</h2>${intro}<div class="pcharts">${charts.join('')}</div>` : ''}</section>`;
}
// ---------- aanbiedingen als overzichtelijke lijst: [[deals form=nat minscore=6 n=20]] ----------
function dealsTable(q) {
  const ms = Number(q.minscore ?? 6);
  const xs = dealRows(q).slice(0, Number(q.n || 20));
  if (!xs.length) return q.brand ? `<p class="fine">Op dit moment staat er geen voer van dit merk met ${q.korting || 5}% korting of meer bij bol.com of Zooplus. De lijst wordt elke dag opnieuw opgebouwd. Kijk intussen bij <a href="/beste-kattenvoer-aanbiedingen/">alle kattenvoer aanbiedingen</a>.</p>` : '<p class="fine">Er staan op dit moment geen kortingen van 10% of meer op voer met een goede score. Kom over een paar dagen terug, of kijk bij <a href="/beste-goedkope-kattenvoer/">goedkoop kattenvoer</a>.</p>';
  const rows = xs.map((p) => { const v = p.kortingV; const name = HASPAGE(p) ? `<a href="${purl(p)}">${esc(dispName(p))}</a>` : esc(dispName(p)); return `<tr><td class="deal-img"><img src="${esc(p.image)}" alt="${esc(p.short || p.name)}" loading="lazy" width="56" height="56"></td><th scope="row">${q.spark && lowestBadge(v) ? `<span class="q-lbl q-deal">${lowestBadge(v)}</span> ` : ''}${name}<small>${p.flags.includes('dieet') ? '<b>Dieetvoer, op advies van de dierenarts</b> · ' : ''}${esc(p.brand)} · ${formLabel[p.form]} · ${esc(packLabel(v) || 'verpakking')} · ${esc(v.shop)}</small>${(() => { const o = shopOffers(p).find((x) => x.shop !== v.shop); return o ? `<small class="deal-alt">Bij ${esc(o.shop)}: <a href="${esc(affUrl(o, p))}" rel="sponsored nofollow noopener" target="_blank" data-out="${esc(p.id)}">${eur(o.price)} · ${esc(packLabel(o) || 'verpakking')}${o.ppk ? ` · ${eur(o.ppk)}/kg` : ''}</a></small>` : ''; })()}</th><td data-l="Prijs"><s>${eur(v.price_old)}</s><b>${eur(v.price)}</b></td><td data-l="Korting"><b class="deal-pct">-${Math.round(p.korting * 100)}%</b></td><td data-l="Per dag">${p.flags.includes('aanvullend') ? '<span class="fine">bijvoer</span>' : v.ppk && p.gpd ? eur((v.ppk * p.gpd) / 1000) : p.ppd ? eur(p.ppd) : '–'}</td><td data-l="Score">${p.score ? `<b class="sc">${score(p.score.total)}</b>` : '<span class="fine">geen etiket</span>'}</td>${q.spark ? `<td data-l="Prijsverloop" class="deal-spark">${sparkline(v)}</td>` : ''}<td class="deal-cta">${cta(p, v, 'Naar deal', 'btn btn-buy')}</td></tr>`; }).join('');
  return `<div class="table-wrap"><table class="ttable deals"><caption>${esc(q.titel || 'Kattenvoer in de aanbieding')}, grootste korting eerst</caption><thead><tr><td class="deal-img"></td><th scope="col">Voer</th><th scope="col">Prijs</th><th scope="col">Korting</th><th scope="col">Per dag</th><th scope="col">Score</th>${q.spark ? '<th scope="col">Prijs, 3 weken</th>' : ''}<th scope="col"><span class="sr">Winkel</span></th></tr></thead><tbody>${rows}</tbody></table></div><p class="fine">Korting ten opzichte van de doorgestreepte prijs bij de winkel. ${q.aanvullend === 'ja' ? 'Dit is aanvullend voer, geen complete maaltijd, dus zonder prijs per dag en zonder score.' : ms > 0 ? `Alleen complete voeding met een score van ${String(ms).replace('.', ',')} of hoger.` : 'Alleen complete voeding. Zonder volledig etiket geef ik geen score.'} Prijzen van ${nlDate(CHECKED)}; de webshop is leidend, want aanbiedingen kunnen op zijn.</p>`;
}

// ---------- grafiek: echte deals per merk deze week ----------
function kortingMerken() {
  const rows = brands.map((b) => { const ds = brandDeals(b); return ds.length >= DEAL_MIN ? { b, n: ds.length, max: Math.max(...ds.map((p) => p.korting)), url: dealPageFor[b.slug] && pages.find((x) => x.slug === dealPageFor[b.slug] && x.index !== false) ? dealPageFor[b.slug] : `/merken/${b.slug}/` } : null; }).filter(Boolean).sort((a, c) => c.n - a.n || c.max - a.max).slice(0, 12);
  if (!rows.length) return '';
  const top = rows[0].n;
  return `<figure class="kbar"><figcaption>Echte deals per merk deze week (minstens 5% korting, prijzen van ${nlDate(CHECKED)})</figcaption><ol>${rows.map((r) => `<li><a href="${r.url}">${esc(r.b.name)}</a><span class="kbar-bar"><span style="width:${Math.max(4, Math.round((r.n / top) * 100))}%"></span></span><span class="kbar-v"><b>${r.n}</b> ${r.n === 1 ? 'deal' : 'deals'} · tot ${Math.round(r.max * 100)}%</span></li>`).join('')}</ol></figure>`;
}
// ---------- richtprijs: wanneer is een folderaanbieding (AH, Jumbo, Kruidvat) echt goedkoop? [[richtprijs brand=whiskas form=nat]] ----------
function richtprijs(q) {
  const B = brandBySlug[q.brand]; const re = B ? new RegExp(B.match || B.name, 'i') : null;
  const aanv = q.aanvullend === 'ja', zre = q.zoek ? new RegExp(q.zoek, 'i') : null;
  const xs = (aanv ? ALL.filter((p) => p.flags.includes('aanvullend') && p.inStock) : FOOD).filter((p) => (!re || re.test(p.brand)) && (!q.form || p.form === q.form) && (!zre || zre.test(p.name)) && (!q.mingram || p.variants.some((v) => v.grams >= Number(q.mingram))) && p.ppk && (aanv || !p.flags.includes('aanvullend')) && (q.dieet === 'ja' || !p.flags.includes('dieet')));
  if (xs.length < 5) return '';
  const ks = xs.map((p) => p.ppk).sort((a, b) => a - b), at = (f) => ks[Math.min(ks.length - 1, Math.floor(ks.length * f))];
  const goed = at(0.25), mid = at(0.5), nm = q.label || (B ? B.name : 'dit voer'), soort = q.label ? '' : q.form === 'nat' ? 'natvoer' : q.form === 'droog' ? 'brokken' : 'voer';
  const eh = q.eenheid || 'zakje', g = q.gram ? Number(q.gram) : q.form === 'nat' || q.eenheid ? 85 : null;
  return `<div class="keuze"><p class="keuze-kop">Richtprijs voor de folder</p><p>Zie je ${esc(nm)}${soort ? ' ' + soort : ''} in de aanbieding bij de supermarkt, Kruidvat of een andere winkel? Reken de prijs om naar de prijs per kilo. <b>Onder ${eur(goed)} per kilo is het een goede deal</b>${g ? ` (dat is ${eur((goed * g) / 1000)} per ${eh} van ${g} gram)` : ''}. Het midden van ${nf(xs.length)} soorten ${esc(nm)}${soort ? ' ' + soort : ''} bij bol.com en Zooplus ligt op ${eur(mid)} per kilo${g ? `, oftewel ${eur((mid * g) / 1000)} per ${eh}` : ''}. Gemeten op ${nlDate(CHECKED)}.</p></div>`;
}
// ---------- tabel met richtprijzen per merk, voor folderacties: [[richtprijzen merken=felix,whiskas]] ----------
function richtprijzen(q) {
  const slugs = (q.merken || 'felix,whiskas,sheba,gourmet,perfect-fit,purina-one,royal-canin,iams').split(',');
  const stat = (B, form) => { const re = new RegExp(B.match || B.name, 'i'); const ks = FOOD.filter((p) => re.test(p.brand) && p.form === form && p.ppk && !p.flags.includes('aanvullend') && !p.flags.includes('dieet')).map((p) => p.ppk).sort((a, b) => a - b); if (ks.length < 5) return null; const at = (f) => ks[Math.min(ks.length - 1, Math.floor(ks.length * f))]; return { goed: at(0.25), mid: at(0.5), n: ks.length }; };
  const rows = slugs.map((sl) => brandBySlug[sl]).filter(Boolean).map((B) => ({ B, nat: stat(B, 'nat'), droog: stat(B, 'droog') })).filter((r) => r.nat || r.droog);
  const cell = (x, zak) => x ? `<b>${eur(x.goed)}</b>${zak ? `<small>${eur((x.goed * 85) / 1000)} per zakje</small>` : ''}` : '<span class="fine">–</span>';
  return `<div class="table-wrap"><table class="ttable"><caption>Goede folderprijs per merk: onder deze prijs per kilo zit je goed</caption><thead><tr><th scope="col">Merk</th><th scope="col">Natvoer</th><th scope="col">Brokken</th></tr></thead><tbody>${rows.map((r) => `<tr><th scope="row"><a href="${dealPageFor[r.B.slug] || `/merken/${r.B.slug}/`}">${esc(r.B.name)}</a></th><td data-l="Natvoer">${cell(r.nat, true)}</td><td data-l="Brokken">${cell(r.droog, false)}</td></tr>`).join('')}</tbody></table></div><p class="fine">De goedkoopste kwart van alle soorten van dat merk bij bol.com en Zooplus, per kilo, gemeten op ${nlDate(CHECKED)}. Per zakje gerekend met 85 gram.</p>`;
}
// ---------- budgettabel ----------
function budgetTable() {
  const row = (form) => { const t = T[form]; const g = GRAMS_PER_DAY[form]; const d = (k) => (t[k] * g) / 1000; return `<tr><th scope="row">${formLabel[form]}</th><td>${eur(d('p10'))}<small>${eur0(d('p10') * 30.4)} p/m</small></td><td>${eur(d('p50'))}<small>${eur0(d('p50') * 30.4)} p/m</small></td><td>${eur(d('p90'))}<small>${eur0(d('p90') * 30.4)} p/m</small></td></tr>`; };
  return `<div class="table-wrap"><table class="ttable"><caption>Wat kattenvoer per dag kost, voor een kat van 4 kilo die alleen dit voer eet</caption><thead><tr><td></td><th scope="col">Voordelig</th><th scope="col">Gemiddeld</th><th scope="col">Duur</th></tr></thead><tbody>${row('droog')}${row('nat')}</tbody></table></div><p class="fine">Voordelig = de goedkoopste 10%, gemiddeld = de middelste prijs, duur = de duurste 10% van ${nf(T.droog.n)} droogvoeders en ${nf(T.nat.n)} natvoeders in onze vergelijking (complete voeding, op voorraad). Bijgewerkt ${nlDate(CHECKED)}.</p>`;
}

// ---------- calculator ----------
function calc() {
  const d = { droog: T.droog, nat: T.nat };
  return `<div class="calc" data-widget="calc" data-t='${JSON.stringify({ droog: [d.droog.p10, d.droog.p50, d.droog.p90], nat: [d.nat.p10, d.nat.p50, d.nat.p90], g: GRAMS_PER_DAY })}'>
<div class="calc-in"><label>Gewicht van je kat <output id="cKg">4 kg</output><input type="range" id="cW" min="2" max="9" step="0.5" value="4"></label>
<fieldset><legend>Wat eet je kat?</legend><label><input type="radio" name="cF" value="droog"> Alleen droogvoer</label><label><input type="radio" name="cF" value="mix" checked> Half nat, half droog</label><label><input type="radio" name="cF" value="nat"> Alleen natvoer</label></fieldset>
<label>Aantal katten <output id="cNo">1</output><input type="range" id="cN" min="1" max="4" step="1" value="1"></label></div>
<div class="calc-out" aria-live="polite"><p><span>Voordelig</span><b id="cLo">–</b></p><p class="mid"><span>Gemiddeld</span><b id="cMid">–</b></p><p><span>Duur</span><b id="cHi">–</b></p><small>per maand, op basis van de prijzen van ${nlDate(CHECKED)}</small></div></div>`;
}

// ---------- merkenraster ----------
const brandGrid = () => `<div class="bgrid">${brands.map((b) => { const n = ALL.filter((p) => new RegExp(b.match || b.name, 'i').test(p.brand)).length; return `<a class="bcard" href="/merken/${b.slug}/"><b>${esc(b.name)}</b><span class="bscore">${score(b.score)}</span><small>${esc(b.price_class)} · ${n} producten</small></a>`; }).join('')}</div>`;

// ---------- beeld ----------
const photo = (k, alt) => `<figure class="foto"><img src="${imgUrl(k, 1200, 760)}" srcset="${imgUrl(k, 700, 440)} 700w, ${imgUrl(k, 1200, 760)} 1200w" sizes="(max-width: 800px) 100vw, 760px" alt="${esc(alt)}" loading="lazy" width="1200" height="760"><figcaption>Foto: ${esc(images[k].credit)}</figcaption></figure>`;
const TILES = [
  ['/beste-kattenbrokken/', 'Droogvoer', 'brokken', 'Kom met brokken kattenvoer'],
  ['/beste-natvoer-kat/', 'Natvoer', 'oranje', 'Rode kat eet natvoer uit een zwarte kom'],
  ['/beste-kittenvoer/', 'Kitten', 'kitten', 'Britse korthaar kitten eet uit een bakje'],
  ['/beste-kattenvoer-oudere-katten/', 'Senior', 'senior', 'Oudere gestreepte kat kijkt rustig opzij'],
  ['/beste-goedkope-kattenvoer/', 'Krap budget', 'samen', 'Twee katten liggen samen op de bank'],
  ['/beste-graanvrij-kattenvoer/', 'Graanvrij', 'grijs', 'Grijze kat eet uit een voerbak'],
];
const tiles = () => `<div class="tiles">${TILES.map(([u, t, k, a]) => `<a class="tile" href="${u}"><img src="${imgUrl(k, 520, 620)}" alt="${esc(a)}" loading="lazy" width="520" height="620"><span>${esc(t)}</span></a>`).join('')}</div>`;
const band = (k, title, text, link) => { const [lu, lt] = (link || '').split('|'); return `<section class="band"><div class="band-in"><div class="band-text"><p class="band-title">${esc(title)}</p><p>${esc(text)}</p>${lu ? `<p><a class="btn btn-lila" href="${lu}">${esc(lt)}</a></p>` : ''}</div><figure class="band-photo"><svg class="band-curve" viewBox="0 0 100 800" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0h62C20 160 96 300 58 470 30 600 70 700 52 800H0z" fill="currentColor"/></svg><img src="${imgUrl(k, 1000, 900)}" alt="${esc(title)}" loading="lazy" width="1000" height="900"></figure></div></section>`; };

// ---------- productlijsten met score ----------
// maxLinks: alleen de best scorende krijgen een link naar hun productpagina (die staan op noindex), de rest is platte tekst.
const scoreTable = (xs, maxLinks = Infinity) => xs.length ? `<div class="table-wrap"><table class="ttable stable"><thead><tr><th scope="col">Voer</th><th scope="col">Score</th><th scope="col">Eiwit (droge stof)</th><th scope="col">Per 100 g eiwit</th><th scope="col">Per dag</th></tr></thead><tbody>${xs.map((p, i) => `<tr><th scope="row">${i < maxLinks ? `<a href="${purl(p)}">${esc(p.name)}</a>` : esc(p.name)}<small>${esc(p.brand)} · ${formLabel[p.form]}</small></th><td>${DIEET(p) ? '<span class="fine">dieetvoer</span>' : `<b class="sc">${score(p.score.total)}</b>`}</td><td>${pct1(p.nut.pDM)}</td><td>${eur(p.p100)}</td><td>${eur(p.ppd)}</td></tr>`).join('')}</tbody></table></div>` : '';
// Overzicht per merk. Bewust niet meer alle ~850 productpagina's als link (dat waren er 1.691 op één pagina, allemaal
// noindex): per merk de 3 best scorende, en de rest via de merkpagina of de vergelijker. Scheelt Google veel crawlwerk.
function allProducts() {
  const xs = ALL.filter(HASPAGE).sort((a, b) => a.brand.localeCompare(b.brand, 'nl') || b.score.total - a.score.total);
  const by = {};
  for (const p of xs) (by[p.brand] = by[p.brand] || []).push(p);
  const rest = (b, ps) => { if (ps.length <= 3) return ''; const bp = brandFor(ps[0]); return `<li class="more">${bp ? `<a href="/merken/${bp.slug}/">Alle ${ps.length} soorten van ${esc(b)} met score</a>` : `Nog ${ps.length - 3} soorten: zoek ze op in de <a href="/kattenvoer-vergelijken/">vergelijker</a>`}</li>`; };
  return `<div class="allp">${Object.entries(by).map(([b, ps]) => `<details${ps.length > 12 ? '' : ' open'}><summary>${esc(b)} <small>${ps.length} producten · beste score ${score(Math.max(...ps.map((p) => p.score.total)))}</small></summary><ul>${ps.slice(0, 3).map((p) => `<li><a href="${purl(p)}">${esc(p.name)}</a> <span>${score(p.score.total)}</span></li>`).join('')}${rest(b, ps)}</ul></details>`).join('')}</div>`;
}

// ---------- productreview (opgebouwd uit het etiket) ----------
function review(p) {
  const n = p.nut, f = p.form, S = SC[f], nat = f === 'nat';
  const vorm = nat ? 'natvoer' : 'droogvoer';
  const st = p.stage === 'kitten' ? ' voor kittens' : p.stage === 'senior' ? ' voor oudere katten' : '';
  const out = { pros: [], cons: [], sections: [] };
  const sec = (h, ps) => { ps = ps.filter(Boolean); if (ps.length) out.sections.push({ h, ps }); };
  const rk = pctRank(f, (x) => x.nut.pDM, n.pDM);
  const top = Math.round((1 - rk) * 100);
  const lc = labelCheck(n.sam);
  const claim = nameClaim(p.name);
  const es = energySplit(n);
  const gp100k = (n.protein / n.kcal100) * 100; // gram eiwit per 100 kcal
  const kort = p.short || p.name;

  // 1. eiwit
  const e = [];
  e.push(`${esc(kort)} is ${vorm}${st} van ${esc(p.brand)}. Hieronder staan de voedingswaarden van het etiket, automatisch omgerekend met mijn methode, zodat je het eerlijk kunt vergelijken met ${S.n.toLocaleString('nl-NL')} andere soorten ${vorm} in de vergelijking.`);
  if (nat) e.push(`Op het etiket staat ${pct1(n.protein)} eiwit. Dat lijkt weinig, maar natvoer bestaat voor ${pct(n.moisture)} uit vocht${n.moistureEstimated ? ' (geschat, het vochtgehalte stond niet op het etiket)' : ''}. Haal je dat water eruit, dan bestaat de rest voor <b>${pct1(n.pDM)} uit eiwit</b>. Alleen zo vergelijk je natvoer eerlijk met brokken.`);
  else e.push(`Op het etiket staat ${pct1(n.protein)} ruw eiwit. Omgerekend naar droge stof${n.moistureEstimated ? ' (met een geschat vochtgehalte van 8%)' : ''} is dat <b>${pct1(n.pDM)} eiwit</b>.`);
  if (n.pDM >= S.pDM + 8) { e.push(`Dat is veel: het hoort bij de ${Math.max(1, top)}% meest eiwitrijke ${vorm} in mijn vergelijking (gemiddeld is dat ${pct(S.pDM)}). Precies wat een vleeseter als een kat nodig heeft.`); out.pros.push(`Veel eiwit: ${pct1(n.pDM)} in droge stof`); }
  else if (n.pDM >= S.pDM) { e.push(`Dat is iets boven het gemiddelde van ${pct(S.pDM)}. Prima, maar ook niet bijzonder.`); out.pros.push(`Eiwit boven het gemiddelde (${pct1(n.pDM)})`); }
  else if (n.pDM >= 32) { e.push(`Dat zit onder het gemiddelde van ${pct(S.pDM)}. Niet slecht, maar een kat is een vleeseter en ik had liever meer gezien.`); out.cons.push(`Eiwit onder het gemiddelde (${pct1(n.pDM)})`); }
  else { e.push(`Eerlijk gezegd: dat is weinig. Katten hebben vooral dierlijk eiwit nodig, en met ${pct1(n.pDM)} in droge stof hoort dit voer bij de eiwitarmste ${vorm} die ik ken. Het gat wordt bijna altijd gevuld met goedkopere koolhydraten.`); out.cons.push(`Weinig eiwit voor een vleeseter (${pct1(n.pDM)})`); }
  e.push(`Nog een manier om ernaar te kijken: per 100 kcal krijgt je kat hier ${gp100k.toFixed(1).replace('.', ',')} gram eiwit${SC[f].gpk ? ` (gemiddeld bij ${vorm}: ${SC[f].gpk.toFixed(1).replace('.', ',')} gram)` : ''}. Dat getal zegt hoeveel eiwit er per hap energie meekomt, en dat is wat telt als je kat niet meer gaat eten dan hij nodig heeft.`);
  sec(`Hoeveel eiwit zit er echt in ${esc(kort)}?`, e);

  // 2. granen en vulmiddel
  const g = [];
  if (n.nfeDM > 35) { g.push(`Wat overblijft na eiwit, vet, vezels, as en vocht zijn koolhydraten. Ik reken ${pct(n.nfeDM)} in droge stof uit. Dat is veel voor een kat: koolhydraten zijn in kattenvoer vooral vulmiddel, omdat ze goedkoper zijn dan vlees.`); out.cons.push(`Veel koolhydraten (±${pct(n.nfeDM)})`); }
  else if (n.nfeDM < 15) { g.push(`Er blijven maar ongeveer ${pct(n.nfeDM)} koolhydraten over in de droge stof. Dat is weinig, en dat past bij hoe een kat van nature eet.`); out.pros.push(`Weinig koolhydraten (±${pct(n.nfeDM)})`); }
  else g.push(`Zonder het water kom ik uit op ongeveer ${pct(n.nfeDM)} koolhydraten (gemiddeld bij ${vorm}: ${pct(S.nfe)}). Dat is ${n.nfeDM > S.nfe ? 'iets meer dan gemiddeld' : 'gemiddeld of iets minder'}.`);
  if (lc) {
    if (lc.firstGrain === 1) { g.push(`Het eerste ingrediënt is een graan: “${esc(lc.top[0])}”. Ingrediënten staan op volgorde van gewicht, dus er zit meer van in dan van welk vlees dan ook. Dit is precies het soort voer waar ik kritisch op ben.`); out.cons.push('Graan als eerste ingrediënt'); }
    else if (lc.grains.length >= 2) { g.push(`In de eerste zes ingrediënten tel ik ${lc.grains.length} granen: ${lc.grains.map((o) => '“' + esc(o.x) + '”').join(', ')}. Los lijken ze klein, samen kunnen ze meer wegen dan het vlees dat vooraan staat. Fabrikanten splitsen granen soms op zodat het vlees bovenaan blijft.`); out.cons.push(`${lc.grains.length} granen in de top 6 van het etiket`); }
    else if (lc.grains.length === 1) g.push(`Er staat één graan in de top zes van de samenstelling (“${esc(lc.grains[0].x)}”, op plek ${lc.grains[0].i + 1}). Dat vind ik geen probleem zolang het eiwit goed is.`);
    else if (lc.starch.length) g.push(`Er staan geen granen vooraan, maar wel ${lc.starch.map((x) => '“' + esc(x) + '”').join(' en ')}. Ook dat zijn zetmeelbronnen: graanvrij is dus niet hetzelfde als koolhydraatarm.`);
    else g.push('In de eerste zes ingrediënten staan geen granen en geen zetmeelvervangers. Netjes.');
    if (lc.plant.length) { g.push(`Let op ${lc.plant.map((x) => '“' + esc(x) + '”').join(' en ')} in de samenstelling. Dat is plantaardig eiwit. Het telt mee in het eiwitpercentage op het etiket, maar voor een kat is dierlijk eiwit waardevoller. Een deel van de ${pct1(n.pDM)} komt dus niet uit vlees.`); out.cons.push('Eiwit deels uit planten (zoals gluten of soja)'); }
  } else if (n.nfeDM > 35) g.push('De volledige samenstelling stond niet in de productinformatie, dus ik kan niet zien of het zetmeel uit granen, aardappel of erwten komt. Het percentage koolhydraten zegt wel genoeg: hier zit veel vulling in.');
  sec(`Granen en vulmiddel in ${esc(kort)}`, g);

  // 3. etiket en de naam op de verpakking
  const l = [];
  const fi = firstIngredient(n.sam), mf = meatFirst(n.sam);
  if (fi && !(lc && lc.firstGrain === 1)) { l.push(`Het eerste ingrediënt op de samenstelling is “${esc(fi)}”.${mf ? ' Een dierlijk ingrediënt vooraan, zo hoort het.' : ' Dat is geen benoemde vleessoort, en dat vind ik jammer.'}`); (mf ? out.pros : out.cons).push(mf ? `Dierlijk ingrediënt vooraan (${fi})` : `Geen vlees als eerste ingrediënt`); }
  if (lc && lc.meatPcts.length) {
    const tot = lc.meatPcts.reduce((s, x) => s + x.v, 0);
    l.push(`Op het etiket staan percentages: ${lc.meatPcts.map((x) => `${String(x.v).replace('.', ',')}% ${esc(x.w)}`).join(', ')}. ${tot < 20 ? `Bij elkaar is dat ${String(Math.round(tot))}% van wat er in de zak zit. Een getal op de voorkant voelt als veel, maar de rest van het voer bestaat uit iets anders.` : `Samen is dat ongeveer ${String(Math.round(tot))}%. Fijn dat de fabrikant het durft te noemen; veel merken doen dat niet.`}`);
  }
  if (claim) {
    const t = claim.kind === 'smaak' ? `In de naam staat “smaak” van ${esc(claim.w)}. Volgens de Europese etiketcode hoeft er dan nauwelijks of zelfs geen ${esc(claim.w)} in te zitten: de smaak mag uit een aroma komen.`
      : claim.kind === 'met' ? `In de naam staat “met ${esc(claim.w)}”. Volgens de Europese etiketcode betekent dat: minimaal 4% ${esc(claim.w)}. De overige 96% mag van alles zijn, ook ander vlees of granen.`
      : claim.kind === 'rijk' ? `In de naam staat “rijk aan ${esc(claim.w)}”. Dat betekent volgens de etiketcode minimaal 14% ${esc(claim.w)}.`
      : `De naam gebruikt een woord als menu of recept met ${esc(claim.w)}. Dan moet er volgens de etiketcode minimaal 26% van in zitten.`;
    const own = lc && lc.meatPcts.find((x) => x.w.toLowerCase().includes(claim.w.slice(0, 4)) && x.v > claim.min);
    l.push(t + (own ? ` Hier noemt de fabrikant zelf ${String(own.v).replace('.', ',')}% ${esc(own.w)}, dus ruim meer dan het minimum. Dat waardeer ik.` : claim.min <= 4 ? ' Staat er nergens een percentage bij, dan weet je dus alleen dat het minimum gehaald wordt.' : ''));
    if (!own && claim.min <= 4) out.cons.push(claim.kind === 'smaak' ? 'Naam belooft alleen een smaak' : `“Met ${claim.w}” is minimaal 4%`);
  }
  if (!n.sam && OPEN_LABEL.test(p.brand)) { l.push(`De samenstelling stond niet in de productinformatie die ik kon lezen. ${esc(p.brand)} werkt meestal met een open samenstelling, zoals “vlees en dierlijke bijproducten”. Het eiwitpercentage kan prima zijn, maar je weet niet precies van welk dier en welk deel het komt. Daarom krijgt het etiket bij mij aftrek.`); out.cons.push('Open samenstelling: niet precies welk vlees'); }
  else if (!n.sam) l.push('De volledige samenstelling stond niet in de productinformatie. Kijk op de verpakking of er een benoemde vleessoort vooraan staat. Dat is de snelste check die je in de winkel kunt doen.');
  if (vagueMeat(n.sam)) { l.push('In de samenstelling staat “vlees en dierlijke bijproducten”. Dat is legaal, maar je weet niet precies welk vlees erin zit, en ook niet hoeveel.'); out.cons.push('Vage vleesomschrijving op het etiket'); }
  sec('Wat het etiket en de naam je vertellen', l);

  // 4. energie
  if (es) {
    const k = [];
    k.push(`Uitgerekend uit het etiket komen de calorieën in dit voer ongeveer <b>${pct(es.p)} uit eiwit, ${pct(es.f)} uit vet en ${pct(es.c)} uit koolhydraten</b>.`);
    k.push(`Ter vergelijking: onderzoek naar wat verwilderde katten zelf vangen, komt uit op ruwweg de helft van de energie uit eiwit, iets minder dan de helft uit vet en maar een paar procent uit koolhydraten. ${es.c > 30 ? `Bij dit voer komt bijna een derde of meer uit koolhydraten. Dat is ver van wat een kat van nature eet.` : es.c < 12 ? 'Dit voer zit daar dicht bij in de buurt.' : 'Dit voer zit daar tussenin, zoals het meeste kattenvoer.'}`);
    if (p.stage === 'adult' && p.flags.includes('gesteriliseerd')) k.push(`Voor een gesteriliseerde kat let ik ook op de energiedichtheid: ${n.kcal100} kcal per 100 gram. ${nat ? '' : n.kcal100 > 380 ? 'Dat is aan de hoge kant voor een sterilised-voer; weeg de porties echt af.' : 'Dat is netjes laag.'}`);
    sec(`Waar komen de calorieën in ${esc(kort)} vandaan?`, k);
  }

  // 5. prijs
  const pr = [];
  if (p.p100) {
    const r = pctRank(f, (x) => x.p100, p.p100);
    const per10 = Math.round((10 / p.p100) * 100);
    if (r < 0.25) { pr.push(`Per 100 gram eiwit betaal je ${eur(p.p100)}. Dat is goedkoop, want bij ${vorm} betaal je gemiddeld ${eur(S.p100)}. Voor een tientje krijg je hier ongeveer ${per10} gram eiwit.`); out.pros.push(`Goedkoop eiwit: ${eur(p.p100)} per 100 g`); }
    else if (r > 0.75) { pr.push(`Per 100 gram eiwit betaal je ${eur(p.p100)}, terwijl je bij ${vorm} gemiddeld ${eur(S.p100)} betaalt. Voor een tientje krijg je ongeveer ${per10} gram eiwit. Je betaalt hier dus flink voor ${n.pDM >= S.pDM ? 'de kwaliteit' : 'het merk, niet voor extra eiwit'}.`); out.cons.push(`Duur eiwit: ${eur(p.p100)} per 100 g`); }
    else pr.push(`Per 100 gram eiwit betaal je ${eur(p.p100)}. Gemiddeld is dat bij ${vorm} ${eur(S.p100)}, dus dit zit er precies tussenin. Voor een tientje krijg je ongeveer ${per10} gram eiwit.`);
  }
  pr.push(`Per kilo kost dit voer ${eur(p.ppk)} in de voordeligste verpakking (${esc(p.best.shop)}, ${packLabel(p.best) || 'verpakking'}). Maar de prijs per kilo zegt weinig: voer met meer calorieën per hap heb je minder van nodig. Daarom reken ik altijd door naar de prijs per dag: <b>${eur(p.ppd)}</b>, of ${eur0(p.ppd * 30.4)} per maand. ${p.ppd < S.ppd * 0.8 ? `Dat is voordeliger dan het midden van ${eur(S.ppd)} per dag.` : p.ppd > S.ppd * 1.25 ? `Dat is duurder dan het midden van ${eur(S.ppd)} per dag.` : `Dat zit rond het midden van ${eur(S.ppd)} per dag.`}`);
  sec(`Is ${esc(kort)} zijn geld waard?`, pr);

  // 6. porties
  const kgs = [3, 4, 5, 6];
  out.portions = kgs.map((kg) => { const kcal = KCAL_DAY * Math.pow(kg / 4, 0.67); const gr = (kcal / n.kcal100) * 100; return { kg, gr: Math.round(gr), eiwit: Math.round(gr * n.protein / 100), ppd: p.ppk * gr / 1000 }; });

  // 7. voor welke kat
  const w = [];
  if (p.stage === 'kitten') w.push(`Dit voer is bedoeld voor kittens. Die groeien hard en hebben meer eiwit nodig dan volwassen katten. ${n.pDM >= 40 ? 'Met dit eiwitgehalte zit dat goed.' : 'Ik had voor een kitten liever iets meer eiwit gezien.'}`);
  if (p.stage === 'senior') w.push(`Dit voer is gemaakt voor oudere katten. Veel oudere katten verliezen spiermassa, dus minder eiwit is voor een gezonde senior meestal niet nodig. ${n.pDM >= S.pDM ? 'Dit voer bespaart daar gelukkig niet op.' : 'Dit voer zit onder het gemiddelde; heeft je senior geen nierproblemen, dan kan meer eiwit geen kwaad.'} Bij nierproblemen beslist je dierenarts.`);
  if (nat) w.push('Natvoer heeft een groot voordeel: je kat krijgt er veel water mee binnen. Katten drinken van zichzelf weinig, en dat is goed voor nieren en blaas.');
  else w.push('Geef je alleen brokken, zet dan altijd vers water neer en overweeg een fontein of een paar natte maaltijden per week. Katten drinken van zichzelf weinig.');
  if (p.flags.includes('dieet')) w.push('Dit is dieetvoer. Geef het alleen in overleg met je dierenarts; mijn score zegt niets over hoe goed het werkt bij een aandoening.');
  const sib = ALL.filter((x) => x.brand === p.brand && x.form === f && HASPAGE(x)).sort((a, b) => b.score.total - a.score.total);
  if (sib.length >= 3) { const i = sib.indexOf(p) + 1; w.push(`Van ${sib.length} soorten ${esc(p.brand)} ${vorm} waarvan ik het etiket ken, staat dit voer op plek ${i}. ${i === 1 ? `Het is dus de beste keus binnen ${esc(p.brand)}.` : `De best scorende is <a href="${purl(sib[0])}">${esc(sib[0].short)}</a> (${score(sib[0].score.total)}).`}`); }
  if (p.bolRank && p.bolRank <= 100) w.push(`Bij bol.com hoort dit voer bij de populairste ${vorm} (plek ${p.bolRank} in de categorie)${p.rating ? `, met een gemiddelde beoordeling van ${String(p.rating).replace('.', ',')} uit 5` : ''}. Populair betekent niet automatisch goed, maar het zegt wel dat veel katten het lusten.`);
  else if (p.rating) w.push(`Kopers op bol.com geven het gemiddeld een ${String(p.rating).replace('.', ',')} uit 5.`);
  w.push(noteFor(p) ? 'Mijn eigen ervaring met dit voer staat bovenaan. De rest van deze pagina is een automatische analyse van het etiket en de prijs. Of jouw kat het lust, merk je pas als je het probeert. Bouw nieuw voer altijd in een week op, dan went de maag eraan.' : 'Eerlijk is eerlijk: dit is een automatische analyse van het etiket en de prijs, geen test. Ik heb dit voer niet zelf aan mijn katten gegeven. Of jouw kat het lust, merk je pas als je het probeert. Bouw nieuw voer altijd in een week op, dan went de maag eraan.');
  sec(`Voor welke kat is ${esc(kort)} geschikt?`, w);

  const t = p.score.total, c = p.score;
  if (c.prijs < 4 && !out.cons.some((x) => /Duur eiwit/.test(x))) out.cons.push('Eiwit is relatief duur bij dit voer');
  if (c.prijs >= 7 && !out.pros.some((x) => /Goedkoop eiwit/.test(x))) out.pros.push('Veel eiwit voor je geld');
  out.verdict = c.eiwit >= 7 && c.prijs >= 6 ? 'Veel eiwit voor een eerlijke prijs. Dit is voer waar ik zelf niet lang over zou twijfelen.'
    : c.eiwit >= 7 && c.prijs < 4 ? 'Veel eiwit, dat is goed. Maar je betaalt er flink voor: per gram eiwit is dit duurder dan het meeste vergelijkbare voer.'
    : c.eiwit >= 7 ? 'Eiwitrijk voer voor een normale prijs. Een prima keuze.'
    : c.eiwit < 3.5 && c.prijs < 4 ? 'Weinig eiwit en ook nog duur per gram eiwit. Hier zou ik eerlijk gezegd voor iets anders kiezen.'
    : c.eiwit < 3.5 && lc && lc.firstGrain && lc.firstGrain <= 2 ? 'Granen vooraan en weinig eiwit. Het vult de bak, maar een vleeseter verdient beter.'
    : c.eiwit < 3.5 ? 'Voordelig, maar met weinig eiwit voor een vleeseter. Prima als budgetkeuze, niet als beste keuze.'
    : t >= 6.5 ? 'Degelijk voer zonder grote uitschieters, met een eerlijke verhouding tussen eiwit en prijs.'
    : 'Gemiddeld voer. Het doet wat het moet doen, maar voor hetzelfde geld vind je vaak meer eiwit.';
  out.pros = [...new Set(out.pros)].slice(0, 5); out.cons = [...new Set(out.cons)].slice(0, 5);
  return out;
}
const bar = (label, v, note) => `<div class="sbar"><span>${label}</span><i style="--v:${v * 10}%"></i><b>${score(v)}</b>${note ? `<small>${note}</small>` : ''}</div>`;

function productPage(pg) {
  const p = pg.prod, n = p.nut, r = review(p), sc = p.score, dieet = DIEET(p);
  if (dieet) r.verdict = 'Dit is veterinair dieetvoer. Het is gemaakt voor een aandoening en heeft daarom bewust een andere samenstelling dan gewoon voer. Ik geef het geen score: geef het alleen als je dierenarts het adviseert.';
  const shops = [...p.variants].sort((a, b) => (a.ppk ?? 1e9) - (b.ppk ?? 1e9));
  const seen = new Set();
  const offers = shops.filter((v) => { const k = v.shop + v.grams; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6);
  const alts = ALL.filter((x) => x !== p && x.form === p.form && HASPAGE(x) && x.stage === p.stage && x.score.total > sc.total && x.ppd && x.ppd <= p.ppd * 1.15).sort((a, b) => b.score.total - a.score.total).slice(0, 3);
  const head = `<section class="phead"><div class="wrap phead-in"><div class="phead-text"><!--crumbs--><p class="ptype">${formLabel[p.form]}${p.stage !== 'adult' ? ' · ' + stageLabel[p.stage] : ''} · ${esc(p.brand)}</p><h1>${esc(pg.h1)}</h1><p class="lead">${esc(r.verdict)}</p><p class="byline">${noteFor(p) ? `Met eigen notitie van <a href="${site.author.url}">Robin</a>` : `Automatische analyse volgens <a href="/hoe-wij-scoren/">de methode van Robin</a>`} · bijgewerkt ${nlDate(pg.updated || CHECKED)}</p></div><div class="prod-hero"><img src="${esc(p.image)}" alt="${esc(p.name)}" width="400" height="400" fetchpriority="high">${dieet ? '<div class="prod-score"><b>–</b><span>dieetvoer</span></div>' : `<div class="prod-score"><b>${score(sc.total)}</b><span>onze score</span></div>`}</div>${offers[0] ? `<div class="hero-buy"><p><span>Voordeligst nu</span><b>${eur(offers[0].price)}</b> bij ${esc(offers[0].shop)}${packLabel(offers[0]) ? ` · ${packLabel(offers[0])}` : ''} · ${eur(p.ppd)} per dag</p>${cta(p, offers[0], `Bekijk bij ${offers[0].shop}`, 'btn btn-buy')}${offers.length > 1 ? `<a class="hero-buy-all" href="#prijzen">Alle ${offers.length} prijzen vergelijken</a>` : ''}</div>` : ''}</div>${wave('wave-down', 'var(--creme)')}</section>`;
  const facts = `<dl class="facts"><div><dt>Eiwit in droge stof</dt><dd>${pct1(n.pDM)}</dd></div><div><dt>Prijs per 100 g eiwit</dt><dd>${p.p100 ? eur(p.p100) : '–'}</dd></div><div><dt>Prijs per dag</dt><dd>${eur(p.ppd)}</dd></div><div><dt>Per maand</dt><dd>${eur0(p.ppd * 30.4)}</dd></div><div><dt>Energie</dt><dd>±${n.kcal100} kcal/100 g</dd></div></dl>`;
  const bars = `<section class="scorecard"><h2>${esc(p.brand)} score: zo komt de ${score(sc.total)} tot stand</h2>${bar('Eiwit (40%)', sc.eiwit, pct1(n.pDM) + ' in droge stof')}${bar('Prijs per eiwit (25%)', sc.prijs, p.p100 ? eur(p.p100) + ' per 100 g eiwit' : '')}${bar('Koolhydraten (20%)', sc.kh, '±' + pct(n.nfeDM) + ' in droge stof')}${bar('Etiket (15%)', sc.etiket, firstIngredient(n.sam) ? 'eerste ingrediënt: ' + esc(firstIngredient(n.sam)) : 'samenstelling niet volledig bekend')}<p class="fine">Hoe ik reken lees je bij <a href="/hoe-wij-scoren/">hoe ik kattenvoer score</a>.</p></section>`;
  const tbl = `<div class="table-wrap"><table class="ttable"><caption>Analytische bestanddelen volgens het etiket</caption><thead><tr><td></td><th scope="col">Op het etiket</th><th scope="col">In droge stof</th></tr></thead><tbody>${[['Ruw eiwit', n.protein], ['Ruw vet', n.fat], ['Ruwe celstof', n.fiber], ['Ruwe as', n.ash]].map(([l, v]) => `<tr><th scope="row">${l}</th><td>${v == null ? 'niet vermeld' : pct1(v)}</td><td>${v == null ? '–' : pct1((v / (100 - n.moisture)) * 100)}</td></tr>`).join('')}<tr><th scope="row">Vocht</th><td>${pct1(n.moisture)}${n.moistureEstimated ? ' (geschat)' : ''}</td><td>–</td></tr><tr><th scope="row">Koolhydraten (berekend)</th><td>–</td><td>±${pct(n.nfeDM)}</td></tr></tbody></table></div>`;
  const sam = n.sam ? `<h2>Samenstelling van ${esc(p.short)}</h2><p class="sam">${esc(n.sam)}</p>` : '';
  const buy = `<h2 id="prijzen">${esc(p.brand)} ${p.form === 'nat' ? 'natvoer' : 'droogvoer'} kopen: prijzen</h2><div class="offers">${offers.map((v) => `<div class="offer"><span><b>${esc(v.shop)}</b> · ${packLabel(v) || 'verpakking'}</span><span>${eur(v.price)}${v.ppk ? ` <small>${eur(v.ppk)}/kg</small>` : ''}</span>${cta(p, v, 'Bekijk', 'btn btn-sm')}</div>`).join('')}</div><p class="fine">${(() => { const sh = new Set(offers.map((v) => v.shop)); return [sh.has('bol.com') && `bol.com: prijs van ${nlDate(CHECKED)}`, sh.has('Zooplus') && `Zooplus: prijs van ${nlDate(ZOO_DATE)}`].filter(Boolean).join(' · ') || `Prijzen van ${nlDate(CHECKED)}`; })()}. Wat de webshop zegt, is leidend. Partnerlinks: koop je via een knop, dan krijg ik een kleine vergoeding en betaal jij niets extra.</p>`;
  const altHtml = alts.length ? `<h2>Beter voor ongeveer hetzelfde geld</h2><p>Deze ${p.form === 'nat' ? 'natvoeders' : 'droogvoeders'} scoren hoger en kosten per dag niet meer dan ${eur(p.ppd * 1.15)}:</p>${grid(alts)}` : '';
  const note = noteFor(p);
  const noteHtml = note ? `<section class="note"><h2>Mijn ervaring met ${esc(p.short)}</h2>${String(note.tekst).trim().split(/\n\s*\n/).map((t) => `<p>${esc(t)}</p>`).join('')}${note.datum ? `<p class="fine">Geschreven op ${nlDate(note.datum)}.</p>` : ''}</section>` : `<p class="fine">Dit is een automatische analyse van het etiket en de prijs. Hoe die werkt, lees je bij <a href="/hoe-wij-scoren/">hoe ik kattenvoer score</a>.</p>`;
  const body = `<div class="prose">${noteHtml}${facts}${r.sections.map((x) => `<h2>${x.h}</h2>${x.ps.map((t) => `<p>${t}</p>`).join('')}`).join('')}<section class="verdict"><div class="verdict-score"><span class="ring-big">${dieet ? '–' : score(sc.total)}</span><small>${dieet ? 'geen score' : 'onze score'}</small></div><div><p class="verdict-line">${esc(r.verdict)}</p><div class="procon"><div><p class="procon-h">Pluspunten op het etiket</p><ul>${(r.pros.length ? r.pros : ['Compleet voer']).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div><div><p class="procon-h">Waar je op moet letten</p><ul>${(r.cons.length ? r.cons : ['Geen grote minpunten op het etiket']).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div></div></section>${dieet ? `<section class="scorecard"><h2>Waarom dit voer geen score krijgt</h2><p>Mijn score telt eiwit voor 40% mee. Dieetvoer voor bijvoorbeeld de nieren of de blaas heeft bewust minder eiwit, fosfor of magnesium, omdat dat bij die aandoening helpt. Met mijn score zou het daardoor onderaan staan, en dat zegt niets over hoe goed het werkt. De voedingswaarden en de prijs zie je hieronder wel. Lees ook <a href="/hoe-wij-scoren/">hoe ik kattenvoer score</a>.</p></section>` : bars}<h2>Hoeveel ${esc(p.short)} geef je per dag?</h2><p>Dit zijn startporties als je kat alleen dit voer eet, gerekend met ±${n.kcal100} kcal per 100 gram. Weeg af, en stuur bij als je kat aankomt of afvalt.</p><div class="table-wrap"><table class="ttable"><caption>Portie, eiwit en kosten per dag naar gewicht</caption><thead><tr><th scope="col">Gewicht kat</th><th scope="col">Gram per dag</th><th scope="col">Eiwit per dag</th><th scope="col">Kosten per dag</th></tr></thead><tbody>${r.portions.map((x) => `<tr><th scope="row">${x.kg} kg</th><td>${x.gr} g</td><td>${x.eiwit} g</td><td>${eur(x.ppd)}</td></tr>`).join('')}</tbody></table></div>${tbl}${sam}${buy}${altHtml}${sourcesHtml(pg)}<section class="related"><h2>Lees ook</h2><ul>${brandPageOf(p) ? `<li><a href="${brandPageOf(p)}">Mijn oordeel over ${esc(p.brand)}</a></li>` : ''}${(() => { const u = LIST_FOR(p); const r = pages.find((x) => x.slug === u); return r ? `<li><a href="${u}">${esc(r.h1 || r.title)}</a></li>` : ''; })()}<li><a href="/kattenvoer/">Alle kattenvoer met score</a></li><li><a href="/beste-eiwitrijk-kattenvoer/">Veel eiwit voor weinig geld</a></li><li><a href="/kennisbank/kattenvoer-etiket-lezen/">Zo lees je een etiket</a></li></ul></section></div>`;
  const sticky = offers[0] ? `<div class="stickybuy"><span><b>${eur(offers[0].price)}</b> bij ${esc(offers[0].shop)} · ${eur(p.ppd)} per dag</span>${cta(p, offers[0], 'Bekijk', 'btn btn-buy')}</div>` : '';
  return `${head}<div class="wrap content">${body}</div>${sticky}`;
}

// korte, eerlijke toelichting per gekozen product (in de je-vorm, als advies aan een vriend)
const hsh = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const pickV = (arr, seed) => arr[(Math.abs(Math.floor(seed)) >>> 0) % arr.length];
function uitleg(p, seed = 0) {
  if (!p.score || !p.nut) return '';
  const n = p.nut, f = p.form, S = SC[f]; if (!S) return '';
  const vorm = f === 'nat' ? 'natvoer' : 'droogvoer';
  const sd = (hsh(p.id) + seed) >>> 0;
  const lc = labelCheck(n.sam), claim = nameClaim(p.name);
  const plus = [], min = [];
  if (n.pDM >= S.pDM + 6) plus.push(pickV([`met ${pct1(n.pDM)} eiwit in droge stof zit het ruim boven het gemiddelde van ${pct(S.pDM)}`, `het eiwit is sterk: ${pct1(n.pDM)} in droge stof, waar het gemiddelde ${vorm} op ${pct(S.pDM)} blijft steken`, `je kat krijgt hier echt veel eiwit binnen, ${pct1(n.pDM)} als je het water wegrekent`], sd));
  else if (n.pDM >= S.pDM) plus.push(`het eiwit zit met ${pct1(n.pDM)} in droge stof net boven het gemiddelde`);
  else if (n.pDM >= S.pDM - 5) min.push(`het eiwit zit met ${pct1(n.pDM)} in droge stof net onder het gemiddelde van ${pct(S.pDM)}`);
  else min.push(pickV([`het eiwit blijft met ${pct1(n.pDM)} in droge stof duidelijk onder het gemiddelde van ${pct(S.pDM)}`, `het is mager qua eiwit, met ${pct1(n.pDM)} in droge stof`, `ik had voor een vleeseter meer eiwit gewild dan ${pct1(n.pDM)} in droge stof`], sd));
  if (p.p100 && p.p100 < S.p100 * 0.75) plus.push(pickV([`per 100 gram eiwit betaal je maar ${eur(p.p100)}`, `je krijgt veel eiwit voor je geld (${eur(p.p100)} per 100 gram eiwit)`, `het eiwit is goedkoop: ${eur(p.p100)} per 100 gram, tegen ${eur(S.p100)} gemiddeld`], (sd >>> 2)));
  else if (p.p100 && p.p100 > S.p100 * 1.4) min.push(`je betaalt ${eur(p.p100)} per 100 gram eiwit, flink meer dan de ${eur(S.p100)} die gemiddeld is`);
  if (n.nfeDM < 15) plus.push(`er zit weinig vulling in (±${pct(n.nfeDM)} koolhydraten)`);
  else if (n.nfeDM > 38) min.push(pickV([`met ±${pct(n.nfeDM)} koolhydraten zit er veel vulling in`, `ruim een derde van de droge stof is koolhydraat (±${pct(n.nfeDM)})`], (sd >>> 3)));
  if (lc && lc.firstGrain === 1) min.push(`er staat een graan op plek één van het etiket (“${esc(lc.top[0])}”)`);
  else if (meatFirst(n.sam) === true) plus.push(`er staat ${esc(firstIngredient(n.sam).toLowerCase())} vooraan op het etiket`);
  if (lc && lc.plant.length) min.push('een deel van het eiwit komt uit planten');
  if (!n.sam && OPEN_LABEL.test(p.brand)) min.push('de samenstelling is open, dus je weet niet precies welk vlees erin zit');
  if (claim && claim.min <= 4) min.push(claim.kind === 'smaak' ? `“smaak” in de naam betekent dat er nauwelijks ${esc(claim.w)} in hoeft te zitten` : `“met ${esc(claim.w)}” in de naam betekent maar minimaal 4%`);
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const join = (a) => a.length > 1 ? a.slice(0, -1).join(', ') + ' en ' + a[a.length - 1] : a[0];
  let t = `<b>${esc(p.short)}</b> (${esc(p.brand)}, score ${score(p.score.total)}). `;
  if (plus.length) t += cap(join(plus.slice(0, 2))) + '. ';
  if (min.length) t += pickV(['Wel even opletten, want ', 'Het minpunt is dat ', 'Eerlijk is eerlijk: ', 'Waar ik minder blij van word, is dat '], (sd >>> 4)) + join(min.slice(0, 2)) + '. ';
  t += pickV([`Voor een kat van 4 kilo ben je ongeveer ${eur(p.ppd)} per dag kwijt, zo'n ${eur0(p.ppd * 30.4)} per maand.`, `Reken op ${eur(p.ppd)} per dag, ofwel ${eur0(p.ppd * 30.4)} per maand voor één kat.`, `Per maand kost het je rond de ${eur0(p.ppd * 30.4)} (${eur(p.ppd)} per dag).`], (sd >>> 5));
  if (!plus.length && !min.length) t += ' Geen uitschieters naar boven of beneden, gewoon degelijk.';
  return `<p>${t} <a href="${purl(p)}">Bekijk de analyse</a>.</p>`;
}
const uitlegBlock = (xs, n, seed) => { const ps = xs.filter((p) => HASPAGE(p)).slice(0, n).map((p) => uitleg(p, seed)).filter(Boolean); return ps.length ? `<div class="uitleg">${ps.join('')}</div>` : ''; };
// ---------- markdown ----------
function md(src, page) {
  src = src.replace(/\[\[lijst ([^\]]+)\]\]/g, (_, a) => { const q = parseArgs(a); const xs = select(q); const nU = q.uitleg != null ? Number(q.uitleg) : (q.form === 'snack' ? 0 : 3); return '\n\n' + grid(xs, { pick: q.label }) + (nU ? '\n\n' + uitlegBlock(xs, nU, hsh(page && page.slug)) : '') + '\n\n'; });
  src = src.replace(/\[\[ranking (\w+)\]\]/g, (_, k) => '\n\n' + (RANK.tables[k] ?? `<!-- onbekende ranglijst ${k} -->`) + '\n\n');
  src = src.replace(/\[\[deals ?([^\]]*)\]\]/g, (_, a) => '\n\n' + dealsTable(parseArgs(a)) + '\n\n');
  src = src.replace(/\[\[dealinfo ?([^\]]*)\]\]/g, (_, a) => dealInfo(parseArgs(a)));
  src = src.replace(/\[\[calc\]\]/g, () => '\n\n' + calc() + '\n\n');
  src = src.replace(/\[\[budgettabel\]\]/g, () => '\n\n' + budgetTable() + '\n\n');
  src = src.replace(/\[\[merken\]\]/g, () => '\n\n' + brandGrid() + '\n\n');
  src = src.replace(/\[\[kortingmerken\]\]/g, () => '\n\n' + kortingMerken() + '\n\n');
  src = src.replace(/\[\[richtprijs ?([^\]]*)\]\]/g, (_, a) => '\n\n' + richtprijs(parseArgs(a)) + '\n\n');
  src = src.replace(/\[\[richtprijzen ?([^\]]*)\]\]/g, (_, a) => '\n\n' + richtprijzen(parseArgs(a)) + '\n\n');
  src = src.replace(/\[\[tegels\]\]/g, () => '\n\n' + tiles() + '\n\n');
  src = src.replace(/\[\[alleproducten\]\]/g, () => '\n\n' + allProducts() + '\n\n');
  src = src.replace(/\[\[scoretabel ([^\]]+)\]\]/g, (_, a) => '\n\n' + scoreTable(select(parseArgs(a))) + '\n\n');
  src = src.replace(/\[\[foto (\w+) "([^"]+)"\]\]/g, (_, k, alt) => '\n\n' + photo(k, alt) + '\n\n');
  src = src.replace(/\[\[band (\w+) "([^"]+)" "([^"]+)"(?: "([^"]+)")?\]\]/g, (_, k, t, txt, link) => '\n\n' + band(k, t, txt, link) + '\n\n');
  src = src.replace(/\[\[top ([^\]]+)\]\]/g, (_, a) => '\n\n' + topList(a) + '\n\n');
  src = src.replace(/\[\[mini ([^\]]+)\]\]/g, (_, a) => '\n\n' + miniList(a) + '\n\n');
  src = src.replace(/\[\[zakken ?([^\]]*)\]\]/g, (_, a) => '\n\n' + zakkenTabel(parseArgs(a)) + '\n\n');
  src = ptok(src);
  src = src.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? `{{${k}}}`);
  let html = marked.parse(src);
  html = html.replace(/<blockquote>([\s\S]*?)<\/blockquote>/g, (_, inner) => `<aside class="robin">${inner}<p class="robin-sign">Robin, baasje van Mila en Nala</p></aside>`);
  html = html.replace(/<table>([\s\S]*?)<\/table>/g, '<div class="table-wrap"><table class="ttable">$1</table></div>');
  return html;
}
const isoWeek = (d) => { const t = new Date(d); t.setUTCHours(0, 0, 0, 0); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };
// variabelen in teksten, altijd actueel uit de feed
const cheapest = (form) => FOOD.filter((p) => p.form === form && !p.flags.includes('aanvullend')).sort((a, b) => a.ppd - b.ppd)[0];
const vars = {
  aantal: nf(ALL.length), aantal_voer: nf(FOOD.length), aantal_droog: nf(T.droog.n), aantal_nat: nf(T.nat.n), aantal_merken: nf(new Set(ALL.map((p) => p.brand)).size),
  droog_goedkoop_dag: eur(T.droog.p10 * GRAMS_PER_DAY.droog / 1000), droog_mid_dag: eur(T.droog.p50 * GRAMS_PER_DAY.droog / 1000), droog_duur_dag: eur(T.droog.p90 * GRAMS_PER_DAY.droog / 1000),
  nat_goedkoop_dag: eur(T.nat.p10 * GRAMS_PER_DAY.nat / 1000), nat_mid_dag: eur(T.nat.p50 * GRAMS_PER_DAY.nat / 1000), nat_duur_dag: eur(T.nat.p90 * GRAMS_PER_DAY.nat / 1000),
  droog_mid_kg: eur(T.droog.p50), nat_mid_kg: eur(T.nat.p50),
  nat_mid_maand: eur0(T.nat.p50 * GRAMS_PER_DAY.nat / 1000 * 30.4), droog_mid_maand: eur0(T.droog.p50 * GRAMS_PER_DAY.droog / 1000 * 30.4),
  verschil_nat_droog: String(Math.round((T.nat.p50 * GRAMS_PER_DAY.nat) / (T.droog.p50 * GRAMS_PER_DAY.droog))),
  goedkoopste_droog_dag: eur(cheapest('droog').ppd), datum: nlDate(CHECKED),
  zooplus_datum: nlDate(ZOO_DATE), jaar: String(new Date(CHECKED).getFullYear()), week: String(isoWeek(CHECKED)), maand: new Date(CHECKED).toLocaleDateString('nl-NL', { month: 'long' }), rp_felix: (() => { const ks = FOOD.filter((p) => /felix/i.test(p.brand) && p.form === 'nat' && p.ppk && !p.flags.includes('aanvullend')).map((p) => p.ppk).sort((x, y) => x - y); return ks.length ? eur((ks[Math.floor(ks.length * 0.25)] * 85) / 1000) : ''; })(),
  aanvullend_aantal: nf(ALL.filter((p) => p.flags.includes('aanvullend')).length), graanvrij_aantal: nf(FOOD.filter((p) => p.flags.includes('graanvrij')).length),
};

// ---------- ranglijsten per categorie (src/rankings.mjs) ----------
const RANK = buildRankings(ALL, { HASPAGE, purl, esc, eur, pct, pct1, score, formLabel });
Object.assign(vars, RANK.vars);

// ---------- statistiek voor productteksten ----------
const med = (a) => { const b = a.filter((x) => x != null).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };
const SC = {};
for (const form of ['droog', 'nat']) {
  const xs = ALL.filter((p) => p.form === form && p.score);
  SC[form] = { n: xs.length, pDM: med(xs.map((p) => p.nut.pDM)), nfe: med(xs.map((p) => p.nut.nfeDM)), p100: med(xs.map((p) => p.p100)), ppd: med(xs.map((p) => p.ppd)), gpk: med(xs.map((p) => (p.nut.protein / p.nut.kcal100) * 100)) };
}
{
  const sc = ALL.filter((p) => p.score && (p.form === 'droog' || p.form === 'nat'));
  const lcs = sc.map((p) => labelCheck(p.nut.sam)).filter(Boolean);
  const nat = FOOD.filter((p) => p.form === 'nat');
  const blik = med(nat.filter((p) => /\bblik|\bcan\b|\bdosen?\b/i.test(p.name)).map((p) => p.ppk));
  const zak = med(nat.filter((p) => /zakje|pouch|maaltijdzak|portie/i.test(p.name)).map((p) => p.ppk));
  const ratios = [];
  for (const p of ALL.filter((x) => x.form === 'droog')) { const sm = p.variants.filter((v) => v.grams && v.grams <= 2500 && v.ppk), lg = p.variants.filter((v) => v.grams >= 7000 && v.ppk); if (sm.length && lg.length) ratios.push(Math.min(...lg.map((v) => v.ppk)) / Math.min(...sm.map((v) => v.ppk))); }
  const r = med(ratios);
  Object.assign(vars, {
    etiket_aantal: nf(sc.length), samenstelling_aantal: nf(lcs.length),
    granen_vooraan: nf(lcs.filter((l) => l.firstGrain && l.firstGrain <= 2).length), granen_vooraan_pct: pct(lcs.filter((l) => l.firstGrain && l.firstGrain <= 2).length / Math.max(1, lcs.length) * 100),
    plant_eiwit: nf(lcs.filter((l) => l.plant.length).length), plant_eiwit_pct: pct(lcs.filter((l) => l.plant.length).length / Math.max(1, lcs.length) * 100),
    weinig_eiwit: nf(sc.filter((p) => p.nut.pDM < 32).length), weinig_eiwit_pct: pct(sc.filter((p) => p.nut.pDM < 32).length / sc.length * 100),
    kh_hoog: nf(sc.filter((p) => p.nut.nfeDM > 35).length), kh_hoog_droog_pct: pct(sc.filter((p) => p.form === 'droog' && p.nut.nfeDM > 35).length / Math.max(1, SC.droog.n) * 100),
    eiwit_mid_droog: pct(SC.droog.pDM), eiwit_mid_nat: pct(SC.nat.pDM), kh_mid_droog: pct(SC.droog.nfe), kh_mid_nat: pct(SC.nat.nfe), p100_mid_droog: eur(SC.droog.p100), p100_mid_nat: eur(SC.nat.p100),
    max_korting: pct(Math.max(0, ...FOOD.filter((p) => p.score && p.score.total >= 6).map((p) => p.korting)) * 100),
    korting_aantal: nf(FOOD.filter((p) => p.korting >= 0.1).length), korting_goed: nf(FOOD.filter((p) => p.korting >= 0.1 && p.score && p.score.total >= 6).length),
    blik_kg: blik ? eur(blik) : '–', zak_kg: zak ? eur(zak) : '–', blik_verschil: blik && zak ? pct(Math.abs(1 - blik / zak) * 100) : '–', blik_goedkoper: blik && zak && blik < zak ? 'goedkoper' : 'duurder',
    groot_besparing: r ? pct((1 - r) * 100) : '–', groot_aantal: nf(ratios.length),
    groot_zakken: nf(FOOD.filter((p) => p.form === 'droog' && p.score && p.nut && p.variants.some((v) => v.in_stock !== false && v.grams >= 6000)).length),
    claim_met: nf(sc.filter((p) => { const c = nameClaim(p.name); return c && c.min <= 4; }).length),
  });
}
const pctRank = (form, key, v) => { const xs = ALL.filter((p) => p.form === form && p.score).map((p) => key(p)).sort((a, b) => a - b); let i = 0; while (i < xs.length && xs[i] < v) i++; return xs.length ? i / xs.length : 0.5; };
if (process.env.VARS) console.log(vars);
// productwaarden in teksten, altijd actueel uit de feed: {{p:product-id:veld}}
const BYID0 = Object.fromEntries(ALL.map((p) => [p.id, p]));
// oude verwijzingen blijven werken: de laatste 4-5 tekens van een product-id zijn een vaste hash van het product
const BYHASH = {};
for (const p of ALL) { const h = p.id.split('-').pop(); if (!BYHASH[h]) BYHASH[h] = p; }
const BYID = new Proxy(BYID0, { get: (t, id) => (typeof id === 'string' ? t[id] || BYHASH[id.split('-').pop()] : undefined) });
const PFIELD = { score: (p) => score(p.score.total), eiwit: (p) => pct(p.nut.pDM), eiwit1: (p) => pct1(p.nut.pDM), kh: (p) => pct(p.nut.nfeDM), dag: (p) => eur(p.ppd), maand: (p) => eur0(p.ppd * 30.4), kg: (p) => eur(p.ppk), naam: (p) => p.short || p.name, url: (p) => purl(p) };
const ptok = (t) => String(t).replace(/\{\{p:([\w-]+):(\w+)\}\}/g, (m, id, f) => { const p = BYID[id]; if (!p || !PFIELD[f]) { console.warn('onbekende producttoken', m); return m; } try { return PFIELD[f](p); } catch { console.warn('geen waarde voor', m); return m; } });
const subst = (t) => ptok(t).replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? `{{${k}}}`);
// ---------- grote zakken per formaat: [[zakken form=droog stage=adult minscore=6.5 mineiwit=40 n=4 katten=2]] ----------
// Rekent per verpakking en niet per product: de zak van 6 kilo en het dubbelpak van 2 x 10 kilo van hetzelfde voer
// zijn hier aparte regels. Per formaat de goedkoopste per kilo, één per merk.
// Ingedeeld op het gewicht van één zak, want dat bepaalt hoe lang hij open staat. Een dubbelpak van 2 x 6 kilo valt dus bij 5 tot 7 kilo.
const ZAK_KLASSEN = [['Zakken van 5 tot 7 kilo', 5000, 6999], ['Zakken van 7 tot 9 kilo', 7000, 9999], ['Zakken van 10 kilo en groter', 10000, Infinity]];
const zakNaam = (p) => String(p.short || p.name).replace(/\s*(dubbelpak|voordeelpak)\s*:?\s*$/i, '').split(', ')[0];
const zakGewicht = (v) => (v.units > 1 && v.unitG ? v.unitG : v.grams); // gewicht van één zak, ook bij een dubbelpak
const wekenOpen = (p, v, katten = 2) => Math.max(1, Math.round(zakGewicht(v) / (katten * (p.gpd || GRAMS_PER_DAY[p.form])) / 7));
function zakkenTabel(q) {
  const form = q.form || 'droog', katten = Number(q.katten || 2), n = Number(q.n || 4);
  const xs = FOOD.filter((p) => p.form === form && p.score && p.nut && !DIEET(p) && !p.flags.includes('aanvullend') && (!q.stage || p.stage === q.stage) && p.score.total >= Number(q.minscore || 0) && p.nut.pDM >= Number(q.mineiwit || 0));
  const kg = (g) => `${nf(+(g / 1000).toFixed(1))} kg`;
  const pak = (v) => (v.units > 1 && v.unitG ? `${v.units} x ${kg(v.unitG)}` : kg(v.grams));
  let rijen = 0;
  const body = ZAK_KLASSEN.map(([label, lo, hi]) => {
    const kand = xs.map((p) => ({ p, v: p.variants.filter((v) => v.in_stock !== false && v.price && v.ppk && v.grams && zakGewicht(v) >= lo && zakGewicht(v) <= hi).sort((a, b) => a.ppk - b.ppk)[0] })).filter((r) => r.v).sort((a, b) => a.v.ppk - b.v.ppk);
    const seen = new Set(); const top = kand.filter((r) => !seen.has(r.p.brand) && seen.add(r.p.brand)).slice(0, n);
    if (!top.length) return '';
    rijen += top.length;
    return `<tr class="tgroup"><th colspan="7" scope="colgroup">${esc(label)}</th></tr>` + top.map(({ p, v }) => `<tr><th scope="row">${esc(zakNaam(p))}</th><td>${pak(v)}</td><td>${eur(v.ppk)}</td><td>${pct(p.nut.pDM)}</td><td>${score(p.score.total)}</td><td>±${wekenOpen(p, v, katten)} weken</td><td><a href="${esc(affUrl(v, p))}" rel="sponsored nofollow noopener" target="_blank" data-out="${esc(p.id)}">${eur(v.price)} bij ${esc(v.shop)}</a></td></tr>`).join('');
  }).join('');
  if (!rijen) { console.warn('zakken: leeg', JSON.stringify(q)); return ''; }
  return `<div class="table-wrap"><table class="ttable rtable zakken"><caption>Grote zakken per formaat, per formaat de goedkoopste per kilo eerst. Prijzen van ${nlDate(CHECKED)}.</caption><thead><tr><th scope="col">Voer</th><th scope="col">Verpakking</th><th scope="col">Per kilo</th><th scope="col">Eiwit*</th><th scope="col">Score</th><th scope="col">Eén zak op met ${katten} katten</th><th scope="col">Prijs</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
// genummerde, redactionele toplijst: [[top id:Label|id:Label|...]] met live cijfers uit de feed
function topList(arg) {
  let cap = 'het beste droogvoer voor katten';
  arg = arg.replace(/^\s*"([^"]+)"\s*/, (_, c) => { cap = c; return ''; });
  const rows = arg.split('|').map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf(':'); const id = x.slice(0, i).trim(); const p = BYID[id]; if (!p || !p.score) { console.warn('top: onbekend of zonder score', id); return null; } return { p, label: x.slice(i + 1).trim() }; }).filter(Boolean);
  if (!rows.length) return '';
  return `<div class="table-wrap"><table class="ttable rtable toplist"><caption>Top ${rows.length}: ${esc(cap)}</caption><thead><tr><th scope="col">#</th><th scope="col">Voer</th><th scope="col">Score</th><th scope="col">Eiwit (ds)</th><th scope="col">Koolh. (ds)</th><th scope="col">Per dag</th><th scope="col"><span class="sr">Winkel</span></th></tr></thead><tbody>${rows.map(({ p, label }, i) => `<tr><td>${i + 1}</td><th scope="row"><a href="${purl(p)}">${esc(p.short || p.name)}</a><small>${esc(label)}</small></th><td><b class="sc">${score(p.score.total)}</b></td><td>${pct1(p.nut.pDM)}</td><td>±${pct(p.nut.nfeDM)}</td><td>${eur(p.ppd)}</td><td>${(() => { const os = shopOffers(p); return os.length > 1 ? os.map((v) => `<a class="tl-shop" href="${esc(affUrl(v, p))}" rel="sponsored nofollow noopener" target="_blank" data-out="${esc(p.id)}">${esc(v.shop)} ${eur(v.price)}${v.ppk ? ` <small>${eur(v.ppk)}/kg</small>` : ''}</a>`).join('') : cta(p, p.best, 'Bekijk', 'btn btn-buy'); })()}</td></tr>`).join('')}</tbody></table></div><p class="fine">Score, eiwit en koolhydraten in droge stof volgens het etiket, omgerekend met <a href="/hoe-wij-scoren/">mijn methode</a>. Prijs per dag voor een volwassen kat van 4 kilo die alleen dit voer eet, bij de goedkoopste verpakking in de feed. Prijzen van ${nlDate(CHECKED)}, de webshop is leidend.</p>`;
}
// ---------- pagina's laden ----------
function walk(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.md') ? [path.join(dir, e.name)] : []); }
const pages = walk(path.join(ROOT, 'content/pages')).map((f) => {
  const raw = fs.readFileSync(f, 'utf8');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const fm = yaml.load(m[1]);
  return { ...fm, body: m[2], source: path.relative(ROOT, f) };
});
// teksten voor automatische merkpagina's, volledig uit de etiketdata
function fillAuto(b) {
  const xs = ALL.filter((p) => new RegExp(b.match, 'i').test(p.brand));
  const sc = xs.filter(HASPAGE).sort((a, c) => c.score.total - a.score.total);
  const food = xs.filter((p) => FOOD.includes(p));
  const forms = ['droog', 'nat'].filter((f) => sc.some((p) => p.form === f));
  const m = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const st = Object.fromEntries(forms.map((f) => { const a = sc.filter((p) => p.form === f); return [f, { n: a.length, pDM: m(a.map((p) => p.nut.pDM)), nfe: m(a.map((p) => p.nut.nfeDM)), ppd: m(a.map((p) => p.ppd)), p100: m(a.map((p) => p.p100).filter(Boolean)) }]; }));
  const dieet = xs.filter((p) => p.flags.includes('dieet')).length / Math.max(1, xs.length);
  const lcs = sc.map((p) => labelCheck(p.nut.sam)).filter(Boolean);
  const grainTop = lcs.filter((l) => l.firstGrain && l.firstGrain <= 2).length;
  const plant = lcs.filter((l) => l.plant.length).length;
  const meatTop = sc.filter((p) => meatFirst(p.nut.sam) === true).length;
  const ppdAll = m(food.map((p) => p.ppd));
  const cls = forms.length ? (forms.map((f) => st[f].ppd / SC[f].ppd).reduce((a, x) => a + x, 0) / forms.length) : 1;
  b.price_class = cls < 0.8 ? 'Voordelig' : cls > 1.3 ? 'Premium' : 'Middenklasse';
  b.owner = b.owner || '–';
  const eiwitW = forms.map((f) => st[f].pDM - SC[f].pDM);
  const eiw = m(eiwitW);
  const vn = (f) => f === 'droog' ? 'droogvoer' : 'natvoer';
  b.verdict = eiw >= 5 && cls <= 1.1 ? `${b.name} geeft je meer eiwit dan gemiddeld zonder dat je er veel meer voor betaalt. Dat zie ik niet vaak.`
    : eiw >= 5 ? `${b.name} zit ruim boven het gemiddelde qua eiwit, en dat zie je terug in de prijs.`
    : eiw <= -5 ? `${b.name} zit onder het gemiddelde qua eiwit. ${cls < 0.9 ? 'Het is wel voordelig, maar je koopt vooral vulling.' : 'En goedkoop is het ook niet: hier betaal je vooral voor de naam.'}`
    : `${b.name} is gemiddeld op eiwit en ${cls < 0.9 ? 'voordelig in prijs' : cls > 1.2 ? 'aan de dure kant' : 'gemiddeld in prijs'}. Geen uitschieter, wel een eerlijke middenmoter.`;
  b.pros = []; b.cons = [];
  for (const f of forms) { const d = st[f].pDM - SC[f].pDM; if (d >= 3) b.pros.push(`${vn(f)[0].toUpperCase() + vn(f).slice(1)}: gemiddeld ${pct(st[f].pDM)} eiwit in droge stof (midden: ${pct(SC[f].pDM)})`); else if (d <= -3) b.cons.push(`${vn(f)[0].toUpperCase() + vn(f).slice(1)}: gemiddeld maar ${pct(st[f].pDM)} eiwit in droge stof`); }
  if (cls < 0.85) b.pros.push('Voordeliger per dag dan het gemiddelde'); if (cls > 1.3) b.cons.push('Duurder per dag dan het gemiddelde');
  if (meatTop && lcs.length) b.pros.push(`Bij ${meatTop} van de ${sc.length} etiketten staat vlees of vis vooraan`);
  if (grainTop) b.cons.push(`${grainTop}× granen bij de eerste twee ingrediënten`);
  if (plant) b.cons.push(`${plant}× plantaardig eiwit (gluten, soja) in de top van het etiket`);
  if (dieet > 0.4) b.cons.push('Veel dieetvoer: overleg met je dierenarts');
  if (!b.pros.length) b.pros.push('Compleet voer met bekende etiketgegevens');
  if (!b.cons.length) b.cons.push('Geen grote uitschieters op het etiket');
  const best = sc[0], cheap = [...sc].filter((p) => p.score.total >= 5).sort((a, c) => a.ppd - c.ppd)[0];
  b.seo_title = [`${b.name} kattenvoer | Is het goed? Etiket en prijs per dag`, `${b.name} kattenvoer | Eerlijk oordeel op etiket en prijs`, `${b.name} kattenvoer | Etiket en prijs per dag`, `${b.name} kattenvoer | Eerlijk oordeel`].find((x) => x.length <= 60) || `${b.name} kattenvoer`.slice(0, 60);
  const md0 = [
    `${b.name} kattenvoer: is het goed? Ik las ${sc.length} etiketten op eiwit in droge stof, granen, koolhydraten en prijs per dag, met een eerlijke score per product.`,
    `${b.name} kattenvoer: is het goed? Ik las ${sc.length} etiketten op eiwit, granen, koolhydraten en prijs per dag. Met score per product.`,
    `${b.name} kattenvoer: ${sc.length} etiketten gelezen op eiwit in droge stof, granen, koolhydraten en prijs per dag. Eerlijke score per product.`,
    `${b.name} kattenvoer: ${sc.length} etiketten doorgerekend op eiwit, granen en prijs per dag. Score per product.`,
  ];
  b.meta_description = md0.find((x) => x.length >= 120 && x.length <= 155) || md0.filter((x) => x.length <= 155).sort((x, y) => y.length - x.length)[0] || md0[3].slice(0, 152).replace(/\s\S*$/, '') + '…';
  b.lead = `${sc.length} etiketten van ${b.name}, automatisch naast de rest van de markt gelegd. Geen merkpraatjes, alleen wat erin zit en wat het kost.`;
  const lines = [];
  lines.push(`## Is ${b.name} kattenvoer goed?`, '');
  lines.push(`In de vergelijking staan ${xs.length} producten van ${b.name}. Van ${sc.length} daarvan ken ik de analytische bestanddelen, en die heb ik omgerekend naar droge stof. Zo vergelijk je eerlijk, ook tussen natvoer en brokken.`, '');
  for (const f of forms) { const s = st[f]; lines.push(`Het ${vn(f)} van ${b.name} (${s.n} soorten met etiket) bevat gemiddeld **${pct(s.pDM)} eiwit** in droge stof. Het midden van alle ${vn(f)} ligt op ${pct(SC[f].pDM)}. Aan koolhydraten reken ik gemiddeld ${pct(s.nfe)} uit, tegen ${pct(SC[f].nfe)} in de hele markt. ${s.pDM >= SC[f].pDM + 3 ? 'Meer eiwit dus, en dat is precies waar een kat iets aan heeft.' : s.pDM <= SC[f].pDM - 3 ? 'Minder eiwit dan gemiddeld. Het verschil wordt opgevuld met koolhydraten, en daar heeft een vleeseter weinig aan.' : 'Netjes in het midden.'}`, ''); }
  if (lcs.length) lines.push(`Bij ${lcs.length} producten kon ik de volledige samenstelling lezen. ${meatTop ? `Bij ${meatTop} daarvan staat een dierlijk ingrediënt op de eerste plek.` : 'Bij geen daarvan staat een benoemd dierlijk ingrediënt op de eerste plek.'} ${grainTop ? `Bij ${grainTop} staat een graan bij de eerste twee ingrediënten. Dat vind ik voor kattenvoer een slecht teken.` : 'Granen bovenaan heb ik niet gezien.'} ${plant ? `En ${plant} keer zie ik plantaardig eiwit, zoals maïsgluten of soja, hoog op het etiket. Dat krikt het eiwitpercentage op zonder dat er meer vlees in zit.` : ''}`, '');
  lines.push(`> ${eiw >= 5 ? `Bij ${b.name} zie ik wat ik graag zie: het eiwit zit boven het gemiddelde.` : eiw <= -5 ? `Bij ${b.name} zou ik verder kijken dan de verpakking. Het eiwit zit onder het midden, en dat is voor een kat het belangrijkste getal.` : `${b.name} is geen merk waar ik enthousiast of boos over word. Kies hier per product, niet op de merknaam.`}`, '');
  lines.push(`## Wat kost het per dag?`, '');
  for (const f of forms) { const s = st[f]; lines.push(`Voor een kat van 4 kilo die alleen ${b.name} ${vn(f)} eet, betaal je gemiddeld ${eur(s.ppd)} per dag (${eur0(s.ppd * 30.4)} per maand). Het midden van de markt ligt op ${eur(SC[f].ppd)} per dag.${s.p100 ? ` Per 100 gram eiwit betaal je gemiddeld ${eur(s.p100)}, tegen ${eur(SC[f].p100)} gemiddeld.` : ''}`, ''); }
  if (best) lines.push(`## Het beste volgens mijn score`, '');
  if (best) lines.push(`De hoogste score binnen ${b.name} haalt [${best.short}](${purl(best)}) met een ${score(best.score.total)}: ${pct1(best.nut.pDM)} eiwit in droge stof en ${eur(best.ppd)} per dag.${cheap && cheap !== best ? ` Wil je het voordeliger, kijk dan naar [${cheap.short}](${purl(cheap)}): ${eur(cheap.ppd)} per dag met een ${score(cheap.score.total)}.` : ''} Hoe ik score, lees je bij [hoe ik kattenvoer beoordeel](/hoe-wij-scoren/).`, '');
  if (dieet > 0.4) lines.push(`Veel van het ${b.name}-assortiment is dieetvoer voor katten met een aandoening. Mijn score kijkt naar eiwit, koolhydraten, etiket en prijs. Of dieetvoer werkt bij jouw kat, bepaal je samen met je dierenarts, niet met mijn score.`, '');
  lines.push(`## Hoe ik heb gerekend`, '');
  lines.push(`Ik wil eerlijk zijn over wat deze pagina wel en niet is. Ik heb niet alle ${xs.length} producten van ${b.name} zelf aan mijn katten gegeven. Wat ik wel heb gedaan: van elk product met een etiket de analytische bestanddelen omgerekend naar droge stof, de koolhydraten uitgerekend, de samenstelling gelezen waar die beschikbaar was en de prijs omgerekend naar wat het je per dag kost. Het cijfer bovenaan is het gemiddelde van die productscores, geen gevoel. Of jouw kat het lust, weet je pas als je het probeert.`, '');
  lines.push(`## Voor wie is het?`, '');
  lines.push(`${eiw >= 3 ? `${b.name} past bij je als je veel eiwit belangrijk vindt` : `${b.name} past bij je als je kat het graag eet en je een vertrouwd merk wilt`}${cls < 0.9 ? ' en op de kosten let.' : cls > 1.2 ? ' en er wat meer voor over hebt.' : '.'} Twijfel je, leg het dan naast [het beste kattenvoer van ${vars.jaar}](/beste-kattenvoer/) of [goedkoop kattenvoer dat wel deugt](/beste-goedkope-kattenvoer/). Nieuw voer bouw je in een week op, zie [overstappen op ander voer](/kennisbank/kat-overzetten-op-ander-voer/).`, '');
  b.body = lines.join('\n');
  b.faq = [
    { q: `Is ${b.name} kattenvoer goed?`, a: `${b.verdict} Ik baseer dat op ${sc.length} etiketten: eiwit in droge stof, koolhydraten, de samenstelling en de prijs per 100 gram eiwit.` },
    { q: `Wat kost ${b.name} kattenvoer per maand?`, a: `Gemiddeld ${ppdAll ? eur0(ppdAll * 30.4) : 'een onbekend bedrag'} per maand voor een kat van 4 kilo die alleen dit merk eet. De prijzen komen van bol.com en Zooplus en worden dagelijks bijgewerkt.` },
  ];
  return b;
}
for (const b of brands) if (b.auto) fillAuto(b);
// zoekwoord voor een productpagina: productnaam zonder gewicht, aantallen en losse woorden aan het eind
function prodKw(pr) {
  let x = pr.name.split(/\s+[-–|]\s+/).filter((seg, i) => i === 0 || !/kattenvoer|kattenbrok|natvoer|droogvoer|brokjes|brokken|natte voeding|\d|kat\b|multipack|voordeel/i.test(seg)).join(' - ').replace(/\s*-\s*\d+([.,]\d+)?\s*(x\b|kg\b|g\b|gr\b|gram\b|stuks\b|x\d).*$/i, '').replace(/\s+\d+\s*x\s*\d.*$/i, '').replace(/\s+\d+([.,]\d+)?\s*(kg|gr|gram|g)\b.*$/i, '').trim();
  for (let i = 0; i < 3; i++) x = x.replace(/[\s:;,&+–-]+$/, '').replace(/\s+(in|met|voor|en|van|de|het|op)$/i, '').trim();
  return x.length > 8 ? x : pr.name;
}
// merkpagina's uit brands.yaml
function brandMeta(b) {
  const xs = ALL.filter((p) => HASPAGE(p) && new RegExp(b.match || b.name, 'i').test(p.brand) && p.ppd);
  if (b.score == null) return b.meta_description;
  const sc0 = Number(b.score), oordeel0 = sc0 >= 7.5 ? 'goed voer' : sc0 >= 6 ? 'redelijk, maar niet alles is goed' : 'vaak zijn er betere keuzes';
  if (!xs.length) return [`${b.name} kattenvoer: ik geef het een ${score(sc0)}, ${oordeel0}. Ik rekende de etiketten door op eiwit en prijs per dag, en zeg welke ik zou kopen.`, `${b.name} kattenvoer: ik geef het een ${score(sc0)}, ${oordeel0}. Met mijn eerlijke oordeel op etiket en prijs.`].find((x) => x.length <= 155);
  const best = [...xs].sort((a, c) => c.score.total - a.score.total)[0];
  const nm = (() => { const ws = prodKw(best).replace(/[®™]/g, '').replace(/\s+[-–|].*$/, '').split(/\s+/); let out = ''; for (const w of ws) { if ((out + ' ' + w).trim().length > 32) break; out = (out + ' ' + w).trim(); } return out.replace(/[\s:;,&+–-]+$/, '') || best.brand; })();
  const sc = Number(b.score), oordeel = sc >= 7.5 ? 'goed voer' : sc >= 6 ? 'redelijk, maar niet alles is goed' : 'vaak zijn er betere keuzes';
  const k = `${b.name} kattenvoer`;
  const alts = [
    `${k}: ik geef het een ${score(sc)}, ${oordeel}. Mijn beste keuze is ${nm} voor ${eur(best.ppd)} per dag. ${xs.length >= 3 ? `Bekijk alle ${xs.length} varianten met prijs.` : 'Met prijzen per winkel.'}`,
    `${k}: ik geef het een ${score(sc)}, ${oordeel}. Mijn beste keuze is ${nm} voor ${eur(best.ppd)} per dag, met prijzen per winkel.`,
    `${k}: ik geef het een ${score(sc)}, ${oordeel}. Beste keuze: ${nm}, ${eur(best.ppd)} per dag.`,
    `${k}: een ${score(sc)}, ${oordeel}. Beste keuze: ${nm}.`,
  ];
  return alts.find((x) => x.length >= 120 && x.length <= 155) || alts.filter((x) => x.length <= 155).sort((a, c) => c.length - a.length)[0] || b.meta_description;
}
const BIMG = ['oranje', 'grijs', 'kom', 'likken', 'samen', 'bak', 'tabbies', 'senior', 'duo', 'poot'];
// Merken met genoeg producten met score krijgen een lijstpagina: H1 = zoekwoord, dan de top 10 op score.
const TOP_MIN = 8;
const brandTop = (b, extra = {}) => select({ brand: b.slug, sort: 'score', n: 400, permerk: 'nee', ...extra }).length;
function brandList(b) {
  const n = brandTop(b);
  if (b.auto || b.lijst === false || n < TOP_MIN) return {};
  const k = `${b.name} kattenvoer`;
  // de lijst gaat over voer voor een volwassen kat; kitten- en seniorvoer komt verderop aan bod
  const adult = brandTop(b, { stage: 'adult' }) >= TOP_MIN;
  return {
    synonyms: b.synonyms || [`${b.name} voer`, `${b.name} natvoer`, `${b.name} brokken`, `${b.name} droogvoer`, `voer van ${b.name}`], top10: b.top10 || `brand=${b.slug} sort=score permerk=nee mix=ja${adult ? ' stage=adult' : ''}`, waarom: 'algemeen', top10_kw: k, top_n: Math.min(10, adult ? brandTop(b, { stage: 'adult' }) : n), keuze: b.keuze,
    h1: b.h1_lijst || k,
    seo_title: b.seo_title_lijst || [`${k} {{jaar}} | Top {{top_n}} nagerekend, met prijs per dag`, `${k} {{jaar}} | Top {{top_n}} met prijs per dag`, `${k} | Top {{top_n}} met prijs per dag`, `${k} | Top {{top_n}}`].join(' || '),
    meta_description: b.meta_lijst || [
      `${k}: nu {{top1_soort}}, met {{top1_eiwit}} eiwit voor {{top1_dag}} per dag. Bekijk mijn top {{top_n}} met prijzen van bol.com en Zooplus, en welke soorten tegenvallen.`,
      `${k}: nu {{top1_soort}}, met {{top1_eiwit}} eiwit voor {{top1_dag}} per dag. Bekijk mijn top {{top_n}} met prijzen van bol.com en Zooplus.`,
      `${k}: nu {{top1_soort}}, met {{top1_eiwit}} eiwit voor {{top1_dag}} per dag. Bekijk mijn top {{top_n}} met prijzen.`,
    ].join(' || '),
    antwoord: b.antwoord_lijst || [
      `Het beste ${k} is nu {{top1_soort}}, met {{top1_eiwit}} eiwit als je het water wegrekent, voor {{top1_dag}} per dag.`,
      `Het beste ${k} is nu {{top1_soort}}, met {{top1_eiwit}} eiwit voor {{top1_dag}} per dag.`,
    ].join(' || '),
  };
}
for (const [bi, b] of brands.entries()) {
  pages.push({
    title: `${b.name} kattenvoer`, slug: `/merken/${b.slug}/`, template: 'review', brand: b.slug, primary_keyword: `${b.name} kattenvoer`,
    antwoord: b.antwoord || [`${b.name} krijgt van mij een ${score(b.score || 0)} op etiket, eiwit en prijs per dag.`, `${b.name} krijgt een ${score(b.score || 0)} op etiket, eiwit en prijs.`, `Mijn cijfer voor ${b.name}: een ${score(b.score || 0)}.`].find((x) => x.length <= 70),
    seo_title: b.seo_title, meta_description: brandMeta(b), h1: b.h1 || (b.auto ? `${b.name} kattenvoer: alle etiketten doorgerekend` : `${b.name} kattenvoer: mijn eerlijke oordeel`), lead: b.lead,
    // automatische merkpagina's blijven uit de index tot er een eigen oordeel in brands.yaml staat,
    // behalve de merken in site.yaml → merken_auto_index (haalden al klikken uit Google)
    index: !b.auto || AUTO_INDEX.has(b.slug),
    image: b.image || BIMG[bi % BIMG.length], image_alt: `Kat eet uit een voerbak, ter illustratie bij ${b.name} kattenvoer`, updated: CHECKED, published: '2026-11-18',
    breadcrumb: b.name, faq: b.faq, sources: ['fediaf'], body: b.body, source: 'content/brands.yaml',
    ...brandList(b),
  });
}

// ---------- aanbiedingspagina's per merk ----------
// Merken zonder handgeschreven aanbiedingspagina krijgen er automatisch een. Zoekwoord: aanbieding_kw uit brands.yaml
// (de vorm met het meeste zoekvolume), anders "<merk> kattenvoer aanbieding". In de index vanaf DEAL_MIN eerlijke deals.
const DEAL_MIN = 2;
const DEAL_PCT = 0.05; // vanaf 5% korting telt iets als aanbieding
const normKw = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '');
const brandDeals = (b) => { const re = new RegExp(b.match || b.name, 'i'); return FOOD.filter((p) => re.test(p.brand) && p.korting >= DEAL_PCT && p.kortingV && !p.flags.includes('aanvullend') && !p.flags.includes('dieet')); };
const dealPageFor = {};
for (const pg of pages) { if (!/aanbieding/.test(pg.primary_keyword || '')) continue; const b = brands.find((x) => !x.auto && normKw(pg.primary_keyword).startsWith(normKw(x.name))); if (b && !dealPageFor[b.slug]) dealPageFor[b.slug] = pg.slug; }
for (const [bi, b] of brands.entries()) {
  if (b.auto || dealPageFor[b.slug] || b.aanbieding === false) continue;
  const ds = brandDeals(b);
  const k = b.aanbieding_kw || `${b.name} kattenvoer aanbieding`;
  const sl = '/' + slug(k.replace(/&/g, ' ')) + '/';
  dealPageFor[b.slug] = sl;
  const n = ds.length, nat = ds.filter((p) => p.form === 'nat').length, droog = n - nat;
  const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const sc = ds.filter((p) => p.score); const goed = sc.filter((p) => p.score.total >= 6).length;
  const body = `## Is ${b.name} in de aanbieding de moeite waard?

${b.verdict || ''} Een korting maakt het voer niet beter of slechter, dus ik kijk eerst wat je kat er per dag van eet en pas daarna naar het percentage.

${n ? `Van de ${n === 1 ? 'deal' : `${n} deals`} in de lijst ${sc.length ? `ken ik bij ${sc.length} het etiket${goed ? `, en ${goed === 1 ? 'één daarvan scoort' : `${goed} daarvan scoren`} bij mij een 6 of hoger` : ', maar geen daarvan haalt bij mij een 6'}` : 'ken ik van geen enkele het volledige etiket, dus daar staat geen score bij'}.${droog && nat ? ` Het zijn ${droog} keer brokken en ${nat} keer natvoer.` : ''}` : `Vandaag staat er geen ${b.name} met echte korting bij bol.com of Zooplus. De lijst wordt elke nacht opnieuw opgebouwd, dus kijk gerust over een paar dagen nog eens.`}

## Hoe ik bepaal of een korting echt is

Een doorgestreepte prijs zegt weinig als je niet weet wat iets normaal kost. Daarom houd ik de prijzen elke dag bij, en een product komt pas in de lijst als het minstens 5% goedkoper is dan wat het de afgelopen dertig dagen meestal kostte. Een zak van 2 kilo met 30% korting die per kilo nog duurder is dan de gewone zak van 10 kilo laat ik ook weg.

Wil je inslaan, doe dat dan alleen met voer dat je kat al kent en lust. Natvoer kun je gerust voor een paar maanden meenemen, maar koop brokken in een zak die je binnen zes tot acht weken leeg hebt. Wat ik van het voer zelf vind, ook zonder korting, staat bij [mijn top 10 ${b.name} kattenvoer](/merken/${b.slug}/), en de kortingen van andere merken vind je bij [kattenvoer aanbiedingen van deze week](/beste-kattenvoer-aanbiedingen/).`;
  const bestShop = (() => { const c = {}; for (const p of ds) c[p.kortingV.shop] = (c[p.kortingV.shop] || 0) + 1; return Object.entries(c).sort((a, c2) => c2[1] - a[1])[0]?.[0]; })();
  pages.push({
    title: k, slug: sl, template: 'landing', primary_keyword: k.toLowerCase(), breadcrumb: `${b.name} aanbieding`,
    synonyms: [...new Set([`${b.name} aanbieding`, `${b.name} kattenvoer aanbieding`, `aanbieding ${b.name}`, `${b.name} korting`, `${b.name} natvoer aanbieding`, `${b.name} brokken aanbieding`].map((x) => x.toLowerCase()).filter((x) => x !== k.toLowerCase()))],
    h1: `${k} van deze week`, index: n >= DEAL_MIN,
    ...(n ? {
      antwoord: [`De beste ${k} van deze week is {{top1_soort}}: {{top1_korting}} korting, voor {{top1_dag}} per dag.`, `De beste ${k} van deze week is {{top1_soort}}, met {{top1_korting}} korting.`].join(' || '),
      seo_title: [`${k} van deze week | Tot {{top1_korting}} echte korting`, `${k} van deze week | Tot {{top1_korting}} korting`, `${k} deze week | Tot {{top1_korting}} korting`, `${k} deze week | Tot {{top1_korting}} echte korting`, `${k} | Tot {{top1_korting}} korting deze week`, `${k} | Tot {{top1_korting}} korting`].join(' || '),
      meta_description: (n === 1 ? [`${k}: deze week één echte deal bij bol.com en Zooplus, met {{top1_korting}} korting op {{top1_soort}}. Met prijs per dag en mijn score.`, `${k}: deze week één echte deal, {{top1_korting}} korting op {{top1_soort}}.`] : [`${k}: deze week {{deal_n}} echte deals bij bol.com en Zooplus, tot {{top1_korting}} korting. Nummer 1 is {{top1_soort}}, met mijn score erbij.`, `${k}: deze week {{deal_n}} echte deals, tot {{top1_korting}} korting. Nummer 1 is {{top1_soort}}, met mijn score erbij.`, `${k}: deze week tot {{top1_korting}} korting bij bol.com en Zooplus. Elke dag bijgewerkt, met prijs per dag en mijn score.`]).join(' || '),
    } : {
      antwoord: `Deze week is er geen ${b.name} met echte korting bij bol.com of Zooplus. Ik kijk elke nacht opnieuw.`,
      seo_title: [`${k} van deze week | Elke dag nagekeken`, `${k} deze week | Elke dag nagekeken`, `${k} | Elke dag de kortingen nagekeken`, `${k} | Kortingen van deze week`, `${k} | Elke dag nagekeken`].join(' || '),
      meta_description: [`${k}: elke nacht kijk ik bij bol.com en Zooplus of er echte korting op ${b.name} is. Met prijs per dag, mijn score en wat je beter laat liggen.`, `${k}: elke nacht kijk ik bij bol.com en Zooplus of er echte korting op ${b.name} is, met prijs per dag en mijn score.`].join(' || '),
    }),
    top10: `brand=${b.slug} korting=5 sort=korting permerk=nee`, deallijst: `brand=${b.slug} minscore=0 korting=5 n=60`, deal_label: b.name, top10_kw: `${b.name} aanbiedingen`, top_n: Math.max(1, Math.min(10, n)), waarom: 'korting', deal: b.slug,
    image: b.image || BIMG[(bi + 3) % BIMG.length], image_alt: `Kat bij een voerbak, ter illustratie bij ${k}`, updated: CHECKED, published: CHECKED,
    sources: ['zooplus_feed', 'bol_api', 'claims'], related: [`/merken/${b.slug}/`, '/beste-kattenvoer-aanbiedingen/', '/beste-goedkope-kattenvoer/', '/beste-kattenvoer-grootverpakking/'],
    faq: [
      { q: `Wanneer is ${b.name} in de aanbieding?`, a: `Bijna elke week is er wel ergens korting op ${b.name}, vaker op natvoer dan op brokken. Ik haal de prijzen van bol.com en Zooplus elke nacht op, dus wat hier staat is van ${nlDate(CHECKED)}.` },
      { q: `Waar is ${b.name} het goedkoopst?`, a: n ? `Deze week zie ik de meeste ${b.name}-deals bij ${bestShop}. Kijk wel naar de prijs per kilo: een grote zak zonder korting is soms goedkoper dan een kleine met korting.` : `Deze week heeft geen van beide winkels een echte korting op ${b.name}. Vergelijk dan de prijs per kilo van de grootste verpakking, die is meestal het voordeligst.` },
      { q: `Is ${b.name} in de aanbieding een goede koop?`, a: `Alleen als je kat het al eet. ${b.verdict || ''}`.trim() },
    ],
    body, source: 'content/brands.yaml',
  });
}

// ---------- aanbiedings-subpagina's per productlijn (content/aanbiedingen.yaml) ----------
const SUBDEALS = (() => { try { return yaml.load(fs.readFileSync(path.join(ROOT, 'content/aanbiedingen.yaml'), 'utf8')) || []; } catch (e) { console.warn('aanbiedingen.yaml:', e.message); return []; } })();
for (const [di, d] of SUBDEALS.entries()) {
  const q = parseArgs(d.query); const B = brandBySlug[q.brand]; const aanv = q.aanvullend === 'ja';
  const K = d.kw, rows = dealRows({ ...q, minscore: 0, korting: 5 }), n = rows.length;
  const rq = `${d.query} label="${d.label}"${d.eenheid ? ` eenheid=${d.eenheid}` : ''}${d.gram ? ` gram=${d.gram}` : ''}`;
  const parent = B && dealPageFor[B.slug];
  const fallback = !aanv && n < 3 ? `\n\nStaat er deze week weinig in de lijst, dan zijn dit de soorten die je per dag nu het minst kosten, met of zonder korting:\n\n[[lijst ${d.query} sort=ppd n=6 permerk=nee uitleg=0]]` : '';
  const body = `## Waar ik op let bij ${d.label} in de aanbieding

${String(d.intro || '').trim()}${fallback}

## Wat is een goede prijs?

[[richtprijs ${rq}]]

De folders van AH, Jumbo, PLUS en Kruidvat volg ik zelf niet. Reken de actieprijs om naar de prijs per kilo${d.eenheid ? ` of per ${d.eenheid}` : ''}, dan zie je in een paar seconden of je onder de richtprijs zit.

## ${aanv ? `Hoe ik ${d.label} zou geven` : `Welke ${d.label} zou ik pakken?`}

${aanv ? '' : `Los van de korting zijn dit de soorten die bij mij het hoogst scoren:\n\n[[mini ${d.query} sort=score n=3]]\n\n`}${String(d.advies || '').trim()}${B ? ` ${parent ? `Alle kortingen op ${B.name} staan bij [${B.name} aanbieding](${parent}), en m` : 'M'}ijn oordeel over het hele merk lees je bij [${B.name} kattenvoer](/merken/${q.brand}/).` : ' Alle kortingen van deze week staan bij [kattenvoer aanbiedingen](/beste-kattenvoer-aanbiedingen/).'}`;
  const meta = n === 1 ? [`${K}: deze week één echte deal, met {{deal_max}} korting. ${d.meta_staart || ''}`.trim(), `${K}: deze week één echte deal bij bol.com en Zooplus, met {{deal_max}} korting. Met de prijs per kilo en per dag.`, `${K}: deze week één echte deal, met {{deal_max}} korting en de prijs per dag.`] : n ? [`${K}: deze week {{deal_n}} echte deals, tot {{deal_max}} korting. ${d.meta_staart || ''}`.trim(), `${K}: deze week {{deal_n}} echte deals bij bol.com en Zooplus, tot {{deal_max}} korting.`] : [`${K}: ik kijk elke nacht bij bol.com en Zooplus of er echte korting is. ${d.meta_staart || ''}`.trim(), `${K}: elke nacht nagekeken bij bol.com en Zooplus. ${d.meta_staart || ''}`.trim(), `${K}: elke nacht nagekeken bij bol.com en Zooplus, met de prijs per kilo en per dag.`];
  pages.push({
    title: K, slug: d.slug, template: 'landing', primary_keyword: K.toLowerCase(), synonyms: d.synonyms || [], breadcrumb: K,
    h1: `${K} van deze week`, index: d.index !== false,
    antwoord: n ? (aanv ? `De beste ${K} van deze week is {{top1_soort}}, met {{top1_korting}} korting.` : [`De beste ${K} van deze week is {{top1_soort}}: {{top1_korting}} korting, voor {{top1_dag}} per dag.`, `De beste ${K} van deze week is {{top1_soort}}, met {{top1_korting}} korting.`].join(' || ')) : `Deze week zie ik geen ${d.label} met echte korting bij bol.com of Zooplus. Ik kijk elke nacht opnieuw.`,
    seo_title: (n ? [`${K} van deze week | Tot {{deal_max}} echte korting`, `${K} van deze week | Tot {{deal_max}} korting`, `${K} deze week | Tot {{deal_max}} korting`, `${K} | Tot {{deal_max}} korting deze week`, `${K} | Tot {{deal_max}} korting`] : [`${K} van deze week | Elke dag nagekeken`, `${K} | Elke dag de kortingen nagekeken`, `${K} | Kortingen van deze week`, `${K} | Elke dag nagekeken`]).join(' || '),
    meta_description: meta.join(' || '),
    top10: `${d.query}${aanv ? ' flag=aanvullend' : ''} korting=5 sort=korting permerk=nee`, top10_kw: `${d.label} aanbiedingen`, top_n: 10, waarom: 'korting',
    deallijst: `${d.query} minscore=0 korting=5 n=60`, deal_label: d.label,
    image: d.image || BIMG[di % BIMG.length], image_alt: `Kat bij een voerbak, ter illustratie bij ${K}`, updated: CHECKED, published: CHECKED,
    sources: ['zooplus_feed', 'bol_api', 'claims'], related: d.related || (parent ? [parent, `/merken/${q.brand}/`] : q.brand ? [`/merken/${q.brand}/`] : ['/beste-kattenvoer-aanbiedingen/']),
    faq: d.faq || [], body, source: 'content/aanbiedingen.yaml',
  });
  for (const from of d.link_from || []) { const fp = pages.find((x) => x.slug === from); if (fp) fp.related = [...new Set([...(fp.related || []), d.slug])]; }
  // de hoofdpagina van het merk linkt naar deze subpagina
  const pp = parent && pages.find((x) => x.slug === parent);
  if (pp) { pp.related = [...new Set([...(pp.related || []), d.slug])]; }
}

// productpagina's voor alles met etiketgegevens
const usedTitles = new Set(), usedIds = new Set(), usedH1 = new Set();
for (const pr of ALL) { let id = pr.id, i = 2; while (usedIds.has(id)) id = `${pr.id}-${i++}`; usedIds.add(id); pr.id = id; }
for (const pr of ALL.filter(HASPAGE)) {
  const kind = pr.form === 'nat' ? 'natvoer' : 'droogvoer';
  const kw = prodKw(pr);
  const s = score(pr.score.total), dag = pr.ppd ? eur(pr.ppd) : null;
  const kwC = kw.replace(/[®™]/g, '').replace(/\s+/g, ' ').trim();
  const cut = (x, n) => { if (x.length <= n) return x; let y = x.slice(0, n + 1).replace(/\s+\S*$/, ''); for (let i = 0; i < 3; i++) y = y.replace(/[\s:;,&+–-]+$/, '').replace(/\s+(in|met|voor|en|van|de|het|op|-)$/i, '').trim(); return y; };
  const dieet = DIEET(pr);
  const hooks = dieet ? [dag && `Dieetvoer, ${dag} per dag`, 'Dieetvoer, etiket en prijs'].filter(Boolean) : [dag && `Score ${s}, ${dag} per dag, is het goed?`, dag && `Score ${s} en ${dag} per dag, goed?`, dag && `Score ${s} en ${dag} per dag`, `Score ${s}, eerlijk doorgerekend`].filter(Boolean);
  let t = hooks.map((h) => `${kwC} | ${h}`).find((x) => x.length <= 60 && x.length >= 50) || hooks.map((h) => `${kwC} | ${h}`).find((x) => x.length <= 60);
  if (!t) { const h = hooks[hooks.length > 2 ? 2 : hooks.length - 1]; t = `${cut(kwC, 57 - h.length)} | ${h}`; }
  const kwT = cut(kwC, 40);
  // Dubbele titel: maak hem uniek met de verpakking, niet met een code. Pas als laatste redmiddel de code.
  if (usedTitles.has(t)) {
    const pk = packLabel(pr.best), tail = dieet ? 'Dieetvoer' : `Score ${s}`;
    const alts = [`${cut(kwC, 57 - tail.length - pk.length - 4)} ${pk} | ${tail}`, `${cut(kwC, 57 - tail.length - pk.length - kind.length - 5)} ${kind} ${pk} | ${tail}`, `${cut(kwC, 57 - tail.length - pk.length - pr.best.shop.length - 5)} ${pk} ${pr.best.shop} | ${tail}`];
    t = alts.find((x) => !usedTitles.has(x)) || `${cut(kwC, 40)} ${kind} (${pr.id.slice(-5)})`;
  }
  usedTitles.add(t);
  // Oordeel in de description: een zin met een cijfer van dit voer, geen vaste slotzin.
  const meervoud = kind === 'natvoer' ? 'natvoeders' : 'droogvoeders';
  const beter = dieet ? 0 : ALL.filter((x) => x !== pr && x.form === pr.form && x.stage === pr.stage && HASPAGE(x) && !DIEET(x) && x.score.total > pr.score.total && x.ppd && x.ppd <= pr.ppd * 1.15).length;
  const topPct = Math.max(1, Math.round((1 - pctRank(pr.form, (x) => x.score.total, pr.score.total)) * 100));
  const oordeel = dieet ? 'Dieetvoer: geef het alleen op advies van je dierenarts.'
    : pr.score.total >= 7 ? `Hoort bij de beste ${topPct}% ${kind} op mijn score.`
    : beter >= 3 ? `${beter} ${meervoud} scoren hoger voor ongeveer hetzelfde geld.`
    : pr.nut.pDM >= SC[pr.form].pDM ? `Eiwit boven het midden van ${pct(SC[pr.form].pDM)} bij ${kind}.`
    : `Eiwit onder het midden van ${pct(SC[pr.form].pDM)} bij ${kind}.`;
  const os = shopOffers(pr), o = os[0];
  const winkel = o ? `Nu het goedkoopst bij ${o.shop}${os.length > 1 ? ` (${os.length} winkels vergeleken)` : ''}.` : '';
  const winkel2 = o ? `Nu het goedkoopst bij ${o.shop}.` : '';
  const md = [];
  for (const kwM of [kwC, kwT]) for (const ew of [`met ${pct(pr.nut.pDM)} eiwit in droge stof`, `met ${pct(pr.nut.pDM)} eiwit`]) for (const w of [winkel, winkel2, 'Bekijk de prijs per winkel.', '']) md.push(`${kwM}: ${dieet ? 'dieetvoer' : `een ${s} van mij`}, ${ew}${dag ? ` voor ${dag} per dag` : ''}. ${oordeel} ${w}`.trim());
  md.push(`${kwT}: ${dieet ? 'dieetvoer' : `een ${s}`}, ${pct(pr.nut.pDM)} eiwit${dag ? `, ${dag} per dag` : ''}. ${oordeel}`);
  const d = md.find((x) => x.length >= 120 && x.length <= 155) || md.filter((x) => x.length <= 155).sort((a, b) => b.length - a.length)[0] || md[md.length - 1].slice(0, 152).replace(/\s\S*$/, '') + '…';
  // H1 uniek: bij een dubbele eerst de langere productnaam, dan met verpakking erbij
  const h1 = [`${kw}: ${kind} doorgerekend`, `${pr.short}: ${kind} doorgerekend`, `${pr.short} ${packLabel(pr.best)}: ${kind} doorgerekend`, `${pr.short} ${packLabel(pr.best)} (${pr.best.shop}): ${kind} doorgerekend`].find((x) => !usedH1.has(x)) || `${pr.name}: ${kind} doorgerekend`;
  usedH1.add(h1);
  pages.push({ title: kw, slug: purl(pr), template: 'product', prod: pr, primary_keyword: kw, seo_title: t, meta_description: d, h1, index: INDEX_PRODUCT(pr), breadcrumb: kw.length > 40 ? kw.slice(0, 38) + '…' : kw, updated: CHECKED, published: CHECKED, sources: ['fediaf', 'fediaf_label'], body: '', source: 'data/feed' });
}

// ---------- vaste opbouw: H1, top 10 in platte tekst, top 10 als kaarten, daarna de verdieping ----------
// frontmatter top10: een lijst-query ("form=droog sort=score"), "ranking=kitten" of "ids=id:Label|id:Label"
// compacte productlijst onder een H2: [[mini query]] of [[mini ranking=key n=3]] of [[mini ids=a,b]]
function miniList(arg) {
  const q = parseArgs(arg);
  let xs;
  if (q.ranking) xs = q.ranking.split('+').flatMap((k) => RANK.lists[k] || []);
  else if (q.ids) xs = q.ids.split(',').map((id) => BYID[id.trim()] || (console.warn('mini: onbekend', id), null)).filter(Boolean);
  else { xs = select({ ...q, n: 400, permerk: 'nee' }); if ((q.sort || 'ppd') === 'score') xs = tieRule(xs.sort((a, b) => b.score.total - a.score.total || a.ppd - b.ppd)); if (q.permerk === 'ja' || (q.permerk !== 'nee' && !q.brand)) { const seen = new Set(); xs = xs.filter((p) => !seen.has(p.brand) && seen.add(p.brand)); } }
  xs = xs.slice(0, Number(q.n || (q.ids ? 99 : 3)));
  if (!xs.length) { console.warn('mini: leeg', arg); return ''; }
  return `<ul class="mini">${xs.map((p) => { const bits = []; if (p.score) bits.push(DIEET(p) ? 'dieetvoer' : `score ${score(p.score.total)}`); if (p.score && p.nut) bits.push(`${pct(p.nut.pDM)} eiwit`); bits.push(p.ppd ? `${eur(p.ppd)} per dag` : eur(p.best.price)); const name = HASPAGE(p) ? `<a href="${purl(p)}">${esc(p.short || p.name)}</a>` : esc(p.short || p.name); return `<li>${name} <span>${bits.join(' · ')}</span></li>`; }).join('')}</ul>`;
}
const tieRule = (xs) => { const a = xs.slice(); let ch = true; while (ch) { ch = false; for (let k = 0; k < a.length - 1; k++) { const x = a[k], y = a[k + 1]; if (x.score && y.score && x.form === y.form && x.score.total - y.score.total <= 0.2001 && y.ppd < x.ppd) { a[k] = y; a[k + 1] = x; ch = true; } } } return a; };
const DEDUP_STOP = new Set(['cat', 'kat', 'katten', 'kattenvoer', 'kattenvoeding', 'whole', 'prey', 'natvoer', 'droogvoer', 'nat', 'droog', 'dubbelpak', 'multipack', 'kg', 'gram', 'g', 'x', 'met', 'in', 'en', 'de', 'het', 'van', 'purina', 'nestle']);
function top10Of(pg) {
  const spec = String(pg.top10 || '').trim();
  if (!spec) return null;
  let rows, mode;
  if (spec.startsWith('ranking=')) { mode = 'ranking'; rows = spec.slice(8).split('+').flatMap((k) => (RANK.lists[k.trim()] || (console.warn('top10: onbekende ranglijst', k), []))).map((x) => ({ p: x })); }
  else if (spec.startsWith('ids=')) { mode = 'ids'; rows = spec.slice(4).split('|').map((x) => { const i = x.indexOf(':'); const id = (i < 0 ? x : x.slice(0, i)).trim(); if (!BYID[id]) { console.warn('top10: onbekend product', id); return null; } return { p: BYID[id], label: i < 0 ? '' : x.slice(i + 1).trim() }; }).filter(Boolean); }
  else {
    const q = parseArgs(spec); mode = q.sort || 'ppd';
    let xs = select({ ...q, n: 400, permerk: 'nee' });
    if (mode === 'score') xs = tieRule(xs.sort((a, b) => b.score.total - a.score.total || a.ppd - b.ppd));
    if (q.permerk === 'ja' || (q.permerk !== 'nee' && !q.brand)) { const seen = new Set(); xs = xs.filter((p) => !seen.has(p.brand) && seen.add(p.brand)); }
    else {
      // ontdubbelen: dezelfde soort in een andere verpakking of met de woorden in een andere volgorde telt één keer
      const sig = (p) => { const bw = new Set(String(p.brand).toLowerCase().split(/[^a-z0-9à-ÿ]+/)); return new Set(String(p.short || p.name).toLowerCase().replace(/\b6\b/g, 'six').split(/[^a-z0-9à-ÿ]+/).filter((w) => w && !bw.has(w) && !DEDUP_STOP.has(w))); };
      const kept = [];
      for (const p of xs) { const a = sig(p); if (q.brand && !a.size) continue; if (kept.some((k) => k.form === p.form && (k.s.size ? [...a].every((w) => k.s.has(w)) || [...k.s].every((w) => a.has(w)) : false))) continue; kept.push({ p, s: a, form: p.form }); }
      xs = kept.map((k) => k.p);
      // gemengd: niet meer dan 6 van één soort (droog of nat) als beide genoeg voorkomen
      if (q.mix === 'ja') { const cap = Math.ceil(Number(pg.top_n || 10) * 0.6), c = {}; const forms = new Set(xs.slice(0, 40).map((p) => p.form)); if (forms.size > 1) xs = xs.filter((p) => (c[p.form] = (c[p.form] || 0) + 1) <= cap); }
    }
    rows = xs.map((x) => ({ p: x }));
  }
  const seen = new Set();
  rows = rows.filter((r) => !seen.has(r.p.id) && seen.add(r.p.id)).slice(0, Number(pg.top_n || 10));
  if (!rows.length) { console.warn('top10: geen producten voor', pg.slug); return null; }
  const xs = rows.map((r) => r.p);
  const cheap = xs.filter((x) => x.ppd).reduce((a, b) => (!a || b.ppd < a.ppd ? b : a), null);
  const prot = xs.filter((x) => x.score && x.nut).reduce((a, b) => (!a || b.nut.pDM > a.nut.pDM ? b : a), null);
  rows.forEach((r, i) => { if (!r.label) r.label = i === 0 ? 'Mijn nummer 1' : r.p === cheap ? 'Goedkoopst per dag' : r.p === prot ? 'Meeste eiwit' : ''; });
  rows.mode = mode;
  return rows;
}
// ---------- 'waarom deze?' per product, afhankelijk van waar de pagina over gaat ----------
const MST = (() => {
  const xs = ALL.filter((p) => p.score && (p.form === 'droog' || p.form === 'nat') && !p.flags.includes('dieet'));
  const md = (a) => { const s = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const out = {};
  for (const f of ['droog', 'nat']) { const a = xs.filter((p) => p.form === f); out[f] = { kcal: md(a.map((p) => p.nut.kcal100)), fat: md(a.map((p) => p.nut.fDM)), fib: md(a.map((p) => p.nut.fiber != null ? (p.nut.fiber / (100 - p.nut.moisture)) * 100 : null)), gpk: md(a.map((p) => (p.nut.protein / p.nut.kcal100) * 100)), ppk: md(a.map((p) => p.ppk)) }; }
  out.pM = md(xs.map((p) => perMcal(p.nut.p, p.nut.kcal100)).filter((v) => v && v >= 0.4));
  out.mg = md(xs.map((p) => mgPer100kcal(p.nut.mg, p.nut.kcal100)).filter(Boolean));
  return out;
})();
const WHY_BY_SLUG = { '/beste-goedkope-kattenvoer/': 'goedkoop', '/beste-eiwitrijk-kattenvoer/': 'eiwit', '/beste-kattenvoer-aanbiedingen/': 'korting', '/beste-kattenvoer-grootverpakking/': 'groot', '/beste-kattenvoer-gesteriliseerde-kat/': 'steri', '/beste-kattenvoer-gevoelige-maag/': 'gevoelig', '/beste-kattenvoer-nierproblemen/': 'nier', '/beste-urinary-kattenvoer/': 'urinary', '/beste-kittenvoer/': 'kitten', '/beste-kattenvoer-oudere-katten/': 'senior', '/beste-graanvrij-kattenvoer/': 'graanvrij', '/beste-hypoallergeen-kattenvoer/': 'hypo', '/beste-indoor-kattenvoer/': 'indoor', '/beste-kattenvoer-supermarkt/': 'supermarkt', '/beste-premium-kattenvoer/': 'premium' };
function whyFor(p, pg) {
  const n = p.nut, kind = pg.waarom || WHY_BY_SLUG[pg.slug] || 'algemeen';
  if (!n) return p.korting >= 0.1 && kind === 'korting' ? `Nu ${Math.round(p.korting * 100)}% goedkoper dan de normale prijs van ${eur(p.kortingV.price_old)}.` : '';
  const S = MST[p.form] || {}, A = SC[p.form] || {};
  const n1 = (x, d = 1) => Number(x).toFixed(d).replace('.', ',');
  const gpk = (n.protein / n.kcal100) * 100, fibDM = n.fiber != null ? (n.fiber / (100 - n.moisture)) * 100 : null;
  const pm = perMcal(n.p, n.kcal100), mg = mgPer100kcal(n.mg, n.kcal100), cap = n.ca && n.p ? n.ca / n.p : null;
  const cmp = (v, m, hi, lo) => (v > m ? hi : lo);
  switch (kind) {
    case 'goedkoop': return `Kost je ${eur(p.ppd)} per dag, waar je gemiddeld ${eur(A.ppd)} kwijt bent, en het etiket is toch goed voor een ${score(p.score.total)}.`;
    case 'eiwit': return `Voor 100 gram eiwit betaal je hier ${eur(p.p100)}, waar dat gemiddeld ${eur(A.p100)} is. En zonder het water is het ${pct1(n.pDM)} eiwit.`;
    case 'korting': return p.korting ? `Nu ${Math.round(p.korting * 100)}% goedkoper: ${eur(p.kortingV.price)} in plaats van ${eur(p.kortingV.price_old)}. Het voer zelf krijgt van mij een ${score(p.score.total)}.` : `Krijgt van mij een ${score(p.score.total)} en kost ${eur(p.ppd)} per dag.`;
    case 'groot': {
      // Per voer uitgerekend: wat de grote zak scheelt tegenover de kleine zak van hetzelfde voer, en hoe lang hij open staat.
      const vs = p.variants.filter((v) => v.in_stock !== false && v.grams && v.ppk);
      const gr = vs.filter((v) => v.grams >= 6000).sort((a, b) => a.ppk - b.ppk)[0] || p.best;
      const kl = vs.filter((v) => v.grams <= 2500).sort((a, b) => a.ppk - b.ppk)[0];
      const katten = Math.max(1, Math.ceil(zakGewicht(gr) / ((p.gpd || GRAMS_PER_DAY.droog) * 61)));
      const duur = katten <= 2 ? `Met twee katten is ${gr.units > 1 ? 'één zak' : 'de zak'} binnen twee maanden op.` : `${gr.units > 1 ? 'Eén zak' : 'De zak'} is binnen twee maanden op als er ${katten} katten van eten.`;
      if (kl && kl.ppk > gr.ppk * 1.05) return `${pct1(n.pDM)} eiwit zonder het water. In de verpakking van ${packLabel(gr)} betaal je ${eur(gr.ppk)} per kilo, in de kleine zak van ${packLabel(kl)} van hetzelfde voer ${eur(kl.ppk)}. Dat scheelt ${Math.round((1 - gr.ppk / kl.ppk) * 100)}%. ${duur}`;
      return `${pct1(n.pDM)} eiwit zonder het water, voor ${eur(gr.ppk)} per kilo in een verpakking van ${packLabel(gr)}. ${duur}`;
    }
    case 'steri': return `Met ${n.kcal100} kcal per 100 gram zit het ${cmp(n.kcal100, S.kcal, 'iets boven', 'onder')} het gemiddelde van ${Math.round(S.kcal)}, en je kat krijgt ${n1(gpk)} gram eiwit per 100 kcal.`;
    case 'gevoelig': return `Niet te vet (${pct1(n.fDM)} zonder het water, gemiddeld is ${pct(S.fat)})${fibDM != null ? ` en met weinig ruwe celstof (${pct1(fibDM)})` : ''}, dus licht voor de darmen.`;
    case 'nier': return pm ? `Er zit ${n1(pm, 2)} gram fosfor in per 1000 kcal, waar gewoon voer rond de ${n1(MST.pM)} gram zit. Geef dit alleen als je dierenarts het adviseert.` : 'Dit is nierdieetvoer, dus geef het alleen als je dierenarts dat adviseert.';
    case 'urinary': return mg ? `Bevat ${Math.round(mg)} mg magnesium per 100 kcal (gemiddeld is ${Math.round(MST.mg)})${p.form === 'nat' ? `, en met ${pct(n.moisture)} vocht krijgt je kat ook flink wat water binnen` : ''}.` : `Veel vocht, en van mij krijgt het een ${score(p.score.total)}.`;
    case 'kitten': return cap ? `Calcium en fosfor staan in een verhouding van ${n1(cap, 2)} op 1, precies goed voor een groeiende kat (tussen 1 en 1,5). En er zit ${pct1(n.pDM)} eiwit in.` : `${pct1(n.pDM)} eiwit om goed te groeien, voor ${eur(p.ppd)} per dag.`;
    case 'senior': return `Met ${n1(gpk)} gram eiwit per 100 kcal blijven de spieren op peil${pm ? `, en er zit ${n1(pm, 2)} gram fosfor in per 1000 kcal (gemiddeld ${n1(MST.pM)})` : ''}.`;
    case 'graanvrij': return `Geen granen en ook maar ±${pct(n.nfeDM)} koolhydraten zonder het water, waar gemiddeld ${pct(A.nfe)} in zit.`;
    case 'hypo': { const src = animalSources(n.sam) || []; return src.length === 1 ? `Volgens het etiket zit er maar één dierlijke eiwitbron in: ${src[0]}.` : `Krijgt van mij een ${score(p.score.total)} en kost ${eur(p.ppd)} per dag.`; }
    case 'indoor': return `Met ${n.kcal100} kcal per 100 gram (gemiddeld ${Math.round(S.kcal)}) is het niet te zwaar voor een kat die vooral binnen ligt.`;
    case 'supermarkt': return `${pct1(n.pDM)} eiwit voor ${eur(p.ppd)} per dag${p.score.open ? '. Wel met een open etiket, en daarom geef ik het nooit meer dan een 7' : ''}.`;
    case 'premium': return `${pct1(n.pDM)} eiwit en maar ±${pct(n.nfeDM)} koolhydraten. Het kost ${eur(p.ppd)} per dag, waar je gemiddeld ${eur(A.ppd)} betaalt.`;
    default: return `${pct1(n.pDM)} eiwit zonder het water (gemiddeld ${pct(A.pDM)}) en ±${pct(n.nfeDM)} koolhydraten, voor ${eur(p.ppd)} per dag.`;
  }
}
const ORDER_TXT = {
  score: 'Hoe hoger de score, hoe hoger in de lijst. Scoren twee soorten bijna hetzelfde, dan zet ik de goedkoopste eerst.',
  ppd: 'Wat je per dag het minst kost, staat bovenaan.',
  prijs: 'De laagste prijs staat bovenaan.',
  korting: 'De grootste korting staat bovenaan, maar ik neem alleen voer mee dat ook echt goed scoort.',
  p100: 'Bovenaan staat het voer waar je voor je geld het meeste eiwit krijgt.',
  eiwit: 'Het voer met het meeste eiwit staat bovenaan, gerekend zonder het water.',
  ranking: 'De volgorde komt uit mijn ranglijst voor deze categorie. Verderop lees je hoe ik die maak.',
  ids: 'Deze heb ik zelf uitgekozen, elk voor een andere situatie.',
};
function top10Html(pg) {
  const rows = pg._top10;
  if (!rows) return '';
  const kw = esc(pg.top10_kw || pg.primary_keyword);
  const line = (r, i) => { const p = r.p; const bits = []; if (p.score) bits.push(DIEET(p) ? 'dieetvoer' : `score ${score(p.score.total)}`); if (p.score && p.nut) bits.push(`${pct(p.nut.pDM)} eiwit`); bits.push(p.ppd ? `${eur(p.ppd)} per dag` : eur(p.best.price)); return `<li><a href="#top-${i + 1}">${esc(p.short || p.name)}</a>${r.label && i > 0 ? ` (${esc(r.label.charAt(0).toLowerCase() + r.label.slice(1))})` : ''}: ${bits.join(', ')}.</li>`; };
  const fine = (grid([rows[0].p]).match(/<p class="fine">[\s\S]*<\/p>$/) || [''])[0];
  const keuze = pg.keuze ? `<div class="keuze"><p class="keuze-kop">Mijn keuze</p>${marked.parse(subst(pg.keuze.replace(/\{\{(top1\w*|top_n)\}\}/g, (_, x) => pg._tv[x] ?? '')))}</div>` : '';
  const intro = pickV([
    `Dit is mijn top ${rows.length}, met de prijzen zoals ze op ${nlDate(CHECKED)} waren.`,
    `Hieronder staat mijn lijst. De prijzen heb ik op ${nlDate(CHECKED)} voor het laatst nagekeken.`,
    `Als ik vandaag moest kiezen, werd het een van deze ${rows.length}. De prijzen zijn van ${nlDate(CHECKED)}.`,
    `Dit zijn mijn ${rows.length} favorieten van dit moment, met de prijzen van ${nlDate(CHECKED)}.`,
  ], hsh(pg.slug));
  const qrow = (r, i) => { const p = r.p; const os = shopOffers(p); const list = os.length ? os : [p.best]; const o = list[0];
    const btns = list.map((v, j) => `<a class="qb${j === 0 ? ' is-cheap' : ''}" href="${esc(affUrl(v, p))}" rel="sponsored nofollow noopener" target="_blank" data-out="${esc(p.id)}"><b>${eur(v.price)}</b><span>bij ${esc(v.shop)}</span>${list.length > 1 && v.ppk ? `<small>${eur(v.ppk)}/kg</small>` : ''}</a>`).join('');
    return `<tr><td class="q-img"><span class="q-nr">${i + 1}</span><img src="${esc(p.image)}" alt="${esc(p.short || p.name)}" loading="lazy" width="64" height="64"></td><th scope="row">${rows.mode === 'korting' && p.korting ? `<span class="q-lbl q-deal">-${Math.round(p.korting * 100)}%${p.kortingV ? ` · was ${eur(p.kortingV.price_old)}` : ''}</span> ` : ''}${r.label ? `<span class="q-lbl">${esc(r.label)}</span>` : ''}<a href="#top-${i + 1}">${esc(p.short || p.name)}</a><small>${p.score && !DIEET(p) ? `<b class="q-sc">${score(p.score.total)}</b> ` : ''}${DIEET(p) ? '<b>Dieetvoer</b> · ' : ''}${esc(p.brand)} · ${formLabel[p.form]} · ${esc(packLabel(o) || '')}</small></th><td data-l="Score">${p.score && !DIEET(p) ? `<b class="sc">${score(p.score.total)}</b>` : DIEET(p) ? '<span class="fine">dieet</span>' : '–'}</td><td data-l="Per dag" class="q-dag">${p.ppd ? eur(p.ppd) : '–'}</td><td data-l="Totaal">${eur(o.price)}</td><td data-l="Per kilo">${o.ppk ? eur(o.ppk) : '–'}</td><td class="q-buy">${btns}</td></tr>`; };
  const quick = `<p class="q-intro">${esc(intro)} ${esc(rows.mode === 'korting' && !/minscore/.test(pg.top10 || '') ? 'De grootste echte korting staat bovenaan. Mijn score staat erbij, zodat je ziet of het voer ook zonder korting de moeite waard is.' : ORDER_TXT[rows.mode] || ORDER_TXT.score)}</p><div class="table-wrap"><table class="ttable qlist"><caption class="sr">Score, prijs per dag en winkel per product</caption><thead><tr><td></td><th scope="col">Voer</th><th scope="col">Score</th><th scope="col">Per dag</th><th scope="col">Totaal</th><th scope="col">Per kilo</th><th scope="col">Winkel</th></tr></thead><tbody>${rows.map(qrow).join('')}</tbody></table></div>`;
  const why = (r) => { const t = whyFor(r.p, pg); return t ? `<p class="why"><b>Waarom deze?</b> ${esc(t)}</p>` : ''; };
  return `<section class="top10" aria-labelledby="top10-kop">${quick}${fine}</section>${keuze}<section class="top10 top10-detail"><h2 id="top10-kop">Mijn top ${rows.length} ${kw} en wat ik eraan goed vind</h2>
<div class="pgrid top10-grid">${rows.map((r, i) => `<div class="top10-item" id="top-${i + 1}"><span class="top10-nr" aria-label="Plek ${i + 1}">${i + 1}</span>${card(r.p, { pick: r.label || undefined, why: why(r) })}</div>`).join('')}</div></section>`;
}
for (const p of pages) {
  if (!p.top10) continue;
  p._top10 = top10Of(p);
  // aanbiedingspagina's: cijfers uit dezelfde lijst als de tabel bovenaan
  const dl = p.deallijst ? dealRows(parseArgs(p.deallijst)) : null;
  const t = dl ? dl[0] : p._top10 && p._top10[0].p;
  if (!t) continue;
  const kort = (() => { const ws = String(t.short || t.name).replace(/[®™]/g, '').replace(/\s+[-–|].*$/, '').split(/\s+/); let out = ''; for (const w of ws) { if ((out + ' ' + w).trim().length > 22) break; out = (out + ' ' + w).trim(); } return out || t.brand; })();
  const soort = (() => { const bn = String(t.brand || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const rest = String(t.short || t.name).replace(/[®™]/g, '').replace(new RegExp('^' + bn + '\\b', 'i'), '').replace(/\s+-\s+/g, ' ').replace(/^[\s\-–:]+/, '').replace(/\b(kattenvoer|kattenbrokken|katten natvoer)\b\s*[-–]?\s*/gi, '').trim(); const ws = rest.split(/\s+/); let out = ''; for (const w of ws) { if ((out + ' ' + w).trim().length > 26) break; out = (out + ' ' + w).trim(); } out = out.replace(/[\s:;,&–-]+$/, '').replace(/\s+(in|met|voor|en|van|de|het|op)$/i, ''); return out ? (out.slice(0, 2).toLowerCase() === String(t.brand).slice(0, 2).toLowerCase() ? out : `${t.brand.replace(/^PURINA ONE$/i, 'Purina ONE')} ${out}`.replace(/\s+/g, ' ')) : kort; })();
  const tv = { top1_soort: soort, top1_merk: kort, top1_korting: t.korting ? Math.round(t.korting * 100) + '%' : '', top1: t.short || t.name, top1_score: t.score ? score(t.score.total) : '', top1_dag: t.ppd ? eur(t.ppd) : eur(t.best.price), top1_eiwit: t.nut ? pct(t.nut.pDM) : '', top_n: String(p._top10 ? p._top10.length : 0), top1_url: purl(t), deal_n: dl ? String(dl.length) : '', deal_max: dl && dl.length ? Math.round(Math.max(...dl.map((x) => x.korting)) * 100) + '%' : '' };
  p._tv = tv;
  for (const [k, lo, hi] of [['antwoord', 50, 170], ['seo_title', 45, 60], ['meta_description', 115, 155]]) if (typeof p[k] === 'string' && p[k].includes('||')) { const alts = p[k].split('||').map((x) => subst(x.trim().replace(/\{\{(top1\w*|top_n|deal_n|deal_max)\}\}/g, (_, y) => tv[y] ?? ''))); p[k] = alts.find((x) => x.length >= lo && x.length <= hi) || alts.filter((x) => x.length <= hi).sort((a, b) => b.length - a.length)[0] || alts[alts.length - 1]; }
  for (const k of ['seo_title', 'meta_description', 'lead', 'h1', 'antwoord']) if (typeof p[k] === 'string') p[k] = subst(p[k].replace(/\{\{(top1\w*|top_n|deal_n|deal_max)\}\}/g, (_, x) => tv[x] ?? ''));
  // meta binnen 155 tekens houden: eerst de productnaam inkorten, pas als laatste de slotzin weg
  const m0 = p.meta_description || '';
  if (m0.length > 155) {
    const words = tv.top1.split(/\s+/);
    let m = m0;
    for (let n = words.length - 1; n >= 2 && m.length > 155; n--) m = m0.replace(tv.top1, words.slice(0, n).join(' ').replace(/[\s\-–&,(]+$/, ''));
    if (m.length > 155) m = m.replace(/\s+[^.?!]*[.?!]$/, '');
    p.meta_description = m;
  }
}

for (const p of pages) if (p.deallijst) p.lead = dealCount(p);
// cijfers in titels, descriptions en intro's invullen (zodat ze met de feed meebewegen)
for (const p of pages) { for (const [k, lo, hi] of [['antwoord', 50, 170], ['seo_title', 50, 60], ['meta_description', 120, 155]]) if (typeof p[k] === 'string' && p[k].includes('||')) { const alts = p[k].split('||').map((x) => subst(x.trim())); p[k] = alts.find((x) => x.length >= lo && x.length <= hi) || alts.filter((x) => x.length <= hi).sort((a, b) => b.length - a.length)[0] || alts[alts.length - 1]; } for (const k of ['seo_title', 'meta_description', 'lead', 'h1', 'antwoord']) if (typeof p[k] === 'string' && p[k].includes('{{')) p[k] = subst(p[k]); }

// ---------- logo ----------
const logo = `<span class="logo" role="img" aria-label="Beste kattenvoer"><span class="lg-0" aria-hidden="true">beste</span><span class="lg-1" aria-hidden="true">KATTEN</span><span class="lg-2" aria-hidden="true">VOER</span></span>`;
const wave = (cls, fill) => `<svg class="wave ${cls}" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0h1440v38c-180 58-372 86-578 70C640 92 476 18 274 22 160 24 70 48 0 76z" fill="${fill}"/></svg>`;

// ---------- schema ----------
const crumbs = (p) => {
  if (p.slug === '/') return [];
  const parts = p.slug.split('/').filter(Boolean);
  const out = [{ name: 'Home', url: '/' }];
  let acc = '/';
  parts.forEach((s, i) => { acc += s + '/'; const pg = pages.find((x) => x.slug === acc); if (pg || i === parts.length - 1) out.push({ name: (pg && (pg.breadcrumb || pg.title)) || s, url: acc }); });
  return out;
};
const author = { '@type': 'Person', '@id': abs(site.author.url + '#persoon'), name: site.author.name, url: abs(site.author.url), jobTitle: 'Kattenbaasje en maker van Beste-kattenvoer.nl', sameAs: [site.author.tiktok].filter(Boolean) };
function productSchema(b, p) {
  const xs = ALL.filter((x) => new RegExp(b.match || b.name, 'i').test(x.brand) && x.ppk && x.inStock);
  const prices = xs.map((x) => x.best.price);
  return {
    '@type': 'Product', name: `${b.name} kattenvoer`, brand: { '@type': 'Brand', name: b.name }, image: xs[0] ? xs[0].image : imgUrl('kom'), description: b.meta_description,
    ...(prices.length ? { offers: { '@type': 'AggregateOffer', priceCurrency: 'EUR', lowPrice: Math.min(...prices).toFixed(2), highPrice: Math.max(...prices).toFixed(2), offerCount: xs.length } } : {}),
    ...(b.auto ? {} : { review: { '@type': 'Review', name: `${b.name} kattenvoer review`, positiveNotes: { '@type': 'ItemList', itemListElement: (b.pros || []).map((x, n) => ({ '@type': 'ListItem', position: n + 1, name: x })) }, negativeNotes: { '@type': 'ItemList', itemListElement: (b.cons || []).map((x, n) => ({ '@type': 'ListItem', position: n + 1, name: x })) }, reviewRating: { '@type': 'Rating', ratingValue: b.score, bestRating: 10, worstRating: 1 }, author: { '@type': 'Organization', name: 'Beste-kattenvoer.nl', url: site.url }, publisher: { '@type': 'Organization', name: 'Beste-kattenvoer.nl', url: site.url }, datePublished: isoDate(p.published || CHECKED), reviewBody: b.verdict } }),
  };
}
function schemaFor(p, bc) {
  const g = [
    { '@type': 'Organization', '@id': site.url + '/#org', name: 'Beste-kattenvoer.nl', url: site.url, logo: abs('/logo.png'), ...(site.contact?.email ? { email: site.contact.email } : {}), ...(site.contact?.legal_name ? { legalName: site.contact.legal_name } : {}), sameAs: [site.author.tiktok].filter(Boolean), founder: { '@id': abs(site.author.url + '#persoon') } },
    { '@type': 'WebSite', '@id': site.url + '/#website', url: site.url, name: 'Beste-kattenvoer.nl', inLanguage: 'nl-NL', publisher: { '@id': site.url + '/#org' } },
  ];
  if (bc.length) g.push({ '@type': 'BreadcrumbList', itemListElement: bc.map((b, i) => ({ '@type': 'ListItem', position: i + 1, name: b.name, item: abs(b.url) })) });
  // Over mij: de Person waar alle artikelen als auteur naar verwijzen
  if (p.template === 'about') g.push({ ...author, worksFor: { '@id': site.url + '/#org' }, mainEntityOfPage: abs(p.slug) });
  // Lijstpagina's en de homepage zijn verzamelpagina's, geen artikel
  if (['landing', 'home'].includes(p.template)) g.push({ '@type': 'CollectionPage', name: p.h1 || p.title, description: p.meta_description, datePublished: isoDate(p.published || CHECKED), dateModified: isoDate(p.updated || CHECKED), author, publisher: { '@id': site.url + '/#org' }, url: abs(p.slug), image: p.ogImage || (p.image ? imgUrl(p.image) : abs('/og-default.png')), inLanguage: 'nl-NL' });
  else if (['article', 'review', 'vergelijker'].includes(p.template) && !(p.template === 'review' && brandBySlug[p.brand]?.auto)) g.push({ '@type': 'Article', headline: p.h1 || p.title, description: p.meta_description, datePublished: isoDate(p.published || CHECKED), dateModified: isoDate(p.updated || CHECKED), author, publisher: { '@id': site.url + '/#org' }, mainEntityOfPage: abs(p.slug), image: p.template === 'product' ? p.prod.image : p.image ? imgUrl(p.image) : abs('/og-default.png'), inLanguage: 'nl-NL' });
  const fb = p.template === 'review' ? brandBySlug[p.brand] : p.featured ? brandBySlug[p.featured] : null;
  if (fb) g.push(productSchema(fb, p));
  if (p.template === 'product') {
    const pr = p.prod; const prices = pr.variants.map((v) => v.price);
    g.push({ '@type': 'Product', name: pr.name, image: pr.image, brand: { '@type': 'Brand', name: pr.brand }, ...(pr.ean ? { gtin13: pr.ean.padStart(13, '0') } : {}), description: p.meta_description,
      // geen Review-schema: dit is een automatische analyse, geen review door een persoon
      offers: { '@type': 'AggregateOffer', priceCurrency: 'EUR', lowPrice: Math.min(...prices).toFixed(2), highPrice: Math.max(...prices).toFixed(2), offerCount: pr.variants.length } });
  }
  if (p._top10 && p.slug !== '/beste-kattenvoer/') g.push({ '@type': 'ItemList', name: `Top ${p._top10.length} ${p.top10_kw || p.primary_keyword}`, itemListOrder: 'https://schema.org/ItemListOrderDescending', numberOfItems: p._top10.length, itemListElement: p._top10.map((r, i) => ({ '@type': 'ListItem', position: i + 1, name: r.p.short || r.p.name, url: abs(`${p.slug}#top-${i + 1}`) })) });
  if (p.slug === '/merken/') g.push({ '@type': 'ItemList', name: 'Kattenvoermerken beoordeeld', itemListElement: brands.map((b, i) => ({ '@type': 'ListItem', position: i + 1, name: `${b.name} kattenvoer`, url: abs(`/merken/${b.slug}/`) })) });
  if (p.slug === '/beste-kattenvoer/') g.push({ '@type': 'ItemList', name: 'Best scorend kattenvoer', itemListElement: ALL.filter(HASPAGE).sort((a, c) => c.score.total - a.score.total).slice(0, 10).map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.name })) });
  if (p.faq && p.faq.length) g.push({ '@type': 'FAQPage', mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: subst(f.a) } })) });
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': g });
}

// ---------- layout ----------
const css = fs.readFileSync(path.join(ROOT, 'src/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,])\s*/g, '$1');
const buildHash = Date.now().toString(36);
const googleTagId = String(site.google_tag || '').trim();
const googleTag = googleTagId ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${googleTagId}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${googleTagId}');</script>` : '';

function layout(p, main) {
  const bc = crumbs(p);
  const canonical = abs(p.slug);
  const robots = p.index === false ? 'noindex,follow' : 'index,follow,max-image-preview:large';
  const ogImg = p.ogImage || (p.template === 'product' ? p.prod.image : p.image ? imgUrl(p.image, 1200, 630) : abs('/og-default.png'));
  const nav = site.nav.map((n) => `<a href="${n.url}"${p.slug.startsWith(n.url) && n.url !== '/' ? ' aria-current="page"' : ''}>${esc(n.label)}</a>`).join('');
  const bcHtml = bc.length ? `<nav class="crumbs" aria-label="Kruimelpad"><ol>${bc.map((b, n) => n === bc.length - 1 ? `<li aria-current="page">${esc(b.name)}</li>` : `<li><a href="${b.url}">${esc(b.name)}</a></li>`).join('')}</ol></nav>` : '';
  return `<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${googleTag}<title>${esc(p.seo_title)}</title>
<meta name="description" content="${esc(p.meta_description)}">
<link rel="canonical" href="${canonical}">
<link rel="alternate" type="text/plain" href="/llms.txt" title="Samenvatting voor taalmodellen">
<meta name="robots" content="${robots}">
<meta property="og:type" content="${p.template === 'home' ? 'website' : 'article'}">
<meta property="og:title" content="${esc(p.seo_title)}">
<meta property="og:description" content="${esc(p.meta_description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(ogImg)}">
<meta property="og:locale" content="nl_NL">
<meta property="og:site_name" content="Beste-kattenvoer.nl">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#173F42">
${site.google_verification ? `<meta name="google-site-verification" content="${site.google_verification}">` : ''}
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/work-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preconnect" href="https://images.unsplash.com">
<link rel="preconnect" href="https://media.zooplus.com">
<style>${css}</style>
<script type="application/ld+json">${schemaFor(p, bc)}</script>
</head>
<body class="t-${p.template}">
<a class="skip" href="#inhoud">Naar de inhoud</a>
<script>(function(){var b=document.body,t=0;function f(){var s=window.scrollY>90;if(s!==t){t=s;b.classList.toggle('is-scrolled',s);}}addEventListener('scroll',f,{passive:true});f();document.addEventListener('click',function(e){var d=document.querySelector('.mobile-nav[open]');if(d&&!d.contains(e.target))d.removeAttribute('open');});})();</script>
<div class="topbar" role="note"><div class="wrap"><span>Prijzen van bol.com (elke nacht) en Zooplus (${new Date(ZOO_DATE).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })})</span><span>Gemaakt door Robin, baasje van Mila en Nala</span><span>Partnerlinks: jij betaalt niets extra, merken kopen geen plek</span></div></div>
<header class="site-header"><div class="wrap"><div class="header-pill">
<a class="brand" href="/" aria-label="Beste kattenvoer, naar home">${logo}</a>
<nav class="main-nav" aria-label="Hoofdmenu">${nav}</nav>
<a class="head-cta" href="/kattenvoer-vergelijken/">Vergelijk</a>
<details class="mobile-nav"><summary aria-label="Menu openen"><svg class="i-open" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><svg class="i-close" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></summary><nav aria-label="Mobiel menu">${nav}<a class="mnav-cta" href="/kattenvoer-vergelijken/">Kattenvoer vergelijken</a></nav></details>
</div></div></header>
<main id="inhoud">
${main.replace('<!--crumbs-->', bcHtml)}
</main>
<footer class="site-footer">${wave('wave-foot', 'var(--petrol)')}<div class="foot-in"><div class="wrap footer-grid">
<div><a class="brand" href="/" aria-label="Beste kattenvoer, naar home">${logo}</a><p>Van een kattenbaasje, voor kattenbaasjes. Gemaakt door <a href="${site.author.url}">Robin</a>, baasje van Mila en Nala. Ik vergelijk op etiket, prijs per kilo en prijs per dag. Ik test niet in een lab.</p><p><a href="${site.author.tiktok}" rel="me noopener" target="_blank">TikTok ${esc(site.author.tiktok_handle)}</a></p></div>
${site.footer.map((c) => `<nav aria-label="${esc(c.title)}"><b>${esc(c.title)}</b>${c.links.map((l) => `<a href="${l.url}">${esc(l.label)}</a>`).join('')}</nav>`).join('')}
</div><div class="wrap footer-fine">Prijzen en voorraad uit de productfeeds van de webshops, bijgewerkt op ${nlDate(CHECKED)}. De webshop is altijd leidend. Knoppen naar webshops zijn partnerlinks: koop je iets, dan krijg ik een kleine vergoeding en betaal jij niets extra. Foto’s via Unsplash, productfoto’s van de webshops. Beste-kattenvoer.nl is een website van Bunt Digital.</div></div></footer>
${/data-widget=/.test(main) ? `<script src="/assets/app.js?v=${buildHash}" defer></script>` : ''}
</body>
</html>`;
}

// ---------- bouwstenen ----------
const heroImg = (k, alt, cls = 'hero-photo') => `<figure class="${cls}"><img src="${imgUrl(k, 1100, 1100)}" srcset="${imgUrl(k, 600, 600)} 600w, ${imgUrl(k, 1100, 1100)} 1100w" sizes="(max-width: 860px) 100vw, 46vw" alt="${esc(alt)}" width="1100" height="1100" fetchpriority="high"></figure>`;
const byline = (p) => `<p class="byline">Door <a href="${site.author.url}">Robin</a> · ${p._top10 ? `prijzen van ${nlDate(CHECKED)}` : `bijgewerkt ${nlDate(p.updated || CHECKED)}`}</p>`;
const faqHtml = (p) => p.faq && p.faq.length ? `<section class="faq"><h2>Vragen van andere kattenbaasjes</h2>${p.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(subst(f.a))}</p></details>`).join('')}</section>` : '';
const sourcesHtml = (p) => { const ks = [...new Set(['bol_api', 'zooplus_feed', ...(p.sources || []).filter((k) => k !== 'plein_feed')])].filter((k) => extSources[k]); return ks.length ? `<section class="sources"><h2>Waar ik dit vandaan heb</h2><ul>${ks.map((k) => `<li><a href="${extSources[k].url}"${extSources[k].url.startsWith('http') ? ' rel="noopener" target="_blank"' : ''}>${esc(extSources[k].title.replace('{datum}', nlDate(k === 'zooplus_feed' ? ZOO_DATE : CHECKED)))}</a></li>`).join('')}</ul></section>` : ''; };
const related = (p) => p.related && p.related.length ? `<section class="related"><h2>Lees ook</h2><ul>${p.related.map((u) => { const r = pages.find((x) => x.slug === u); return r ? `<li><a href="${u}">${esc(r.breadcrumb || r.h1 || r.title)}</a></li>` : ''; }).join('')}</ul></section>` : '';

// kort antwoord onder de H1: het zoekwoord vooraan (vet), dan het antwoord zelf
const LOWER_START = /^(Kies|Minder|Graanvrij|Speciaal|Prima|Dental|Een|Blik|Genoeg|Elk|De|Dat|Veel|Soms|Vocht|Beter|Het|Voor|Compleet|Weinig|Nu|Ik|Filter|Geen|Eiwit|Etiket|Meng|Kijk|Reken|Allebei|Mijn|Kattenvoer)\b/;
function antwoordHtml(p) {
  return `<p class="antwoord">${esc(p.antwoord)}</p>`;
}
function pageHead(p, opts = {}) {
  return `<section class="phead${opts.dark ? ' is-dark' : ''}${p._top10 ? ' has-top' : ''}"><div class="wrap phead-in">
<div class="phead-text"><!--crumbs--><h1>${esc(p.h1 || p.title)}</h1>${p.antwoord ? antwoordHtml(p) : ''}${p.lead ? `<p class="lead">${esc(p.lead)}</p>` : ''}${p.template !== 'page' && p.template !== 'contact' ? byline(p) : ''}${opts.extra || ''}</div>
${p.image ? heroImg(p.image, p.image_alt || p.h1) : ''}</div>${wave('wave-down', 'var(--creme)')}</section>`;
}

// extra analyse per merk, volledig uit de etiketdata (voor alle merkpagina's)
function brandAnalysis(b, hasTop = false) {
  const re = new RegExp(b.match || b.name, 'i');
  const xs = ALL.filter((p) => re.test(p.brand));
  const sc = xs.filter(HASPAGE).sort((a, c) => c.score.total - a.score.total);
  if (!sc.length) return '';
  const seed = hsh(b.slug);
  const m = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const vn = (f) => f === 'droog' ? 'droogvoer' : 'natvoer';
  const out = [];
  if (!b.auto) {
    out.push(`<h2>${esc(b.name)} kattenvoer in cijfers</h2>`);
    for (const f of ['droog', 'nat']) {
      const a = sc.filter((p) => p.form === f); if (!a.length) continue;
      const pd = m(a.map((p) => p.nut.pDM)), kh = m(a.map((p) => p.nut.nfeDM)), pp = m(a.map((p) => p.ppd)), hi = a.filter((p) => p.nut.pDM >= SC[f].pDM).length;
      out.push(`<p>Van ${a.length} soorten ${esc(b.name)} ${vn(f)} ken ik het etiket. Gemiddeld zit er <b>${pct(pd)} eiwit</b> in de droge stof, tegen ${pct(SC[f].pDM)} voor al het ${vn(f)} in mijn vergelijking. ${hi} van de ${a.length} zitten op of boven dat midden. Aan koolhydraten reken ik gemiddeld ${pct(kh)} uit (midden: ${pct(SC[f].nfe)}). Voor een kat van 4 kilo kost het je gemiddeld ${eur(pp)} per dag, terwijl het midden op ${eur(SC[f].ppd)} ligt. ${pd >= SC[f].pDM + 3 && pp <= SC[f].ppd ? 'Meer eiwit voor minder geld dan gemiddeld: daar word ik blij van.' : pd >= SC[f].pDM + 3 ? 'Je krijgt meer eiwit, maar je betaalt er ook meer voor.' : pd <= SC[f].pDM - 3 ? 'Het eiwit blijft achter bij de rest van de markt. Daar zou ik bij dit merk het meest op letten.' : 'Qua eiwit is het een middenmoter.'}</p>`);
    }
  }
  const top = sc.slice(0, 3);
  if (!hasTop) out.push(`<h2>Mijn favorieten</h2><p>Als een vriend me vraagt welk ${esc(b.name)}-voer hij moet pakken, noem ik deze ${top.length === 1 ? 'ene' : top.length}. Ik kijk daarbij naar mijn score, dus naar eiwit, koolhydraten, etiket en wat je per gram eiwit betaalt.</p>${top.map((p) => uitleg(p, seed)).join('')}`);
  const bottom = sc.length >= 6 ? sc.slice(-2).reverse() : [];
  if (bottom.length) out.push(`<h2>Wat ik zou laten staan</h2><p>De twee laagste scores binnen ${esc(b.name)} zijn een ${score(bottom[0].score.total)} en een ${score(bottom[1].score.total)}, tegen een ${score(sc[0].score.total)} voor de beste soort. Je kat komt er niets op tekort, want ze zijn compleet, maar voor hetzelfde geld haal je binnen dit merk meer uit het etiket.</p>${bottom.map((p) => uitleg(p, seed + 7)).join('')}`);
  // levensfase en doel
  const seg = [['kitten', (p) => p.stage === 'kitten', 'kittens'], ['senior', (p) => p.stage === 'senior', 'oudere katten'], ['steri', (p) => p.flags.includes('gesteriliseerd'), 'gesteriliseerde katten'], ['gevoelig', (p) => p.flags.includes('gevoelig'), 'katten met een gevoelige maag']]
    .map(([k, fn, l]) => { const a = sc.filter(fn); return a.length ? `voor ${l} ${a.length === 1 ? 'is er één soort' : `zijn er ${a.length}`} (beste: <a href="${purl(a[0])}">${esc(a[0].short)}</a>, ${score(a[0].score.total)})` : null; }).filter(Boolean);
  if (seg.length) out.push(`<h2>Voor kittens, senioren en gesteriliseerde katten</h2><p>Binnen ${esc(b.name)} zie ik verschillende lijnen. Met etiketgegevens: ${seg.join('; ')}. ${sc.some((p) => p.stage === 'kitten') ? 'Geef je een kitten, kies dan echt voor kittenvoer: dat heeft meer energie en meer eiwit voor de groei.' : 'Kittenvoer met etiket heb ik bij dit merk niet gevonden; voor een kitten kun je dan beter bij een ander merk kijken.'} ${sc.some((p) => p.flags.includes('gesteriliseerd')) ? 'Bij voer voor gesteriliseerde katten let ik vooral op de calorieën per 100 gram, want die katten komen makkelijk aan.' : ''}</p>`);
  // etiket
  const lcs = sc.map((p) => labelCheck(p.nut.sam)).filter(Boolean);
  const claims = sc.filter((p) => { const c = nameClaim(p.name); return c && c.min <= 4; }).length;
  const open = sc.filter((p) => !p.nut.sam && OPEN_LABEL.test(p.brand)).length;
  const meat1 = sc.filter((p) => meatFirst(p.nut.sam) === true).length;
  const lab = [];
  if (meat1) lab.push(`Bij ${meat1} van de ${sc.length} etiketten staat een dierlijk ingrediënt op de eerste plek. Zo hoort het bij een vleeseter.`);
  if (lcs.length) { const g = lcs.filter((l) => l.firstGrain && l.firstGrain <= 2).length, pl = lcs.filter((l) => l.plant.length).length; lab.push(`Van ${lcs.length} producten kon ik de hele samenstelling lezen. ${g ? `Bij ${g} daarvan staat een graan bij de eerste twee ingrediënten.` : 'Geen daarvan heeft granen bovenaan.'} ${pl ? `Bij ${pl} zie ik plantaardig eiwit, zoals gluten of soja, hoog op de lijst. Dat telt mee in het eiwitpercentage, maar is voor een kat minder waardevol dan vlees.` : 'Plantaardig eiwit als opvulling zag ik niet hoog op de lijst staan.'}`); }
  if (open) lab.push(`Bij ${open} producten werkt ${esc(b.name)} met een open samenstelling, zoals “vlees en dierlijke bijproducten”. Dat mag, maar je weet dan niet precies welk vlees erin zit. Daarom krijgen die etiketten bij mij een lagere score.`);
  if (claims) lab.push(`${claims} productnamen gebruiken “met …” of “smaak”. Onthoud: “met kip” is volgens de Europese etiketcode minimaal 4% kip, en bij “smaak van” hoeft er nauwelijks iets van in te zitten.`);
  if (!lab.length) lab.push(`De etiketten van ${esc(b.name)} die ik ken, hebben geen opvallende trucs. Dat is op zich al een compliment.`);
  out.push(`<h2>Wat het etiket vertelt</h2><p>${lab.join(' ')}</p>`);
  // vergelijkbare merken
  const mainForm = sc.filter((p) => p.form === 'droog').length >= sc.filter((p) => p.form === 'nat').length ? 'droog' : 'nat';
  const own = sc.filter((p) => p.form === mainForm), ownP = m(own.map((p) => p.ppd));
  const others = brands.filter((x) => x.slug !== b.slug).map((x) => { const r2 = new RegExp(x.match || x.name, 'i'); const a = ALL.filter((p) => HASPAGE(p) && p.form === mainForm && r2.test(p.brand)); return a.length >= 3 ? { x, n: a.length, pd: m(a.map((p) => p.nut.pDM)), pp: m(a.map((p) => p.ppd)) } : null; }).filter(Boolean).sort((a, c) => Math.abs(a.pp - ownP) - Math.abs(c.pp - ownP)).slice(0, 3);
  if (others.length && ownP) out.push(`<h2>Vergeleken met andere merken</h2><p>Hoe doet ${esc(b.name)} ${vn(mainForm)} het tegen merken in dezelfde prijsklasse? Gemiddeld betaal je bij ${esc(b.name)} ${eur(ownP)} per dag voor ${pct(m(own.map((p) => p.nut.pDM)))} eiwit in droge stof. ${others.map((o) => `<a href="/merken/${o.x.slug}/">${esc(o.x.name)}</a> kost gemiddeld ${eur(o.pp)} per dag met ${pct(o.pd)} eiwit`).join('; ')}. ${others.some((o) => o.pd > m(own.map((p) => p.nut.pDM)) + 3 && o.pp <= ownP * 1.05) ? 'Er is dus voer in dezelfde prijsklasse met duidelijk meer eiwit. Dat is het overwegen waard.' : `Binnen deze prijsklasse doet ${esc(b.name)} het qua eiwit niet slechter dan de rest.`}</p>`);
  {
    const vs = xs.flatMap((p) => p.variants.filter((v) => v.in_stock !== false && v.grams && v.ppk && FOOD.includes(p)).map((v) => ({ v, p })));
    const shops = [...new Set(vs.map((o) => o.v.shop))];
    const snacks = xs.filter((p) => p.form === 'snack').length, aanv = xs.filter((p) => p.flags.includes('aanvullend')).length;
    if (vs.length) {
      const small = vs.reduce((a, o) => (o.v.grams < a.v.grams ? o : a)), big = vs.reduce((a, o) => (o.v.grams > a.v.grams ? o : a)), cheap = vs.reduce((a, o) => (o.v.ppk < a.v.ppk ? o : a));
      out.push(`<h2>Waar koop je het, en in welke verpakking?</h2><p>In mijn vergelijking zie ik ${esc(b.name)} bij ${shops.join(' en ')}, in ${vs.length} verschillende verpakkingen. De kleinste is ${packLabel(small.v)} (${esc(small.p.short)}) voor ${eur(small.v.price)}, de grootste ${packLabel(big.v)} voor ${eur(big.v.price)}. Per kilo is ${esc(cheap.p.short)} in ${packLabel(cheap.v)} het voordeligst: ${eur(cheap.v.ppk)} per kilo. ${big.v.ppk && small.v.ppk && small.v.ppk > big.v.ppk * 1.25 ? ` Per kilo is de grootste verpakking ${Math.round(100 - (100 * big.v.ppk) / small.v.ppk)}% goedkoper dan de kleinste, dus het loont om groot te kopen zodra je weet dat je kat het lust.` : ' Het verschil per kilo tussen klein en groot is hier klein, dus je hoeft niet groot in te slaan om goedkoop uit te zijn.'}${snacks ? ` Verder staan er van ${esc(b.name)} ${snacks} snacks in de feed. Leuk als beloning, maar houd ze onder de tien procent van wat je kat per dag eet.` : ''}${aanv ? ` Let op: ${aanv} producten zijn aanvullend voer. Die lijken op een maaltijd, maar zijn het niet.` : ''}</p>`);
    }
  }
  {
    // Advies per merk uit de eigen cijfers, zodat dit blok op elke merkpagina iets anders zegt.
    const zinnen = [];
    const hiS = sc[0].score.total, loS = sc[sc.length - 1].score.total;
    if (sc.length >= 3 && hiS - loS >= 1.5) zinnen.push(`Binnen ${esc(b.name)} lopen mijn scores uiteen van ${score(loS)} tot ${score(hiS)}, dus de naam op de zak zegt weinig: kijk per soort naar het etiket.`);
    else if (sc.length >= 3) zinnen.push(`De soorten van ${esc(b.name)} liggen dicht bij elkaar (${score(loS)} tot ${score(hiS)}), dus je kunt hier vooral kiezen op smaak en prijs.`);
    const metEiwit = sc.filter((p) => p.p100);
    if (metEiwit.length >= 2) {
      const goedkoopst = metEiwit.reduce((a, p) => (p.p100 < a.p100 ? p : a));
      zinnen.push(`Let je op eiwit per euro, dan is <a href="${purl(goedkoopst)}">${esc(goedkoopst.short)}</a> de zuinigste keus binnen het merk: ${eur(goedkoopst.p100)} per 100 gram eiwit.`);
    }
    const nDroog = sc.filter((p) => p.form === 'droog').length, nNat = sc.filter((p) => p.form === 'nat').length;
    if (nDroog && nNat) {
      const pd = m(sc.filter((p) => p.form === 'droog').map((p) => p.ppd)), pn = m(sc.filter((p) => p.form === 'nat').map((p) => p.ppd));
      if (pd && pn && pn > pd * 1.5) zinnen.push(`Natvoer van ${esc(b.name)} kost je gemiddeld ${eur(pn)} per dag, brokken ${eur(pd)}. Wie wil besparen zonder van merk te wisselen, geeft natvoer als aanvulling op de brokken.`);
    } else if (nNat && !nDroog) zinnen.push(`${esc(b.name)} is bij mij vooral natvoer. Dat geeft je kat extra vocht, maar per dag is het duurder dan brokken.`);
    else if (nDroog && !nNat) zinnen.push(`Van ${esc(b.name)} ken ik vooral brokken. Koop een zak die je in zes tot acht weken leeg hebt, dan blijft hij vers.`);
    zinnen.push(`Stap je over van een ander merk, doe het dan verdeeld over een week (zie <a href="/kennisbank/kat-overzetten-op-ander-voer/">overstappen op ander voer</a>).`);
    out.push(`<h2>Mijn koopadvies</h2><p>${zinnen.join(' ')}</p>`);
  }
  return out.join('');
}
const BRAND_LINKS = 15;
function brandPage(p) {
  const b = brandBySlug[p.brand];
  const xs = ALL.filter((x) => new RegExp(b.match || b.name, 'i').test(x.brand));
  const food = xs.filter((x) => FOOD.includes(x));
  const byForm = (f) => food.filter((x) => x.form === f).sort((a, c) => a.ppd - c.ppd);
  const avg = (f) => { const a = byForm(f).map((x) => x.ppd); return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null; };
  const verdict = `<section class="verdict"><div class="verdict-score"><span class="ring-big">${score(b.score)}</span><small>${b.auto ? 'gem. productscore' : 'mijn oordeel'}</small></div><div><p class="verdict-line">${esc(b.verdict)}</p>
<div class="procon"><div><p class="procon-h">Wat ik goed vind</p><ul>${b.pros.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div><div><p class="procon-h">Waar je op moet letten</p><ul>${b.cons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div></div></section>`;
  const facts = `<dl class="facts"><div><dt>Producten in de vergelijking</dt><dd>${xs.length}</dd></div><div><dt>Droogvoer per dag</dt><dd>${avg('droog') ? 'gem. ' + eur(avg('droog')) : 'niet in de feed'}</dd></div><div><dt>Natvoer per dag</dt><dd>${avg('nat') ? 'gem. ' + eur(avg('nat')) : 'niet in de feed'}</dd></div><div><dt>Prijsklasse</dt><dd>${esc(b.price_class)}</dd></div>${b.owner && b.owner !== '–' ? `<div><dt>Eigenaar</dt><dd>${esc(b.owner)}</dd></div>` : ''}</dl>`;
  const lists = ['droog', 'nat'].filter((f) => byForm(f).length).map((f) => `<h2>${b.name} ${f === 'droog' ? 'droogvoer' : 'natvoer'}: de voordeligste keuzes</h2><p>Gesorteerd op prijs per dag. Bij ${b.name} zie ik ${byForm(f).length} ${f === 'droog' ? 'droogvoeders' : 'natvoeders'} in de feed van ${byForm(f)[0].best.shop}${byForm(f).length > 6 ? ', hieronder de zes voordeligste' : ''}.</p>${grid(byForm(f).slice(0, 6))}`).join('');
  const snacks = xs.filter((x) => x.form === 'snack' && x.inStock);
  const scored = xs.filter(HASPAGE).sort((a, c) => c.score.total - a.score.total);
  const comp = xs.filter((x) => x.flags.includes('aanvullend'));
  return `${pageHead(p)}<div class="wrap content"><div class="prose">${top10Html(p)}${verdict}${facts}${md(p.body, p)}${brandAnalysis(b, !!p._top10)}${zooBox(b.zooplus, `Het hele assortiment van ${b.name} bij Zooplus`, b.slug, (ALL.find((x) => brandFor(x) === b) || {}).brand)}${p._top10 ? '' : lists}${scored.length ? `<h2>Alle producten met score</h2><p>Van ${scored.length} producten van ${b.name} ken ik het etiket.${scored.length > BRAND_LINKS ? ` De ${BRAND_LINKS} best scorende kun je aanklikken voor de volledige analyse; de rest zoek je op in de <a href="/kattenvoer-vergelijken/">vergelijker</a>.` : ' Klik door voor de volledige analyse per product.'}</p>${scoreTable(scored, BRAND_LINKS)}` : ''}${comp.length ? `<h2>Let op: aanvullend voer</h2><p>${comp.length} producten van ${b.name} noemen zichzelf aanvullend voer. Dat is lekker als extraatje, maar niet genoeg als hoofdmaaltijd. Kijk op het etiket of er “compleet” of “volledig diervoeder” staat.</p>` : ''}${snacks.length ? `<p>Van ${b.name} staan er ook ${snacks.length} snacks in de feed. Die vind je bij <a href="/beste-kattensnoepjes/">kattensnoepjes</a>.</p>` : ''}${brandSiblings(b)}${faqHtml(p)}${sourcesHtml(p)}<section class="related"><h2>Lees ook</h2><ul>${dealPageFor[b.slug] ? `<li><a href="${dealPageFor[b.slug]}">${esc(b.name)} in de aanbieding deze week</a></li>` : ''}<li><a href="/merken/">Alle kattenvoermerken op een rij</a></li><li><a href="/beste-kattenvoer/">Het beste kattenvoer van ${vars.jaar}</a></li><li><a href="/beste-goedkope-kattenvoer/">Goedkoop kattenvoer dat wel deugt</a></li><li><a href="/kennisbank/kattenvoer-etiket-lezen/">Zo lees je een etiket</a></li></ul></section></div></div>`;
}

function homePage(p) {
  const hero = `<section class="hero"><figure class="hero-full"><svg class="hero-curve" viewBox="0 0 100 800" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0h70C24 150 92 330 50 500 24 610 64 720 40 800H0z" fill="currentColor"/></svg><img src="${imgUrl(p.image, 1200, 1300)}" srcset="${imgUrl(p.image, 700, 760)} 700w, ${imgUrl(p.image, 1200, 1300)} 1200w" sizes="(max-width: 900px) 100vw, 48vw" alt="${esc(p.image_alt)}" width="1200" height="1300" fetchpriority="high"></figure><div class="wrap hero-in"><div class="hero-text">
<p class="eyebrow">We houden van katten. En van eerlijk voer.</p><h1>${esc(p.h1)}</h1>${p.antwoord ? `<p class="antwoord">${esc(p.antwoord)}</p>` : ''}<p class="lead">${esc(p.lead)}</p>
<p class="hero-cta"><a class="btn btn-lila" href="/beste-kattenvoer/">Bekijk het beste kattenvoer</a><a class="btn btn-ghost" href="/beste-kattenvoer-aanbiedingen/">Aanbiedingen van deze week</a></p><p class="finder"><span>Snel naar:</span><a href="/beste-kattenbrokken/">Droogvoer</a><a href="/beste-natvoer-kat/">Natvoer</a><a href="/beste-kittenvoer/">Kitten</a><a href="/beste-kattenvoer-oudere-katten/">Senior</a><a href="/beste-goedkope-kattenvoer/">Krap budget</a></p></div></div>
${wave('wave-down', 'var(--creme)')}</section>`;
  return `${hero}<section class="statband"><div class="wrap stats"><p><b>${vars.aantal}</b><span>kattenproducten vergeleken</span></p><p><b>${vars.droog_mid_dag}</b><span>per dag voor gemiddeld droogvoer</span></p><p><b>${vars.nat_mid_dag}</b><span>per dag voor gemiddeld natvoer</span></p></div></section><div class="wrap content"><div class="prose prose-home">${md(p.body, p)}${faqHtml(p)}${sourcesHtml(p)}</div></div>`;
}

function vergelijkerPage(p) {
  const VGL = FOOD.filter((x) => !x.flags.includes('aanvullend') && !x.flags.includes('dieet'));
  const data = VGL.map((x) => [x.id, x.brand, x.name, x.form, x.stage, x.flags.join(' '), +x.ppd.toFixed(3), +x.ppk.toFixed(2), x.best.price, packLabel(x.best), x.image, affUrl(x.best, x), x.best.shop, budgetClass(x, T) || '', x.score ? x.score.total : null, x.nut ? x.nut.pDM : null, x.p100 ? +x.p100.toFixed(2) : null, HASPAGE(x) ? purl(x) : '', (() => { const os = shopOffers(x); return os.length > 1 ? os.map((v) => [v.shop, v.price, packLabel(v), v.ppk ? +v.ppk.toFixed(2) : null, affUrl(v, x)]) : 0; })()]);
  fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(DIST, `assets/voer-${buildHash}.json`), JSON.stringify(data));
  const first = VGL.filter((x) => x.form === 'droog').sort((a, b) => a.ppd - b.ppd).slice(0, 12);
  const tool = `<div class="vgl" data-widget="vgl" data-src="/assets/voer-${buildHash}.json">
<div class="vgl-top"><label class="vgl-search"><span class="sr">Zoek op merk of smaak</span><input type="search" id="vQ" placeholder="Zoek merk of smaak, bijv. zalm"></label>
<label class="vgl-sort"><span class="sr">Sorteer</span><select id="vS"><option value="ppd">Goedkoopst per dag</option><option value="score">Hoogste score</option><option value="eiwit">Meeste eiwit</option><option value="p100">Goedkoopste eiwit</option><option value="duur">Duurst per dag</option><option value="naam">Naam A-Z</option></select></label></div>
<div class="seg seg-form" role="group" aria-label="Soort voer"><button data-f="form" data-v="droog" aria-pressed="true">Droogvoer</button><button data-f="form" data-v="nat" aria-pressed="false">Natvoer</button><button data-f="form" data-v="" aria-pressed="false">Alles</button></div>
<details class="vgl-filters"><summary><span>Filters</span><b id="vAct" hidden></b></summary><div class="vgl-fbody">
<fieldset><legend>Leeftijd</legend><div class="seg"><button data-f="stage" data-v="" aria-pressed="true">Alle</button><button data-f="stage" data-v="kitten" aria-pressed="false">Kitten</button><button data-f="stage" data-v="adult" aria-pressed="false">Volwassen</button><button data-f="stage" data-v="senior" aria-pressed="false">Senior</button></div></fieldset>
<fieldset><legend>Prijsklasse</legend><div class="seg"><button data-f="price" data-v="" aria-pressed="true">Alle</button><button data-f="price" data-v="budget" aria-pressed="false">Voordelig</button><button data-f="price" data-v="midden" aria-pressed="false">Middenklasse</button><button data-f="price" data-v="premium" aria-pressed="false">Duurder</button></div>
<label class="vgl-range">Maximaal per dag <output id="vMaxO">geen limiet</output><input type="range" id="vMax" min="0.1" max="3" step="0.05" value="3"></label></fieldset>
<fieldset><legend>Kenmerken</legend><div class="toggles">${['graanvrij', 'gesteriliseerd', 'gevoelig', 'gewicht', 'binnenkat', 'bio'].map((f) => `<button data-t="${f}" aria-pressed="false">${flagLabel[f]}</button>`).join('')}<button data-t="_score" aria-pressed="false">Alleen met score</button><button data-t="_eiwit" aria-pressed="false">Veel eiwit (40%+)</button></div></fieldset>
<p class="vgl-actions"><button type="button" class="btn btn-sm btn-ghost-dark" id="vReset">Wis filters</button><button type="button" class="btn btn-sm" id="vClose">Toon resultaten</button></p>
</div></details>
<p class="vgl-count" aria-live="polite"><b id="vN">${VGL.filter((x) => x.form === 'droog').length}</b> resultaten</p>
<div class="pgrid" id="vList">${first.map((x) => card(x, { tag: 'p' })).join('')}</div>
<p class="vgl-more"><button class="btn btn-ghost-dark" id="vMore">Toon meer</button></p></div>`;

  return `${pageHead(p)}<div class="wrap content wide">${tool}<p class="fine">*Prijs per dag: schatting voor een volwassen kat van 4 kilo die alleen dit voer eet. Aanvullend voer en dieetvoer staan niet in deze lijst. Prijzen van ${nlDate(CHECKED)}.</p><div class="prose">${md(p.body, p)}${faqHtml(p)}${sourcesHtml(p)}${related(p)}</div></div>`;
}

// Gezondheidspagina's (frontmatter dierenarts: true): eerst de dierenarts, dan pas de lijst.
const DIERENARTS_HTML = `<div class="keuze"><p class="keuze-kop">Eerst naar de dierenarts</p><p>Heeft je kat een diagnose van de dierenarts, zoals nierproblemen, blaasgruis of een voedselallergie? Overleg dan eerst met je dierenarts voordat je van voer wisselt. Dieetvoer van de dierenarts is gemaakt voor die ene aandoening. Ik geef het geen score, omdat mijn score vooral naar eiwit en prijs kijkt. Mijn scores zijn bedoeld voor gezonde volwassen katten.</p></div>`;
function articlePage(p) {
  return `${pageHead(p)}<div class="wrap content"><div class="prose">${p.dierenarts ? DIERENARTS_HTML : ''}${p.deallijst ? dealTop(p) : top10Html(p)}${zooBox(p.zooplus ? { alle: p.zooplus } : null, p.zooplus_titel || `Meer ${String(p.primary_keyword || p.title).toLowerCase()} bij Zooplus`, p.slug.replace(/\//g, ''))}${md(p.body, p)}${faqHtml(p)}${p.template === 'page' || p.template === 'contact' ? '' : sourcesHtml(p)}${related(p)}</div></div>`;
}
function hubPage(p) {
  const kids = pages.filter((x) => x.slug !== p.slug && x.slug.startsWith(p.slug) && x.slug.split('/').length === p.slug.split('/').length + 1 && x.template !== 'review' && x.template !== 'product');
  const list = kids.length ? `<div class="hub-list">${kids.map((k) => `<a href="${k.slug}"><b>${esc(k.breadcrumb || k.h1)}</b><span>${esc(k.lead || k.meta_description)}</span></a>`).join('')}</div>` : '';
  return `${pageHead(p)}<div class="wrap content"><div class="prose">${md(p.body, p)}${list}${faqHtml(p)}</div></div>`;
}

// ---------- interne links tussen verwante pagina's ----------
// Merken in dezelfde hoek linken naar elkaar en naar de lijsten waar ze thuishoren. Lijsten linken naar hun buren.
// Volgorde binnen een groep = wat in Search Console het meest opleverde (dec 2026), zodat die pagina's de meeste links krijgen.
const BRAND_CLUSTERS = [
  { merken: ['felix', 'whiskas', 'iams', 'voskes', 'purina-one', 'gourmet', 'sheba', 'perfect-fit', 'prins', 'carocroc'], lijsten: ['/beste-kattenvoer-supermarkt/', '/beste-goedkope-kattenvoer/', '/beste-natvoer-kat/'] },
  { merken: ['wellness-core', 'edgard-en-cooper', 'smolke', 'renske', 'acana', 'orijen', 'lilys-kitchen', 'schesir'], lijsten: ['/beste-premium-kattenvoer/', '/beste-eiwitrijk-kattenvoer/', '/beste-graanvrij-kattenvoer/'] },
  { merken: ['almo-nature', 'yarrah'], lijsten: ['/beste-biologisch-kattenvoer/', '/beste-natvoer-kat/', '/beste-premium-kattenvoer/'] },
  { merken: ['royal-canin', 'pro-plan', 'hill-s'], lijsten: ['/beste-kattenvoer-volgens-dierenarts/', '/beste-urinary-kattenvoer/', '/beste-kattenvoer-gesteriliseerde-kat/'] },
];
const LIST_CLUSTERS = [
  ['/beste-kattenvoer-gevoelige-maag/', '/beste-hypoallergeen-kattenvoer/', '/beste-natvoer-kat/'],
  ['/beste-urinary-kattenvoer/', '/beste-kattenvoer-nierproblemen/', '/beste-kattenvoer-gesteriliseerde-kat/', '/beste-kattenvoer-oudere-katten/', '/beste-kattenvoer-volgens-dierenarts/'],
  ['/beste-kittenvoer/', '/beste-natvoer-kat/', '/beste-eiwitrijk-kattenvoer/'],
  ['/beste-kattenvoer-supermarkt/', '/beste-goedkope-kattenvoer/', '/beste-kattenvoer-grootverpakking/', '/beste-kattenvoer-in-blik/'],
];
const live = (u) => pages.some((x) => x.slug === u && x.index !== false && x.status !== 'draft');
for (const grp of LIST_CLUSTERS) for (const u of grp) { const pg = pages.find((x) => x.slug === u); if (!pg) continue; const buren = grp.filter((x) => x !== u && live(x)).slice(0, 3); pg.related = [...new Set([...buren, ...(pg.related || [])])]; }
const brandCluster = (slug0) => BRAND_CLUSTERS.find((c) => c.merken.includes(slug0));
function brandSiblings(b) {
  const c = brandCluster(b.slug); if (!c) return '';
  const sib = c.merken.filter((x) => x !== b.slug && brandBySlug[x] && live(`/merken/${x}/`)).slice(0, 2);
  const lists = c.lijsten.filter(live).slice(0, 2);
  const naam = (u) => { const r = pages.find((x) => x.slug === u); return esc((r && (r.h1 || r.title)) || u); };
  if (!sib.length && !lists.length) return '';
  return `<h2>Twijfel je over ${esc(b.name)}?</h2><p>${sib.length ? `Bekijk dan ook ${sib.map((x) => `<a href="/merken/${x}/">${esc(brandBySlug[x].name)}</a>`).join(' of ')}, ${sib.length > 1 ? 'merken' : 'een merk'} in dezelfde prijsklasse en stijl.` : ''}${lists.length ? ` Of leg het naast ${lists.map((u) => `<a href="${u}">${naam(u)}</a>`).join(' en ')}, waar merken naast elkaar staan op score en prijs per dag.` : ''}</p>`;
}
// productpagina: link omhoog naar de lijst die het best bij het voer past
const LIST_FOR = (p) => p.stage === 'kitten' ? '/beste-kittenvoer/' : p.stage === 'senior' ? '/beste-kattenvoer-oudere-katten/' : p.flags.includes('urinewegen') ? '/beste-urinary-kattenvoer/' : p.flags.includes('gevoelig') ? '/beste-kattenvoer-gevoelige-maag/' : p.flags.includes('gesteriliseerd') ? '/beste-kattenvoer-gesteriliseerde-kat/' : p.flags.includes('graanvrij') ? '/beste-graanvrij-kattenvoer/' : p.form === 'nat' ? '/beste-natvoer-kat/' : '/beste-kattenbrokken/';

const render = (p) => p.template === 'product' ? productPage(p) : p.template === 'home' ? homePage(p) : p.template === 'review' ? brandPage(p) : p.template === 'vergelijker' ? vergelijkerPage(p) : p.template.startsWith('hub') ? hubPage(p) : articlePage(p);

// ---------- bouwen ----------
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
fs.cpSync(path.join(ROOT, 'static'), DIST, { recursive: true });
fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'src/app.js'), path.join(DIST, 'assets/app.js'));
// ---------- aanbiedingspagina's: alleen de hub bestaat nog ----------
// Na de spam-update van 8-9 december 2026: tientallen bijna gelijke aanbiedingspagina's per merk en productlijn
// lazen als doorway/scaled content. Eerst stonden ze op noindex; nu worden ze niet meer gebouwd en gaan ze met
// een 301 naar de hub met alle aanbiedingen. Interne links ernaartoe wijzen naar de hub (op de hub zelf: gewone tekst).
// content/aanbiedingen.yaml en de merk-aanbiedingen blijven bestaan als bron, voor als je ze later per stuk terug wilt.
const DEAL_HUB = '/beste-kattenvoer-aanbiedingen/';
const DEAL_GONE = new Set(pages.filter((p) => /aanbieding/.test(p.slug) && p.slug !== DEAL_HUB).map((p) => p.slug));
for (const p of pages) if (DEAL_GONE.has(p.slug)) p.index = false;
fs.appendFileSync(path.join(DIST, '_redirects'), '\n# aanbiedingspagina\'s per merk en productlijn naar de hub (dec 2026)\n' + [...DEAL_GONE].map((s) => `${s} ${DEAL_HUB} 301`).join('\n') + '\n');
const unlinkDeals = (html, self) => html.replace(/<a\b([^>]*?)\shref="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/g, (m, a, href, b, txt) => !DEAL_GONE.has(href) ? m : self === DEAL_HUB ? txt : `<a${a} href="${DEAL_HUB}"${b}>${txt}</a>`);
// ---------- opgeruimd na de spam-update (18 dec 2026) ----------
// Alleen pagina's die eerst presteerden blijven bestaan. Weg zijn:
//  - alle productpagina's (/kattenvoer/<naam>/): automatisch uit de feeds, samen ~80% van de index, 2 klikken in 4 weken.
//    Die geven nu een 404; links ernaartoe worden gewone tekst (de koopknoppen gaan al direct naar de winkel).
//  - pagina's die op noindex stonden (automatische merkpagina's, de -kattenbrokken-pagina's, kennisbank honden/egels).
//  - de zwakke pagina's in site.yaml → pagina_weg, met een 301 naar de pagina erachter.
// Het oude productregister (data/product-urls.json) blijft bestaan, voor als productpagina's ooit terugkomen.
const GONE = new Map(Object.entries(site.pagina_weg || {}));
for (const p of pages) {
  if (GONE.has(p.slug) || DEAL_GONE.has(p.slug)) continue;
  if (p.template === 'product') GONE.set(p.slug, null);
  else if (p.index === false && p.template !== 'notfound') {
    const merk = p.slug.match(/^\/([a-z0-9-]+)-kattenbrokken\/$/);
    GONE.set(p.slug, p.slug.startsWith('/merken/') ? '/merken/' : p.slug.startsWith('/kennisbank/') ? '/kennisbank/' : merk && pages.some((x) => x.slug === `/merken/${merk[1]}/` && x.index !== false && !GONE.has(x.slug)) ? `/merken/${merk[1]}/` : '/beste-kattenvoer/');
  }
}
const goneTarget = (href) => { const u = href.split('#')[0]; return GONE.has(u) ? (GONE.get(u) || '') : undefined; };
const unlinkGone = (html, self) => html.replace(/<a\b([^>]*?)\shref="(\/[^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (m, a, href, b, txt) => { const to = goneTarget(href); if (to === undefined) return m; return !to || to === self ? txt : `<a${a} href="${to}"${b}>${txt}</a>`; });
fs.appendFileSync(path.join(DIST, '_redirects'), '\n# opgeruimd na de spam-update (dec 2026): naar de pagina erachter\n' + [...GONE].filter(([, to]) => to).map(([s, to]) => `${s} ${to} 301`).join('\n') + '\n');
// ---------- deelplaatjes (Open Graph) voor aanbiedingspagina's: beste deal van de week ----------
// Gebouwd met resvg. Lukt dat niet (geen native binary op de buildserver), dan valt de pagina terug op de gewone foto.
await (async () => {
  let Resvg;
  try { ({ Resvg } = await import('@resvg/resvg-js')); } catch { console.warn('og: resvg niet beschikbaar, geen deelplaatjes'); return; }
  const fontFiles = ['archivo-800.ttf', 'work-sans-500.ttf'].map((x) => path.join(ROOT, 'src/og-fonts', x));
  const x = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cut = (t, n) => { t = String(t).replace(/[®™]/g, ''); if (t.length <= n) return t; return t.slice(0, n + 1).replace(/\s+\S*$/, '').replace(/[\s,&+–-]+$/, '') + '…'; };
  fs.mkdirSync(path.join(DIST, 'og'), { recursive: true });
  let made = 0;
  for (const p of pages) {
    if (!p._top10 || !/sort=korting/.test(p.top10 || '') || p.index === false) continue;
    const t = p._top10[0].p; if (!t.korting) continue;
    const kop = cut(p.h1.replace(/:.*$/, ''), 42); const kopSize = kop.length > 30 ? 50 : kop.length > 24 ? 58 : 64;
    const nr = p._top10.length;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#173F42"/>
<circle cx="1080" cy="110" r="260" fill="#24585B"/>
<text x="70" y="110" font-family="Work Sans" font-weight="500" font-size="30" fill="#E3B5F5">Beste-kattenvoer.nl · deze week</text>
<text x="70" y="200" font-family="Archivo SemiBold" font-size="${kopSize}" fill="#FFFDF9">${x(kop)}</text>
<text x="70" y="262" font-family="Work Sans" font-weight="500" font-size="32" fill="#DDF3EA">Top ${nr} ${nr === 1 ? 'deal' : 'deals'}, alleen echte korting</text>
<rect x="70" y="320" width="1060" height="230" rx="28" fill="#FFFDF9"/>
<rect x="100" y="352" width="250" height="166" rx="22" fill="#5CC8A0"/>
<text x="225" y="462" text-anchor="middle" font-family="Archivo SemiBold" font-size="84" fill="#13302F">-${Math.round(t.korting * 100)}%</text>
<text x="390" y="410" font-family="Archivo SemiBold" font-size="38" fill="#13302F">${x(cut((p._tv && p._tv.top1_soort) || t.short || t.name, 34))}</text>
<text x="390" y="462" font-family="Work Sans" font-weight="500" font-size="30" fill="#3C5655">${x(`${t.kortingV ? eur(t.kortingV.price) + ' bij ' + t.kortingV.shop : ''}${t.ppd ? ' · ' + eur(t.ppd) + ' per dag' : ''}`)}</text>
<text x="390" y="508" font-family="Work Sans" font-weight="500" font-size="30" fill="#3C5655">${t.score ? `Mijn score: ${score(t.score.total)}` : 'Nog geen score'}</text>
<text x="70" y="598" font-family="Work Sans" font-weight="500" font-size="24" fill="#DDF3EA">Prijzen van ${x(nlDate(CHECKED))}, bol.com en Zooplus</text>
</svg>`;
    try {
      const png = new Resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Work Sans' }, fitTo: { mode: 'width', value: 1200 } }).render().asPng();
      const file = `og/${p.slug.replace(/^\/|\/$/g, '').replace(/\//g, '-') || 'home'}.png`;
      fs.writeFileSync(path.join(DIST, file), png); p.ogImage = abs('/' + file); made++;
    } catch (e) { console.warn('og: mislukt voor', p.slug, e.message); }
  }
  console.log(`og: ${made} deelplaatjes gemaakt`);
})();
// DUMP=1 node src/build.mjs schrijft alle complete voeders naar reports/voer.json (voor het prijsonderzoek).
if (process.env.DUMP) fs.mkdirSync(path.join(ROOT, 'reports'), { recursive: true }), fs.writeFileSync(path.join(ROOT, 'reports/voer.json'), JSON.stringify(FOOD.map((p) => ({ id: p.id, name: p.name, brand: p.brand, ean: p.ean, form: p.form, stage: p.stage, flags: p.flags, ppk: p.ppk, ppd: p.ppd, p100: p.p100, score: p.score && p.score.total, open: p.score && p.score.open, pDM: p.nut && p.nut.pDM, nfe: p.nut && p.nut.nfeDM, tier: p.tier, korting: p.korting, variants: p.variants.map((v) => ({ shop: v.shop, price: v.price, ppk: v.ppk, grams: v.grams, stock: v.in_stock })) }))));
// ---------- lastmod alleen bij een echte tekstwijziging ----------
// Pagina's zonder eigen `updated:` kregen de datum van de dagelijkse feed als lastmod, dus elke dag 'alles gewijzigd'.
// Google gaat lastmod dan negeren, ook de juiste data. Nu: een vingerafdruk van de tekst in <main>, zonder cijfers,
// prijzen, datums en scripts. Verandert alleen een prijs, dan blijft de datum staan. Bewaard in data/lastmod.json,
// dat alleen de feed-workflow bijwerkt (URL_REGISTRY_WRITE=1), net als het URL-register.
const LASTMOD_FILE = path.join(ROOT, 'data/lastmod.json');
const LASTMOD_OUD = (() => { try { return JSON.parse(fs.readFileSync(LASTMOD_FILE, 'utf8')).urls || {}; } catch { return {}; } })();
const LASTMOD_NIEUW = {};
const MAANDEN = /\b(januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)\b/gi;
const vingerafdruk = (html) => {
  const main = (html.match(/<main[^>]*>([\s\S]*)<\/main>/) || [])[1] || html;
  const tekst = main.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ').replace(/[\d.,€%]+/g, ' ').replace(MAANDEN, ' ').replace(/\s+/g, ' ').trim();
  return crypto.createHash('sha1').update(tekst).digest('hex').slice(0, 16);
};
const lastmodVoor = (p, html) => {
  if (p.updated && p.updated !== CHECKED) return p.updated; // handmatige datum gaat voor; CHECKED is alleen de feeddatum
  const afdruk = vingerafdruk(html);
  const oud = LASTMOD_OUD[p.slug];
  const datum = oud && oud[0] === afdruk ? oud[1] : CHECKED;
  LASTMOD_NIEUW[p.slug] = [afdruk, datum];
  return datum;
};
const manifest = [];
for (const p of pages) {
  if (p.status === 'draft') continue;
  if (DEAL_GONE.has(p.slug) || GONE.has(p.slug)) continue;
  const html = unlinkGone(unlinkDeals(layout(p, render(p)), p.slug), p.slug);
  const file = p.template === 'notfound' ? '404.html' : path.join(p.slug.slice(1), 'index.html');
  fs.mkdirSync(path.join(DIST, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(DIST, file), html);
  manifest.push({ url: p.slug, file, template: p.template, updated: lastmodVoor(p, html), primary_keyword: p.primary_keyword || '', synonyms: p.synonyms || [], index: p.index !== false && p.template !== 'notfound', title: p.seo_title, description: p.meta_description, source: p.source });
}
const indexable = manifest.filter((m) => m.index);
if (process.env.URL_REGISTRY_WRITE) fs.writeFileSync(LASTMOD_FILE, JSON.stringify({ about: 'lastmod per URL: [vingerafdruk van de tekst, datum]. Bijgewerkt door de feed-workflow, zie src/build.mjs.', urls: Object.fromEntries(Object.entries(LASTMOD_NIEUW).sort()) }, null, 0).replace(/\],"/g, '],\n"') + '\n');
fs.writeFileSync(path.join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexable.map((m) => `<url><loc>${abs(m.url)}</loc><lastmod>${isoDate(m.updated)}</lastmod></url>`).join('\n')}\n</urlset>\n`);
// Aparte sitemap met alleen de beste-lijstjes, om los in Search Console te volgen.
const besteUrls = indexable.filter((m) => /^\/beste-/.test(m.url));
fs.writeFileSync(path.join(DIST, 'sitemap-beste.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${besteUrls.map((m) => `<url><loc>${abs(m.url)}</loc><lastmod>${isoDate(m.updated)}</lastmod></url>`).join('\n')}\n</urlset>\n`);
// Tijdelijke opruimsitemap (tot 15 februari 2027): productpagina's die op noindex staan maar die Google uit de eerste
// weken nog in de index heeft. In een sitemap bezoekt Google ze sneller opnieuw, ziet de noindex en haalt ze weg.
// Daarna verdwijnt deze sitemap vanzelf. Search Console meldt 'Ingediend maar noindex': dat is hier de bedoeling.
const OPRUIMEN_TOT = '2027-02-15';
const opruimen = []; // vervallen 18 dec 2026: de noindex-pagina's bestaan niet meer (404/301)
if (opruimen.length) fs.writeFileSync(path.join(DIST, 'sitemap-opruimen.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${opruimen.map((m) => `<url><loc>${abs(m.url)}</loc><lastmod>${isoDate(CHECKED)}</lastmod></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /seo-rapport/\n\n# AI-zoekmachines zijn welkom\nUser-agent: GPTBot\nUser-agent: OAI-SearchBot\nUser-agent: ChatGPT-User\nUser-agent: PerplexityBot\nUser-agent: ClaudeBot\nUser-agent: Claude-SearchBot\nUser-agent: Google-Extended\nAllow: /\nDisallow: /seo-rapport/\n\nSitemap: ${abs('/sitemap.xml')}\nSitemap: ${abs('/sitemap-beste.xml')}\n${opruimen.length ? `Sitemap: ${abs('/sitemap-opruimen.xml')}\n` : ''}`);
{
  const clean = (b) => subst(String(b || '')).replace(/\[\[[^\]]*\]\]/g, '').replace(/\]\(\//g, `](${abs('/')}`).replace(/\n{3,}/g, '\n\n').trim();
  const content = pages.filter((x) => x.index !== false && x.template !== 'notfound' && x.template !== 'product' && x.body);
  const full = content.map((x) => `# ${x.h1 || x.title}\n\nURL: ${abs(x.slug)}\nBijgewerkt: ${isoDate(x.updated || CHECKED)}\n\n${x.lead ? subst(x.lead) + '\n\n' : ''}${clean(x.body)}${x.faq && x.faq.length ? '\n\n## Veelgestelde vragen\n\n' + x.faq.map((f) => `**${f.q}**\n${subst(f.a)}`).join('\n\n') : ''}`).join('\n\n---\n\n');
  fs.writeFileSync(path.join(DIST, 'llms-full.txt'), `# Beste-kattenvoer.nl – volledige tekst\n\n${full}\n`);
}
fs.writeFileSync(path.join(DIST, 'llms.txt'), `# Beste-kattenvoer.nl\n\n> Onafhankelijke vergelijking van kattenvoer in Nederland op prijs per kilo en prijs per dag, met een kritische blik op het etiket. Gemaakt door Robin, baasje van Mila en Nala. Elk voer is omgerekend naar eiwit in droge stof, koolhydraten en prijs per 100 gram eiwit.\n\n- [Volledige tekst van alle gidsen](${abs('/llms-full.txt')})\n- [Sitemap](${abs('/sitemap.xml')})\n\n## Gidsen en merken\n\n${indexable.filter((m) => m.template !== 'product').map((m) => `- [${m.title}](${abs(m.url)}): ${m.description}`).join('\n')}\n`);
fs.writeFileSync(path.join(DIST, 'build-manifest.json'), JSON.stringify({ built: new Date().toISOString(), pages: manifest }, null, 1));
console.log(`✓ ${manifest.length} pagina's, ${ALL.length} producten (${FOOD.length} voer), feed ${CHECKED}`);

// ontwikkelhulp: PREVIEW=bestand toont mini-lijsten zonder HTML
if (process.env.PREVIEW) {
  for (const line of fs.readFileSync(process.env.PREVIEW, 'utf8').split('\n').filter((l) => l.trim())) {
    if (line.startsWith('#')) { console.log('\n' + line); continue; }
    console.log('> ' + line + '\n' + miniList(line).replace(/<\/li>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/ +/g, ' ').trim());
  }
}
