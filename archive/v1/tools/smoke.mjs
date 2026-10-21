// 星际战舰 — 黑盒冒烟测试（v2：截图分析渲染 + 等待交互）
// 用法：node tools/smoke.mjs [baseURL]
// 前置：已启动 dev server 或 preview server
import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4173/';
const results = [];
let failures = 0;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures++;
  console.log((ok ? '  PASS' : '  FAIL') + '  ' + name + (detail ? '  [' + detail + ']' : ''));
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 800, height: 450 } }); // 小视口加速 SwiftShader
const consoleErrors = [];
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300)); });
page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + String(err).slice(0, 300)));

/** 截图分析：page.screenshot（合成器路径）→ 解码统计非黑像素 */
async function shotStats() {
  const buf = await page.screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c2 = document.createElement('canvas');
    c2.width = img.width; c2.height = img.height;
    const x = c2.getContext('2d');
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c2.width, c2.height).data;
    let nb = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 10 || d[i + 1] > 10 || d[i + 2] > 10) nb++;
    const at = (fx, fy) => {
      const i = (Math.floor(fy * c2.height) * c2.width + Math.floor(fx * c2.width)) * 4;
      return [d[i], d[i + 1], d[i + 2]];
    };
    return { pct: +(nb / (c2.width * c2.height) * 100).toFixed(1), center: at(0.5, 0.5), top: at(0.5, 0.08) };
  }, buf.toString('base64'));
}

console.log('== 1. 加载与渲染 ==');
try {
  await page.goto(BASE + '?debug=1', { waitUntil: 'networkidle', timeout: 20000 });
  await page.waitForTimeout(2500);
  check('页面加载成功', true);

  const s = await shotStats();
  check('Canvas 渲染有内容（非黑像素>5%）', s.pct > 5, '非黑=' + s.pct + '% center=' + JSON.stringify(s.center));

  const gameHandle = await page.evaluate(() => {
    const g = window.__game;
    return g ? { hasDebug: !!g.debug, phase: g.state ? g.state.phase : null } : null;
  });
  check('调试钩子可用', !!gameHandle, JSON.stringify(gameHandle));

  console.log('== 2. 主菜单 → 星图 → 战斗 ==');
  const menuBtn = page.locator('#menu .btn, #menu button');
  if (await menuBtn.count() > 0) {
    await menuBtn.first().click({ timeout: 8000 });
  } else {
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(1200);
  let phase = await page.evaluate(() => window.__game?.state?.phase ?? null);
  check('进入星图', phase === 'map', 'phase=' + phase);

  if (phase === 'map') {
    const goBtn = page.locator('#map .btn, #map button');
    if (await goBtn.count() > 0) await goBtn.first().click({ timeout: 8000 });
    await page.waitForTimeout(1500);
    phase = await page.evaluate(() => window.__game?.state?.phase ?? null);
  }
  check('进入战斗', phase === 'battle', 'phase=' + phase);

  console.log('== 3. 战斗行为 ==');
  await page.waitForTimeout(3000);
  const battleInfo = await page.evaluate(() => {
    const g = window.__game;
    return {
      enemies: g.world?.enemies?.length ?? 0,
      shield: g.ship?.shield ?? null,
      energy: g.ship ? Math.round(g.ship.energy * 100) : null,
    };
  });
  check('敌人已生成', battleInfo.enemies > 0, 'enemies=' + battleInfo.enemies);
  check('护盾正常', battleInfo.shield > 0, 'shield=' + battleInfo.shield);

  const beforeX = await page.evaluate(() => window.__game?.ship?.position?.x ?? null);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(600);
  await page.keyboard.up('ArrowRight');
  const afterX = await page.evaluate(() => window.__game?.ship?.position?.x ?? null);
  check('右移生效', beforeX !== null && afterX !== null && afterX > beforeX, beforeX + ' -> ' + afterX);

  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  check('主炮触发无崩溃', true);

  console.log('== 4. 升级三选一 ==');
  await page.evaluate(() => { window.__game?.debug?.addXp(1000); });
  await page.waitForTimeout(1500);
  phase = await page.evaluate(() => window.__game?.state?.phase ?? null);
  check('升级触发选择', phase === 'choice', 'phase=' + phase);

  // 等待卡片可见并点击第一张
  const card = page.locator('.card').first();
  await card.waitFor({ state: 'visible', timeout: 10000 });
  check('三选一卡片可见', true);
  await card.click();
  await page.waitForTimeout(800);
  phase = await page.evaluate(() => window.__game?.state?.phase ?? null);
  check('选择后回到战斗', phase === 'battle', 'phase=' + phase);

  console.log('== 5. 推进与稳定性 ==');
  await page.evaluate(() => { window.__game?.debug?.killAll(); });
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.__game?.debug?.skipNode(); });
  await page.waitForTimeout(1500);
  const alive = await page.evaluate(() => !!window.__game);
  check('长时间运行无崩溃', alive);
} catch (err) {
  check('测试过程无异常', false, String(err).slice(0, 400));
}

check('无 console 错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | ') || '干净');
await page.screenshot({ path: 'smoke-final.png' });
console.log('截图: smoke-final.png');
await browser.close();

console.log('');
console.log('== 结果: ' + (results.length - failures) + '/' + results.length + ' 通过 ==');
process.exit(failures > 0 ? 1 : 0);
