import { chromium } from 'playwright';
import fs from 'fs';

const URL = 'http://localhost:3000/clips';
const EXEC_PATH = '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

const VIEWPORTS = [
  { name: 'mobile-375', width: 375, height: 812 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-430', width: 430, height: 932 },
  { name: 'desktop-1280', width: 1280, height: 720 },
  { name: 'desktop-1366', width: 1366, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
];

async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: EXEC_PATH });
  const results = {
    liveViewports: {},
    aspectRatios: {},
    interactions: {},
    networkCheck: { mixkit403: 0, pageErrors: [], consoleErrors: [] },
  };

  // 1. Live route check across all 6 viewports + network check
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();

    const mixkitResponses = [];
    const pageErrors = [];
    const consoleErrors = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.url().includes('mixkit.co')) {
        mixkitResponses.push({ url: res.url(), status: res.status() });
      }
    });

    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="clips-view"]', { timeout: 20000 });
    await page.waitForTimeout(3000);

    const metrics = await page.evaluate(() => {
      const clipsView = document.querySelector('[data-testid="clips-view"]');
      const players = document.querySelectorAll('.clips-player');
      const player = players[0];
      const videoStage = player?.children?.[0];
      const desktopDock = player?.children?.[1];
      const video = player?.querySelector('video');
      const header = clipsView?.querySelector('header');
      const overlayEl = player?.querySelector('.bg-gradient-to-t');

      const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
      const vRect = video ? video.getBoundingClientRect() : null;
      const sRect = videoStage ? videoStage.getBoundingClientRect() : null;
      const dRect = (desktopDock && getComputedStyle(desktopDock).display !== 'none') ? desktopDock.getBoundingClientRect() : null;
      const hRect = header ? header.getBoundingClientRect() : null;
      const oRect = overlayEl ? overlayEl.getBoundingClientRect() : null;

      return {
        clipCount: players.length,
        docOverflow,
        headerHeight: hRect ? Math.round(hRect.height) : 0,
        stageRect: sRect ? { w: Math.round(sRect.width), h: Math.round(sRect.height), top: Math.round(sRect.top), bottom: Math.round(sRect.bottom) } : null,
        videoRect: vRect ? { w: Math.round(vRect.width), h: Math.round(vRect.height), top: Math.round(vRect.top), bottom: Math.round(vRect.bottom) } : null,
        desktopDockRect: dRect ? { w: Math.round(dRect.width), h: Math.round(dRect.height), top: Math.round(dRect.top), bottom: Math.round(dRect.bottom) } : null,
        overlayHeight: oRect ? Math.round(oRect.height) : 0,
        videoNatural: video ? { vw: video.videoWidth, vh: video.videoHeight, src: video.currentSrc?.slice(0, 90) } : null,
        transportBelowVideo: (vRect && dRect) ? (dRect.top >= vRect.bottom - 2) : null,
        hudCoveragePct: (sRect && oRect && sRect.height > 0) ? +((oRect.height / sRect.height) * 100).toFixed(1) : null,
      };
    });

    // Check Filters panel wrapping + close button touch target on mobile-375
    let filterCheck = null;
    if (vp.name === 'mobile-375' && metrics.clipCount > 0) {
      const moreBtn = page.locator('button[aria-label="More actions"], button[aria-label="მეტი ხელსაწყო"]').locator('visible=true').first();
      if (await moreBtn.count()) {
        await moreBtn.click();
        await page.waitForTimeout(300);
      }
      const filtersBtn = page.locator('button:has-text("Filters"), button:has-text("ფილტრები")').locator('visible=true').first();
      if (await filtersBtn.count()) {
        await filtersBtn.click();
        await page.waitForTimeout(400);
        filterCheck = await page.evaluate(() => {
          const closeBtn = document.querySelector('button[aria-label="Close filters"], button[aria-label="დახურვა"]');
          const panel = closeBtn?.parentElement;
          const rect = panel?.getBoundingClientRect();
          const closeRect = closeBtn?.getBoundingClientRect();
          return {
            visible: !!rect && rect.width > 0,
            fitsViewport: !!rect && rect.left >= -1 && rect.right <= window.innerWidth + 1,
            noHorizontalScroll: !!panel && panel.scrollWidth <= panel.clientWidth + 2,
            closeBtnSize: closeRect ? { w: Math.round(closeRect.width), h: Math.round(closeRect.height) } : null,
          };
        });
      }
    }

    // Check idle dimming on desktop-1440
    let idleCheck = null;
    if (vp.name === 'desktop-1440' && metrics.clipCount > 0) {
      await page.mouse.move(10, 10);
      await page.waitForTimeout(3400);
      const dimmed = await page.evaluate(() => {
        const overlay = document.querySelector('.clips-player .bg-gradient-to-t');
        const creatorBtn = overlay?.querySelector('button');
        return {
          opacity: overlay ? getComputedStyle(overlay).opacity : null,
          btnPointerEvents: creatorBtn ? getComputedStyle(creatorBtn).pointerEvents : null,
        };
      });
      await page.mouse.move(700, 450);
      await page.waitForTimeout(450);
      const active = await page.evaluate(() => {
        const overlay = document.querySelector('.clips-player .bg-gradient-to-t');
        const creatorBtn = overlay?.querySelector('button');
        return {
          opacity: overlay ? getComputedStyle(overlay).opacity : null,
          btnPointerEvents: creatorBtn ? getComputedStyle(creatorBtn).pointerEvents : null,
        };
      });
      idleCheck = { dimmed, active };
    }

    results.liveViewports[vp.name] = {
      ...metrics,
      filterCheck,
      idleCheck,
      mixkitCount: mixkitResponses.length,
      mixkit403: mixkitResponses.filter(r => r.status === 403).length,
      pageErrorCount: pageErrors.length,
    };

    results.networkCheck.mixkit403 += mixkitResponses.filter(r => r.status === 403).length;
    results.networkCheck.pageErrors.push(...pageErrors);
    results.networkCheck.consoleErrors.push(...consoleErrors);

    await context.close();
  }

  // 2. Test 3 Aspect Ratios (9:16, 1:1, 16:9) via route-intercepted WebM videos on 1440x900 and 390x844
  for (const ratio of [
    { name: '9:16', file: '/tmp/clips_qa/portrait.webm' },
    { name: '1:1', file: '/tmp/clips_qa/square.webm' },
    { name: '16:9', file: '/tmp/clips_qa/landscape.webm' },
  ]) {
    results.aspectRatios[ratio.name] = {};
    const buf = fs.readFileSync(ratio.file);

    for (const vp of [
      { name: '1440x900', width: 1440, height: 900 },
      { name: '390x844', width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await context.newPage();

      await page.route(/\.(mp4|mov|webm)(\?|$)/i, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'video/webm',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: buf,
        });
      });

      await page.goto(URL, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.clips-player video', { timeout: 20000 });
      await page.waitForTimeout(2000);

      const info = await page.evaluate(() => {
        const player = document.querySelector('.clips-player');
        const videoStage = player?.children?.[0];
        const desktopDock = player?.children?.[1];
        const video = player?.querySelector('video');
        const vRect = video?.getBoundingClientRect();
        const sRect = videoStage?.getBoundingClientRect();
        const dRect = (desktopDock && getComputedStyle(desktopDock).display !== 'none') ? desktopDock.getBoundingClientRect() : null;
        return {
          videoWidth: video?.videoWidth,
          videoHeight: video?.videoHeight,
          renderedBox: vRect ? { w: Math.round(vRect.width), h: Math.round(vRect.height), ratio: +(vRect.width / vRect.height).toFixed(2) } : null,
          stageBox: sRect ? { w: Math.round(sRect.width), h: Math.round(sRect.height) } : null,
          transportBelowVideo: (vRect && dRect) ? (dRect.top >= vRect.bottom - 2) : null,
          fitsStageWidth: (vRect && sRect) ? (vRect.width <= sRect.width + 2) : null,
          fitsStageHeight: (vRect && sRect) ? (vRect.height <= sRect.height + 2) : null,
        };
      });

      results.aspectRatios[ratio.name][vp.name] = info;
      await context.close();
    }
  }

  // 3. Interactive Controls & Error Scenarios (desktop 1440x900)
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await context.newPage();

    const portraitBuf = fs.readFileSync('/tmp/clips_qa/portrait.webm');
    await page.route(/\.(mp4|mov|webm)(\?|$)/i, async (route) => {
      await route.fulfill({ status: 200, contentType: 'video/webm', headers: { 'Access-Control-Allow-Origin': '*' }, body: portraitBuf });
    });

    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.clips-player video', { timeout: 20000 });
    await page.waitForTimeout(2000);

    // Move mouse over stage so controls are awake
    await page.mouse.move(700, 450);
    await page.waitForTimeout(300);

    // Play/Pause toggle via desktop transport dock
    const playBtn = page.locator('.clips-player > div:nth-child(2) button[aria-label="Pause"], .clips-player > div:nth-child(2) button[aria-label="Play"], .clips-player > div:nth-child(2) button[aria-label="პაუზა"], .clips-player > div:nth-child(2) button[aria-label="დაკვრა"]').first();
    const initialPaused = await page.evaluate(() => document.querySelector('.clips-player video')?.paused);
    await playBtn.click();
    await page.waitForTimeout(300);
    const afterTogglePaused = await page.evaluate(() => document.querySelector('.clips-player video')?.paused);
    await playBtn.click();
    await page.waitForTimeout(300);
    const afterSecondTogglePaused = await page.evaluate(() => document.querySelector('.clips-player video')?.paused);

    // Mute/Unmute toggle
    const muteBtn = page.locator('.clips-player > div:nth-child(2) button[aria-label="Unmute"], .clips-player > div:nth-child(2) button[aria-label="Mute"], .clips-player > div:nth-child(2) button[aria-label="ხმის ჩართვა"], .clips-player > div:nth-child(2) button[aria-label="ხმის გათიშვა"]').first();
    const initialMuted = await page.evaluate(() => document.querySelector('.clips-player video')?.muted);
    await muteBtn.click();
    await page.waitForTimeout(200);
    const afterMuteToggle = await page.evaluate(() => document.querySelector('.clips-player video')?.muted);

    // Seek via progress bar click
    const progressSlider = page.locator('.clips-player > div:nth-child(2) [role="slider"]').first();
    const sBox = await progressSlider.boundingBox();
    let seekCheck = null;
    if (sBox) {
      await page.mouse.click(sBox.x + sBox.width * 0.5, sBox.y + sBox.height / 2);
      await page.waitForTimeout(300);
      seekCheck = await page.evaluate(() => {
        const v = document.querySelector('.clips-player video');
        return v ? { currentTime: +v.currentTime.toFixed(2), duration: +v.duration.toFixed(2) } : null;
      });
    }

    // Fullscreen entry & exit
    const fsBtn = page.locator('.clips-player > div:nth-child(2) button[aria-label*="Fullscreen" i], .clips-player > div:nth-child(2) button[aria-label*="ეკრან"]').first();
    await fsBtn.click();
    await page.waitForTimeout(400);
    const inFullscreen = await page.evaluate(() => !!document.fullscreenElement);
    // In fullscreen, transport dock moves inside first child
    await page.mouse.move(700, 450);
    await page.waitForTimeout(200);
    await page.keyboard.press('f');
    await page.waitForTimeout(400);
    const afterExitFullscreen = await page.evaluate(() => !!document.fullscreenElement);

    // Comments open & close
    const commentsBtn = page.locator('button[aria-label*="Comments (" i], button[aria-label*="კომენტარები ("]').locator('visible=true').first();
    await commentsBtn.click();
    await page.waitForTimeout(400);
    const commentsVisible = await page.locator('[role="dialog"][aria-label*="Comment" i], [role="dialog"][aria-label*="კომენტარ"]').isVisible();
    await page.locator('[role="dialog"] button[aria-label*="Close" i], [role="dialog"] button[aria-label*="დახურვა"]').locator('visible=true').first().click();
    await page.waitForTimeout(400);
    const commentsClosed = !(await page.locator('[role="dialog"][aria-label*="Comment" i], [role="dialog"][aria-label*="კომენტარ"]').isVisible());

    // Share success + failure toast
    const shareBtn = page.locator('button[aria-label="Share reel"], button[aria-label="კლიპის გაზიარება"]').locator('visible=true').first();
    await shareBtn.click();
    await page.waitForTimeout(400);
    const shareSuccessToast = await page.evaluate(() => document.body.innerText.includes('copied') || document.body.innerText.includes('დაკოპირ'));

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('denied')) },
        configurable: true,
      });
    });
    await shareBtn.click();
    await page.waitForTimeout(400);
    const shareErrorToast = await page.evaluate(() => document.body.innerText.includes('Could not copy') || document.body.innerText.includes('ვერ მოხერხდა'));

    // Creator click stays on /clips and sets @ filter without returning 0 clips!
    await page.mouse.move(700, 450);
    await page.waitForTimeout(200);
    const creatorBtn = page.locator('.clips-player button[aria-label*="Creator:" i], .clips-player button[aria-label*="ავტორი:" i]').locator('visible=true').first();
    const creatorLabel = await creatorBtn.getAttribute('aria-label');
    await creatorBtn.click();
    await page.waitForTimeout(400);
    const urlAfterCreatorClick = page.url();
    const searchValAfterCreator = await page.locator('header input[type="text"]').inputValue();
    const clipsAfterCreatorFilter = await page.locator('.clips-player').count();
    await page.locator('header button[aria-label="Clear search"]').click();
    await page.waitForTimeout(300);

    // Trim modal open & close
    const trimBtn = page.locator('button[aria-label*="Trim" i], button[aria-label*="მოჭრა"]').locator('visible=true').first();
    await trimBtn.click();
    await page.waitForTimeout(400);
    const trimModalVisible = await page.locator('[role="dialog"][aria-label*="Trim" i], [role="dialog"][aria-label*="მოჭრა"]').isVisible();
    const trimVideoSrc = await page.evaluate(() => document.querySelector('[role="dialog"] video')?.getAttribute('src'));
    await page.locator('[role="dialog"] button[aria-label*="Close" i], [role="dialog"] button[aria-label*="დახურვა"]').locator('visible=true').first().click();
    await page.waitForTimeout(300);

    // Guide modal open & close
    await page.locator('header button[aria-label="Guide"], header button[aria-label="გიდი"]').click();
    await page.waitForTimeout(300);
    const guideVisible = await page.evaluate(() => document.body.innerText.includes('Proton Clips') || document.body.innerText.includes('Cinema Stage'));
    const guideClose = page.locator('button[aria-label="Close"], button[aria-label="დახურვა"]').locator('visible=true').first();
    await guideClose.click();
    await page.waitForTimeout(300);

    // Checkout modal open (if Buy Now exists)
    let checkoutCheck = null;
    const buyBtn = page.locator('.clips-player button[id^="btn-clip-shop-"]').locator('visible=true').first();
    if (await buyBtn.count()) {
      await buyBtn.click();
      await page.waitForTimeout(400);
      checkoutCheck = await page.locator('[role="dialog"][aria-label*="Checkout" i], [role="dialog"][aria-label*="შეკვეთ"]').isVisible();
      await page.locator('[role="dialog"] button[aria-label*="Close" i], [role="dialog"] button[aria-label*="დახურვა"]').locator('visible=true').first().click();
      await page.waitForTimeout(300);
    }

    results.interactions = {
      playPause: { initialPaused, afterTogglePaused, afterSecondTogglePaused },
      mute: { initialMuted, afterMuteToggle },
      seekCheck,
      fullscreen: { inFullscreen, afterExitFullscreen },
      comments: { commentsVisible, commentsClosed },
      share: { shareSuccessToast, shareErrorToast },
      creatorFilter: { creatorLabel, urlAfterCreatorClick, searchValAfterCreator, clipsAfterCreatorFilter },
      trimModal: { trimModalVisible, hasVideoSrc: !!trimVideoSrc },
      guideVisible,
      checkoutCheck,
    };

    await context.close();
  }

  console.log(JSON.stringify(results, null, 2));
  await browser.close();
}

run().catch((err) => {
  console.error('QA runner failed:', err);
  process.exit(1);
});
