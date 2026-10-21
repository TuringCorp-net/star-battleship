// ============================================================
// enemies/behaviors/pirates.ts — 3 种星际海盗
// 突击艇：冲撞 + 近距开火；战机：中距持续射击；炮舰：远程预警齐射追踪弹
// ============================================================
import * as THREE from 'three';
import type { EnemyKind } from '../../core/contracts';
import { BaseEnemy } from '../base';
import { ENEMY_DEFS, type EnemyCtx, type EnemyOpts } from '../registry';

export class PirateEnemy extends BaseEnemy {
  private fireTimer = 0;
  private turretTimer = 1;
  private chargeT = 0;          // 炮舰预警充能（1s）
  private charging = false;
  private hoverT = 0;
  private muzzleT = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private baseY = 0;
  // 以下字段在 buildMesh（super 构造期间）填充。
  // 注意：不能带声明（useDefineForClassFields 会在 super() 后覆盖）——用 declare
  declare private muzzle: THREE.Mesh | null;
  declare private tubes: THREE.Mesh[];

  constructor(kind: EnemyKind, ctx: EnemyCtx, opts: EnemyOpts) {
    super(ENEMY_DEFS[kind], ctx, opts);
    this.baseY = this.root.position.y;
  }

  protected buildMesh(): void {
    const def = this.def;
    const proc = this.ctx.proc;
    this.tubes = [];
    this.muzzle = null;

    if (def.kind === 'raider') {
      // 楔形艇身（前细后宽，尖端朝 -Z）+ 双翼 + 撞角 + 尾焰
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.7, 1.5, 6), proc.matBase(def.color, 0.6, 0.4));
      hull.rotation.x = -Math.PI / 2;
      hull.position.z = 0.2;
      this.addMesh(hull);
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.9), proc.matBase(def.dark, 0.6, 0.4));
        wing.position.set(s * 0.75, 0.05, 0.2);
        wing.rotation.y = s * 0.35;
        this.addMesh(wing);
        const light = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), proc.matGlow('#FF5252', 1.5));
        light.position.set(s * 0.65, 0.12, 0.1);
        this.addMesh(light);
      }
      const ram = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.5, 6), proc.matBase(def.dark, 0.7, 0.5));
      ram.rotation.x = -Math.PI / 2;
      ram.position.z = -1.0;
      this.addMesh(ram);
      const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.2, 8), proc.matGlow('#FF7043', 1.6));
      engine.rotation.x = Math.PI / 2;
      engine.position.z = 1.05;
      this.addMesh(engine);
      const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), proc.matGlass('#CFD8DC', 0.5));
      cockpit.position.set(0, 0.28, -0.2);
      this.addMesh(cockpit);
    } else if (def.kind === 'fighter') {
      // 扁平机身 + 后掠翼 + 尾翼 + 下方炮管
      this.addMesh(new THREE.Mesh(proc.roundedBox(0.5, 0.16, 1.2), proc.matBase(def.color, 0.6, 0.35)));
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.8), proc.matBase(def.dark, 0.6, 0.35));
        wing.position.set(s * 0.45, -0.02, -0.1);
        wing.rotation.y = s * 0.52;
        this.addMesh(wing);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.7), proc.matGlow(def.glow, 1.4));
        strip.position.set(s * 0.5, 0, -0.1);
        strip.rotation.y = s * 0.52;
        this.addMesh(strip);
      }
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.06), proc.matBase(def.color, 0.6, 0.35));
      tail.position.set(0, 0.12, 0.55);
      this.addMesh(tail);
      const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.35, 6), proc.matDark('#424242'));
      cannon.rotation.x = Math.PI / 2;
      cannon.position.set(0, -0.12, -0.5);
      this.addMesh(cannon);
    } else {
      // 炮舰：宽胖舰体 + 4 管倾斜发射管 + 下部炮台 + 警示条
      this.addMesh(new THREE.Mesh(proc.roundedBox(1.2, 0.7, 1.8), proc.matBase(def.color, 0.7, 0.4)));
      for (const s of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 1.6), proc.matGlow(def.glow, 1.2));
        strip.position.set(s * 0.62, 0, 0);
        this.addMesh(strip);
        const armor = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 1.2), proc.matDark('#424242'));
        armor.position.set(s * 0.55, -0.15, 0.1);
        this.addMesh(armor);
      }
      for (let i = 0; i < 4; i++) {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.7, 8), proc.matBase('#424242', 0.7, 0.5));
        tube.rotation.x = Math.PI / 2 - 0.44;   // 俯仰 25°
        tube.position.set(-0.45 + i * 0.3, 0.45, -0.6);
        this.addMesh(tube);
        this.tubes.push(tube);
        const nose = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), proc.matGlow('#FF7043', 1.3));
        nose.position.set(-0.45 + i * 0.3, 0.45, -1.0);
        this.addMesh(nose);
      }
      const turret = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), proc.matBase(def.color, 0.7, 0.4));
      turret.scale.y = 0.6;
      turret.position.set(0, -0.35, -0.2);
      this.addMesh(turret);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.4, 6), proc.matDark('#424242'));
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, -0.35, -0.55);
      this.addMesh(barrel);
      const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), proc.matGlow('#FF5252', 2.0));
      muzzle.position.set(0, -0.35, -0.8);
      muzzle.visible = false;
      this.addMesh(muzzle);
      this.muzzle = muzzle;
    }
  }

  protected onUpdate(dt: number): void {
    const ship = this.ctx.world.ship;
    if (!ship) return;
    const r = this.root;
    const def = this.def;

    if (this.muzzle) {
      this.muzzleT -= dt;
      if (this.muzzleT <= 0) this.muzzle.visible = false;
    }

    this.tmp.copy(ship.root.position);
    const dx = this.tmp.x - r.position.x;
    const dz = this.tmp.z - r.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);

    if (def.kind === 'raider') {
      // 持续逼近 + 机头对玩家（x 快速修正），近身开火
      const step = this.speed * 1.4 * dt;
      r.position.x += THREE.MathUtils.clamp(dx, -step, step);
      r.position.z += this.speed * dt;
      if (dist < def.fireRange) this.tryFire(dt);
    } else if (def.kind === 'fighter') {
      // 缓慢逼近 + 悬停摆动，进入射程后持续射击
      r.position.z += this.speed * dt;
      r.position.y = this.baseY + Math.sin(this.time * 1.2 * Math.PI * 2) * 0.1;
      if (dist < def.fireRange) this.tryFire(dt);
    } else {
      // 炮舰：推进到射程内悬停 → 预警齐射追踪弹 + 炮台补射
      if (r.position.z < -8.2) {
        r.position.z += this.speed * dt;
      } else {
        this.hoverT += dt;
        r.position.x += Math.sin(this.hoverT * 0.5) * 0.3 * dt;
      }
      if (this.charging) {
        this.chargeT -= dt;
        const k = Math.max(0, this.chargeT);
        for (const t of this.tubes) {
          (t.material as THREE.MeshStandardMaterial).emissive.setRGB((1 - k) * 0.9, 0.15 * (1 - k), 0.1 * (1 - k));
        }
        if (this.chargeT <= 0) {
          this.charging = false;
          for (const t of this.tubes) (t.material as THREE.MeshStandardMaterial).emissive.setRGB(0, 0, 0);
          this.salvo();
        }
      } else if (dist < def.fireRange) {
        this.chargeT = 1.0;
        this.charging = true;
        this.ctx.events.emit('audio:sfx', { name: 'warning' });
      }
      this.turretTimer -= dt;
      if (this.turretTimer <= 0 && dist < def.fireRange + 2) {
        this.turretTimer = 1.0;
        this.fireAtShip('bullet', 12, this.dmgValue * 0.8, 0, -0.35, -0.6);
      }
    }
  }

  /** 近距/中距直射（突击艇/战机） */
  private tryFire(dt: number): void {
    this.fireTimer -= dt;
    if (this.fireTimer <= 0) {
      this.fireTimer = this.def.fireCooldown;
      this.fireAtShip('bullet', 13, this.dmgValue, 0, 0, -0.9);
      this.flashMuzzle();
    }
  }

  private fireAtShip(kind: 'bullet' | 'missile', speed: number, dmg: number, ox: number, oy: number, oz: number): void {
    const ship = this.ctx.world.ship;
    if (!ship) return;
    const s = this.root.scale.x;
    this.tmp.set(this.root.position.x + ox * s, this.root.position.y + oy * s, this.root.position.z + oz * s);
    this.tmp2.copy(ship.root.position).sub(this.tmp).normalize();
    this.ctx.shots.spawn(kind, this.tmp, this.tmp2, speed, dmg);
  }

  /** 炮舰齐射 2 枚追踪导弹 */
  private salvo(): void {
    for (const ox of [-0.3, 0.3]) this.fireAtShip('missile', 9, this.dmgValue, ox, 0.45, -0.9);
    this.ctx.events.emit('audio:sfx', { name: 'missile' });
  }

  private flashMuzzle(): void {
    if (!this.muzzle) return;
    this.muzzle.visible = true;
    this.muzzleT = 0.06;
  }
}

export function makePirate(kind: EnemyKind, ctx: EnemyCtx, opts: EnemyOpts): PirateEnemy {
  return new PirateEnemy(kind, ctx, opts);
}
