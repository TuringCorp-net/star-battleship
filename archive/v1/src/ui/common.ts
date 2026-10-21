// ============================================================
// ui/common.ts — 通用 DOM 工具 + 反馈层（toast / 全屏闪光 / 低血 vignette / 暂停菜单）
// 全部事件驱动：'toast' / 'fx:flash' / 'shield:change'；暂停菜单响应 ESC（仅战斗内）。
// 每帧零 DOM 写入。零外部资源。
// ============================================================
import type { EventBus, TurretType } from '../core/contracts';
import type { GameState } from '../core/state';

/** 建 DOM 元素的小工具（className / textContent 可选） */
export function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 炮塔显示信息（HUD 挂载槽 / 三选一图标共用） */
export const TURRET_UI: Record<TurretType, { glyph: string; label: string }> = {
  gatling: { glyph: '机', label: '密集阵机枪塔' },
  missile: { glyph: '导', label: '追踪导弹塔' },
  laser: { glyph: '光', label: '脉冲激光塔' },
  flak: { glyph: '防', label: '防空炮塔' },
  drone: { glyph: '蜂', label: '战术无人机' },
};

const VIGNETTE_THRESHOLD = 0.3; // GDD 9.5：护盾 <30% 亮起低血警告
const TOAST_MS = 3000;          // toast 自动隐藏

export interface CommonUI {
  pauseEl: HTMLElement;
}

export function createCommon(root: HTMLElement, events: EventBus, state: GameState): CommonUI {
  // ---- toast（'toast'） ----
  const toast = createEl('div', 'hidden');
  toast.id = 'toast';
  root.appendChild(toast);
  let toastTimer: number | undefined;
  events.on('toast', (e) => {
    toast.className = e.kind === 'warn' ? 'warn' : ''; // info/success 用成功色左边框
    toast.textContent = e.text;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.add('hidden'), TOAST_MS);
  });

  // ---- 全屏闪光（'fx:flash'，fx/feedback 复用同一 #flash 元素） ----
  const flash = createEl('div');
  flash.id = 'flash';
  root.appendChild(flash);
  events.on('fx:flash', ({ color, dur }) => {
    flash.style.transition = 'none';
    flash.style.background = color;
    flash.style.opacity = '0.9';
    void flash.offsetHeight; // 强制回流，重启过渡
    flash.style.transition = `opacity ${Math.max(0.05, dur)}s ease-out`;
    flash.style.opacity = '0';
  });

  // ---- 低护盾 vignette（'shield:change'） ----
  const vignette = createEl('div');
  vignette.id = 'vignette';
  root.appendChild(vignette);
  events.on('shield:change', ({ hp, max }) => {
    vignette.classList.toggle('on', max > 0 && hp / max < VIGNETTE_THRESHOLD);
  });

  // ---- 暂停菜单（ESC；仅战斗内） ----
  const pauseEl = createEl('div');
  pauseEl.id = 'pause';
  pauseEl.style.display = 'none';
  const panel = createEl('div', 'panel');
  const pTitle = createEl('div', 'p-title', '暂停');
  const btnResume = createEl('button', 'btn', '继续');
  const btnRestart = createEl('button', 'btn secondary', '重新开始');
  const btnMenu = createEl('button', 'btn secondary', '返回主菜单');
  panel.append(pTitle, btnResume, btnRestart, btnMenu);
  pauseEl.appendChild(panel);
  root.appendChild(pauseEl);

  let pauseOpen = false;
  const openPause = (): void => {
    pauseOpen = true;
    pauseEl.style.display = 'flex';
    events.emit('ui:pause', {});
  };
  const closePause = (): void => {
    pauseOpen = false;
    pauseEl.style.display = 'none';
    events.emit('ui:resume', {});
  };

  btnResume.addEventListener('click', closePause);
  btnRestart.addEventListener('click', () => { closePause(); state.set('map'); });
  btnMenu.addEventListener('click', () => { closePause(); state.set('menu'); });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && e.key !== 'p' && e.key !== 'P') return;
    if (state.phase !== 'battle') return;
    e.preventDefault();
    if (pauseOpen) closePause(); else openPause();
  });
  // 离开战斗（进入 choice/shop/map/menu/result）时静默收起暂停菜单
  for (const p of ['menu', 'map', 'choice', 'shop', 'result'] as const) {
    state.on(p, () => {
      if (pauseOpen) { pauseOpen = false; pauseEl.style.display = 'none'; }
    });
  }

  return { pauseEl };
}