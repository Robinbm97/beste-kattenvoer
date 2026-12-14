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
