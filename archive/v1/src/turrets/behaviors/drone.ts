// ============================================================
// turrets/behaviors/drone.ts — 战术无人机（视觉文档 2.5）
// 部署无人机编队：无人机为独立场景实体（alive/update/dispose，自行管理
// 场景添加），自主 queryTarget 攻击（cooldown 1.5s），独立耐久（20），
// 在场 8s 后飞回，12s 补充（BALANCE.turrets.drone）。
// 技能：drone_damage / drone_hp / drone_redeploy / drone_extra（上限 4）。
// ============================================================
import * as THREE from 'three';
import type { Entity, ProcGen } from '../../core/contracts';
import {
  buildTurretBase, disposeObject, type TurretBehavior, type TurretContext, type TurretParts,
} from './common';
import type { TurretStats } from '../registry';

// ---- 局部旋钮（视觉文档 2.5；balance.ts 未提供的常量） ----
const DEPLOY_TIME = 0.25;          // 部署缩放时长
const ORBIT_RADIUS = 2.0;          // 悬停游弋半径（X）
const HOVER_Y_OFFSET = 0.8;        // 悬停高度（挂载点上方）
const HOVER_Z_AMP = 1.2;           // 悬停游弋幅度（Z）
const DRONE_SPIN = 10 * Math.PI / 180;  // 机身自旋 10°/s
const RETURN_TIME = 0.5;           // 飞回时长
const FALL_TIME = 0.5;             // 坠落时长
const FALL_DIST = 2.5;             // 坠落距离
const DRONE_SHOT_SPEED = 10;       // 无人机光点速度（3.1 变体）
const HIT_FLASH = 0.1;             // 受击核心闪红时长
const LOW_HP_RATIO = 0.3;          // 低耐久警告阈值
const INITIAL_DEPLOY = 0.6;        // 初始部署延迟
const STAGGER = 0.8;               // 多机初始部署错峰

/** 单架无人机：独立实体（非 EnemyEntity），自主索敌攻击 */
export class DroneEntity implements Entity {
  readonly root: THREE.Group;
  alive = true;
  hp: number;
  maxHp: number;

  private anchor: THREE.Object3D;
  private state: 'deploy' | 'hover' | 'return' | 'falling' = 'deploy';
  private stateT = 0;
  private lifeLeft: number;
  private attackCd = 0;
  private hitFlash = 0;
  private phase = new THREE.Vector3(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
  private coreMat: THREE.MeshBasicMaterial;
  private podGlowMat: THREE.MeshBasicMaterial;
  private anchorPos = new THREE.Vector3();
  private spawned = false;

  // 预分配
  private _t = new THREE.Vector3();
  private _dir = new THREE.Vector3();
  private _muzzle = new THREE.Vector3();
  private _look = new THREE.Vector3();

  constructor(proc: ProcGen, anchor: THREE.Object3D) {
    this.anchor = anchor;
    this.root = new THREE.Group();
    this.hp = 0;
    this.maxHp = 0;
    this.lifeLeft = 0;
    // 2.5 本体：八角盘机身 + 发光核心 + 4 角推进器 + 吊舱 + 上表面条带
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.12, 8), proc.matBase('#ECEFF1', 0.6, 0.3));
    this.root.add(body);
    this.coreMat = proc.matGlow('#00E5FF');
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), this.coreMat);
    core.position.y = 0.07;
    this.root.add(core);
    const thrMat = proc.matDark('#37474F');
    const thrGlowMat = proc.matGlow('#4FC3F7');
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const thr = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.1, 6), thrMat);
      thr.position.set(Math.cos(a) * 0.18, -0.05, Math.sin(a) * 0.18);
      this.root.add(thr);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 4), thrGlowMat);
      glow.position.set(Math.cos(a) * 0.18, -0.11, Math.sin(a) * 0.18);
      this.root.add(glow);
    }
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.16), proc.matBase('#546E7A'));
    pod.position.set(0, -0.1, 0.1);
    this.root.add(pod);
    this.podGlowMat = proc.matGlow('#00E5FF');
    const podGlow = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 4), this.podGlowMat);
    podGlow.position.set(0, -0.1, 0.18);
    this.root.add(podGlow);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 6, 14), proc.matGlow('#2979FF'));
    ring.position.y = 0.06;
    this.root.add(ring);
    this.root.scale.setScalar(0.01);
    this.root.visible = false;
  }

  /** 部署：设置耐久/在场时间，从锚点弹出（2.5 ④ 部署动画） */
  spawn(stats: TurretStats): void {
    this.alive = true;
    this.spawned = false;
    this.hp = stats.droneHp;
    this.maxHp = stats.droneHp;
    this.lifeLeft = stats.droneLifetime;
    this.state = 'deploy';
    this.stateT = 0;
    this.attackCd = 0.6;
    this.anchor.getWorldPosition(this.anchorPos);
    this.root.position.copy(this.anchorPos);
    this.root.scale.setScalar(0.01);
    this.root.rotation.set(0, Math.random() * 6.28, 0);
    this.root.visible = true;
  }

  update(dt: number, ctx?: TurretContext, stats?: TurretStats): void {
    if (!this.alive || !ctx || !stats) return;
    this.stateT += dt;
    this.anchor.getWorldPosition(this.anchorPos);
    const t = ctx.time;

    switch (this.state) {
      case 'deploy': {
        // 0.25s 缩放 0->1（easeOut）+ 抬升到悬停高度（2.5 ④）
        const p = Math.min(1, this.stateT / DEPLOY_TIME);
        const ease = 1 - (1 - p) * (1 - p);
        this.root.scale.setScalar(Math.max(0.01, ease));
        if (!this.spawned) { this.root.position.copy(this.anchorPos); this.spawned = true; }
        this.root.position.y = this.anchorPos.y + HOVER_Y_OFFSET * ease;
        if (p >= 1) { this.state = 'hover'; this.stateT = 0; }
        break;
      }
      case 'hover': {
        // Lissajous 缓游（2.5 ④）+ 自旋 + 攻击
        this.root.position.set(
          this.anchorPos.x + ORBIT_RADIUS * Math.sin(t * 0.7 + this.phase.x),
          this.anchorPos.y + HOVER_Y_OFFSET + 0.3 * Math.sin(t * 1.3 + this.phase.y),
          this.anchorPos.z + HOVER_Z_AMP * Math.sin(t * 0.9 + this.phase.z)
        );
        this.root.rotation.y += DRONE_SPIN * dt;
        this.attack(dt, ctx, stats);
        this.lifeLeft -= dt;
        if (this.lifeLeft <= 0) { this.state = 'return'; this.stateT = 0; }
        break;
      }
      case 'return': {
        // 飞回挂载点（0.5s 直线回归 + 缩小消失，2.5 ④）
        const p = Math.min(1, this.stateT / RETURN_TIME);
        const k = dt / Math.max(0.001, RETURN_TIME);
        this.root.position.lerp(this.anchorPos, Math.min(1, k * 1.4));
        this.root.scale.setScalar(Math.max(0.01, 1 - p));
        if (p >= 1) { this.alive = false; this.root.visible = false; }
        break;
      }
      case 'falling': {
        // 耐久归零：坠落 + 自旋加速（2.5 ④）
        const p = Math.min(1, this.stateT / FALL_TIME);
        this.root.position.y -= (FALL_DIST / FALL_TIME) * dt * (0.5 + p);
        this.root.rotation.z += (1 + p * 4) * dt * 3;
        if (p >= 1) {
          this.alive = false;
          this.root.visible = false;
          ctx.proj.impact(this.root.position, 0);
          ctx.events.emit('fx:explosion', { pos: [this.root.position.x, this.root.position.y, this.root.position.z], size: 0, palette: 'cyan' });
          ctx.events.emit('audio:sfx', { name: 'explosion_s' });
        }
        break;
      }
    }

    // 受击闪红 / 低耐久警告（2.5 ④）
    this.coreMat.color.set('#00E5FF');
    if (this.hitFlash > 0) {
      this.hitFlash -= dt;
      this.coreMat.color.set('#FF1744');
    } else if (this.hp <= this.maxHp * LOW_HP_RATIO && this.state === 'hover') {
      this.coreMat.color.set(Math.sin(t * Math.PI * 5) > 0 ? '#FF1744' : '#00E5FF');
    }
    // 吊舱发光随攻击冷却脉动
    this.podGlowMat.color.set(this.attackCd < 0.15 ? '#00E5FF' : '#4FC3F7');
  }

  /** 自主索敌攻击（GDD 5.3 无人机：活动半径内自主选择目标） */
  private attack(dt: number, ctx: TurretContext, stats: TurretStats): void {
    this.attackCd -= dt;
    if (this.attackCd > 0) return;
    const pos = this.root.position;
    const target = ctx.world.queryTarget(pos, stats.range);
    if (!target) return;
    this.attackCd = stats.cooldown;
    target.root.getWorldPosition(this._t);
    this._dir.copy(this._t).sub(pos).normalize();
    this._muzzle.copy(pos);
    this._muzzle.y -= 0.05; // 吊舱口微偏
    ctx.proj.spawnDroneShot(this._muzzle, this._dir, {
      damage: stats.damage,
      speed: DRONE_SHOT_SPEED,
      range: stats.range,
      hitKind: 'normal',
      blastSize: 0,
    });
    ctx.events.emit('turret:fire', { mountId: ctx.mountId, turretType: 'drone' });
    ctx.events.emit('audio:sfx', { name: 'gunshot' });
    // 俯冲微动：朝向目标（2.5 ④）
    this._look.copy(this._t);
    this.root.lookAt(this._look);
  }

  /** 受击（未来敌方弹道可调；耐久 -dmg，核心闪红） */
  takeDamage(dmg: number): void {
    if (!this.alive) return;
    this.hp -= dmg;
    this.hitFlash = HIT_FLASH;
    if (this.hp <= 0) {
      this.hp = 0;
      if (this.state === 'hover') { this.state = 'falling'; this.stateT = 0; }
    }
  }

  dispose(): void {
    disposeObject(this.root);
  }
}

/** 战术无人机炮塔：部署台 + 无人机编队生命周期管理 */
export class DroneBehavior implements TurretBehavior {
  readonly root: THREE.Group;
  private parts: TurretParts;
  private anchor: THREE.Object3D | null = null;
  private drones: DroneEntity[] = [];
  private deployIn = INITIAL_DEPLOY;

  constructor(proc: ProcGen) {
    this.parts = buildTurretBase(proc);
    this.root = this.parts.root;
    // 部署台（2.5：挂载点基座 + 无人机舱口环）
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.1, 12), proc.matDark('#37474F'));
    pad.position.y = 0.16;
    this.parts.rotator.add(pad);
    const bay = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.02, 6, 16), proc.matGlow('#2979FF'));
    bay.position.y = 0.22;
    this.parts.rotator.add(bay);
  }

  attach(anchor: THREE.Object3D): void {
    this.anchor = anchor;
  }

  update(dt: number, ctx: TurretContext, stats: TurretStats): void {
    // 维护无人机
    for (const d of this.drones) if (d.alive) d.update(dt, ctx, stats);
    // 清理死亡/返回的无人机（原位 splice，零分配）；返回/死亡 → 调度补充
    for (let i = this.drones.length - 1; i >= 0; i--) {
      if (!this.drones[i].alive) {
        const dead = this.drones[i];
        dead.root.removeFromParent();
        this.drones.splice(i, 1);
        if (this.deployIn < 0) this.deployIn = stats.redeployInterval;
      }
    }
    // 补充：保持 stats.droneCount 架在场（首架 INITIAL_DEPLOY 后部署，多机错峰）
    if (this.drones.length < stats.droneCount) {
      this.deployIn -= dt;
      if (this.deployIn <= 0) {
        this.spawnDrone(ctx, stats);
        this.deployIn = this.drones.length < stats.droneCount ? STAGGER : -1; // 编队齐后不再自动补
      }
    }
    // 部署台指示：有无人机在场 → 常亮
    this.parts.charge.update(this.drones.length > 0 ? 1 : 0, this.drones.length > 0);
  }

  private spawnDrone(ctx: TurretContext, stats: TurretStats): void {
    if (!this.anchor) return;
    const drone = new DroneEntity(ctx.proc, this.anchor);
    drone.spawn(stats);
    ctx.world.scene.add(drone.root);
    this.drones.push(drone);
  }

  dispose(): void {
    for (const d of this.drones) {
      d.root.removeFromParent();
      d.dispose();
    }
    this.drones.length = 0;
    this.parts.charge.dispose();
    disposeObject(this.root);
  }
}