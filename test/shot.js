/*
 * Screenshot helper for visual checks. Uses a locally installed
 * Chrome/Chromium; set CHROMIUM_PATH if it is not in a common location.
 */
'use strict';
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const candidates = [
  process.env.CHROMIUM_PATH,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
const executablePath = candidates.find((p) => p && fs.existsSync(p));

(async () => {
  const url = process.argv[2] || 'index.html';
  const out = process.argv[3] || '/tmp/one-line.png';
  const wait = Number(process.argv[4] || 1500);
  const browser = await chromium.launch({
    executablePath,
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 980 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  await page.goto('file://' + path.resolve(url));
  try {
    await page.waitForFunction(() => window.__oneLine && window.__oneLine.state.finished, null, { timeout: 25000 });
  } catch (e) {
    errors.push('WAIT ' + e.message);
  }
  await page.waitForTimeout(wait);
  const info = await page.evaluate(() => {
    const s = window.__oneLine && window.__oneLine.state;
    if (!s) return null;
    return {
      source: s.sourceId, method: s.method, points: s.pointCount,
      total: Math.round(s.total), jumps: s.jumps,
      improvement: +(s.improvement * 100).toFixed(1), ms: +s.solveMs.toFixed(2),
      finished: s.finished, canvas: [s.w, s.h],
    };
  });
  await page.screenshot({ path: out, fullPage: true });
  console.log(JSON.stringify({ info, errors }, null, 2));
  await browser.close();
})();
