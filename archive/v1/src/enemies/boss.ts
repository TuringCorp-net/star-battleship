// ============================================================
// enemies/boss.ts — Boss「碎星巨岩」（视觉文档 4.5 / GDD 6.5）
// 三阶段状态机：陨石雨 → 加速 + 2 精英护卫 → 狂暴全屏 + 周期性冲撞
// 局部弧面：主体位于 (0, 6.5, -14)，缓慢推进至 -10
// ============================================================
import * as THREE from 'three';
import type { BattleWorld, EnemyEntity, EnemyKind, EventBus, ProcGen } from '../core/contracts';
import { BALANCE } from '../../data/balance';
import { createEnemy, ENEMY_DEFS, type EnemyCtx } from './registry';

// ---------- 陨石雨弹（可被击毁的坠落陨石，由 Boss 池驱动） ----------
class BossMeteor implements EnemyEntity {
  readonly kind: EnemyKind = 'rock_round';
  readonly selfDriven = true;   // EnemySystem 跳过 update/撞击
  hp: number;
  maxHp: number;
  elite = false;
  speed = 0;
  radius = 0.5;
  alive = true;
  readonly root = new THREE.Group();

  private vel = new THREE.Vector3();
  private g = 16;
  private dmg: number;
  private world: BattleWorld;
  private events: EventBus;
  private pool: MeteorPool;
  private geo: THREE.BufferGeometry;
  private mat: THREE.Material;

  constructor(world: BattleWorld, events: EventBus, proc: ProcGen, pool: MeteorPool) {
    this.world = world;
    this.events = events;
    this.pool = pool;
    const hp0 = Math.max(5, Math.round(ENEMY_DEFS.rock_round.hp * 0.25));
    this.hp = hp0;
    this.maxHp = hp0;
    this.dmg = Math.max(4, Math.round(ENEMY_DEFS.rock_round.dmg * 0.5));
    const seed = (Math.random() * 0xffffffff) >>> 0;
    this.geo = proc.lumpySphere(0.5, 8, 6, seed, 2.0, 0.25);
    this.mat = proc.matBase('#8D6E63', 0.85, 0.05);
    (this.mat as THREE.MeshStandardMaterial).map = proc.texture('crack', seed, ['#8D6E63', '#616161', '#6D4C41', '#FF7043']);
    this.root.add(new THREE.Mesh(this.geo, this.mat));
    this.root.visible = false;
  }

  init(pos: THREE.Vector3, vel: THREE.Vector3, dmg: number): void {
    this.alive = true;
    this.dmg = dmg;
    this.root.position.copy(pos);
    this.vel.copy(vel);
    this.root.visible = true;
  }

  update(dt: number): void {
    if (!this.alive) return;
    this.vel.y -= this.g * dt;
    this.root.position.addScaledVector(this.vel, dt);
    if (this.root.position.y <= 0.35) this.land();
    else if (this.root.position.z > 9 || this.root.position.z < -28) this.kill(false);
  }

  takeDamage(dmg: number, _o?: { from?: THREE.Vector3; kind?: 'normal' | 'pierce' }): void {
    if (!this.alive) return;
    this.hp -= dmg;
    if (this.hp <= 0) this.kill(true);
  }

  isVisible(): boolean { return this.root.visible && this.alive; }

  dispose(): void {
    this.root.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }

  private land(): void {
    const p = this.root.position;
    this.events.emit('fx:explosion', { pos: [p.x, 0.3, p.z], size: 0, palette: 'rock' });
    this.events.emit('fx:shake', { amp: 0.05, dur: 0.15 });
    const ship = this.world.ship;
    if (ship) {
      const dx = p.x - ship.root.position.x;
      const dz = p.z - ship.root.position.z;
      if (dx * dx + dz * dz < 2.4 * 2.4) ship.takeDamage(this.dmg, p);
    }
    this.kill(false);
  }

  private kill(reward: boolean): void {
    if (!this.alive) return;
    this.alive = false;
    this.root.visible = false;
    if (reward) {
      this.events.emit('enemy:killed', { xp: 1, pos: this.root.position.clone(), elite: false });
      this.events.emit('audio:sfx', { name: 'explosion_s' });
    }
    this.world.removeEnemy(this);
    this.root.removeFromParent();
    this.pool.release(this);
  }
}

/** 陨石雨对象池（预分配 16） */
class MeteorPool {
  private free: BossMeteor[] = [];
  private active: BossMeteor[] = [];

  private world: BattleWorld;

  constructor(world: BattleWorld, events: EventBus, proc: ProcGen) {
    this.world = world;
    for (let i = 0; i < 16; i++) this.free.push(new BossMeteor(world, events, proc, this));
  }

  spawn(pos: THREE.Vector3, vel: THREE.Vector3, dmg: number): void {
    const m = this.free.pop();
    if (!m) return;
    m.init(pos, vel, dmg);
    this.world.addEnemy(m);
    this.active.push(m);
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const m = this.active[i];
      if (!m.alive) continue;
      m.update(dt);
    }
  }

  release(m: BossMeteor): void {
    const i = this.active.indexOf(m);
    if (i >= 0) this.active.splice(i, 1);
    this.free.push(m);
  }

  dispose(): void {
    for (const m of [...this.free, ...this.active]) m.dispose();
    this.free.length = 0;
    this.active.length = 0;
  }
}

// ---------- Boss 主体 ----------
export class BossRock implements EnemyEntity {
  readonly kind: EnemyKind = 'rock_round';
  readonly root = new THREE.Group();
  hp: number;
  maxHp: number;
  elite = false;
  speed = 0;
  radius: number;
  alive = true;

  private ctx: EnemyCtx;
  private onDeathCb: () => void;
  private phase = 1;
  private seed = 20260817;
  private bodyMat: THREE.MeshStandardMaterial;
  private core: THREE.Mesh;
  private coreMat: THREE.MeshBasicMaterial;
  private bodyGeo: THREE.BufferGeometry;
  private coreGeo: THREE.BufferGeometry;
  private time = 0;
  private entering = true;       // 登场：y 12 → 6.5（3s）
  private meteorT = 0;
  private meteorWarn = 0;        // 攻击前 1s 预警
  private crashState: 'idle' | 'warn' | 'down' | 'up' = 'idle';
  private crashT = 0;
  private crashTimer = BALANCE.boss.crashInterval;
  private guardiansDone = false;
  private meteors: MeteorPool;
  private tmp = new THREE.Vector3();
  private vel = new THREE.Vector3();

  constructor(ctx: EnemyCtx, onDeath: () => void) {
    this.ctx = ctx;
    this.onDeathCb = onDeath;
    const R = BALANCE.boss.radius;
    this.radius = R;
    this.hp = BALANCE.boss.hp;
    this.maxHp = BALANCE.boss.hp;

    const proc = ctx.proc;
    this.bodyGeo = proc.lumpySphere(R, 32, 24, this.seed, 1.5, 0.5);
    this.bodyMat = proc.matBase('#616161', 0.8, 0.1);
    this.bodyMat.map = proc.texture('crack', this.seed, ['#616161', '#424242', '#3E2723', '#FF6D00']);
    this.root.add(new THREE.Mesh(this.bodyGeo, this.bodyMat));

    // 熔岩核心区（半埋于面向玩家侧表面）
    this.coreGeo = new THREE.SphereGeometry(0.9, 16, 12);
    this.coreMat = proc.matGlow('#FF5252', 1.2);
    this.core = new THREE.Mesh(this.coreGeo, this.coreMat);
    this.core.position.set(0.5, -0.5, -1.4);
    this.root.add(this.core);

    this.meteors = new MeteorPool(ctx.world, ctx.events, proc);
    this.root.position.set(0, 12, -14);
    ctx.world.scene.add(this.root);
    ctx.world.addEnemy(this);
  }

  update(dt: number): void {
    if (!this.alive) return;
    this.time += dt;

    if (this.entering) {
      this.root.position.y = 12 - (12 - 6.5) * Math.min(1, this.time / 3);
      if (this.time >= 3) {
        this.entering = false;
        this.ctx.events.emit('boss:phase', { phase: 1 });
        this.ctx.events.emit('audio:sfx', { name: 'boss_horn' });
        this.emitHealth();
      }
      return;
    }

    // 缓慢推进：z -14 → -10
    if (this.root.position.z > -10) this.root.position.z = -10;
    else this.root.position.z += BALANCE.boss.advanceSpeed * dt;

    // 裂纹呼吸发光（阶段越深越快越亮）
    const pulse = this.phase === 1 ? [0.3, 0.6, 1.5] : this.phase === 2 ? [0.5, 1.0, 0.8] : [0.8, 1.4, 0.4];
    const k = 0.5 + 0.5 * Math.sin(this.time * (Math.PI * 2) / pulse[2]);
    this.bodyMat.emissive.setHex(0xff6d00);
    this.bodyMat.emissiveIntensity = pulse[0] + (pulse[1] - pulse[0]) * k;
    this.coreMat.color.setRGB(1, 0.3 + 0.3 * k, 0.15 + 0.3 * k);
    this.core.scale.setScalar(1 + 0.3 * k);

    // 陨石雨：1s 红色预警后崩落
    this.meteorT -= dt;
    if (this.meteorWarn > 0) {
      this.meteorWarn -= dt;
      if (this.meteorWarn <= 0) this.rain();
    } else if (this.meteorT <= 0) {
      this.meteorWarn = 1;
      this.meteorT = BALANCE.boss.meteorInterval[this.phase - 1];
      this.ctx.events.emit('fx:flash', { color: '#FF5252', dur: 1 });
      this.ctx.events.emit('audio:sfx', { name: 'warning' });
    }

    // 阶段三：周期性俯冲冲撞
    if (this.phase === 3) this.updateCrash(dt);

    this.meteors.update(dt);
  }

  takeDamage(dmg: number, _o?: { from?: THREE.Vector3; kind?: 'normal' | 'pierce' }): void {
    if (!this.alive) return;
    this.hp -= dmg;
    this.emitHealth();
    if (this.hp <= 0) { this.die(); return; }
    const ratio = this.hp / this.maxHp;
    if (this.phase === 1 && ratio <= BALANCE.boss.phase2At) this.enterPhase(2);
    else if (this.phase === 2 && ratio <= BALANCE.boss.phase3At) this.enterPhase(3);
  }

  isVisible(): boolean { return this.root.visible && this.alive; }

  dispose(): void {
    this.root.removeFromParent();
    this.bodyGeo.dispose();
    this.bodyMat.dispose();
    this.coreGeo.dispose();
    this.coreMat.dispose();
    this.meteors.dispose();
  }

  private emitHealth(): void {
    this.ctx.events.emit('boss:health', { hp: Math.max(0, this.hp), max: this.maxHp });
  }

  private enterPhase(p: number): void {
    this.phase = p;
    this.ctx.events.emit('boss:phase', { phase: p });
    this.ctx.events.emit('fx:flash', { color: '#FF6D00', dur: 0.5 });
    this.ctx.events.emit('audio:sfx', { name: 'boss_horn' });
    if (p === 2 && !this.guardiansDone) {
      this.guardiansDone = true;
      this.spawnGuardians();
    }
  }

  /** 阶段二：2 个精英圆形陨石护卫（x5 血条 + 发光核心） */
  private spawnGuardians(): void {
    for (const sx of [-1, 1]) {
      const pos = new THREE.Vector3(sx * 3.2, 4.5, this.root.position.z + 3);
      createEnemy('rock_round', this.ctx, {
        nodeIndex: 7,
        elite: true,
        pos,
        speedOverride: 0.6,
      });
    }
  }

  private rain(): void {
    const [minC, maxC] = BALANCE.boss.meteorCount[this.phase - 1];
    const n = minC + Math.floor(Math.random() * (maxC - minC + 1));
    const t = 1.2;   // 落点时间（秒），瞄准玩家区域
    const ship = this.ctx.world.ship;
    for (let i = 0; i < n; i++) {
      const x = Math.random() * 8 - 4;
      const z = this.root.position.z + Math.random() * 3 - 1;
      this.tmp.set(x, 6.0, z);
      const tx = ship ? ship.root.position.x + (Math.random() * 2 - 1) : 0;
      this.vel.set(
        (tx - x) / t,
        (0.35 - 6.0) / t + 0.5 * 16 * t,
        (0 - z) / t,
      );
      this.meteors.spawn(this.tmp, this.vel, this.meteorDmg());
    }
  }

  private meteorDmg(): number {
    return Math.max(4, Math.round(ENEMY_DEFS.rock_round.dmg * 0.5));
  }

  private updateCrash(dt: number): void {
    if (this.crashState === 'idle') {
      this.crashTimer -= dt;
      if (this.crashTimer <= 0) {
        this.crashState = 'warn';
        this.crashT = 0.5;
        this.ctx.events.emit('fx:flash', { color: '#FF5252', dur: 0.5 });
        this.ctx.events.emit('audio:sfx', { name: 'warning' });
      }
    } else if (this.crashState === 'warn') {
      this.crashT -= dt;
      if (this.crashT <= 0) this.crashState = 'down';
    } else if (this.crashState === 'down') {
      this.root.position.y -= 9 * dt;
      if (this.root.position.y <= 2) {
        this.root.position.y = 2;
        this.ctx.events.emit('fx:shake', { amp: 0.1, dur: 0.2 });
        this.crashState = 'up';
      }
    } else {
      this.root.position.y += 9 * dt;
      if (this.root.position.y >= 6.5) {
        this.root.position.y = 6.5;
        this.crashState = 'idle';
        this.crashTimer = BALANCE.boss.crashInterval;
      }
    }
  }

  private die(): void {
    this.alive = false;
    const p = this.root.position;
    this.ctx.events.emit('boss:health', { hp: 0, max: this.maxHp });
    this.ctx.events.emit('fx:explosion', { pos: [p.x, p.y, p.z], size: 2, palette: 'rock' });
    this.ctx.events.emit('fx:shake', { amp: 0.3, dur: 0.3 });
    this.ctx.events.emit('audio:sfx', { name: 'explosion_l' });
    this.ctx.world.removeEnemy(this);
    this.dispose();
    this.onDeathCb();
  }
}

export function createBoss(ctx: EnemyCtx, onDeath: () => void): BossRock {
  return new BossRock(ctx, onDeath);
}