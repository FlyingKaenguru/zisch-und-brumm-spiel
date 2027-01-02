const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

async function oeffne(page) {
  await page.route('**/*', route => {
    const name = new URL(route.request().url()).pathname;
    const datei = path.join(__dirname, '..', name === '/' ? 'index.html' : name);
    return fs.existsSync(datei) ? route.fulfill({ path: datei }) : route.fulfill({ status: 404 });
  });
  await page.goto('http://spiel.test/');
  await page.waitForFunction(() => window.__bahn);
}
// So meldet sich Chrome, wenn sich das Spiel installieren laesst
const melde = (page, outcome) => page.evaluate(outcome => {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  e.prompt = async () => { window.gefragt = (window.gefragt || 0) + 1; };
  e.userChoice = Promise.resolve({ outcome });
  dispatchEvent(e);
}, outcome);

test('Installieren: der Knopf erscheint nur, wenn es geht, und fragt direkt nach', async ({ page }) => {
  await oeffne(page);
  const knopf = page.locator('#bInstall');
  await expect(knopf).toBeHidden();

  await melde(page, 'dismissed');
  await knopf.click();
  expect(await page.evaluate(() => window.gefragt)).toBe(1);
  await knopf.click(); // abgelehnt: dieselbe Frage geht kein zweites Mal, also der Weg ueber das Menue
  await expect(page.locator('#toast')).toContainText('App installieren');

  await melde(page, 'accepted');
  await knopf.click();
  await expect(knopf).toBeHidden();
  expect(await page.evaluate(() => window.gefragt)).toBe(2);
});

for (const app of [false, true]) test(`Installieren: iPhone ${app ? 'in der App ohne Knopf' : 'im Browser mit Anleitung'}`, async ({ page }) => {
  await page.addInitScript(app => {
    Object.defineProperty(navigator, 'standalone', { value: app });
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
  }, app);
  await oeffne(page);
  const knopf = page.locator('#bInstall');
  if (app) return expect(knopf).toBeHidden();
  await knopf.click();
  await expect(page.locator('#toast')).toContainText('Zum Home-Bildschirm');
});
