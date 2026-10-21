// ============================================================
// enemies/projectile.ts — 敌方弹道（子弹/追踪导弹/酸液球）+ 对象池
// 实现 contracts.Projectile；经 BattleWorld.addProjectile 进入世界，
// 由 EnemySystem 每帧推进并检测命中玩家战舰。
// ============================================================
import * as THREE from 'three';
import type { BattleWorld, EventBus, ProcGen, Projectile } from '../core/contracts';

export type EnemyShotKind = 'bullet' | 'missile' | 'acid';

export class EnemyShot implements Projectile {
  readonly from = 'enemy' as const;
  damage = 0;
  pierce = 0;
  aoeRadius = 0;
  alive = false;
  readonly root = new THREE.Group();
  kind: EnemyShotKind = 'bullet';

  private vel = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private t = 0;
  private gravity = 0;
  private world: BattleWorld | null = null;
  private events: EventBus | null = null;

  private bullet: THREE.Mesh;
  private missile: THREE.Mesh;
  private acid: THREE.Mesh;

  constructor(proc: ProcGen) {
    this.bullet = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 5), proc.matGlow('#FF5252', 1.3));
    this.missile = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.3, 4, 6), proc.matGlow('#FF7043', 1.5));
    this.missile.rotation.x = Math.PI / 2;
    this.acid = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), proc.matGlow('#00E676', 1.5));
    for (const m of [this.bullet, this.missile, this.acid]) {
      m.visible = false;
      this.root.add(m);
    }
    this.root.visible = false;
  }

  init(kind: EnemyShotKind, pos: THREE.Vector3, dir: THREE.Vector3, speed: number, damage: number, world: BattleWorld, events: EventBus): void {
    this.kind = kind;
    this.damage = damage;
    this.alive = true;
    this.t = 0;
    this.world = world;
    this.events = events;
    this.root.position.copy(pos);
    this.vel.copy(dir).normalize().multiplyScalar(speed);
    this.gravity = kind === 'acid' ? 14 : 0;
    if (kind === 'acid') this.vel.y += speed * 0.55;
    this.bullet.visible = kind === 'bullet';
    this.missile.visible = kind === 'missile';
    this.acid.visible = kind === 'acid';
    this.root.visible = true;
  }

  update(dt: number): void {
    if (!this.alive) return;
    this.t += dt;
    const w = this.world;
    if (!w) { this.alive = false; return; }
    if (this.kind === 'missile' && w.ship) {
      // 简单追踪：速度方向朝玩家旋转（转向速率 4 rad/s）
      const spd = this.vel.length();
      this.tmp.copy(w.ship.root.position).sub(this.root.position).normalize().multiplyScalar(spd);
      this.vel.lerp(this.tmp, Math.min(1, 4 * dt)).normalize().multiplyScalar(spd);
    }
    if (this.gravity !== 0) this.vel.y -= this.gravity * dt;
    this.root.position.addScaledVector(this.vel, dt);
    if (this.kind === 'acid' && this.root.position.y <= 0.3) { this.explode(); return; }
    if (this.t > 9 || this.root.position.z > 10 || this.root.position.z < -30 || this.root.position.y < -3) {
      this.alive = false;
    }
  }

  /** 酸液落地爆炸：近处波及战舰 */
  private explode(): void {
    this.alive = false;
    const w = this.world;
    const ev = this.events;
    if (w && w.ship && ev) {
      const dx = this.root.position.x - w.ship.root.position.x;
      const dz = this.root.position.z - w.ship.root.position.z;
      if (dx * dx + dz * dz < 2.2 * 2.2) {
        w.ship.takeDamage(this.damage, this.root.position);
        ev.emit('audio:sfx', { name: 'shield_hit' });
      }
      ev.emit('fx:explosion', { pos: [this.root.position.x, 0.3, this.root.position.z], size: 0, palette: 'acid' });
    }
  }

  isVisible(): boolean { return this.root.visible && this.alive; }

  dispose(): void {
    this.root.removeFromParent();
    this.bullet.geometry.dispose();
    this.missile.geometry.dispose();
    this.acid.geometry.dispose();
    (this.bullet.material as THREE.Material).dispose();
    (this.missile.material as THREE.Material).dispose();
    (this.acid.material as THREE.Material).dispose();
  }
}

/** 敌方弹道池：预分配，update() 内零 new */
export class EnemyShotPool {
  private free: EnemyShot[] = [];
  private active: EnemyShot[] = [];

  constructor(private world: BattleWorld, private proc: ProcGen, private events: EventBus) {
    for (let i = 0; i < 24; i++) this.free.push(new EnemyShot(proc));
  }

  spawn(kind: EnemyShotKind, pos: THREE.Vector3, dir: THREE.Vector3, speed: number, damage: number): void {
    const s = this.free.pop() ?? new EnemyShot(this.proc);
    s.init(kind, pos, dir, speed, damage, this.world, this.events);
    this.world.addProjectile(s);
    this.active.push(s);
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const s = this.active[i];
      if (!s.alive) { this.release(s); continue; }
      s.update(dt);
      if (!s.alive) continue;
      const ship = this.world.ship;
      if (!ship) continue;
      const dx = s.root.position.x - ship.root.position.x;
      const dy = s.root.position.y - ship.root.position.y;
      const dz = s.root.position.z - ship.root.position.z;
      if (dx * dx + dy * dy + dz * dz < 1.9 * 1.9) {
        s.alive = false;
        ship.takeDamage(s.damage, s.root.position);
        this.events.emit('audio:sfx', { name: 'shield_hit' });
        this.events.emit('fx:shake', { amp: 0.04, dur: 0.1 });
      }
    }
  }

  private release(s: EnemyShot): void {
    const i = this.active.indexOf(s);
    if (i >= 0) this.active.splice(i, 1);
    this.world.removeProjectile(s);
    s.root.visible = false;
    s.root.removeFromParent();
    this.free.push(s);
  }

  clear(): void {
    for (const s of this.active) {
      s.alive = false;
      this.world.removeProjectile(s);
      s.root.visible = false;
      s.root.removeFromParent();
      this.free.push(s);
    }
    this.active.length = 0;
  }

  dispose(): void {
    this.clear();
    for (const s of this.free) s.dispose();
    this.free.length = 0;
  }
}
