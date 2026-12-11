// Regenerates the raster brand assets in public/ from public/favicon.svg and an HTML template.
//   node scripts/generate-brand-assets.mjs
// Needs the Playwright Chromium already used by `npm run test:browser`
// (`npx playwright install chromium` once). Output is committed; this is not part of the build.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const publicDir = `${root}public/`;
const mark = await readFile(`${publicDir}favicon.svg`, 'utf8');

// The social card. System font stacks stand in for the site's web fonts so the script needs no
// network; the shapes and copy match the site header and hero.
const og = `<!doctype html><html><head><meta charset="utf-8"><style>
  * { margin: 0; box-sizing: border-box; }
  html, body { width: 1200px; height: 630px; }
  body {
    display: flex; flex-direction: column; justify-content: space-between;
    padding: 72px 80px 64px; background: #f6f5f1; color: #1b1a18;
    font-family: "Helvetica Neue", Arial, sans-serif;
  }
  .head { display: flex; justify-content: space-between; align-items: baseline;
    padding-bottom: 18px; border-bottom: 2px solid #1b1a18;
    font: 500 22px/1 Menlo, "SF Mono", monospace; letter-spacing: .08em; text-transform: uppercase; color: #55524b; }
  .word { font: 800 40px/1 "Helvetica Neue", Arial, sans-serif; letter-spacing: -.02em; color: #1b1a18; text-transform: none; }
  .word b { color: #c2410c; font-family: Menlo, monospace; font-weight: 500; margin-right: 12px; }
  .word i { color: #c2410c; font-style: normal; }
  h1 { font: 500 88px/1.02 "Iowan Old Style", Georgia, serif; letter-spacing: -.025em; max-width: 15ch; }
  h1 span { color: #6b675f; }
  .rows { border-top: 1px solid #d6d3cb; }
  .row { display: flex; justify-content: space-between; padding: 14px 0; border-bottom: 1px solid #d6d3cb;
    font: 22px/1.2 Menlo, "SF Mono", monospace; color: #55524b; }
  .row strong { font: 600 24px/1.2 "Helvetica Neue", Arial, sans-serif; color: #1b1a18; }
</style></head><body>
  <div class="head"><span class="word"><b>/_</b>devjobs<i>.</i></span><span>The honest remote developer job index</span></div>
  <h1>Remote developer jobs, <span>with the facts up front.</span></h1>
  <div class="rows">
    <div class="row"><strong>Where you can work from</strong><span>Salary when disclosed · Age · Source</span></div>
  </div>
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const size of [48, 96, 192, 512]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${mark}`,
    );
    await page.screenshot({ path: `${publicDir}icon-${size}.png`, omitBackground: true });
  }
  // iOS masks its own corners: a square, full-bleed tile.
  await page.setViewportSize({ width: 180, height: 180 });
  await page.setContent(
    `<style>*{margin:0}svg{display:block;width:180px;height:180px}</style>${mark.replace('rx="12"', 'rx="0"')}`,
  );
  await page.screenshot({ path: `${publicDir}apple-touch-icon.png` });

  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(og);
  await page.screenshot({ path: `${publicDir}og-image.png` });
} finally {
  await browser.close();
}
console.log('Wrote icon-48/96/192/512.png, apple-touch-icon.png and og-image.png to public/');
