// ============================================================
// turrets/projectiles.ts — 我方弹道对象池 + 碰撞 + 简易爆炸视觉
// 视觉：视觉文档第 3 章（机枪弹 3.1 / 导弹 3.2 / 防空炮弹 3.4 / 无人机光点 3.1 变体）。
// 碰撞：与 world.enemies 球体碰撞；命中 takeDamage + 事件（fx:explosion /
//       fx:shake / audio:sfx）。fx 模块未完成前，爆炸视觉 = 自管理 ImpactFlash
//       （扩张光环 + 内芯，淡出后回收），不依赖外部粒子。
// 纪律：所有几何/材质在池构造时创建一次；update 每帧零 new；
//       弹道经 world.addProjectile 注册（world.update 负责清理尸体）。
// ============================================================
import * as THREE from 'three';
import type { BattleWorld, EnemyEntity, EventBus, ProcGen, Projectile } from '../core/contracts';
import { ObjectPool } from '../core/contracts';

export type ProjectileKind = 'bullet' | 'missile' | 'shell' | 'droneShot';

export interface SpawnOpts {
  damage: number;
  speed: number;
  range: number;
  pierce?: number;
  aoeRadius?: number;
  hitKind?: 'normal' | 'pierce';
  /** 爆炸视觉尺度（0 小 / 1 中） */
  blastSize?: 0 | 1;
  /** 范围命中时的减速回调（防空减速技能用；null = 无） */
  onAoEHit?: (e: EnemyEntity) => void;
}

// ---- 局部旋钮（视觉文档第 3 章；balance.ts 未提供的弹道视觉常量） ----
const MISSILE_TURN_RATE = 2.5;    // 导弹转向角速度 rad/s
const MISSILE_WOBBLE_FREQ = 6;    // 导弹绕轴摆动频率 Hz
const MISSILE_WOBBLE_AMP = 0.07;  // ±4°（0.07 rad）
const SHELL_WOBBLE_AMP = 0.02;    // 防空炮弹正弦偏摆幅度
const SHELL_WOBBLE_FREQ = 2;      // 偏摆频率 Hz
const IMPACT_LIFE = 0.22;         // 爆炸光环存续

const _zero = new THREE.Vector3();

/** 单个弹道实体（池化；init 负责每次出池重置） */
class ProjectileImpl implements Projectile {
  readonly root: THREE.Group;
  readonly from: 'player' = 'player';
  damage = 0;
  pierce = 0;
  aoeRadius = 0;
  alive = false;

  kind: ProjectileKind = 'bullet';
  private pos = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private speed = 0;
  private maxDist = 0;
  private traveled = 0;
  private age = 0;
  private life = 0;
  private hitKind: 'normal' | 'pierce' = 'normal';
  private hitRadius = 0.1;
  private blastSize: 0 | 1 = 0;
  private onAoEHit: ((e: EnemyEntity) => void) | null = null;
  private target: EnemyEntity | null = null;   // 追踪目标（导弹）
  private targetPoint: THREE.Vector3 | null = null; // 落点（防空炮弹）
  private lastHit: EnemyEntity | null = null;
  private wobble = 0;
  private wobbleAxis = new THREE.Vector3();
  private wobbleAmp = 0;
  private wobbleFreq = 0;
  private body: THREE.Mesh | null = null;      // 需拉伸的 mesh（机枪弹）
  private owner: ProjectileSystem;

  // 预分配临时量
  private _t = new THREE.Vector3();
  private _d = new THREE.Vector3();
  private _ax = new THREE.Vector3();
  private _look = new THREE.Vector3();
  private _hitPos = new THREE.Vector3();

  constructor(owner: ProjectileSystem, kind: ProjectileKind, proc: ProcGen) {
    this.owner = owner;
    this.kind = kind;
    this.root = new THREE.Group();
    this.root.visible = false;
    switch (kind) {
      case 'bullet': {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), proc.matGlow('#4FC3F7'));
        m.scale.set(1, 1, 2.2); // 沿飞行方向拉伸（3.1）
        this.root.add(m);
        this.body = m;
        this.hitRadius = 0.08;
        break;
      }
      case 'droneShot': {
        this.root.add(new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), proc.matGlow('#00E5FF')));
        this.hitRadius = 0.06;
        break;
      }
      case 'missile': {
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.45, 8), proc.matBase('#ECEFF1'));
        body.geometry.rotateX(Math.PI / 2); // 轴向 +Z（鼻锥端）
        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.1, 6), proc.matBase('#2979FF'));
        nose.geometry.rotateX(Math.PI / 2);
        nose.position.z = 0.27;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 6, 12), proc.matGlow('#00E5FF'));
        const glow = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), proc.matGlow('#00E5FF'));
        glow.position.z = -0.24;
        this.root.add(body, nose, ring, glow);
        this.hitRadius = 0.1;
        break;
      }
      case 'shell': {
        this.root.add(new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), proc.matGlow('#FFD54F', 1.1)));
        this.hitRadius = 0.12;
        break;
      }
    }
  }

  /** 回池重置（ObjectPool.reset 调用；字段由 init 覆盖） */
  reset(): void {
    this.alive = false;
    this.root.visible = false;
    this.lastHit = null;
  }

  /** 出池初始化（每帧零 new；所有字段原地重置） */
  init(from: THREE.Vector3, dir: THREE.Vector3, opts: SpawnOpts,
       target: EnemyEntity | null, targetPoint: THREE.Vector3 | null): void {
    this.alive = true;
    this.pos.copy(from);
    this.dir.copy(dir);
    if (this.dir.lengthSq() < 1e-6) this.dir.set(0, 0, -1);
    this.dir.normalize();
    this.damage = opts.damage;
    this.pierce = opts.pierce ?? 0;
    this.aoeRadius = opts.aoeRadius ?? 0;
    this.speed = opts.speed;
    this.maxDist = opts.range;
    this.traveled = 0;
    this.age = 0;
    this.life = Math.max(0.05, opts.range / opts.speed) + 0.25;
    this.hitKind = opts.hitKind ?? 'normal';
    this.blastSize = opts.blastSize ?? 0;
    this.onAoEHit = opts.onAoEHit ?? null;
    this.target = target;
    this.targetPoint = targetPoint;
    this.lastHit = null;
    this.wobble = 0;
    // 摆轴（垂直于飞行方向，防空炮弹偏摆 + 导弹不用位置摆动）
    this.wobbleAmp = this.kind === 'shell' ? SHELL_WOBBLE_AMP : 0;
    this.wobbleFreq = SHELL_WOBBLE_FREQ;
    this._ax.crossVectors(this.dir, _zero.set(0, 1, 0));
    if (this._ax.lengthSq() < 1e-6) this._ax.set(1, 0, 0);
    this._ax.normalize();
    this.root.visible = true;
    this.root.position.copy(this.pos);
  }

  update(dt: number): void {
    if (!this.alive) return;
    this.age += dt;
    this.traveled += this.speed * dt;

    // ---- 追踪转向（导弹 3.2：角速度 MISSILE_TURN_RATE 指向目标） ----
    if (this.kind === 'missile' && this.target && this.target.alive) {
      this._t.copy(this.target.root.position).sub(this.pos);
      const dist = this._t.length();
      if (dist > 0.01) {
        this._d.copy(this._t).multiplyScalar(1 / dist);
        const ang = Math.acos(Math.max(-1, Math.min(1, this.dir.dot(this._d))));
        if (ang > 0.0005) {
          const maxTurn = MISSILE_TURN_RATE * dt;
          if (ang <= maxTurn) this.dir.copy(this._d);
          else {
            this._ax.crossVectors(this.dir, this._d);
            if (this._ax.lengthSq() < 1e-8) this._ax.set(0, 1, 0);
            this._ax.normalize();
            this.dir.applyAxisAngle(this._ax, maxTurn).normalize();
          }
        }
      }
    }

    // ---- 移动 ----
    this.pos.addScaledVector(this.dir, this.speed * dt);
    if (this.wobbleAmp > 0) {
      this.wobble += dt * Math.PI * 2 * this.wobbleFreq;
      this.pos.addScaledVector(this.wobbleAxis, Math.sin(this.wobble) * this.wobbleAmp);
    }
    this.root.position.copy(this.pos);

    // ---- 朝向（+Z 沿飞行方向；导弹附加绕轴摆动） ----
    this._look.copy(this.pos).sub(this.dir);
    this.root.lookAt(this._look);
    if (this.kind === 'missile') {
      this.wobble += dt * Math.PI * 2 * MISSILE_WOBBLE_FREQ;
      const decay = Math.max(0, 1 - this.age / this.life);
      this.root.rotateZ(Math.sin(this.wobble) * MISSILE_WOBBLE_AMP * decay);
    }
    if (this.body && this.kind === 'bullet') this.body.scale.set(1, 1, 2.2);

    // ---- 到达判定 ----
    if (this.kind === 'shell' && this.targetPoint) {
      if (this.pos.distanceToSquared(this.targetPoint) <= 0.16) { this.explode(); return; }
    }
    if (this.age >= this.life || this.traveled >= this.maxDist) {
      if (this.aoeRadius > 0) this.explode();
      else this.die(false);
      return;
    }
    // ---- 碰撞（非炮弹：炮弹只在落点爆炸） ----
    if (this.kind !== 'shell' && this.collide()) return;
    if (this.kind === 'shell' && this.aoeRadius <= 0 && this.collide()) return; // 保险：无范围弹仍可直击
  }

  /** 球体碰撞：命中 takeDamage；pierce 穿透计数；aoe 范围伤害。返回是否死亡 */
  private collide(): boolean {
    const enemies = this.owner.world.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive || e === this.lastHit) continue;
      this._t.copy(e.root.position).sub(this.pos);
      const r = e.radius + this.hitRadius;
      if (this._t.lengthSq() > r * r) continue;
      if (this.pierce > 0) {
        // 穿透：继续飞行，跳过该敌人
        this.pierce--;
        this.lastHit = e;
        this._hitPos.copy(this.pos);
        e.takeDamage(this.damage, { from: this._hitPos, kind: this.hitKind });
        this.owner.impact(this.pos, 0);
        return false;
      }
      this._hitPos.copy(this.pos);
      e.takeDamage(this.damage, { from: this._hitPos, kind: this.hitKind });
      if (this.aoeRadius > 0) this.explode();
      else {
        this.owner.impact(this.pos, this.blastSize);
        this.owner.events.emit('fx:explosion', { pos: [this.pos.x, this.pos.y, this.pos.z], size: this.blastSize, palette: 'cyan' });
        this.owner.events.emit('audio:sfx', { name: this.kind === 'droneShot' ? 'explosion_s' : 'explosion_s' });
      }
      this.alive = false;
      return true;
    }
    return false;
  }

  /** 范围爆炸：queryArea 全伤 + 减速回调 + 视觉/事件 */
  private explode(): void {
    const hits = this.owner.world.queryArea(this.pos, this.aoeRadius);
    this._hitPos.copy(this.pos);
    for (const e of hits) {
      e.takeDamage(this.damage, { from: this._hitPos, kind: this.hitKind });
      if (this.onAoEHit) this.onAoEHit(e);
    }
    const size: 0 | 1 | 2 = this.blastSize >= 1 ? 1 : 0;
    this.owner.impact(this.pos, size);
    this.owner.events.emit('fx:explosion', { pos: [this.pos.x, this.pos.y, this.pos.z], size, palette: 'cyan' });
    this.owner.events.emit('fx:shake', { amp: size >= 1 ? 0.12 : 0.05, dur: size >= 1 ? 0.18 : 0.1 });
    this.owner.events.emit('audio:sfx', { name: size >= 1 ? 'explosion_m' : 'explosion_s' });
    this.alive = false;
  }

  /** 无爆炸死亡（超程/超时） */
  private die(withFlash: boolean): void {
    if (withFlash) this.owner.impact(this.pos, this.blastSize);
    this.alive = false;
  }

  dispose(): void {
    this.root.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    this.root.removeFromParent();
  }
}

/** 简易爆炸视觉（扩张光环 + 白色内芯；fx 模块未完成前的自管理粒子替代） */
class ImpactFlash {
  readonly root: THREE.Group;
  private ring: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;
  private core: THREE.Mesh;
  private coreMat: THREE.MeshBasicMaterial;
  private age = 0;
  private maxScale = 1;

  constructor(proc: ProcGen) {
    this.root = new THREE.Group();
    this.ringMat = proc.matGlow('#E0F7FF');
    this.ringMat.transparent = true;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.42, 20), this.ringMat);
    this.coreMat = proc.matGlow('#FFFFFF');
    this.coreMat.transparent = true;
    this.core = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), this.coreMat);
    this.root.add(this.ring, this.core);
    this.root.visible = false;
  }

  start(pos: THREE.Vector3, size: 0 | 1 | 2): void {
    this.root.position.copy(pos);
    this.root.visible = true;
    this.root.scale.setScalar(0.25);
    this.maxScale = size === 0 ? 1.0 : size === 1 ? 2.2 : 3.4;
    this.age = 0;
    this.ringMat.opacity = 0.9;
    this.coreMat.opacity = 0.9;
  }

  update(dt: number): void {
    if (!this.root.visible) return;
    this.age += dt;
    const p = Math.min(1, this.age / IMPACT_LIFE);
    if (p >= 1) { this.root.visible = false; return; }
    this.root.scale.setScalar((0.25 + 0.75 * p) * this.maxScale);
    this.ringMat.opacity = 0.9 * (1 - p);
    this.coreMat.opacity = 0.9 * (1 - p);
    this.core.scale.setScalar(1 + p * 0.8);
  }

  dispose(): void {
    this.root.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    this.root.removeFromParent();
  }
}

/**
 * 弹道系统：4 类弹道对象池 + 爆炸视觉池。
 * TurretSystem 每帧调用 update(dt)；弹道经 world.addProjectile 注册。
 */
export class ProjectileSystem {
  readonly world: BattleWorld;
  readonly events: EventBus;

  private scene: THREE.Scene;
  private proc: ProcGen;
  private pools: Record<ProjectileKind, ObjectPool<ProjectileImpl>>;
  private active: ProjectileImpl[] = [];
  private all: ProjectileImpl[] = [];       // 追踪全部池实例（dispose 用）
  private flashPool: ObjectPool<ImpactFlash>;
  private flashes: ImpactFlash[] = [];
  private allFlashes: ImpactFlash[] = [];

  constructor(world: BattleWorld, events: EventBus, proc: ProcGen) {
    this.world = world;
    this.events = events;
    this.scene = world.scene;
    this.proc = proc;
    const resetP = (p: ProjectileImpl) => p.reset();
    const resetF = (f: ImpactFlash) => { f.root.visible = false; };
    this.pools = {
      bullet: new ObjectPool(() => { const p = new ProjectileImpl(this, 'bullet', this.proc); this.all.push(p); return p; }, resetP),
      missile: new ObjectPool(() => { const p = new ProjectileImpl(this, 'missile', this.proc); this.all.push(p); return p; }, resetP),
      shell: new ObjectPool(() => { const p = new ProjectileImpl(this, 'shell', this.proc); this.all.push(p); return p; }, resetP),
      droneShot: new ObjectPool(() => { const p = new ProjectileImpl(this, 'droneShot', this.proc); this.all.push(p); return p; }, resetP),
    };
    this.flashPool = new ObjectPool(() => { const f = new ImpactFlash(this.proc); this.allFlashes.push(f); return f; }, resetF);
  }

  /** 机枪弹 / 无人机光点：直线高速 */
  spawnBullet(from: THREE.Vector3, dir: THREE.Vector3, opts: SpawnOpts): void {
    this.spawn('bullet', from, dir, opts, null, null);
  }

  spawnDroneShot(from: THREE.Vector3, dir: THREE.Vector3, opts: SpawnOpts): void {
    this.spawn('droneShot', from, dir, opts, null, null);
  }

  /** 追踪导弹：锁定目标，命中/到达后范围爆炸 */
  spawnMissile(from: THREE.Vector3, target: EnemyEntity, opts: SpawnOpts): void {
    this._spawnDir.copy(target.root.position).sub(from);
    if (this._spawnDir.lengthSq() < 1e-6) this._spawnDir.set(0, 0, -1);
    this._spawnDir.normalize();
    this.spawn('missile', from, this._spawnDir, opts, target, null);
  }

  /** 防空炮弹：直线飞向目标点，到达后爆炸（不追踪） */
  spawnShell(from: THREE.Vector3, targetPoint: THREE.Vector3, opts: SpawnOpts): void {
    this._spawnDir.copy(targetPoint).sub(from);
    if (this._spawnDir.lengthSq() < 1e-6) this._spawnDir.set(0, 0, -1);
    this._spawnDir.normalize();
    this.spawn('shell', from, this._spawnDir, opts, null, targetPoint);
  }

  /** 爆炸视觉（命中点光环，自管理） */
  impact(pos: THREE.Vector3, size: 0 | 1 | 2): void {
    const f = this.flashPool.get();
    this.scene.add(f.root);
    f.start(pos, size);
    this.flashes.push(f);
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      if (!p.alive) {
        this.active.splice(i, 1);
        this.pools[p.kind].release(p);
        continue;
      }
      p.update(dt);
      if (!p.alive) {
        this.active.splice(i, 1);
        this.pools[p.kind].release(p);
      }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.update(dt);
      if (!f.root.visible) {
        this.scene.remove(f.root);
        this.flashes.splice(i, 1);
        this.flashPool.release(f);
      }
    }
  }

  dispose(): void {
    for (const p of this.active) { this.scene.remove(p.root); p.dispose(); }
    this.active.length = 0;
    for (const p of this.all) p.dispose();
    this.all.length = 0;
    for (const f of this.flashes) this.scene.remove(f.root);
    for (const f of this.allFlashes) f.dispose();
    this.flashes.length = 0;
    this.allFlashes.length = 0;
  }

  private _spawnDir = new THREE.Vector3();

  private spawn(kind: ProjectileKind, from: THREE.Vector3, dir: THREE.Vector3, opts: SpawnOpts,
               target: EnemyEntity | null, targetPoint: THREE.Vector3 | null): void {
    const p = this.pools[kind].get();
    p.init(from, dir, opts, target, targetPoint);
    this.scene.add(p.root);
    this.world.addProjectile(p);
    this.active.push(p);
  }
}