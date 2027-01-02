const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'tests',
  fullyParallel: true, // jeder Test hat seine eigene Seite und seinen eigenen Speicher
  timeout: 60_000, // ohne Grafikkarte (GitHub Actions) rechnet WebGL langsam
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { browserName: 'chromium', viewport: { width: 1000, height: 700 } },
});
