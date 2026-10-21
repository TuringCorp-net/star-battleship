// ============================================================
// 移动：左右平移（GDD 4.2 —— 只有左右，不前后、不旋转、不冲刺）
// 输入来自 core/input（left/right 布尔）；速度读 BALANCE.ship.moveSpeed；
// 战舰 x 限制 ±5；不旋转。每帧零 new。
// ============================================================
import * as THREE from 'three';
import type { InputState } from '../core/input';
import { BALANCE } from '../../data/balance';

/** 战舰可活动范围（设计定值：全屏宽约 12u，居中 ±5） */
export const SHIP_X_LIMIT = 5;

export class ShipMovement {
  update(dt: number, root: THREE.Object3D, input: InputState): void {
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (dir !== 0) {
      root.position.x = THREE.MathUtils.clamp(
        root.position.x + dir * BALANCE.ship.moveSpeed * dt,
        -SHIP_X_LIMIT,
        SHIP_X_LIMIT
      );
    }
  }
}
