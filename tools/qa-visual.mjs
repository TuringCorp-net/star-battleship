// 视觉验收：三种分辨率 × 四个界面，截图 + 布局断言
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4173/';
const OUT = process.env.HOME + '/.dsh/tmp/qa';
mkdirSync(OUT, { recursive: true });

const sizes = [
  { w: 1280, h: 720, tag: '720p' },
  { w: 1600, h: 900, tag: '900p' },
  { w: 1920, h: 1080, tag: '1080p' },
];
let fails = 0;
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  console.log((ok ? '  PASS' : '  FAIL') + '  ' + name + (detail ? '  [' + detail + ']' : ''));
};

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
for (const { w, h, tag } of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
  await page.goto(BASE + '?debug=1', { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: OUT + '/' + tag + '-menu.png' });

  await page.evaluate(() => { const g = window.__game; g.start(); g.god(); g.tick(10); });
  await page.waitForTimeout(1400);
  await page.evaluate(() => { const g = window.__game; if (g.phase === 'choice') g.pickFirst(); });
  await page.waitForTimeout(600);
  await page.screenshot({ path: OUT + '/' + tag + '-battle.png' });

  await page.evaluate(() => window.__game.addXp(40));
  await page.waitForSelector('#ui-root .card', { state: 'visible', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '/' + tag + '-choice.png' });
  const cards = await page.locator('#ui-root .card').evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) };
  }));
  check(tag + ' 三张卡片可见', cards.length === 3 && cards.every((c) => c.w > 100 && c.h > 100 && c.x > -10 && c.y > -10 && c.x + c.w < w + 10 && c.y + c.h < h + 10), JSON.stringify(cards[0] ?? null));

  await page.evaluate(() => {
    const g = window.__game;
    for (let i = 0; i < 40 && g.phase === 'choice'; i++) g.pickFirst();
    g.tick(0.5);
    g.kill();
    g.tick(0.3);
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '/' + tag + '-result.png' });
  const resultVisible = await page.locator('#ui-root .result').isVisible();
  const resultText = await page.locator('#ui-root .result').innerText();
  check(tag + ' 结算界面出现', resultVisible && /碎片|SHARDS/.test(resultText));
  check(tag + ' 无运行时错误', errs.length === 0, errs[0] ?? '');
  await page.close();
}
await browser.close();
console.log(fails === 0 ? '视觉验收通过' : '视觉验收失败 ' + fails);
process.exit(fails === 0 ? 0 : 1);