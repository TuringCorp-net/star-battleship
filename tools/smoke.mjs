// 黑盒冒烟：加载 → 菜单 → 战斗 → 击杀 → 升级三选一 → 精英 → Boss → 结算 → 存档
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4173/';
const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  if (!ok) failures++;
  console.log((ok ? '  PASS' : '  FAIL') + '  ' + name + (detail ? '  [' + detail + ']' : ''));
};

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 240)); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e).slice(0, 240)));

console.log('== 1. 加载 ==');
await page.goto(BASE + '?debug=1&fx=low', { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForTimeout(2500);
check('页面加载', true);
check('无控制台错误', errors.length === 0, errors[0] ?? '');
const menuVisible = await page.locator('#ui-root .menu').isVisible();
check('主菜单可见', menuVisible);
const shot = await page.screenshot();
check('画面有内容（截图非空）', shot.length > 20000, shot.length + 'B');

console.log('== 2. 开局 ==');
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(1200);
let st = await page.evaluate(() => ({ phase: window.__game.phase, hp: window.__game.world.player.shield }));
check('进入战斗', st.phase === 'battle', st.phase);
check('护盾满值', st.hp >= 100, String(st.hp));

console.log('== 3. 战斗循环（模拟 16 秒） ==');
st = await page.evaluate(() => {
  const g = window.__game;
  for (let i = 0; i < 64; i++) { if (g.phase === 'choice') g.pickFirst(); g.tick(0.25); }
  return { t: g.world.time, kills: g.world.kills, enemies: g.world.enemies.filter((e) => e.alive).length, lvl: g.prog.level, weapons: g.weapons.types.length };
});
check('模拟时间推进', st.t > 14, st.t.toFixed(1));
check('敌人已生成', st.enemies > 0, String(st.enemies));
check('造成击杀', st.kills > 0, String(st.kills));
check('经验触发升级', st.lvl > 1, 'lvl=' + st.lvl);
check('获得武器', st.weapons >= 1, String(st.weapons));

console.log('== 4. 三选一 ==');
await page.evaluate(() => window.__game.addXp(99999));
await page.waitForTimeout(400);
const choiceShown = await page.locator('#ui-root .choice:not(.hidden)').count();
check('三选一面板弹出', choiceShown > 0);
const cardCount = await page.locator('#ui-root .card').count();
check('三张卡片', cardCount === 3, String(cardCount));
await page.evaluate(() => window.__game.pickFirst());
await page.waitForTimeout(300);

console.log('== 5. 精英 ==');
st = await page.evaluate(() => {
  const g = window.__game;
  g.world.time = 44.5;
  for (let i = 0; i < 24; i++) { if (g.phase === 'choice') g.pickFirst(); g.tick(0.25); }
  const elites = g.world.enemies.filter((e) => e.alive && e.elite);
  return { elites: elites.length, names: elites.map((e) => e.kind).join(',') };
});
check('45 秒精英登场', st.elites > 0, st.names);

console.log('== 6. Boss ==');
st = await page.evaluate(() => {
  const g = window.__game;
  g.world.time = 179;
  for (let i = 0; i < 40; i++) { if (g.phase === 'choice') g.pickFirst(); g.tick(0.25); }
  const b = g.world.bossRef;
  return { hasBoss: !!b, hp: b ? Math.round(b.hp) : 0 };
});
check('Boss 登场', st.hasBoss, 'hp=' + st.hp);

console.log('== 7. 结算与存档 ==');
await page.evaluate(() => window.__game.killAll());
await page.waitForTimeout(2500);
st = await page.evaluate(() => {
  const g = window.__game;
  return { phase: g.phase, victory: g.world.victory, save: JSON.parse(localStorage.getItem('star-battleship-v2-save') ?? '{}') };
});
check('击杀 Boss 通关', st.victory === true);
check('进入结算界面', st.phase === 'result', st.phase);
check('碎片已落盘', (st.save.shards ?? 0) > 0, 'shards=' + st.save.shards);
const resultText = await page.locator('#ui-root .result').innerText();
check('结算显示碎片', /碎片/.test(resultText));

console.log('== 8. 重开与退出 ==');
await page.evaluate(() => window.__game.start());
await page.waitForTimeout(600);
st = await page.evaluate(() => ({ phase: window.__game.phase, lvl: window.__game.prog.level, weapons: window.__game.weapons.types.length }));
check('可再次开局', st.phase === 'battle' && st.lvl === 1, JSON.stringify(st));
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
const paused = await page.evaluate(() => window.__game.phase);
check('ESC 暂停', paused === 'paused', paused);

console.log('');
console.log(failures === 0 ? '全部通过 ' + results.length + '/' + results.length : '失败 ' + failures + '/' + results.length);
await browser.close();
process.exit(failures === 0 ? 0 : 1);