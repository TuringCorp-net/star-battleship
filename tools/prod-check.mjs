
import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'], proxy: { server: 'http://127.0.0.1:18899' } });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push(String(e).slice(0,200)));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0,160)); });
await page.goto('https://star-battleship.zerglingzl.workers.dev/?debug=1', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(2500);
// 开局 + 快进 + 三选一
await page.evaluate(() => { const g = window.__game; g.start(); g.god(); g.tick(18); });
await page.waitForTimeout(1000);
const st1 = await page.evaluate(() => ({ phase: window.__game.phase, kills: window.__game.world.kills, lvl: window.__game.prog.level }));
await page.evaluate(() => { const g = window.__game; while (g.phase === 'choice') g.pickFirst(); });
await page.waitForTimeout(500);
// 船坞：先给碎片，再买一次
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('star-battleship-v2-save') || '{}'); s.shards = 500; s.upgrades = s.upgrades || {}; localStorage.setItem('star-battleship-v2-save', JSON.stringify(s)); });
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
const dockBtn = await page.locator('.dock-btn').count();
await page.click('.dock-btn');
await page.waitForTimeout(400);
const before = await page.locator('#ui-root .dock-shards b').innerText();
await page.locator('.dock-buy').first().click();
await page.waitForTimeout(400);
const after = await page.locator('#ui-root .dock-shards b').innerText();
const save = await page.evaluate(() => JSON.parse(localStorage.getItem('star-battleship-v2-save')));
console.log(JSON.stringify({ st1, dockBtn, before, after, upgrade: save.upgrades, errs: errs.slice(0,4) }));
await page.screenshot({ path: process.env.HOME + '/.dsh/tmp/prod-dock.png' });
await browser.close();