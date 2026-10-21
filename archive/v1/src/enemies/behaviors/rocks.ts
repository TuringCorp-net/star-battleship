// ============================================================
// enemies/behaviors/rocks.ts — 3 种陨石
// 圆形：直线缓慢漂移；尖锐：快速冲向战舰；分裂：被摧毁后分裂小陨石
// ============================================================
import * as THREE from 'three';
import type { EnemyKind } from '../../core/contracts';
import { BaseEnemy } from '../base';
import { ENEMY_DEFS, createEnemy, type EnemyCtx, type EnemyOpts } from '../registry';

export class RockEnemy extends BaseEnemy {
  private spinAxis = new THREE.Vector3(0, 1, 0);
  private drift = new THREE.Vector3();

  constructor(kind: EnemyKind, ctx: EnemyCtx, opts: EnemyOpts) {
    super(ENEMY_DEFS[kind], ctx, opts);
    const r = Math.random;
    this.spinAxis.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize();
    this.drift.set((r() * 2 - 1) * 0.35, 0, 0);
  }

  protected buildMesh(): void {
    const def = this.def;
    const proc = this.ctx.proc;
    const mat = proc.matBase(def.color, 0.85, 0.05);
    if (def.textureKind === 'crack') mat.map = proc.texture('crack', this.seed, def.palette);
    this.addMesh(new THREE.Mesh(proc.lumpySphere(def.radius, 12, 10, this.seed, def.noiseFreq, def.noiseAmp), mat));

    if (def.kind === 'rock_spiky') {
      // 3~5 个尖刺，尖端朝前（+Z 冲撞方向）概率 0.7
      const spikeCount = 3 + Math.floor(Math.random() * 3);
      const dir = new THREE.Vector3();
      for (let i = 0; i < spikeCount; i++) {
        dir.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
        if (Math.random() < 0.7) { dir.z = Math.abs(dir.z) + 0.3; dir.normalize(); }
        const spike = new THREE.Mesh(
          new THREE.ConeGeometry(0.12 + Math.random() * 0.08, 0.5 + Math.random() * 0.4, 6),
          proc.matBase(def.dark, 0.85, 0.05),
        );
        spike.position.copy(dir).multiplyScalar(def.radius * 0.6);
        spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        this.addMesh(spike);
      }
    } else if (def.kind === 'rock_split') {
      // 中部暗缝（分裂接缝视觉）
      this.addMesh(new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.0, 1.1), proc.matDark('#424242')));
    }
  }

  protected onUpdate(dt: number): void {
    const r = this.root;
    r.position.z += this.speed * dt;
    r.position.x += this.drift.x * dt;
    // 尖锐陨石：x 方向微追踪玩家（冲撞姿态）
    if (this.def.kind === 'rock_spiky') {
      const ship = this.ctx.world.ship;
      if (ship) {
        const dx = ship.root.position.x - r.position.x;
        const step = this.speed * 1.2 * dt;
        r.position.x += THREE.MathUtils.clamp(dx, -step, step);
      }
    }
    r.rotateOnWorldAxis(this.spinAxis, this.def.spin * dt);
  }

  protected onDeath(): void {
    const def = this.def;
    if (def.splitCount <= 0) return;
    // 分裂 2 个（精英分裂 3 个）小陨石，向两侧分离后进入独立漂移
    const n = this.elite ? def.splitCount + 1 : def.splitCount;
    const childHp = Math.max(5, Math.round(this.maxHp * 0.3));
    for (let i = 0; i < n; i++) {
      const pos = new THREE.Vector3(
        this.root.position.x + (i - (n - 1) / 2) * 0.9,
        this.root.position.y + 0.2,
        this.root.position.z - 0.4,
      );
      createEnemy('rock_round', this.ctx, {
        nodeIndex: this.nodeIndex,
        pos,
        scale: def.childScale,
        speedOverride: 2.4,
        hpOverride: childHp,
        dmgOverride: this.dmgValue,
        xpOverride: Math.max(1, Math.round(this.xpValue * 0.4)),
        seed: (Math.random() * 0xffffffff) >>> 0,
      });
    }
  }
}

export function makeRock(kind: EnemyKind, ctx: EnemyCtx, opts: EnemyOpts): RockEnemy {
  return new RockEnemy(kind, ctx, opts);
}
