# Herstelplan na de spam-update van 8-9 december 2026

Op 9 december zakten de vertoningen in Search Console van ongeveer 440 naar 46 per dag en de gemiddelde positie van 14 naar 34-55. Dat viel precies samen met de December 2026 spam update (8 december 00:29 tot 9 december 04:45, Pacific-tijd). De hele site zakte tegelijk, ook de beste merkpagina's.

Wat er die dagen live ging: op 8 en 9 december kwamen er tientallen automatisch gemaakte aanbiedingspagina's per merk en productlijn bij (34 in de sitemap), op een domein van drie weken oud. Daarnaast dwongen de huisregels een zoekwoord in de eerste H2 en een onderwerpdichtheid van rond de 3% af, wat tot koppen als "Kosten kattenvoer per maand bij een kitten" leidde.

## Wat er in deze wijziging is aangepast

- Alle aanbiedingspagina's behalve `/beste-kattenvoer-aanbiedingen/` staan op `noindex,follow` en zijn uit de sitemap. Ze blijven bestaan voor bezoekers. De sitemap gaat van 104 naar 72 URL's.
- SEO-regels: geen streefdichtheid meer, alleen een bovengrens tegen stapeling. De regel "zoekwoord in de eerste H2" staat uit.
- Koppen met het zoekwoord in elke H2 herschreven op de kennisbankpagina's, de homepage, de kattenbrokkenpagina's en 18 koppen in `brands.yaml`.
- Nieuwe pagina met eigen onderzoek: `/kattenvoer-prijsonderzoek-2026/` (600 voeders, prijsgeschiedenis sinds 18 november). Gelinkt vanaf de homepage, Over mij en de footer.
- Over mij herschreven; de stockfoto midden in het stuk over Mila en Nala is weg.
- Topbalk: "4.999 producten van bol.com en Zooplus" is vervangen door "Gemaakt door Robin, baasje van Mila en Nala".
- Eigen foto's kunnen nu: zet ze in `static/foto/` en voeg ze toe aan `content/images.yaml`.

## Wat alleen Robin kan doen

1. Search Console: kijk bij Beveiliging en handmatige acties of er een melding is. Is die er, dan geldt een ander herstelpad (verzoek tot heroverweging).
2. Echte foto's van Mila en Nala, van zakken en blikken die je in huis hebt, en van het etiket op de achterkant. Begin met Over mij en de vijf merkpagina's met de meeste vertoningen (Felix, Wellness Core, Whiskas, Edgard & Cooper, Voskes).
3. Productnotities in `content/product-notes.yaml` voor voer dat Mila en Nala echt gegeten hebben. Alleen wat je echt weet.
4. Een TikTok over het prijsonderzoek (bijvoorbeeld de doorgestreepte prijzen) met een link naar de pagina. Dat is ook de eerste echte backlink-kans.
5. Een paar weken niets nieuws in bulk publiceren. Liever één pagina per week die beter is dan wat er nu rankt.
6. Geduld: Google zegt dat herstel na een spam-update maanden kan duren. Houd ook de core-update van december in de gaten.

## Vervolg 15 december 2026

Uit de Cloudflare-cijfers bleek dat Googlebot veel tijd kwijt was aan 404's op productpagina's en aan honderden noindex-pagina's. Aangepast:

- **Vaste product-URL's.** De URL hing af van de feedtitel, dus elke dagelijkse feed-update liet 33 tot 60 product-URL's zonder doorverwijzing verdwijnen. Nu onthoudt `data/product-urls.json` per URL de EAN-codes (zie `src/url-registry.mjs`). Het register is gevuld met alle 2.598 product-URL's die sinds 18 november live hebben gestaan; 989 oude URL's krijgen een 301 naar hetzelfde product, de rest is voer dat echt uit de feeds is verdwenen en geeft een 404.
- **Aanbiedingspagina's per merk en productlijn bestaan niet meer.** Ze gaan met een 301 naar `/beste-kattenvoer-aanbiedingen/`. Interne links wijzen automatisch naar die pagina.
- **/kattenvoer/ linkt niet meer naar alle ~850 productpagina's** (dat waren 1.691 links, de pagina was 339 kB): per merk de 3 best scorende en een link naar de merkpagina. Elke productpagina is nog steeds via een merkpagina of lijst bereikbaar.
- Zoekwoord uit een paar H2's gehaald (Felix-, IAMS- en Royal Canin-kattenbrokken, Smolke). SEO-check: 0 medium.
- 32 verouderde product-id's in de teksten bijgewerkt, zodat er geen producten meer uit lijstjes vallen.

## Vervolg 17 december 2026

Op basis van de Search Console-export van 16 december (19 november tot en met 14 december) en een SEO-audit.

- **Bulk van 8 december uit de index.** De vier `-kattenbrokken`-pagina's (Felix, IAMS, Royal Canin, Purina ONE) en de kennisbankpagina's over honden en egels zijn op 8 december tegelijk gepubliceerd en hadden nog geen klikken. Ze staan nu op `noindex,follow` en zijn uit de sitemap; ze blijven bestaan voor bezoekers. De lijst op /beste-kattenbrokken/ linkt nu naar de merkpagina's, die voor dezelfde merken wel klikken haalden. Over acht weken opnieuw bekijken.
- **Farmina en Applaws terug in de index.** Die automatische merkpagina's haalden klikken (Farmina 2, positie 9; Applaws 1, positie 5). Ze staan in `site.yaml` onder `merken_auto_index`. `/merken/bf-petfood/` en `/merken/inaba/` gaven een 404 en gaan nu met een 301 naar /merken/.
- **Interne links naar wat werkt.** Op de homepage staat een blok met de acht onderwerpen waar het meest op gezocht wordt. Merkpagina's linken naar twee merken uit dezelfde hoek en naar twee passende lijsten. Lijsten linken naar hun buren (gezondheid, budget, leeftijd). De merknaam in elke productkaart linkt naar de merkpagina. /beste-kattenvoer/ heeft een sectie met de lijsten per situatie. Productpagina's linken naar de lijst die bij het voer past.
- **Minder links naar productpagina's.** In de scoretabel op merkpagina's krijgen alleen de 15 best scorende een link. Op /merken/felix/ gaat het aantal productlinks van 71 naar 30.
- **Dieetvoer zonder score.** Veterinair dieetvoer krijgt geen cijfer meer, alleen een label en de voedingswaarden. Royal Canin Renal Select stond op een 1,3 omdat de score eiwit beloont. Vastgelegd als versie 1.2 op /hoe-wij-scoren/.
- **Gezondheidspagina's** (nieren, urinary, gevoelige maag, volgens dierenarts, hypoallergeen) beginnen met een blok "Eerst naar de dierenarts" (frontmatter `dierenarts: true`).
- **Productpagina's:** geen dubbele H1's of titels meer, geen code tussen haakjes in titels, en het oordeel in de description noemt een cijfer van dat voer in plaats van een van drie vaste zinnen.
- **Vertrouwen:** contactpagina uitgebreid met een werkende mailto (buiten de e-mailversleuteling van Cloudflare), Over mij legt de rol van Bunt Digital uit en dat alleen bol.com en Zooplus vergeleken worden, de topbalk noemt de prijsdatum per winkel en zegt "partnerlinks" in plaats van "onafhankelijk". Over mij krijgt een Person in het schema, lijsten en homepage een CollectionPage.

Nog door Robin te doen: KvK-naam invullen in `site.yaml` → `contact.legal_name`, een dierenarts of voedingsdeskundige zoeken die de gezondheidspagina's naleest, en een eigen foto als deelafbeelding.

## Vervolg 17 december 2026 (avond)

- **lastmod alleen bij een echte tekstwijziging.** Merk-, product- en automatische pagina's kregen elke dag de feeddatum als lastmod. Nu bepaalt een vingerafdruk van de tekst in `<main>` (zonder cijfers, prijzen, maanden en scripts) of de datum verandert. Opslag in `data/lastmod.json`, bijgewerkt door de feed-workflow. Een handmatige `updated:` in de frontmatter gaat voor.
- **Tijdelijke opruimsitemap** `/sitemap-opruimen.xml` (tot 15 februari 2027) met alle pagina's op noindex, zodat Google de productpagina's uit de eerste weken sneller opnieuw bezoekt en uit de index haalt. Search Console meldt daar 'Ingediend maar noindex'; dat is de bedoeling. Meld hem aan onder Sitemaps.
- **Eerlijke alt-teksten.** De Unsplash-foto's beschrijven nu wat er echt op staat ('Oudere gestreepte kat kijkt rustig opzij') in plaats van een situatie die niet klopt ('Oudere kat met nierproblemen bij een bak renal kattenvoer').

## Vervolg 18 december 2026: alleen houden wat presteerde

Op basis van de Search Console-export van 18 december (19 november tot en met 16 december) en de dekking (585 geïndexeerde URL's, waarvan 468 productpagina's).

- **Productpagina's bestaan niet meer.** Alle ~850 pagina's onder `/kattenvoer/<naam>/` geven een 404. Ze waren automatisch uit de feeds gebouwd, samen 80% van de index, en haalden 2 klikken. Links ernaartoe zijn gewone tekst; de koopknoppen gaan al direct naar bol.com en Zooplus. Schema-lijsten wijzen naar het ankertje op de lijstpagina (`#top-1`). Het URL-register blijft bestaan.
- **Noindex-pagina's bestaan niet meer.** Automatische merkpagina's, de vier `-kattenbrokken`-pagina's en de kennisbankstukken over honden en egels gaan met een 301 naar de pagina erachter.
- **Zwakke pagina's weg** (`site.yaml` → `pagina_weg`, met 301): `/kattenvoer/`, zeven merkpagina's zonder klikken (Lily's Kitchen, Acana, Schesir, Orijen, Hill's, Perfect Fit, CaroCroc), `/beste-kattenvoer-per-ras/` en `/beste-kattenvoer-uit-de-test/`. De teksten in `brands.yaml` blijven staan.
- **Opruimsitemap vervallen**: de pagina's bestaan niet meer, dus een 404 of 301 doet het werk. In Search Console zijn verwijderverzoeken ingediend.
- De site bestaat nu uit 58 pagina's. Plan: per week één lijstje of merkpagina opwaarderen met eigen ervaring, foto's en eigen data. Geen bulk.
