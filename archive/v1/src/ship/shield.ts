// ============================================================
// 护盾（视觉文档 1.7；GDD 4.3 护盾即生命）
// 半透明球包围战舰；受击闪白 0.2s 指数回落 + 涟漪 RingGeometry（对象池 3）；
// 低血量 <30%：opacity 呼吸 + 掺警示红 + 心跳音；脱离受击延迟后自动回复；
// 归零：run:end(victory:false) + 红闪 + 慢动作 + 破碎音。
// 事件：shield:change / audio:sfx / fx:shake / fx:flash / fx:slowmo / run:end
// 每帧零 new（预分配向量 + 涟漪池）。
// ============================================================
import * as THREE from 'three';
import type { EventBus, ProcGen } from '../core/contracts';
import { BALANCE } from '../../data/balance';

/** 护盾球参数（视觉文档 1.7，包围舰体最大半径约 2.1） */
const SHIELD_RADIUS = 2.3;
const SHIELD_CENTER = new THREE.Vector3(0, 0.3, -0.1);
const LOW_RATIO = 0.3;          // 低血量阈值
const RIPPLE_COUNT = 3;         // 同屏涟漪上限
const RIPPLE_DUR = 0.35;        // 涟漪存续秒
const FLASH_DUR = 0.2;          // 受击闪白秒
const EMIT_THROTTLE = 0.12;     // HUD 事件节流（回复中）

interface Ripple {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;                 // >0 = 激活，单位秒
  point: THREE.Vector3;         // 受击点（世界）
  normal: THREE.Vector3;        // 受击法线（世界）
}

export class Shield {
  readonly mesh: THREE.Mesh;
  readonly max: number;
  hp: number;

  private mat: THREE.MeshPhongMaterial;
  private events: EventBus;
  private root: THREE.Object3D;

  private time = 0;
  private lastHitTime = -1e9;
  private flashTimer = 0;
  private dead = false;
  private lastEmit = -1e9;
  private wasRegening = false;
  private heartbeat = 0.8;      // 心跳音计时（先延迟一拍）
  private ripples: Ripple[] = [];

  // 预分配临时量（每帧零 new）
  private _center = new THREE.Vector3();
  private _dir = new THREE.Vector3();
  private _hit = new THREE.Vector3();
  private _look = new THREE.Vector3();
  private _cyan = new THREE.Color('#00E5FF');
  private _warn = new THREE.Color('#FF5252');

  constructor(root: THREE.Object3D, proc: ProcGen, events: EventBus) {
    this.root = root;
    this.events = events;
    this.max = BALANCE.ship.maxShield;
    this.hp = this.max;

    this.mat = proc.matGlass('#4FC3F7', 0.16, '#00E5FF');
    this.mat.side = THREE.DoubleSide;
    this.mat.depthWrite = false;
    this.mat.emissiveIntensity = 0.12;
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(SHIELD_RADIUS, 24, 16), this.mat);
    this.mesh.position.copy(SHIELD_CENTER);
    this.mesh.renderOrder = 10; // 半透明后绘制
    root.add(this.mesh);

    // 涟漪对象池（同屏 ≤3）
    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x80d8ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.14, 24), mat);
      mesh.visible = false;
      mesh.renderOrder = 11;
      root.add(mesh);
      this.ripples.push({ mesh, mat, life: 0, point: new THREE.Vector3(), normal: new THREE.Vector3() });
    }
  }

  get alive(): boolean { return !this.dead; }

  /** 受击（from = 攻击来源世界坐标，用于计算涟漪朝向） */
  takeDamage(dmg: number, from: THREE.Vector3): void {
    if (this.dead || dmg <= 0) return;
    this.hp = Math.max(0, this.hp - dmg);
    this.lastHitTime = this.time;
    this.flashTimer = FLASH_DUR;

    // 受击点 = 球心沿来源方向的球面点（世界坐标）
    this._center.set(this.root.position.x + SHIELD_CENTER.x, SHIELD_CENTER.y, SHIELD_CENTER.z);
    this._dir.copy(from).sub(this._center);
    if (this._dir.lengthSq() < 1e-6) this._dir.set(0, 1, 0);
    this._dir.normalize();
    this._hit.copy(this._center).addScaledVector(this._dir, SHIELD_RADIUS);
    this.spawnRipple();

    this.emitShieldChange(true);
    this.events.emit('audio:sfx', { name: 'shield_hit' });
    this.events.emit('fx:shake', { amp: 0.08, dur: 0.15 });

    if (this.hp <= 0) this.onZero();
  }

  update(dt: number, time: number): void {
    if (this.dead) return;
    this.time = time;

    // 受击闪白：emissive 0.12 -> 0.5 瞬跳，0.2s 指数回落
    if (this.flashTimer > 0) this.flashTimer = Math.max(0, this.flashTimer - dt);

    // 脱离受击 shieldRegenDelay 秒后自动回复
    const regening = this.hp < this.max && time - this.lastHitTime >= BALANCE.ship.shieldRegenDelay;
    if (regening) {
      this.hp = Math.min(this.max, this.hp + BALANCE.ship.shieldRegenRate * dt);
      this.emitShieldChange(false);
    }
    if (this.wasRegening && !regening) this.emitShieldChange(true); // 回复结束（回满或再受击）补发
    this.wasRegening = regening;

    // ---- 视觉状态 ----
    const ratio = this.hp / this.max;
    const low = this.hp > 0 && ratio < LOW_RATIO;
    const breath = 0.5 + 0.5 * Math.sin(time * Math.PI * 2 * 0.625); // 通用呼吸波形

    if (this.flashTimer > 0) {
      this.mat.emissiveIntensity = 0.12 + 0.38 * Math.exp(-(FLASH_DUR - this.flashTimer) / 0.05);
      this.mat.emissive.copy(this._cyan);
    } else if (low) {
      // 低血量：opacity 0.16->0.22 呼吸 + 掺警示红（比重随血量线性 0->0.5）
      const w = THREE.MathUtils.clamp((1 - ratio) / (1 - LOW_RATIO), 0, 1) * 0.5;
      this.mat.opacity = 0.16 + 0.06 * breath;
      this.mat.emissive.copy(this._cyan).lerp(this._warn, w);
      this.mat.emissiveIntensity = 0.12 + 0.08 * breath;
      // 心跳警告音 0.8s/次
      this.heartbeat -= dt;
      if (this.heartbeat <= 0) {
        this.heartbeat = 0.8;
        this.events.emit('audio:sfx', { name: 'warning' });
      }
    } else if (regening) {
      // 回复中：opacity 0.16->0.19、emissive 0.12->0.2，周期 2s
      this.mat.opacity = 0.175 + 0.015 * Math.sin(time * Math.PI);
      this.mat.emissive.copy(this._cyan);
      this.mat.emissiveIntensity = 0.16 + 0.04 * Math.sin(time * Math.PI);
    } else {
      this.mat.opacity = 0.16;
      this.mat.emissive.copy(this._cyan);
      this.mat.emissiveIntensity = 0.12;
    }

    // ---- 涟漪扩散 ----
    for (const r of this.ripples) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const p = 1 - Math.max(0, r.life) / RIPPLE_DUR; // 0..1
      r.mesh.scale.setScalar(1 + 18 * p);             // 半径 0.1 -> 1.9
      r.mat.opacity = 0.6 * (1 - p);
      // 局部位置 = 世界受击点 - root 平移（root 仅 x 平移）
      r.mesh.position.set(r.point.x - this.root.position.x, r.point.y, r.point.z);
      this._look.copy(r.point).add(r.normal);
      r.mesh.lookAt(this._look);                      // 朝向碰撞法线（世界坐标）
      if (r.life <= 0) { r.mesh.visible = false; r.mat.opacity = 0; }
    }
  }

  dispose(): void {
    this.root.remove(this.mesh);
    this.mesh.geometry.dispose();
    for (const r of this.ripples) {
      this.root.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mat.dispose();
    }
  }

  private spawnRipple(): void {
    let r: Ripple | null = null;
    for (const ri of this.ripples) {
      if (ri.life <= 0) { r = ri; break; }
    }
    if (!r) {
      // 全占用：复用最旧一个
      r = this.ripples[0];
      for (const ri of this.ripples) if (ri.life < r.life) r = ri;
    }
    r.life = RIPPLE_DUR;
    r.point.copy(this._hit);
    r.normal.copy(this._dir);
    r.mesh.visible = true;
    r.mesh.scale.setScalar(1);
    r.mat.opacity = 0.6;
  }

  private emitShieldChange(force: boolean): void {
    if (force || this.time - this.lastEmit >= EMIT_THROTTLE) {
      this.lastEmit = this.time;
      this.events.emit('shield:change', { hp: this.hp, max: this.max });
    }
  }

  private onZero(): void {
    if (this.dead) return;
    this.dead = true;
    this.mesh.visible = false;
    for (const r of this.ripples) { r.mesh.visible = false; r.life = 0; }
    this.emitShieldChange(true);
    this.events.emit('run:end', { victory: false, nodesReached: 0, kills: 0, shards: 0 });
    this.events.emit('fx:flash', { color: '#FF1744', dur: 0.25 });
    this.events.emit('fx:slowmo', { scale: 0.3, dur: 0.25 });
    this.events.emit('audio:sfx', { name: 'shield_break' });
  }
}
