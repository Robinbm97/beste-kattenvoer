# beste-kattenvoer.nl

Vergelijkingssite voor kattenvoer: elk voer omgerekend naar eiwit in droge stof, koolhydraten, prijs per dag en prijs per 100 gram eiwit. Statisch gebouwd met een eigen Node-generator, gehost op Cloudflare Pages. Elke push naar `main` wordt gebouwd, gevalideerd en live gezet.

## Mappen

```
content/
  site.yaml             menu, footer, auteur, Awin- en bol-ID's
  brands.yaml           merkpagina's (/merken/<merk>/): oordeel, teksten, FAQ
  aanbiedingen.yaml     bron voor aanbiedingspagina's per productlijn (worden niet meer gebouwd, zie hieronder)
  product-notes.yaml    eigen notities per product (EAN); zonder notitie komt een productpagina niet in Google
  images.yaml, sources.yaml
  pages/**/*.md         pagina's: YAML-frontmatter (SEO-velden) + Markdown met shortcodes
data/
  feed/                 bol.com (API) en Zooplus (momentopname), dagelijks bijgewerkt
  prijshistorie.json    prijs per dag per feedproduct
  product-urls.json     vaste product-URL's per EAN (zie hieronder)
scripts/                feeds ophalen, prijshistorie
src/
  build.mjs             generator: pagina's, JSON-LD, sitemap, robots.txt, llms.txt, _redirects
  catalog.mjs           feeds samenvoegen tot producten, etiket uitlezen, score
  url-registry.mjs      houdt product-URL's vast als de feedtitel verandert
  seo-rules.mjs / seo-check.mjs   SEO-validator → /seo-rapport/ (build stopt bij CRITICAL)
static/                 favicon, logo, _headers, _redirects
docs/                   herstelplan spam-update dec 2026, opschaalplan merken
```

- `npm run build` bouwt `dist/` en draait de SEO-validator.
- Cloudflare Pages: build command `npm run build`, output directory `dist`.
- De workflow `.github/workflows/feeds.yml` haalt elke ochtend de feeds op, werkt de prijshistorie en het URL-register bij en commit dat.

## Productpagina's en URL's

Elk voer met een score krijgt een pagina onder `/kattenvoer/<naam>-<code>/`. Die pagina's staan op `noindex` tot er een eigen notitie van minstens 60 woorden in `content/product-notes.yaml` staat en de etiketdata compleet is.

De URL komt uit merk en productnaam in de feed. Omdat bol.com titels soms aanpast, onthoudt `data/product-urls.json` per URL de EAN-codes. Daardoor:

- houdt een product zijn URL, ook als de feedtitel verandert;
- krijgt een oude URL een 301 naar de nieuwe als het product onder een andere naam terugkomt;
- geeft een URL van voer dat echt uit de feeds is verdwenen een 404.

Cloudflare Pages accepteert maximaal 2000 vaste regels in `_redirects`; de build bewaakt dat.

## Aanbiedingen

Alleen `/beste-kattenvoer-aanbiedingen/` bestaat nog. De losse aanbiedingspagina's per merk en productlijn (na de spam-update van december 2026) gaan met een 301 naar die pagina, en interne links wijzen er automatisch naartoe.

## Partnerlinks

bol.com via partner.bol.com (`site.yaml` → `bol.site_id`), Zooplus via Awin (`awin.publisher_id`, `awin.zooplus`). Links krijgen automatisch `rel="sponsored nofollow"`.
