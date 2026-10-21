// ============================================================
// scene/camera.ts — 固定机位 + 震动 + FOV 缩放（视觉文档第 8 章）
// 机位参数全部读自 BALANCE.camera（pos/lookAt/fov 55，near 0.1 far 300）。
// shake(amp,dur)：position 叠加两层衰减噪声（高频小 + 低频大），
// 不作用于 lookAt；同级震动取较大者。setFov(target,dur)：每帧 lerp，
// 后调用者覆盖（禁止多目标）。大震（amp≥0.15）附带 FOV 抖动 ±1°。
// 导出单例 camera，fx/feedback 经事件 'fx:shake' 驱动。
// ============================================================
import * as THREE from 'three';
import { BALANCE } from '../../data/balance';

const NEAR = 0.1;
const FAR = 300;
const BIG_SHAKE_AMP = 0.15;  // 大震判定阈值（视觉文档 8.2 表：大震 0.2）
const FOV_JITTER_AMP = 1.0;  // 大震 FOV 抖动 ±1°

export type Easing = 'linear' | 'easeOut' | 'easeInOut';

export interface CameraRig {
  /** 装配/渲染用的 PerspectiveCamera 实例 */
  readonly cam: THREE.PerspectiveCamera;
  /** 震动：amp 幅度(u)、dur 时长(s)；触发即中断上次同级别震动（取较大者） */
  shake(amp: number, dur: number): void;
  /** 缩放：target FOV、dur 秒平滑 lerp（easeInOut 默认），后调用覆盖 */
  setFov(target: number, dur: number, easing?: Easing): void;
  update(dt: number): void;
  /** 恢复基准机位与 FOV（重开一局） */
  reset(): void;
}

function ease(k: number, e: Easing): number {
  if (e === 'linear') return k;
  if (e === 'easeOut') return 1 - Math.pow(1 - k, 3);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; // easeInOutCubic
}

export function createCameraRig(): CameraRig {
  const [px, py, pz] = BALANCE.camera.pos;
  const [lx, ly, lz] = BALANCE.camera.lookAt;
  const cam = new THREE.PerspectiveCamera(BALANCE.camera.fov, 1, NEAR, FAR);
  const base = new THREE.Vector3(px, py, pz);
  const offset = new THREE.Vector3(); // 预分配：震动每帧零 new
  cam.position.copy(base);
  cam.lookAt(lx, ly, lz);
  cam.updateProjectionMatrix();

  // 震动状态
  let shakeAmp = 0, shakeDur = 0, shakeT = 0;
  // FOV 状态
  let fovBase = BALANCE.camera.fov;
  let fovStart = BALANCE.camera.fov, fovTarget = BALANCE.camera.fov;
  let fovDur = 0, fovT = 0;
  let fovEase: Easing = 'easeInOut';

  return {
    cam,
    shake(amp: number, dur: number): void {
      if (shakeT < shakeDur && amp <= shakeAmp) return; // 取较大者
      shakeAmp = amp;
      shakeDur = dur;
      shakeT = 0;
    },
    setFov(target: number, dur: number, easing: Easing = 'easeInOut'): void {
      fovStart = fovBase;
      fovTarget = target;
      fovDur = dur;
      fovT = 0;
      fovEase = easing;
    },
    update(dt: number): void {
      // FOV 平滑插值（后调用覆盖）
      if (fovDur > 0) {
        fovT += dt;
        const k = Math.min(fovT / fovDur, 1);
        fovBase = fovStart + (fovTarget - fovStart) * ease(k, fovEase);
        if (k >= 1) { fovBase = fovTarget; fovDur = 0; }
      }
      // 震动：两层衰减噪声，只作用 position（不碰 lookAt）
      if (shakeT < shakeDur) {
        shakeT += dt;
        const k = Math.min(shakeT / shakeDur, 1);
        const decay = (1 - k) * (1 - k); // 指数衰减
        const amp = shakeAmp * decay;
        const lf = Math.sin(shakeT * 40) * amp * 0.5; // 低频大
        const hfX = (Math.random() - 0.5) * amp * 0.8; // 高频小
        const hfY = (Math.random() - 0.5) * amp * 0.8;
        offset.set(hfX + lf, hfY + lf, 0);
        cam.position.copy(base).add(offset);
        if (k >= 1) {
          shakeT = 0; shakeDur = 0; shakeAmp = 0;
          cam.position.copy(base);
        }
      }
      // 大震附带 FOV 抖动 ±1°（仅瞬时叠加，不影响 setFov 目标）
      let fov = fovBase;
      if (shakeT < shakeDur && shakeAmp >= BIG_SHAKE_AMP) {
        fov += Math.sin(shakeT * 70) * FOV_JITTER_AMP;
      }
      cam.fov = fov;
      cam.updateProjectionMatrix();
    },
    reset(): void {
      shakeAmp = 0; shakeDur = 0; shakeT = 0;
      fovBase = BALANCE.camera.fov;
      fovStart = BALANCE.camera.fov; fovTarget = BALANCE.camera.fov;
      fovDur = 0; fovT = 0;
      cam.position.copy(base);
      cam.fov = BALANCE.camera.fov;
      cam.updateProjectionMatrix();
    },
  };
}

/** 单例：main.ts 装配 + fx/feedback（'fx:shake' 事件）共用 */
export const camera: CameraRig = createCameraRig();
