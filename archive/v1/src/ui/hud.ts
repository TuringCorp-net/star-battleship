// ============================================================
// ui/hud.ts — 战斗 HUD（护盾 #shield-bar / 能量 #energy-bar / 波次 #wave-info /
//             炮塔槽 #mount-bar / Boss 血条 #boss-bar / 精英血条 .elite-bar）
// 每帧零 DOM 写入：所有更新都在事件回调内（'shield:change' / 'energy:change' /
// 'energy:ready' / 'wave:start' / 'enemy:count' / 'hud:mounts' / 'turret:fire' /
// 'boss:health' / 'boss:phase' / 'elite:health' / 'run:start' / 'run:end'）。
// ============================================================
import type { EventBus, TurretType } from '../core/contracts';
import { MOUNT_COUNT } from '../roguelike/loadout';
import { createEl, TURRET_UI } from './common';

const LOW_SHIELD = 0.3;       // GDD 9.5：<30% 低护盾警告
const ELITE_SEGMENTS = 5;     // 精英 x5 段血条（index.css .elite-bar .seg）
const PHASE_NUM = 'ⅠⅡⅢ';      // Boss 阶段显示
const FIRING_MS = 150;        // 炮塔开火槽位高亮时长

export function createHud(root: HTMLElement, events: EventBus): HTMLElement {
  const hud = createEl('div');
  hud.id = 'hud';

  // 护盾（左下）
  const shieldBar = createEl('div');
  shieldBar.id = 'shield-bar';
  const shieldWrap = createEl('div', 'bar');
  const shieldFill = createEl('div', 'fill');
  shieldWrap.appendChild(shieldFill);
  const shieldNum = createEl('span', 'num', '—');
  shieldBar.append(shieldWrap, shieldNum);
  hud.appendChild(shieldBar);

  // 能量（右下）
  const energyBar = createEl('div');
  energyBar.id = 'energy-bar';
  const energyWrap = createEl('div', 'bar');
  const energyFill = createEl('div', 'fill');
  energyWrap.appendChild(energyFill);
  const readyTxt = createEl('span', 'ready-txt', '充能完毕');
  readyTxt.style.display = 'none';
  const key = createEl('span', 'key', 'SPACE');
  energyBar.append(energyWrap, readyTxt, key);
  hud.appendChild(energyBar);

  // 波次（顶中）
  const waveInfo = createEl('div');
  waveInfo.id = 'wave-info';
  const waveTxt = createEl('div', 'wave', '第 — 波');
  const countTxt = createEl('div', 'count', '');
  const countdown = createEl('div', 'countdown', '');
  waveInfo.append(waveTxt, countTxt, countdown);
  hud.appendChild(waveInfo);

  // 炮塔槽（底部中央，MOUNT_COUNT = GDD 4.4.1 定案 6 槽）
  const mountBar = createEl('div');
  mountBar.id = 'mount-bar';
  const slots: HTMLElement[] = [];
  for (let i = 0; i < MOUNT_COUNT; i++) {
    const s = createEl('div', 'mount-slot', '·');
    s.title = '空挂载点';
    mountBar.appendChild(s);
    slots.push(s);
  }
  hud.appendChild(mountBar);

  // Boss 血条（顶中，默认隐藏）
  const bossBar = createEl('div');
  bossBar.id = 'boss-bar';
  const bossName = createEl('div', 'name', '碎星巨岩');
  const bossWrap = createEl('div', 'bar');
  const bossFill = createEl('div', 'fill');
  bossWrap.appendChild(bossFill);
  bossBar.append(bossName, bossWrap);
  bossBar.style.display = 'none';
  hud.appendChild(bossBar);

  root.appendChild(hud);

  // ---- 精英血条池（'elite:health' {id,hp,max,x,y}，x/y 为归一化屏幕坐标） ----
  const eliteBars = new Map<string, HTMLElement>();
  const clearEliteBars = (): void => {
    for (const b of eliteBars.values()) b.remove();
    eliteBars.clear();
  };
  events.on('elite:health', ({ id, hp, max, x, y }) => {
    let bar = eliteBars.get(id);
    if (hp <= 0) {
      if (bar) { bar.remove(); eliteBars.delete(id); }
      return;
    }
    if (!bar) {
      bar = createEl('div', 'elite-bar');
      for (let i = 0; i < ELITE_SEGMENTS; i++) bar.appendChild(createEl('div', 'seg'));
      hud.appendChild(bar);
      eliteBars.set(id, bar);
    }
    const filled = Math.max(0, Math.min(ELITE_SEGMENTS, Math.ceil((hp / Math.max(1, max)) * ELITE_SEGMENTS)));
    for (let i = 0; i < ELITE_SEGMENTS; i++) {
      (bar.children[i] as HTMLElement).classList.toggle('depleted', i >= filled);
    }
    bar.style.left = `${Math.max(0, Math.min(1, x)) * 100}%`;
    bar.style.top = `${Math.max(0, Math.min(1, y)) * 100}%`;
  });

  // ---- 事件订阅（全部在回调内写 DOM） ----
  events.on('shield:change', ({ hp, max }) => {
    const pct = max > 0 ? Math.max(0, Math.min(1, hp / max)) : 0;
    shieldFill.style.height = `${pct * 100}%`;
    shieldNum.textContent = String(Math.round(hp));
    shieldBar.classList.toggle('low', pct < LOW_SHIELD);
  });
  events.on('energy:change', ({ energy }) => {
    const pct = Math.max(0, Math.min(1, energy));
    energyFill.style.width = `${pct * 100}%`;
    energyBar.classList.toggle('ready', pct >= 1);
    if (pct < 1) readyTxt.style.display = 'none';
  });
  events.on('energy:ready', () => {
    energyBar.classList.add('ready');
    readyTxt.style.display = '';
  });
  events.on('wave:start', ({ wave, total }) => {
    waveTxt.textContent = `第 ${wave}/${total} 波`;
  });
  events.on('enemy:count', ({ remaining }) => {
    countTxt.textContent = remaining > 0 ? `剩余敌人 ${remaining}` : '';
  });
  events.on('hud:mounts', ({ mountTypes }) => {
    slots.forEach((s, i) => {
      const m = mountTypes[i];
      const ui = m ? TURRET_UI[m as TurretType] : undefined;
      s.className = 'mount-slot';
      s.textContent = ui ? ui.glyph : '·';
      s.title = ui ? ui.label : '空挂载点';
      if (ui) s.classList.add('filled');
    });
  });
  events.on('turret:fire', ({ mountId }) => {
    const s = slots[mountId];
    if (!s) return;
    s.classList.add('firing');
    window.setTimeout(() => s.classList.remove('firing'), FIRING_MS);
  });
  events.on('boss:health', ({ hp, max }) => {
    if (hp <= 0) { bossBar.style.display = 'none'; return; }
    bossBar.style.display = 'flex';
    const pct = max > 0 ? Math.max(0, Math.min(1, hp / max)) : 0;
    bossFill.style.width = `${pct * 100}%`;
  });
  events.on('boss:phase', ({ phase }) => {
    bossName.textContent = `碎星巨岩 · 阶段 ${PHASE_NUM[Math.max(0, Math.min(2, phase - 1))]}`;
  });
  events.on('run:start', () => {
    shieldFill.style.height = '100%';
    shieldNum.textContent = '—';
    shieldBar.classList.remove('low');
    energyFill.style.width = '0%';
    energyBar.classList.remove('ready');
    readyTxt.style.display = 'none';
    waveTxt.textContent = '第 — 波';
    countTxt.textContent = '';
    countdown.textContent = '';
    bossBar.style.display = 'none';
    clearEliteBars();
  });
  events.on('run:end', () => {
    bossBar.style.display = 'none';
    clearEliteBars();
  });

  return hud;
}
