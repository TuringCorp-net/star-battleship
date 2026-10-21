// ============================================================
// enemies/behaviors/swarm.ts — 3 种虚空虫群
// 蜂群虫：高速追踪冲撞；甲壳虫：慢速高耐久；吐息虫：中距酸液弹（抛物线）
// ============================================================
import * as THREE from 'three';
import type { EnemyKind } from '../../core/contracts';
import { BaseEnemy } from '../base';
import { ENEMY_DEFS, type EnemyCtx, type EnemyOpts } from '../registry';

export class SwarmEnemy extends BaseEnemy {
  private dir = new THREE.Vector3(0, 0, 1);
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private chargeT = 0;          // 吐息预警充能（1s）
  private charging = false;
  private hoverT = 0;
  private baseY = 0;
  // 以下字段在 buildMesh（super 构造期间）填充。
  // 注意：不能带声明（useDefineForClassFields 会在 super() 后
  // defineProperty 覆盖 buildMesh 的赋值）——用 declare 纯类型声明
  declare private wings: THREE.Mesh[];
  declare private antenna: THREE.Mesh[];
  declare private antennaSigns: number[];
  declare private mouth: THREE.Mesh | null;

  constructor(kind: EnemyKind, ctx: EnemyCtx, opts: EnemyOpts) {
    super(ENEMY_DEFS[kind], ctx, opts);
    this.baseY = this.root.position.y;
  }

  protected buildMesh(): void {
    const def = this.def;
    const proc = this.ctx.proc;
    this.wings = [];
    this.antenna = [];
    this.antennaSigns = [];
    this.mouth = null;

    if (def.kind === 'swarmling') {
      this.addMesh(new THREE.Mesh(proc.lumpySphere(0.4, 10, 8, this.seed, 3.0, 0.1), proc.matBase(def.color, 0.7, 0.2)));
      for (const s of [-1, 1]) {
        const wingMat = proc.matGlass('#CE93D8', 0.35);
        wingMat.side = THREE.DoubleSide;
        const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.28), wingMat);
        wing.position.set(s * 0.32, 0.08, -0.05);
        wing.rotation.z = s * 0.5;
        this.addMesh(wing);
        this.wings.push(wing);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), proc.matGlow(def.glow, 1.8));
        eye.position.set(s * 0.18, 0.1, 0.32);
        this.addMesh(eye);
      }
      const stinger = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.3, 6), proc.matBase(def.dark, 0.7, 0.2));
      stinger.rotation.x = Math.PI / 2;
      stinger.position.set(0, 0, -0.45);
      this.addMesh(stinger);
    } else if (def.kind === 'beetle') {
      // 扁圆甲壳（有机纹理）+ 头部 + 触须 + 腹部绿斑
      const shellMat = proc.matBase(def.color, 0.6, 0.3);
      if (def.textureKind === 'organic') shellMat.map = proc.texture('organic', this.seed, def.palette);
      const shell = new THREE.Mesh(proc.lumpySphere(1.1, 14, 12, this.seed, 2.0, 0.15), shellMat);
      shell.scale.set(1, 0.65, 1);
      this.addMesh(shell);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), proc.matBase('#5E35B1', 0.6, 0.3));
      head.position.set(0, -0.28, 0.85);
      head.scale.set(1, 0.8, 1.2);
      this.addMesh(head);
      for (const s of [-1, 1]) {
        const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6), proc.matBase('#CE93D8', 0.5, 0.2));
        ant.position.set(s * 0.16, 0.05, 1.1);
        ant.rotation.z = s * 0.5;
        this.addMesh(ant);
        this.antenna.push(ant);
        this.antennaSigns.push(s);
        const spot = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), proc.matGlow(def.glow, 1.4));
        spot.position.set(s * 0.5, 0.28, -0.4);
        this.addMesh(spot);
      }
    } else {
      // 吐息虫：竖立变形球 + 口器（发光预警载体）+ 触须 + 发光器官
      const body = new THREE.Mesh(proc.lumpySphere(0.7, 12, 10, this.seed, 2.5, 0.12), proc.matBase(def.color, 0.65, 0.15));
      body.scale.set(1, 1.3, 1);
      this.addMesh(body);
      for (const s of [-1, 1]) {
        const organ = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), proc.matGlow('#69F0AE', 1.5));
        organ.position.set(s * 0.45, 0.35, -0.1);
        this.addMesh(organ);
        const tent = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.9, 5), proc.matBase('#CE93D8', 0.6, 0.2));
        tent.position.set(s * 0.3, -0.55, 0.15);
        tent.rotation.z = s * 0.25;
        this.addMesh(tent);
      }
      const mouth = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 6), proc.matGlow('#00E676', 1.6));
      mouth.rotation.x = Math.PI / 2;   // 尖端朝 +Z（朝玩家）
      mouth.position.set(0, 0.1, 0.8);
      this.addMesh(mouth);
      this.mouth = mouth;
    }
  }

  protected onUpdate(dt: number): void {
    const ship = this.ctx.world.ship;
    if (!ship) return;
    const r = this.root;
    const def = this.def;
    this.tmp.copy(ship.root.position).sub(r.position);
    const dist = this.tmp.length();

    if (def.kind === 'swarmling') {
      // 追踪：速度方向缓慢转向玩家（turnRate）
      this.tmp.normalize();
      const dot = THREE.MathUtils.clamp(this.dir.dot(this.tmp), -1, 1);
      const angle = Math.acos(dot);
      const step = Math.min(angle, def.turnRate * dt);
      if (angle > 1e-4) this.dir.lerp(this.tmp, step / angle).normalize();
      r.position.addScaledVector(this.dir, this.speed * dt);
      // 翅振（20Hz 高频，视觉残影）
      const f = 0.2 + 0.8 * Math.abs(Math.sin(this.time * 20 * Math.PI));
      for (const w of this.wings) w.scale.y = f;
    } else if (def.kind === 'beetle') {
      // 缓慢推进 + 爬行起伏 + 触须摆动
      r.position.z += this.speed * dt;
      r.position.y = this.baseY + Math.sin(this.time * Math.PI * 2 * 0.8) * 0.05;
      const sway = Math.sin(this.time * Math.PI * 2) * 0.14;
      for (let i = 0; i < this.antenna.length; i++) {
        this.antenna[i].rotation.z = sway * this.antennaSigns[i];
      }
    } else {
      // 吐息虫：中距悬停 → 口器膨胀预警 → 酸液弹（抛物线）
      if (r.position.z < -7.2) {
        r.position.z += this.speed * dt;
      } else {
        this.hoverT += dt;
        r.position.x += Math.sin(this.hoverT * 0.4) * 0.3 * dt;
      }
      if (this.charging) {
        this.chargeT -= dt;
        const k = Math.max(0, this.chargeT);
        if (this.mouth) {
          this.mouth.scale.setScalar(1.3 - 0.3 * k);
          (this.mouth.material as THREE.MeshBasicMaterial).color.setHex(k > 0.5 ? 0xff5252 : 0x00e676);
        }
        if (this.chargeT <= 0) {
          this.charging = false;
          this.spit();
        }
      } else if (dist < def.fireRange) {
        this.chargeT = 1.0;
        this.charging = true;
        this.ctx.events.emit('audio:sfx', { name: 'warning' });
      }
    }
  }

  private spit(): void {
    const ship = this.ctx.world.ship;
    if (!ship) return;
    const s = this.root.scale.x;
    this.tmp.set(this.root.position.x, this.root.position.y + 0.3 * s, this.root.position.z + 0.8 * s);
    this.tmp2.copy(ship.root.position).sub(this.tmp).normalize();
    this.ctx.shots.spawn('acid', this.tmp, this.tmp2, 8, this.dmgValue);
    this.ctx.events.emit('audio:sfx', { name: 'missile' });
  }
}

export function makeSwarm(kind: EnemyKind, ctx: EnemyCtx, opts: EnemyOpts): SwarmEnemy {
  return new SwarmEnemy(kind, ctx, opts);
}
