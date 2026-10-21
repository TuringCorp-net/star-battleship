// ============================================================
// ui/index.ts — UISystem：创建全部 DOM 容器 + 订阅事件，phase 驱动显隐
// 用法：new UISystem(root, events, state, meta?)
//   root  = #ui-root 容器；state.on(phase) → setVisible(phase)；
//   meta  = MetaSystem（可选，主菜单/结算展示局外进度）。
// 三选一与补给站共用 #overlay（互斥出现，由各自模块重建内容）。
// ============================================================
import type { EventBus } from '../core/contracts';
import type { GamePhase, GameState } from '../core/state';
import type { MetaSystem } from '../meta';
import { createCommon, createEl } from './common';
import { createMenu } from './menu';
import { createMap } from './map';
import { createHud } from './hud';
import { createChoices } from './choices';
import { createShop } from './shop';
import { createResult } from './result';

const ALL_PHASES: readonly GamePhase[] = ['boot', 'menu', 'map', 'battle', 'choice', 'shop', 'result'];

export class UISystem {
  private overlay!: HTMLElement;
  private pauseEl!: HTMLElement;
  private elements: Partial<Record<GamePhase, HTMLElement>> = {};

  constructor(root: HTMLElement, events: EventBus, state: GameState, meta?: MetaSystem) {
    this.init(root, events, state, meta);
  }

  /** 创建所有 DOM 容器 + 订阅事件（构造时调用一次） */
  init(root: HTMLElement, events: EventBus, state: GameState, meta?: MetaSystem): void {
    // 共享遮罩（三选一 / 补给站）
    this.overlay = createEl('div');
    this.overlay.id = 'overlay';
    this.overlay.style.display = 'none';
    root.appendChild(this.overlay);

    const menu = createMenu(root, events, state, meta);
    const map = createMap(root, events, state);
    const hud = createHud(root, events);
    const result = createResult(root, events, state, meta);
    createChoices(this.overlay, events);
    createShop(this.overlay, events);
    this.pauseEl = createCommon(root, events, state).pauseEl;

    this.elements = { menu, map, battle: hud, choice: hud, shop: hud, result };
    for (const p of ALL_PHASES) state.on(p, () => this.setVisible(p));
    this.setVisible(state.phase);
  }

  /** phase 驱动显隐（由 state.on 触发；不碰每帧逻辑） */
  setVisible(phase: GamePhase): void {
    for (const el of new Set(Object.values(this.elements))) {
      if (el) el.style.display = 'none';
    }
    // overlay 由 choices/shop 模块自行管理（避免时序覆盖：choice:open → pause 顺序）
    if (phase !== 'choice' && phase !== 'shop') this.overlay.style.display = 'none';
    if (phase !== 'battle') this.pauseEl.style.display = 'none';

    if (phase === 'menu' || phase === 'map' || phase === 'result') {
      const el = this.elements[phase];
      if (el) el.style.display = 'flex';
    } else if (phase === 'battle' || phase === 'choice' || phase === 'shop') {
      // 战斗 HUD 保留在 choice/shop 遮罩之下
      const hud = this.elements.battle;
      if (hud) hud.style.display = 'block';
    }
  }
}
