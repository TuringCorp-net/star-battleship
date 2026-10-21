// ============================================================
// ui/map.ts — 星图（8 节点线性路线：节点圆点 + 连接线 + 补给站标记）
// 当前/已完成/锁定状态自维护：'run:start' 重置；'node:complete' 推进。
// "出击" → emit 'run:start' + state.set('battle')。
// ============================================================
import type { EventBus } from '../core/contracts';
import type { GameState } from '../core/state';
import { NODE_COUNT, SUPPLY_NODE } from '../../data/balance';
import { createEl } from './common';

interface MapNodeInfo {
  type: 'combat' | 'elite' | 'supply' | 'boss';
  glyph: string;
  label: string;
}

/** 节点布局：末位 Boss、SUPPLY_NODE 补给站、3/6 精英、其余普通战斗 */
const NODE_PLAN: MapNodeInfo[] = (() => {
  const plan: MapNodeInfo[] = [];
  for (let i = 0; i < NODE_COUNT; i++) {
    if (i === NODE_COUNT - 1) plan.push({ type: 'boss', glyph: '☠', label: '碎星巨岩' });
    else if (i === SUPPLY_NODE) plan.push({ type: 'supply', glyph: '✚', label: '补给站' });
    else if (i === 3 || i === 6) plan.push({ type: 'elite', glyph: '✶', label: '精英' });
    else plan.push({ type: 'combat', glyph: String(i + 1), label: `第 ${i + 1} 站` });
  }
  return plan;
})();

export function createMap(root: HTMLElement, events: EventBus, state: GameState): HTMLElement {
  const map = createEl('div');
  map.id = 'map';
  const title = createEl('h2', 'map-title', '星图 · 航路');
  const nodesRow = createEl('div', 'nodes');
  const nodeEls: HTMLElement[] = [];
  for (let i = 0; i < NODE_COUNT; i++) {
    const info = NODE_PLAN[i];
    const n = createEl('div', `node ${info.type}`, info.glyph);
    const tag = createEl('div', `tag${info.type === 'supply' ? ' supply' : ''}`, info.label);
    n.appendChild(tag);
    nodesRow.appendChild(n);
    nodeEls.push(n);
    if (i < NODE_COUNT - 1) nodesRow.appendChild(createEl('div', 'node-connector'));
  }
  const progress = createEl('p', 'hint');
  const goBtn = createEl('button', 'btn gold', '出 击');
  const backBtn = createEl('button', 'btn secondary', '返回主菜单');
  const btns = createEl('div');
  btns.style.display = 'flex';
  btns.style.gap = '16px';
  btns.append(goBtn, backBtn);
  map.append(title, nodesRow, progress, btns);
  root.appendChild(map);

  let current = 0;    // 当前可进入节点下标
  let completed = -1; // 已完成节点下标（-1 = 尚未完成）

  const render = (): void => {
    nodeEls.forEach((n, i) => {
      n.classList.remove('done', 'current', 'locked');
      if (i <= completed) n.classList.add('done');
      else if (i === current) n.classList.add('current');
      else n.classList.add('locked');
    });
    progress.textContent = `节点 ${Math.min(current + 1, NODE_COUNT)}/${NODE_COUNT} · 已完成 ${Math.max(completed + 1, 0)}`;
    goBtn.disabled = current >= NODE_COUNT;
  };

  events.on('run:start', () => { current = 0; completed = -1; render(); });
  events.on('node:complete', ({ nodeIndex }) => {
    completed = Math.max(completed, nodeIndex);
    current = Math.min(current + 1, NODE_COUNT);
    render();
  });

  goBtn.addEventListener('click', () => {
    events.emit('run:start', {});
    state.set('battle');
  });
  backBtn.addEventListener('click', () => state.set('menu'));

  render();
  return map;
}