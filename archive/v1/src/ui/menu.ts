// ============================================================
// ui/menu.ts — 主菜单（标题 / 开始按钮 / 操作说明）
// 开始 → state.set('map')。读档由 MetaSystem 构造时完成（meta 可选）。
// 背景 3D 场景由 main 渲染，本模块只做 DOM。
// ============================================================
import type { EventBus } from '../core/contracts';
import type { GameState } from '../core/state';
import type { MetaSystem } from '../meta';
import { createEl } from './common';

export function createMenu(
  root: HTMLElement,
  _events: EventBus,
  state: GameState,
  meta?: MetaSystem,
): HTMLElement {
  const menu = createEl('div');
  menu.id = 'menu';
  const title = createEl('h1', 'title', '星际战舰');
  const subtitle = createEl('p', 'subtitle', 'SPACE BATTLESHIP · 程序化太空弹幕');
  const c1 = createEl('div', 'hint', '← → / A D — 移动战舰');
  const c2 = createEl('div', 'hint', '空格 SPACE — 主炮蓄能释放');
  const c3 = createEl('div', 'hint', 'ESC — 暂停');
  const startBtn = createEl('button', 'btn', '开始游戏');
  startBtn.addEventListener('click', () => state.set('map'));
  menu.append(title, subtitle, c1, c2, c3, startBtn);
  if (meta) {
    const shards = createEl('p', 'hint', '局外星尘碎片 ×' + meta.shards);
    menu.appendChild(shards);
    // 每次进入菜单刷新（结算返回后显示最新碎片）
    state.on('menu', () => {
      shards.textContent = '局外星尘碎片 ×' + meta.shards;
    });
  }
  root.appendChild(menu);
  return menu;
}
