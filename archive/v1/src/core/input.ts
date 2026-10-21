// 输入：左右移动 + 主炮 + 暂停（DOM 键盘事件，无外部依赖）
export interface InputState {
  left: boolean;
  right: boolean;
  /** 主炮按下瞬间（边沿触发） */
  consumeFire(): boolean;
  /** 暂停键按下瞬间 */
  consumePause(): boolean;
  /** 任意键按下瞬间（菜单/UI 通用） */
  consumeAny(): boolean;
}

export class KeyboardInput implements InputState {
  left = false;
  right = false;
  private fireQueued = false;
  private pauseQueued = false;
  private anyQueued = false;

  constructor(target: Window | HTMLElement = window) {
    const onDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') this.left = true;
      if (k === 'arrowright' || k === 'd') this.right = true;
      if (k === ' ' || k === 'enter') this.fireQueued = true;
      if (k === 'escape' || k === 'p') this.pauseQueued = true;
      this.anyQueued = true;
      if (k === ' ') e.preventDefault();
    };
    const onUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') this.left = false;
      if (k === 'arrowright' || k === 'd') this.right = false;
    };
    target.addEventListener('keydown', onDown as EventListener);
    target.addEventListener('keyup', onUp as EventListener);
    // 窗口失焦时清空按键，防止“卡键”
    window.addEventListener('blur', () => {
      this.left = false; this.right = false;
    });
  }

  consumeFire(): boolean {
    const v = this.fireQueued; this.fireQueued = false; return v;
  }
  consumePause(): boolean {
    const v = this.pauseQueued; this.pauseQueued = false; return v;
  }
  consumeAny(): boolean {
    const v = this.anyQueued; this.anyQueued = false; return v;
  }
}
