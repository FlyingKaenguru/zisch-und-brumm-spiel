const { test, expect } = require('@playwright/test');
const fs = require('fs');
const http = require('http');
const path = require('path');

const WURZEL = path.join(__dirname, '..');
const UNTERPFAD = '/zisch-und-brumm-spiel/';
const TYPEN = { html: 'text/html', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json', txt: 'text/plain', mp3: 'audio/mpeg' };

// Kleiner Server, der sich wie GitHub Pages verhaelt: Unterpfad, ETag, 10 Minuten Zwischenspeichern
const serverTest = test.extend({
  server: async ({}, use) => {
    const s = { version: 1, kaputt: null };
    const inhalt = name => {
      const d = fs.readFileSync(path.join(WURZEL, name));
      if (name === 'index.html') return Buffer.from(d.toString().replace('<title>', `<title>v${s.version} `));
      if (name === 'game.js') return Buffer.from(d + `\nwindow.testVersion = ${s.version};`);
      return d;
    };
    const srv = http.createServer((req, res) => {
      const name = new URL(req.url, 'http://x').pathname.slice(UNTERPFAD.length) || 'index.html';
      if (name === s.kaputt) return res.writeHead(500).end();
      if (!req.url.startsWith(UNTERPFAD) || !fs.existsSync(path.join(WURZEL, name))) return res.writeHead(404).end();
      const d = inhalt(name);
      res.writeHead(200, { 'content-type': TYPEN[name.split('.').pop()], 'cache-control': 'max-age=600', etag: `"${s.version}-${d.length}"` }).end(d);
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    s.url = `http://127.0.0.1:${srv.address().port}${UNTERPFAD}`;
    s.aus = () => new Promise(r => { srv.close(r); srv.closeAllConnections(); });
    await use(s);
    if (srv.listening) await s.aus();
  },
});

const bereit = page => page.waitForFunction(() => window.__bahn && window.testVersion);
const stand = page => page.evaluate(() => [document.title.split(' ')[0], window.testVersion]);
async function ersterBesuch(page, server) {
  await page.goto(server.url);
  await bereit(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
}

serverTest('Offline: startet ohne Netz, auch nach „Alles löschen“', async ({ page, server }) => {
  await ersterBesuch(page, server);
  await page.evaluate(() => { localStorage.setItem('bahn-eltern', '{"sound":false}'); localStorage.setItem('fremd', '1'); });
  await server.aus();
  await page.reload();
  await bereit(page);
  await expect(page.locator('#cards button').first()).toBeVisible();
  expect(await page.evaluate(() => Promise.all(['pfeife.mp3', 'tschuff.mp3'].map(f => fetch(f).then(r => r.ok))))).toEqual([true, true]);

  await page.evaluate(() => { document.getElementById('parents').classList.remove('hidden'); window.alt = true; });
  await page.locator('#pClear').hover();
  await page.mouse.down();
  await page.waitForFunction(() => !window.alt && window.testVersion); // die Seite hat sich neu geladen
  await page.mouse.up();
  await expect(page.locator('#cards button').first()).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('bahn-eltern'), localStorage.getItem('fremd')])).toEqual([null, '1']);
});

serverTest('Offline: neue Version kommt beim nächsten Öffnen, aber nur vollständig', async ({ page, server }) => {
  await ersterBesuch(page, server);
  server.version = 2;
  await page.goto(server.url);
  await bereit(page);
  expect(await stand(page)).toEqual(['v2', 2]);

  server.version = 3;
  server.kaputt = 'game.js';
  await page.goto(server.url);
  await bereit(page);
  expect(await stand(page)).toEqual(['v2', 2]);
});
