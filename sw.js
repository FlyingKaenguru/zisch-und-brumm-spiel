// Offline-Speicher. Bei jedem Start wird nachgesehen, ob sich eine Datei geaendert hat; es gibt keine Versionsnummer zum Hochzaehlen.
// Ein neuer Stand wird immer vollstaendig geladen und erst beim Oeffnen der Seite uebernommen, damit nie alte und neue Dateien gemischt laufen.
// Neue Dateien, die das Spiel offline braucht, hier eintragen.
const FILES = ['./', 'game.js', 'three.module.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/icon-maskable-512.png', 'impressum.html', 'datenschutz.html', 'LIZENZ-three.txt', 'LIZENZ-fredoka.txt',
  'pfeife.mp3', 'tschuff.mp3', 'LIZENZ-geraeusche.txt'];
// Der Speicher gilt fuer die ganze Domain (alle GitHub-Pages-Projekte), daher eindeutige Namen
const LIVE = 'zisch-und-brumm', NEXT = 'zisch-und-brumm-neu', WAIT = 3000;
const SCOPE = self.registration.scope, HOME = new URL('./', SCOPE).href, DONE = new URL('__vollstaendig', SCOPE).href;
// GitHub Pages erlaubt 10 Minuten Zwischenspeichern; damit naehme der Browser nach einem Update die alte game.js, ohne hier zu fragen
const keepable = res => { const headers = new Headers(res.headers); headers.set('cache-control', 'no-cache'); return new Response(res.body, { headers }); };
const tag = r => r.headers.get('etag') || r.headers.get('last-modified');

let running = null;
const refresh = () => running ||= load().finally(() => { running = null; });
// Laedt alle Dateien nach NEXT, wenn sich mindestens eine geaendert hat. Schlaegt eine fehl, bleibt der alte Stand.
async function load() {
  const live = await caches.open(LIVE), required = new Set(FILES.map(f => new URL(f, SCOPE).href));
  const urls = new Set([...required, ...(await live.keys()).map(r => r.url)]);
  let changed = false;
  const got = await Promise.all([...urls].map(async url => {
    const res = await fetch(url, { cache: 'no-cache' }); // beim Server nachfragen statt dem Browser-Cache zu glauben
    if (res.status === 404 && !required.has(url)) { changed = true; return null; }
    if (!res.ok || res.redirected) throw new Error(url + ': ' + res.status);
    const old = await live.match(url);
    if (!old || !tag(res) || tag(old) !== tag(res)) changed = true;
    return [url, res];
  }));
  await caches.delete(NEXT);
  if (!changed) { for (const g of got) g?.[1].body?.cancel(); return; }
  const next = await caches.open(NEXT);
  await Promise.all(got.filter(Boolean).map(([url, res]) => next.put(url, keepable(res))));
  await next.put(DONE, new Response('ok'));
}
// Uebernimmt einen vollstaendig geladenen Stand. Bricht das ab, wird es beim naechsten Start wiederholt.
async function adopt() {
  if (!await caches.has(NEXT)) return;
  const next = await caches.open(NEXT), live = await caches.open(LIVE);
  if (!await next.match(DONE)) return;
  const keep = new Set();
  for (const req of await next.keys()) if (req.url !== DONE) { keep.add(req.url); await live.put(req.url, await next.match(req)); }
  for (const req of await live.keys()) if (!keep.has(req.url)) await live.delete(req);
  await caches.delete(NEXT);
}

async function page(request, update) {
  // Langsames oder totes Netz: nach WAIT startet der gespeicherte Stand, der neue kommt beim naechsten Start
  await Promise.race([update, new Promise(r => setTimeout(r, WAIT))]);
  await adopt().catch(() => {});
  return file(request);
}
async function file(request) {
  const url = new URL(request.url); url.search = url.hash = '';
  if (url.href === HOME + 'index.html') url.href = HOME;
  const live = await caches.open(LIVE), hit = await live.match(url.href);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.status !== 200 || res.redirected || res.type !== 'basic') return res;
  const kept = keepable(res);
  await live.put(url.href, kept.clone()).catch(() => {});
  return kept;
}

self.addEventListener('install', e => e.waitUntil((async () => {
  self.skipWaiting();
  if (!await (await caches.open(LIVE)).match(HOME)) { await refresh(); await adopt(); }
})()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE)) return;
  if (request.mode !== 'navigate') { e.respondWith(file(request)); return; }
  const update = navigator.onLine ? refresh().catch(() => {}) : Promise.resolve();
  e.waitUntil(update);
  e.respondWith(page(request, update));
});
