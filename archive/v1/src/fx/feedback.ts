// ============================================================
// fx/feedback.ts — 屏幕反馈（震动 / 慢动作 / DOM 闪光）
// 订阅：'fx:shake' → camera.shake(amp,dur)；'fx:slowmo' → loop.timeScale 短暂变慢；
//       'fx:flash' → #flash DOM 闪光（ui/common 已建 #flash 时复用同一元素）。
// FXSystem.update 在此驱动 cameraRig.update（震动位移 + FOV 平滑）。
// ============================================================
import type { EventBus } from '../core/contracts';
import type { CameraRig } from '../scene/camera';
import type { GameLoop } from '../core/loop';

export interface FeedbackFXOptions {
  /** DOM 闪光元素；缺省时按 id 查找，找不到则惰性创建 */
  flashEl?: HTMLElement;
  /** 由 FXSystem.update 驱动相机震动/FOV（main 已自行调用 camera.update 时保持 false） */
  driveCamera?: boolean;
}

export class FeedbackFX {
  private flashEl: HTMLElement | null;
  private slowmoTimer: number | null = null;
  private unsubs: (() => void)[] = [];

  private loop: GameLoop | null;
  private driveCamera: boolean;

  constructor(
    private camera: CameraRig,
    events: EventBus,
    loop?: GameLoop,
    opts: FeedbackFXOptions = {},
  ) {
    this.loop = loop ?? null;
    this.driveCamera = opts.driveCamera ?? false;
    this.flashEl = opts.flashEl ?? null;
    this.unsubs.push(events.on('fx:shake', ({ amp, dur }) => this.camera.shake(amp, dur)));
    this.unsubs.push(events.on('fx:slowmo', ({ scale, dur }) => this.setSlowmo(scale, dur)));
    this.unsubs.push(events.on('fx:flash', ({ color, dur }) => this.flash(color, dur)));
  }

  /** 慢动作：timeScale 短暂变慢后恢复（真实秒计时，setTimeout 驱动，非每帧轮询） */
  setSlowmo(scale: number, dur: number): void {
    if (!this.loop) return; // 未注入 GameLoop（main 未传）时静默忽略
    if (this.slowmoTimer !== null) window.clearTimeout(this.slowmoTimer);
    this.loop.timeScale = Math.max(0.05, Math.min(1, scale));
    this.slowmoTimer = window.setTimeout(() => {
      if (this.loop) this.loop.timeScale = 1;
      this.slowmoTimer = null;
    }, Math.max(0.05, dur) * 1000);
  }

  /** DOM 全屏闪光（事件驱动，非每帧） */
  flash(color: string, dur: number): void {
    const el = this.flashEl ?? document.getElementById('flash') ?? this.createFlashEl();
    el.style.transition = 'none';
    el.style.background = color;
    el.style.opacity = '0.9';
    void el.offsetHeight; // 强制回流，重启过渡
    el.style.transition = `opacity ${Math.max(0.05, dur)}s ease-out`;
    el.style.opacity = '0';
  }

  /** 供 FXSystem 爆炸映射直接调用（避免重复 emit 事件） */
  shake(amp: number, dur: number): void { this.camera.shake(amp, dur); }

  /**
   * 每帧推进（FXSystem.update 调用）：仅当 opts.driveCamera 时驱动相机震动/FOV。
   * 默认不驱动 —— main.ts 主循环已自行调用 camera.update(dt)。
   */
  update(dt: number): void {
    if (this.driveCamera) this.camera.update(dt);
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
    if (this.slowmoTimer !== null) {
      window.clearTimeout(this.slowmoTimer);
      this.slowmoTimer = null;
    }
    if (this.loop) this.loop.timeScale = 1;
  }

  private createFlashEl(): HTMLElement {
    const el = document.createElement('div');
    el.id = 'flash';
    el.style.position = 'fixed';
    el.style.inset = '0';
    el.style.pointerEvents = 'none';
    el.style.opacity = '0';
    el.style.zIndex = '90';
    document.body.appendChild(el);
    this.flashEl = el;
    return el;
  }
}