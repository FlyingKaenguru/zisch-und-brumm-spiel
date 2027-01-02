const { test: basis, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const WURZEL = path.join(__dirname, '..');
const SPIEL = 'http://spiel.test/';

// Das Spiel kommt direkt von der Platte, ein Webserver ist nicht noetig.
// Jeder Fehler im Spiel und jede fehlende Datei laesst den Test scheitern.
const test = basis.extend({
  page: async ({ page }, use) => {
    const fehler = [];
    page.on('pageerror', e => fehler.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const datei = path.join(WURZEL, url.pathname === '/' ? 'index.html' : url.pathname);
      if (url.origin + '/' === SPIEL && fs.existsSync(datei)) return route.fulfill({ path: datei });
      if (url.pathname !== '/favicon.ico') fehler.push('Nicht gefunden: ' + url);
      return route.fulfill({ status: 404 });
    });
    await use(page);
    expect(fehler).toEqual([]);
  },
});

// angehalten: die Uhr des Spiels laeuft nur ueber vor(), damit Fahrten immer gleich ablaufen
async function oeffne(page, { angehalten = true } = {}) {
  if (angehalten) await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
  await page.goto(SPIEL);
  await page.waitForFunction(() => window.__bahn);
}
const zustand = page => page.evaluate(() => window.__bahn.state());
const ei = page => page.evaluate(() => window.__bahn.egg());
const vor = (page, sekunden) => page.evaluate(sek => window.__bahn.advance(sek), sekunden);
const gespeichert = page => page.evaluate(() => JSON.parse(localStorage.getItem('bahn-varianten')) || []);

async function tippe(page, x, y) {
  const [px, py] = await page.evaluate(([x, y]) => window.__bahn.screenOf(x, y), [x, y]);
  await page.mouse.click(px, py);
}
async function werkzeug(page, name) {
  await page.locator(`#build button[data-tool=${name}]`).click();
}
// Gerades Gleis von links nach rechts in der Mitte der Wiese
async function baueGleis(page, von = 5, bis = 10) {
  await page.locator('#cards [data-preset=empty]').click();
  await vor(page, .1); // Kamera auf die Wiese richten
  await werkzeug(page, 'track');
  for (let x = von; x <= bis; x++) await tippe(page, x, 6);
}

test('Bauen: Gleise und Haus setzen, zurücknehmen und wegwischen', async ({ page }) => {
  await oeffne(page);
  await baueGleis(page);
  expect(await zustand(page)).toMatchObject({ mode: 'build', tracks: 6, things: 0 });

  await werkzeug(page, 'house');
  await page.locator('#picks [data-sort="1"]').click();
  await tippe(page, 7, 5);
  expect(await zustand(page)).toMatchObject({ tracks: 6, things: 1 });

  await tippe(page, 8, 6); // auf ein Gleis passt kein Haus
  expect(await zustand(page)).toMatchObject({ tracks: 6, things: 1 });

  await page.locator('#bUndo').click();
  expect(await zustand(page)).toMatchObject({ tracks: 6, things: 0 });

  await werkzeug(page, 'erase');
  await tippe(page, 10, 6);
  expect(await zustand(page)).toMatchObject({ tracks: 5, things: 0 });
});

test('Fahren: vorwärts, anhalten und rückwärts', async ({ page }) => {
  await oeffne(page);
  await page.locator('#cards [data-preset=oval]').click();
  const start = await zustand(page);
  expect(start).toMatchObject({ mode: 'drive', running: false });

  await page.locator('#bGo').click();
  await vor(page, 1);
  const gefahren = await zustand(page);
  expect(gefahren).toMatchObject({ running: true, dir: 1 });
  expect(gefahren.loco).not.toEqual(start.loco);

  await page.locator('#bGo').click();
  await vor(page, 1);
  const gehalten = await zustand(page);
  expect(gehalten.running).toBe(false);
  expect(gehalten.loco).toEqual(gefahren.loco);

  await page.locator('#bBack').click();
  await vor(page, .5);
  const zurueck = await zustand(page);
  expect(zurueck).toMatchObject({ running: true, dir: -1 });
  expect(zurueck.loco).not.toEqual(gehalten.loco);
});

test('Fahren: der Zug fährt auch mit der echten Uhr von selbst', async ({ page }) => {
  await oeffne(page, { angehalten: false });
  await page.locator('#cards [data-preset=oval]').click();
  const { loco } = await zustand(page);
  await page.locator('#bGo').click();
  await expect.poll(async () => (await zustand(page)).loco).not.toEqual(loco);
});

test('Testschnittstelle: Zug und Autos sind getrennt abfragbar', async ({ page }) => {
  await oeffne(page);
  await page.locator('#cards [data-preset=oval]').click();
  await vor(page, .1);
  const { cars, cabs, loco } = await page.evaluate(() => ({ cars: window.__bahn.cars(), cabs: window.__bahn.cabs(), loco: window.__bahn.state().loco }));
  expect(cars).toHaveLength(3); // Lok und zwei Wagen
  expect(cars[0].slice(0, 2)).toEqual(loco);
  expect(cabs).toEqual([]); // ohne Strasse keine Autos
});

test('Speichern: die gebaute Bahn ist nach dem Neuladen noch da', async ({ page }) => {
  await oeffne(page);
  await expect(page.locator('#bLoad')).toBeHidden();
  await baueGleis(page);
  await werkzeug(page, 'farm');
  await page.locator('#picks [data-sort="0"]').click();
  await tippe(page, 7, 4);
  await expect.poll(async () => (await gespeichert(page))[0]?.world.things.length).toBe(1); // speichert von selbst

  await page.reload();
  await page.waitForFunction(() => window.__bahn);
  await page.locator('#bLoad').click();
  await expect(page.locator('#slots button')).toHaveCount(1);
  await page.locator('#slots button').click();
  expect(await zustand(page)).toMatchObject({ mode: 'drive', tracks: 6, things: 1 });
});

test('Osterei: der Zug kracht in den Bauernhof und setzt zurück', async ({ page }) => {
  await oeffne(page);
  await baueGleis(page);
  await werkzeug(page, 'farm');
  await page.locator('#picks [data-sort="0"]').click();
  await tippe(page, 11, 6); // direkt hinter dem Prellbock
  await werkzeug(page, 'go');
  await page.locator('#bGo').click();

  const verlauf = await page.evaluate(() => {
    const phasen = [];
    let truemmer = 0;
    for (let i = 0; i < 100; i++) { // hoechstens 40 Sekunden Spielzeit; jeder Schritt zeichnet ein Bild
      window.__bahn.advance(.4);
      const e = window.__bahn.egg();
      truemmer = Math.max(truemmer, e.debris);
      if (e.phase !== phasen.at(-1)) phasen.push(e.phase);
      if (e.n && !e.phase) break;
    }
    return { phasen, truemmer };
  });
  expect(verlauf.phasen.filter(Boolean)).toEqual(['in', 'stay', 'out']);
  expect(verlauf.truemmer).toBe(33); // 9 Huehner und 24 Nuggets
  expect(await ei(page)).toMatchObject({ n: 1 });
  expect(await zustand(page)).toMatchObject({ running: true, things: 1, tracks: 6 }); // der Hof bleibt ganz

  const vorher = (await zustand(page)).loco;
  await vor(page, .5);
  expect((await zustand(page)).loco).not.toEqual(vorher); // er faehrt weiter, weg vom Hof
});

// Lange Gerade mit Steinbruch vorne und Lagerhaus hinten, dazu ein eigener Zug
async function ladeBahn(page, wagen) {
  await page.addInitScript(w => localStorage.getItem('bahn-zuege') || localStorage.setItem('bahn-zuege', JSON.stringify({ active: 0, trains: [{ loco: 'diesel', color: 1, wagons: w }, { loco: 'dampf', color: 0, wagons: ['offen'] }] })), wagen);
  await oeffne(page);
  await baueGleis(page, 1, 11);
  await werkzeug(page, 'cargo');
  await page.locator('#picks [data-sort="0"]').click();
  await tippe(page, 6, 5);
  await werkzeug(page, 'cargo');
  await page.locator('#picks [data-sort="4"]').click();
  await tippe(page, 10, 5);
  await werkzeug(page, 'go');
}
const fracht = page => page.evaluate(() => window.__bahn.cargo());
const fahreBis = (page, bedingung) => page.evaluate(text => { // hoechstens 60 Sekunden Spielzeit
  const fertig = new Function('c', 'return ' + text);
  for (let i = 0; i < 150; i++) { if (fertig(window.__bahn.cargo())) return true; window.__bahn.advance(.4); }
  return false;
}, bedingung);

test('Güterwagen: Loren am Steinbruch beladen, am Lagerhaus abladen', async ({ page }) => {
  await ladeBahn(page, ['lore', 'holz', 'lore']); // gespeicherter Zug von frueher, ohne Angabe zur Ladung
  expect(await fracht(page)).toMatchObject({ load: [0, 0, 0], visible: [0, 0, 0], delivered: {} });

  await page.locator('#bGo').click();
  expect(await fahreBis(page, 'c.load[0] && c.load[2] && !c.flying')).toBe(true);
  expect(await fracht(page)).toMatchObject({ load: [1, 0, 1], visible: [5, 0, 5] }); // der Holzwagen bleibt leer

  expect(await fahreBis(page, 'c.delivered["10,5"]?.length === 2')).toBe(true);
  expect(await fracht(page)).toMatchObject({ load: [0, 0, 0], visible: [0, 0, 0], delivered: { '10,5': ['stein', 'stein'] } });
});

test('Güterwagen: die Ladung bleibt beim Umbauen und nach dem Neuladen im Wagen', async ({ page }) => {
  await ladeBahn(page, ['lore']);
  await page.locator('#bGo').click();
  expect(await fahreBis(page, 'c.load[0]')).toBe(true);
  await page.locator('#bBuild').click(); // mitten im Beladen
  await vor(page, .1);
  expect(await fracht(page)).toMatchObject({ load: [1], visible: [5], flying: 0 });

  await page.reload();
  await page.waitForFunction(() => window.__bahn);
  expect(await fracht(page)).toMatchObject({ load: [1], visible: [5] });
});

test('Güterwagen: jede Ware findet ihren Wagen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bahn-zuege', JSON.stringify({ active: 0, trains: [{ loco: 'elok', color: 2, wagons: ['holz', 'tank', 'container', 'gueter'] }, { loco: 'dampf', color: 0, wagons: [] }] })));
  await oeffne(page);
  await baueGleis(page, 1, 11);
  for (const [sorte, x] of [[1, 7], [2, 8], [3, 9]]) {
    await werkzeug(page, 'cargo');
    await page.locator(`#picks [data-sort="${sorte}"]`).click();
    await tippe(page, x, 5);
  }
  await werkzeug(page, 'farm');
  await page.locator('#picks [data-sort="0"]').click();
  await tippe(page, 10, 5);
  await werkzeug(page, 'go');
  await page.locator('#bGo').click();
  expect(await fahreBis(page, 'c.load.every(Boolean) && !c.flying')).toBe(true);
  expect((await fracht(page)).visible).toEqual([3, 4, 1, 4]);
});

test('Güterwagen: am Gleisende werden auch die hinteren Wagen beladen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bahn-zuege', JSON.stringify({ active: 0, trains: [{ loco: 'elok', color: 2, wagons: ['offen', 'lore', 'lore', 'lore'] }, { loco: 'dampf', color: 0, wagons: [] }] })));
  await oeffne(page);
  await baueGleis(page, 2, 10);
  await werkzeug(page, 'cargo');
  await page.locator('#picks [data-sort="0"]').click();
  await tippe(page, 10, 5); // neben dem letzten Gleis
  await werkzeug(page, 'go');
  await page.locator('#bGo').click();
  expect(await fahreBis(page, 'c.load.join() === "0,1,1,1" && !c.flying')).toBe(true);
  expect((await fracht(page)).visible).toEqual([0, 5, 5, 5]);
});

// Kampagne: eine Aufgabe oeffnen und das Gleis Feld fuer Feld legen
async function oeffneAufgabe(page, n) {
  await page.locator('#cards [data-preset=kampagne]').click();
  await page.locator(`#levelList [data-level="${n}"]`).click();
  await vor(page, .1);
}
async function lege(page, ...ecken) { // von Ecke zu Ecke, waagrecht oder senkrecht
  let [x, y] = ecken[0];
  await tippe(page, x, y);
  for (const [zx, zy] of ecken.slice(1)) while (x !== zx || y !== zy) { x += Math.sign(zx - x); y += Math.sign(zy - y); await tippe(page, x, y); }
}
const aufgabe = page => page.evaluate(() => window.__bahn.level());
const bisGeschafft = page => page.evaluate(() => { // hoechstens 80 Sekunden Spielzeit
  for (let i = 0; i < 200 && !window.__bahn.level().won; i++) window.__bahn.advance(.4);
  return window.__bahn.level();
});
const STRECKEN = [
  [[2, 4], [12, 4], [12, 8], [14, 8]],
  [[2, 8], [6, 8], [6, 6], [10, 6], [10, 4], [14, 4]],
  [[2, 3], [14, 3], [14, 5], [11, 5], [11, 9], [8, 9]],
];
const ZIELE = [{ stein: 1 }, { holz: 2 }, { stein: 1, oel: 1 }];

for (const n of [0, 1, 2]) test(`Kampagne: Aufgabe ${n + 1} lässt sich lösen`, async ({ page }) => {
  await oeffne(page);
  await oeffneAufgabe(page, n);
  await lege(page, ...STRECKEN[n]);
  await werkzeug(page, 'go');
  await page.locator('#bGo').click();
  expect(await bisGeschafft(page)).toEqual({ n, got: ZIELE[n], won: true });
  await expect(page.locator('#win')).toBeVisible();
  await expect(page.locator('#winNext')).toBeVisible({ visible: n < 2 });
  await page.locator('#winList').click();
  await expect(page.locator(`#levelList [data-level="${n}"] .ok`)).toHaveCount(Object.values(ZIELE[n]).reduce((a, b) => a + b)); // Haken statt Sterne
  await page.locator(`#levelList [data-level="${n}"]`).click(); // das Gebaute ist noch da
  expect((await zustand(page)).tracks).toBeGreaterThan(10);
});

test('Kampagne: Orte bleiben stehen, angefangene Strecke bleibt, freies Spiel ist unberührt', async ({ page }) => {
  await oeffne(page);
  await page.evaluate(() => localStorage.setItem('bahn-zuege', JSON.stringify({ active: 0, trains: [{ loco: 'elok', color: 2, wagons: ['offen'] }, { loco: 'dampf', color: 0, wagons: [] }] })));
  await page.reload();
  await page.waitForFunction(() => window.__bahn);
  await oeffneAufgabe(page, 0);
  const { things } = await zustand(page);
  await werkzeug(page, 'erase');
  await tippe(page, 2, 3); // der Steinbruch
  expect((await zustand(page)).things).toBe(things);

  await werkzeug(page, 'track');
  await lege(page, [2, 4], [5, 4]);
  await werkzeug(page, 'go'); // das Lagerhaus hat noch kein Gleis
  expect(await zustand(page)).toMatchObject({ mode: 'build', tracks: 4 });

  await page.locator('#bHome').click();
  expect(await aufgabe(page)).toBe(null);
  expect((await fracht(page)).wagons).toEqual(['offen']); // wieder der eigene Zug
  await page.reload();
  await page.waitForFunction(() => window.__bahn);
  expect(await gespeichert(page)).toEqual([]); // keine eigene Bahn angelegt
  await oeffneAufgabe(page, 0);
  expect(await zustand(page)).toMatchObject({ tracks: 4 });
});

test('Kampagne: alle Bauteile sind da, nur die Orte der Aufgabe und der Fluss bleiben', async ({ page }) => {
  await oeffne(page);
  await oeffneAufgabe(page, 1);
  await expect(page.locator('#parts button:visible')).toHaveCount(16);
  const vorher = await zustand(page);
  await werkzeug(page, 'house');
  await page.locator('#picks [data-sort="0"]').click();
  await tippe(page, 5, 5);
  await werkzeug(page, 'cargo');
  await page.locator('#picks [data-sort="0"]').click();
  await tippe(page, 2, 9); // der Wald wird kein Steinbruch
  expect((await zustand(page)).things).toBe(vorher.things + 1);

  await werkzeug(page, 'erase');
  for (const [x, y] of [[2, 9], [14, 3], [8, 6]]) await tippe(page, x, y); // Wald, Lagerhaus, Fluss
  expect((await zustand(page)).things).toBe(vorher.things + 1);
  await tippe(page, 3, 2); // ein Haus der Karte darf weg
  expect((await zustand(page)).things).toBe(vorher.things);
  const welt = () => page.evaluate(() => JSON.parse(localStorage.getItem('bahn-kampagne'))?.worlds[1]);
  await expect.poll(async () => (await welt())?.things.length).toBe(vorher.things);
  const { things, water } = await welt();
  expect(things.find(o => o.x === 2 && o.y === 9)).toMatchObject({ type: 'cargo', variant: 1 });
  expect(water).toHaveLength(13);
});
