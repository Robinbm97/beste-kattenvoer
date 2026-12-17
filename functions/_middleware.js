// Pagina's die bewust zijn verwijderd (17 dec 2026) geven een 410 Gone, zodat Google ze snel uit de
// index haalt. dist/_routes.json zorgt dat deze functie alleen op die URL's draait.
import gone from './gone.js';

const GONE = new Set(gone);
const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deze pagina bestaat niet meer</title><style>body{font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;color:#13302F;line-height:1.6}a{color:#0b6b5f}</style></head><body><h1>Deze pagina bestaat niet meer</h1><p>Ik heb de site opgeschoond en deze pagina weggehaald. Het voer dat ik aanraad staat bij <a href="/beste-kattenvoer/">het beste kattenvoer</a>, en alle lijstjes vind je bij <a href="/beste-lijstjes/">mijn beste-lijstjes</a>.</p></body></html>`;

export async function onRequest({ request, next }) {
  const p = new URL(request.url).pathname;
  const u = p.endsWith('/') ? p : p + '/';
  if (u.startsWith('/kattenvoer/') || u.startsWith('/merken/') || GONE.has(u)) {
    return new Response(html, { status: 410, headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': 'public, max-age=3600' } });
  }
  return next();
}
