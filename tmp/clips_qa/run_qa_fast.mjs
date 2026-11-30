import { chromium } from 'playwright';
import fs from 'fs';

const URL = 'http://localhost:3000/clips';

const VIEWPORTS = [
  { name: 'mobile-375', width: 375, height: 812 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-430', width: 430, height: 932 },
  { name: 'desktop-1280', width: 1280, height: 720 },
  { name: 'desktop-1366', width: 1366, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
];

async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  });

  const report = { viewports: {}, network: { mixkit403: 0, consoleErrors: 0 } };

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();

    let mixkit403 = 0;
    let consoleErrors = 0;

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors++;
    });
    page.on('response', (res) => {
      if (res.url().includes('mixkit.co') && res.status() === 403) {
        mixkit403++;
      }
    });

    try {
      await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForSelector('[data-testid="clips-view"]', { timeout: 10000 });
      await page.waitForTimeout(1500);

      const metrics = await page.evaluate(() => {
        const video = document.querySelector('video');
        const stage = document.querySelector('[data-testid^="clip-slide-"], .clips-player');
        const transport = document.querySelector('[data-testid="transport-dock"], .clips-player video ~ div');
        const header = document.querySelector('header');

        const vRect = video ? video.getBoundingClientRect() : null;
        const sRect = stage ? stage.getBoundingClientRect() : null;
        const tRect = transport ? transport.getBoundingClientRect() : null;
        const hRect = header ? header.getBoundingClientRect() : null;

        return {
          videoBox: vRect ? { w: Math.round(vRect.width), h: Math.round(vRect.height), top: Math.round(vRect.top), bottom: Math.round(vRect.bottom) } : null,
          stageBox: sRect ? { w: Math.round(sRect.width), h: Math.round(sRect.height) } : null,
          headerBox: hRect ? { h: Math.round(hRect.height) } : null,
          docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });

      report.viewports[vp.name] = { success: true, metrics };
    } catch (e) {
      report.viewports[vp.name] = { success: false, error: e.message };
    }

    report.network.mixkit403 += mixkit403;
    report.network.consoleErrors += consoleErrors;
    await context.close();
  }

  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

run().catch(err => {
  console.error('Fast QA failed:', err);
  process.exit(1);
});
