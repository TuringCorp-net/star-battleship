// trauma 屏震：低频噪声驱动的平滑抖动（不是随机跳）
import { CAMERA } from '../data/balance';
import { clamp } from '../core/math2';
import { hash2 } from '../core/rng';

export class Shake {
  private trauma = 0;
  x = 0;
  y = 0;
  rot = 0;

  add(amount: number): void {
    this.trauma = clamp(this.trauma + amount / CAMERA.maxShake, 0, 1);
  }

  update(dt: number, time: number): void {
    this.trauma = Math.max(0, this.trauma - dt * CAMERA.shakeDecay);
    const s = this.trauma * this.trauma;
    const n1 = hash2(Math.floor(time * 42), 7) - 0.5;
    const n2 = hash2(Math.floor(time * 47), 13) - 0.5;
    const n3 = hash2(Math.floor(time * 39), 29) - 0.5;
    this.x = n1 * 2 * CAMERA.maxShake * s;
    this.y = n2 * 2 * CAMERA.maxShake * s;
    this.rot = n3 * 0.02 * s;
  }

  reset(): void {
    this.trauma = 0;
    this.x = this.y = this.rot = 0;
  }
}
