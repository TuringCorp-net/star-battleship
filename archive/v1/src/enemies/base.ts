// ============================================================
// enemies/base.ts — BaseEnemy：9 种敌人的共享基类
// 实现 contracts.EnemyEntity：生命/受击闪白/死亡事件/精英核心动画
// ============================================================
import * as THREE from 'three';
import type { EnemyKind } from '../core/contracts';
import { BALANCE } from '../../data/balance';
import { scaleDmg, scaleHp, type EnemyCtx, type EnemyDef, type EnemyOpts } from './registry';

/** 可被撞击/越界回收消灭的敌人（EnemySystem 用） */
export interface KillableEnemy {
  ram(): void;
  /** 撞击/命中伤害 */
  readonly dmg: number;
}

export abstract class BaseEnemy implements KillableEnemy {
  readonly kind: EnemyKind;
  readonly root = new THREE.Group();
  hp: number;
  maxHp: number;
  elite = false;
  speed: number;
  radius: number;
  alive = true;

  protected ctx: EnemyCtx;
  protected def: EnemyDef;
  protected nodeIndex: number;
  protected seed: number;
  protected time = 0;
  protected flashT = 0;
  protected xpValue: number;
  protected dmgValue: number;

  /** 精英附加视觉（elite.ts 注入，update 驱动脉动/旋转） */
  core: THREE.Mesh | null = null;
  ring: THREE.Mesh | null = null;

  protected geometries: THREE.BufferGeometry[] = [];
  protected materials: THREE.Material[] = [];
  private flashMats: { mat: THREE.MeshStandardMaterial; base: THREE.Color }[] = [];
  private flashOn = false;

  constructor(def: EnemyDef, ctx: EnemyCtx, opts: EnemyOpts) {
    this.def = def;
    this.ctx = ctx;
    this.kind = def.kind;
    this.nodeIndex = opts.nodeIndex;
    this.seed = opts.seed ?? ((Math.random() * 0xffffffff) >>> 0);
    const sc = opts.scale ?? 1;
    this.root.scale.setScalar(sc);
    this.radius = def.radius * sc;
    this.speed = opts.speedOverride ?? def.speed * sc;
    const hp = opts.hpOverride ?? scaleHp(def.hp, opts.nodeIndex);
    this.hp = hp;
    this.maxHp = hp;
    this.xpValue = opts.xpOverride ?? def.xp;
    this.dmgValue = opts.dmgOverride ?? scaleDmg(def.dmg, opts.nodeIndex);

    this.buildMesh();
    const p = opts.pos;
    this.root.position.set(p ? p.x : 0, p ? p.y : BALANCE.spawn.yBase, p ? p.z : -16);
    ctx.world.scene.add(this.root);
    ctx.world.addEnemy(this);
  }

  /** 子类构建网格（构造期调用） */
  protected abstract buildMesh(): void;

  /** 子类行为（update 内调用，禁止分配） */
  protected abstract onUpdate(dt: number): void;

  protected onDeath(): void {}

  update(dt: number): void {
    if (!this.alive) return;
    this.time += dt;
    this.updateFlash(dt);
    if (this.core) {
      // 发光核心脉动（周期 1.2s，1.0~1.8）
      const s = 1.0 + 0.8 * (0.5 + 0.5 * Math.sin(this.time * (Math.PI * 2) / 1.2));
      this.core.scale.setScalar(s);
    }
    if (this.ring) this.ring.rotation.y += 0.5 * dt;
    this.onUpdate(dt);
  }

  takeDamage(dmg: number, _opts?: { from?: THREE.Vector3; kind?: 'normal' | 'pierce' }): void {
    if (!this.alive) return;
    this.hp -= dmg;
    this.flashT = 0.08;
    if (this.hp <= 0) this.die(true);
  }

  /** 撞击战舰 / 飞过镜头：无奖励消亡 */
  ram(): void {
    this.die(false);
  }

  /** 撞击/命中伤害（行为用 dmgValue） */
  get dmg(): number {
    return this.dmgValue;
  }

  isVisible(): boolean {
    return this.root.visible && this.alive;
  }

  /** 死亡：奖励事件 → 从世界移除 → 释放资源 */
  protected die(withReward: boolean): void {
    if (!this.alive) return;
    this.alive = false;
    this.onDeath();
    if (withReward) {
      const p = this.root.position;
      this.ctx.events.emit('enemy:killed', { xp: this.xpValue, pos: p.clone(), elite: this.elite });
      this.ctx.events.emit('audio:sfx', { name: this.elite ? 'explosion_m' : 'explosion_s' });
      this.ctx.events.emit('fx:explosion', { pos: [p.x, p.y, p.z], size: this.elite ? 1 : 0, palette: this.def.family });
    }
    this.ctx.world.removeEnemy(this);
    this.dispose();
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.flashMats.length = 0;
    this.flashOn = false;
  }

  // ---------- 构建辅助 ----------

  protected addMesh(mesh: THREE.Mesh): THREE.Mesh {
    this.geometries.push(mesh.geometry);
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of list) {
      this.materials.push(m);
      const std = m as THREE.MeshStandardMaterial;
      if (std.emissive) this.flashMats.push({ mat: std, base: std.emissive.clone() });
    }
    this.root.add(mesh);
    return mesh;
  }

  private updateFlash(dt: number): void {
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (!this.flashOn) {
        this.flashOn = true;
        for (const f of this.flashMats) f.mat.emissive.setHex(0xffffff);
      }
    } else if (this.flashOn) {
      this.flashOn = false;
      for (const f of this.flashMats) f.mat.emissive.copy(f.base);
    }
  }
}