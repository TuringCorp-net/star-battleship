// ============================================================
// fx/index.ts — FXSystem：组合 particles + feedback
// 用法：new FXSystem(scene, cameraRig, events, loop?, opts?)
//   cameraRig = scene/camera 的 CameraRig（含 cam + shake + setFov + update）
//   loop 可选（缺省时 'fx:slowmo' 静默忽略）；相机每帧推进由 main 的
//   camera.update(dt) 负责（若改由 FXSystem 驱动，传 opts.driveCamera:true）。
// 'fx:explosion' 在此统一派发：粒子生成 + 按规模触发震动/闪光（GDD 9.3：
//   中型 0.15s 闪光；大型 0.3s 震动 + 全屏闪光）。
// ============================================================
import type { Scene } from 'three';
import type { EventBus } from '../core/contracts';
import type { CameraRig } from '../scene/camera';
import type { GameLoop } from '../core/loop';
import { ParticleSystem } from './particles';
import { FeedbackFX, type FeedbackFXOptions } from './feedback';

export interface FXSystemOptions extends FeedbackFXOptions {}

export class FXSystem {
  readonly particles: ParticleSystem;
  readonly feedback: FeedbackFX;
  private unsubs: (() => void)[] = [];

  constructor(scene: Scene, camera: CameraRig, events: EventBus, loop?: GameLoop, opts: FXSystemOptions = {}) {
    this.particles = new ParticleSystem(scene, events);
    this.feedback = new FeedbackFX(camera, events, loop, opts);
    this.unsubs.push(events.on('fx:explosion', ({ size }) => {
      if (size >= 2) {
        this.feedback.shake(0.2, 0.3);
        this.feedback.flash('#FFFFFF', 0.3);
      } else if (size === 1) {
        this.feedback.flash('#FFD54F', 0.15);
      }
    }));
  }

  /** 每帧驱动：粒子推进 + 相机震动/FOV */
  update(dt: number): void {
    this.particles.update(dt);
    this.feedback.update(dt);
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
    this.particles.dispose();
    this.feedback.dispose();
  }
}