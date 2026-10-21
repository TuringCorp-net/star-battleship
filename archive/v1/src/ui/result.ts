// ============================================================
// ui/result.ts — 结算界面（订阅 'run:end'）
// 标题（通关/阵亡）+ 数据（节点/击杀/碎片）+ 解锁提示 + 按钮（再来一局/返回主菜单）
// 显示由 state phase='result' 驱动（UISystem.setVisible）。
// ============================================================
import type { EventBus } from '../core/contracts';
import type { GameState } from '../core/state';
import type { MetaSystem } from '../meta';
import { BALANCE, NODE_COUNT } from '../../data/balance';
import { createEl } from './common';

export function createResult(
  root: HTMLElement,
  events: EventBus,
  state: GameState,
  meta?: MetaSystem,
): HTMLElement {
  const result = createEl('div');
  result.id = 'result';
  result.style.display = 'none';
  const panel = createEl('div', 'panel');
  const title = createEl('div', 'r-title');
  const data = createEl('div', 'r-data');
  const unlock = createEl('div', 'r-unlock');
  const btns = createEl('div', 'r-btns');
  const retryBtn = createEl('button', 'btn gold', '再来一局');
  const menuBtn = createEl('button', 'btn secondary', '返回主菜单');
  btns.append(retryBtn, menuBtn);
  panel.append(title, data, unlock, btns);
  result.appendChild(panel);
  root.appendChild(result);

  const row = (k: string, v: string): HTMLElement => {
    const r = createEl('div', 'row');
    r.append(createEl('span', 'k', k), createEl('span', 'v', v));
    return r;
  };

  events.on('run:end', (e) => {
    title.className = e.victory ? 'r-title victory' : 'r-title defeat';
    title.textContent = e.victory ? '任务完成' : '战舰阵亡';
    data.replaceChildren(
      row('节点进度', `${e.nodesReached}/${NODE_COUNT}`),
      row('击杀数', String(e.kills)),
      row('星尘碎片', `+${meta ? meta.lastGranted : e.shards}`),
    );
    if (meta) {
      const achieved = BALANCE.meta.milestone
        .map((m, i) => (meta.progress.isMilestoneAchieved(i) ? m.name : null))
        .filter((n): n is string => n !== null);
      unlock.textContent = achieved.length > 0
        ? `局外里程碑：${achieved.join(' / ')}`
        : '积攒星尘碎片以解锁局外里程碑';
      unlock.style.display = '';
    } else {
      unlock.style.display = 'none';
    }
  });

  retryBtn.addEventListener('click', () => state.set('map'));
  menuBtn.addEventListener('click', () => state.set('menu'));
  return result;
}