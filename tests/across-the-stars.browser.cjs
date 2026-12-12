// Test the actual multi-file wallpaper offline. WALLPAPER_ROOT can point to unpacked ZIPs.
'use strict';
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const root = path.resolve(
  process.env.WALLPAPER_ROOT || path.join(__dirname, '../wallpapers'),
  'across-the-stars'
);
const output = process.env.QA_OUTPUT_DIR
  ? path.join(process.env.QA_OUTPUT_DIR, 'across-the-stars')
  : fs.mkdtempSync(path.join(os.tmpdir(), 'across-the-stars-'));
fs.mkdirSync(output, { recursive: true });
const origin = 'https://across-the-stars.test/';
const failures = [];
const get = (page) => page.evaluate(() => window.acrossTheStars.getState());
const ready = (p) => p.waitForFunction(() => window.acrossTheStars !== undefined, null, { timeout: 30000 });
const key = (p, k) => p.keyboard.press(k);

async function offlinePage(browser, canvasOnly) {
  const ctx = await browser.newContext({ offline: true, viewport: { width: 960, height: 540 } });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const name = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
    const file = path.resolve(root, name);
    if (url.origin + '/' === origin && file.startsWith(root + path.sep) && fs.existsSync(file)) {
      return route.fulfill({ path: file });
    }
    failures.push('unexpected dependency ' + url.href);
    return route.abort();
  });
  if (canvasOnly)
    await ctx.addInitScript(() => {
      const context = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === 'webgl2' ? null : context.call(this, type, ...args);
      };
      window.hostPaused = true;
      window.wallpaperHost = {
        mode: 'desktop',
        protocolVersion: 1,
        instanceId: 'test',
        capabilities: {
          pause: true,
          actions: true,
          keyboard: false,
          fullscreen: false,
          pointer: 'relayed',
          pointerMove: true,
        },
        getState: () => ({ paused: window.hostPaused }),
      };
    });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') failures.push(msg.text());
  });
  await page.goto(origin);
  await ready(page);
  return page;
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_PATH || '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  });
  try {
    const p = await offlinePage(browser, false);
    assert.equal((await get(p)).renderer, 'webgl2');
    assert.equal((await get(p)).sector, 1);
    await p.waitForFunction(() => acrossTheStars.getState().travel > 0.1);
    await p.screenshot({ path: path.join(output, 'rings.png') });
    await key(p, 'Space');
    const paused = await get(p);
    assert.equal(paused.paused, true);
    await p.waitForTimeout(250);
    assert.equal((await get(p)).time, paused.time);
    const readout = { clip: { x: 280, y: 470, width: 400, height: 40 } };
    const lit = await p.screenshot(readout);
    await key(p, 'd');
    assert.equal((await get(p)).lamps, 0);
    await p.screenshot({ path: path.join(output, 'dark.png') });
    assert.notDeepEqual(await p.screenshot(readout), lit);
    await key(p, 'd');
    assert.equal((await get(p)).lamps, 1);
    for (const level of [0.45, 0, 1]) {
      await key(p, 'l');
      assert.equal((await get(p)).lamps, level);
    }
    assert.equal((await get(p)).time, paused.time);
    console.log('Cockpit blackout and three light levels while paused OK');
    const frames = new Set();
    for (let i = 1; i <= 7; i++) {
      await key(p, String(i));
      assert.equal((await get(p)).sector, i - 1);
      const shot = await p.screenshot({ clip: { x: 160, y: 80, width: 640, height: 260 } });
      frames.add(require('node:crypto').createHash('sha256').update(shot).digest('hex'));
    }
    assert.equal(frames.size, 7);
    await p.screenshot({ path: path.join(output, 'station.png') });
    console.log('Offline WebGL, default view, pause and seven distinct sectors OK');
    await key(p, 'Space');
    await p.locator('#map').click();
    assert.equal(await p.locator('#atlas').isVisible(), true);
    await p.locator('#auto').click();
    await p.locator('#look').click();
    await p.locator('#lights').click();
    await p.locator('#speed').click();
    await p.locator('.stop').nth(2).click();
    await p.waitForFunction(
      () => acrossTheStars.getState().sector === 2 && acrossTheStars.getState().transition === null
    );
    const result = await get(p);
    assert.equal(result.auto, false);
    assert.equal(result.follow, false);
    assert.equal(result.lamps, 0.45);
    assert.equal(result.speed, 2);
    await key(p, 'Space');
    assert.equal((await get(p)).paused, true);
    assert.equal(await p.locator('#atlas').isVisible(), false);
    await key(p, 'Space');
    await p.locator('#radar').click();
    assert.ok(await p.locator('#note').textContent());
    await p.locator('#clock').click();
    await p.reload();
    await ready(p);
    const saved = await get(p);
    assert.equal(saved.local, false);
    assert.equal(saved.lamps, 0.45);
    assert.equal(saved.sector, 2);
    assert.equal(saved.visited.length, 7);
    assert.equal(saved.speed, 2);
    await p.evaluate(() => document.getElementById('pause').click());
    await key(p, '2');
    for (const [width, height] of [
      [1000, 800],
      [390, 844],
      [1200, 490],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForFunction(() => document.querySelector('#world').width === innerWidth);
      await p.screenshot({ path: path.join(output, width + '.png') });
      await key(p, 'm');
      assert.ok(await p.locator('#atlas').isVisible());
      assert.equal(await p.locator('#atlas').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), true);
      await key(p, 'Escape');
      assert.ok(!(await p.locator('#atlas').isVisible()));
    }
    console.log('Navigation, settings, radar, clock, persistence and responsive layout OK');
    // Simulate backgrounding the running scene and ensure elapsed time stays frozen.
    await p.evaluate(() => document.getElementById('pause').click());
    await p.waitForFunction(() => !acrossTheStars.getState().paused);
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const hidden = await get(p);
    assert.equal(hidden.paused, true);
    await p.waitForTimeout(350);
    assert.equal((await get(p)).frames, hidden.frames);
    assert.equal((await get(p)).travel, hidden.travel);
    await p.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await p.waitForFunction((frames) => acrossTheStars.getState().frames > frames, hidden.frames);
    await p.context().close();
    const d = await offlinePage(browser, true);
    const initial = await get(d);
    assert.equal(initial.renderer, 'canvas2d');
    assert.equal(initial.paused, true);
    await d.screenshot({ path: path.join(output, 'fallback-rings.png') });
    assert.equal(await d.locator('#fullscreen').isVisible(), false);
    await key(d, '7');
    assert.equal((await get(d)).sector, 1);
    await d.evaluate(() => {
      window.hostPaused = false;
      dispatchEvent(new Event('wallpaperhost:statechange'));
    });
    await d.waitForFunction(() => acrossTheStars.getState().time > 0.1);
    const actions = await d.evaluate(() => window.wallpaperApp.getActions());
    assert.equal(actions.length, 4);
    await d.evaluate(() =>
      window.wallpaperApp.invoke({ instanceId: 'test', requestId: 'abc', protocolVersion: 1, actionId: 'next' })
    );
    await d.waitForFunction(() => acrossTheStars.getState().drift);
    await d.waitForFunction(() => acrossTheStars.getState().sector === 2);
    await d.waitForFunction(() => acrossTheStars.getState().transition === null);
    await d.screenshot({ path: path.join(output, 'fallback.png') });
    await d.addInitScript(() =>
      localStorage.setItem('across-the-stars.v1', JSON.stringify({ sector: 6, elapsed: 239.98 }))
    );
    await d.reload();
    await ready(d);
    await d.evaluate(() => {
      window.hostPaused = false;
      dispatchEvent(new Event('wallpaperhost:statechange'));
    });
    await d.waitForFunction(
      () => acrossTheStars.getState().sector === 0 && acrossTheStars.getState().transition === null
    );
    assert.deepEqual((await get(d)).visited, [6, 0]);
    assert.equal((await get(d)).drift, false);
    assert.deepEqual(failures, []);
    console.log('Fallback renderer, relayed input, host pause and actions OK. Screenshots in ' + output);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err, failures);
  process.exitCode = 1;
});
