const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

// Zurueck-Taste: page.goBack() geht im Verlauf zurueck wie die Taste am Handy
async function oeffne(page) {
  await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
  await page.route('**/*', route => {
    const name = new URL(route.request().url()).pathname;
    const datei = path.join(__dirname, '..', name === '/' ? 'index.html' : name);
    return fs.existsSync(datei) ? route.fulfill({ path: datei }) : route.fulfill({ status: 404 });
  });
  await page.goto('http://spiel.test/');
  await page.waitForFunction(() => window.__bahn);
}
const ebene = page => page.evaluate(() => history.state?.ebene || 0);
const ist = (page, n) => expect.poll(() => ebene(page)).toBe(n); // Schliessen per Knopf raeumt den Verlauf erst kurz danach auf
const modus = page => page.evaluate(() => window.__bahn.state().mode);
const bahnen = page => page.evaluate(() => JSON.parse(localStorage.getItem('bahn-varianten')) || []);
const vor = (page, s) => page.evaluate(s => window.__bahn.advance(s), s);
async function zurueck(page, n) { await page.goBack(); await ist(page, n); }
async function baue(page) {
  await page.locator('#cards [data-preset=empty]').click();
  await vor(page, .1);
  await page.locator('#build button[data-tool=track]').click();
  for (let x = 13; x <= 18; x++) await page.mouse.click(...await page.evaluate(x => window.__bahn.screenOf(x, 18), x));
}

test('Zurück: aus dem Bauen ins Hauptmenü, das Gebaute ist gespeichert', async ({ page }) => {
  await oeffne(page);
  await baue(page);
  await zurueck(page, 0);
  await expect(page.locator('#start')).toBeVisible();
  expect((await bahnen(page))[0].world.tracks).toHaveLength(6);
});

test('Zurück: gespeicherte Karten, Nachfrage und geladene Bahn', async ({ page }) => {
  await oeffne(page);
  await baue(page);
  await page.locator('#bHome').click();
  await ist(page, 0);

  await page.locator('#bLoad').click();
  await ist(page, 1);
  await zurueck(page, 0);
  await expect(page.locator('#saved')).toBeHidden();
  await expect(page.locator('#start')).toBeVisible();

  await page.locator('#bLoad').click();
  await page.locator('#sDel').click();
  await page.locator('#slots button').click();
  await ist(page, 2);
  await zurueck(page, 1); // behalten
  await expect(page.locator('#ask')).toBeHidden();
  await expect(page.locator('#saved')).toBeVisible();
  expect(await bahnen(page)).toHaveLength(1);

  await page.locator('#slots button').click();
  await expect.poll(() => modus(page)).toBe('drive');
  await ist(page, 1);
  await zurueck(page, 0);
  await expect(page.locator('#start')).toBeVisible();
});

test('Zurück: Lokschuppen, Ansicht, Bauen und Fahren je eine Ebene', async ({ page }) => {
  await oeffne(page);
  await page.locator('#cards [data-preset=oval]').click();
  await page.locator('#fleetTrains button').first().click(); // klappt die Züge und den Lokschuppen auf
  await page.locator('#bShed').click();
  await ist(page, 3);
  await zurueck(page, 1);
  await expect(page.locator('#shed')).toBeHidden();

  await page.locator('#bCam').click();
  await ist(page, 2);
  await zurueck(page, 1);
  await expect(page.locator('#views')).toBeHidden();

  await page.locator('#bBuild').click();
  await page.locator('#build button[data-tool=house]').click();
  await ist(page, 3);
  await zurueck(page, 2);
  await expect(page.locator('#pick')).toBeHidden();
  expect(await modus(page)).toBe('build');
  await zurueck(page, 1);
  expect(await modus(page)).toBe('drive');
  await zurueck(page, 0);
  await expect(page.locator('#start')).toBeVisible();
});

test('Zurück: mitten im Zugwechsel an der Drehscheibe', async ({ page }) => {
  await oeffne(page);
  await page.locator('#cards [data-preset=oval]').click();
  await page.evaluate(() => { const b = document.querySelectorAll('#fleetTrains button'); b[1].click(); });
  await vor(page, 3);
  expect(await page.evaluate(() => window.__bahn.fleet().shunting)).toBe(true);
  await zurueck(page, 0);
  await vor(page, 20);
  await expect(page.locator('#start')).toBeVisible();
  for (const id of ['top', 'drive', 'fleet', 'sig']) await expect(page.locator('#' + id)).toBeHidden();
  await page.locator('#cards [data-preset=oval]').click();
  await page.locator('#bGo').click();
  await vor(page, 1);
  expect(await page.evaluate(() => window.__bahn.state())).toMatchObject({ mode: 'drive', running: true });
});

test('Zurück: Elternbereich, und auf dem Startbild geht es hinaus', async ({ page }) => {
  await oeffne(page);
  const box = await page.locator('#bGear').boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await expect(page.locator('#parents')).toBeVisible();
  await page.mouse.up();
  await ist(page, 1);
  await zurueck(page, 0);
  await expect(page.locator('#parents')).toBeHidden();

  await page.locator('#cards [data-preset=oval]').click();
  await ist(page, 1);
  await page.reload(); // neu geladen: Startbild, also auch keine Ebene mehr im Verlauf
  await page.waitForFunction(() => window.__bahn);
  await ist(page, 0);

  await page.locator('#legal a').first().click(); // „Zurück zum Spiel“ legt keine weitere Seite auf den Verlauf
  await page.locator('a.z').click();
  await page.waitForFunction(() => window.__bahn, null, { polling: 100 }); // ohne polling wartet es auf das angehaltene requestAnimationFrame
  await page.goBack();
  expect(page.url()).toBe('about:blank');
});
