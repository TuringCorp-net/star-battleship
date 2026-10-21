// ============================================================
// turrets/behaviors/gatling.ts — 密集阵机枪塔（视觉文档 2.1）
// 六管转管机枪：持续射击（BALANCE cooldown 0.125s），弹道直线高速（3.1），
// 锁最近目标（GDD 5.3），俯仰 -10°~+40°、最大俯仰速度 240°/s。
// 技能（loadout.hasSkill 查询）：gatling_dmg 伤害 / gatling_firerate
// 射速 / gatling_range 射程 / gatling_twin 双目标；pierce 穿透由 stats 携带。
// ============================================================
import * as THREE from 'three';
import type { EnemyEntity, ProcGen } from '../../core/contracts';
import {
  buildTurretBase, DEG, disposeObject, pitchTo, queryTargetExcluding, yawTo, yawToTarget,
  type TurretBehavior, type TurretContext, type TurretParts,
} from './common';
import type { TurretStats } from '../registry';

// ---- 局部旋钮（视觉文档 2.1；balance.ts 未提供的炮塔视觉/行为常量） ----
const SPIN_RATE = 50.3;          // 开火自旋角速度 rad/s（8 圈/s）
const SPIN_ACCEL = 420;          // 起转加速度 rad/s²
const SPIN_DECEL = 168;          // 停火衰减（0.3s 缓停，50.3/0.3）
const YAW_SPEED = 240 * DEG;     // 最大转向速度
const PITCH_SPEED = 240 * DEG;   // 最大俯仰速度
const PITCH_MIN = -10 * DEG;
const PITCH_MAX = 40 * DEG;
const FLASH_TIME = 0.03;         // 炮口闪光时长

export class GatlingBehavior implements TurretBehavior {
  readonly root: THREE.Group;
  private parts: TurretParts;
  private pivot: THREE.Group;        // 俯仰轴（Y=0.34）
  private barrelGroup: THREE.Group;  // 六管自旋组
  private muzzle: THREE.Object3D;
  private flash: THREE.Mesh;
  private flashMat: THREE.MeshBasicMaterial;

  private spin = 0;
  private fireTimer = 0;
  private flashTimer = 0;
  private target: EnemyEntity | null = null;

  // 预分配
  private _muzzleW = new THREE.Vector3();
  private _tW = new THREE.Vector3();
  private _t2W = new THREE.Vector3();
  private _dir = new THREE.Vector3();

  constructor(proc: ProcGen) {
    this.parts = buildTurretBase(proc);
    this.root = this.parts.root;

    // 旋转体中心轴（2.1 ①）
    const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.5, 10), proc.matBase('#455A64', 0.7, 0.3));
    axis.position.y = 0.34;
    this.parts.rotator.add(axis);

    // 俯仰轴 + 六管炮管组（2.1 ①：6 根绕中心轴均匀分布，径向 0.16）
    this.pivot = new THREE.Group();
    this.pivot.position.y = 0.34;
    this.parts.rotator.add(this.pivot);
    this.barrelGroup = new THREE.Group();
    const barrelGeom = new THREE.CylinderGeometry(0.045, 0.06, 0.5, 8);
    barrelGeom.rotateX(-Math.PI / 2); // 轴向 -Z（朝前，与舰体一致）
    const barrelMat = proc.matBase('#78909C');
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(barrelGeom, barrelMat);
      const a = (i / 6) * Math.PI * 2;
      b.position.set(Math.cos(a) * 0.16, 0, Math.sin(a) * 0.16);
      this.barrelGroup.add(b);
    }
    // 炮口聚合盘（"枪口"）
    const mdisc = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 12), proc.matDark());
    mdisc.rotation.x = -Math.PI / 2;
    mdisc.position.z = -0.27;
    this.barrelGroup.add(mdisc);
    // 炮口闪光盘（开火 0.03s 闪亮）
    this.flashMat = proc.matGlow('#00E5FF');
    this.flashMat.transparent = true;
    this.flash = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), this.flashMat);
    this.flash.rotation.y = Math.PI;
    this.flash.position.z = -0.29;
    this.flash.visible = false;
    this.barrelGroup.add(this.flash);
    this.pivot.add(this.barrelGroup);

    // 枪口锚点（世界坐标取弹道起点）
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0, -0.29);
    this.pivot.add(this.muzzle);

    // 弹链箱（2.1 ①）
    const ammo = new THREE.Mesh(proc.roundedBox(0.22, 0.18, 0.14), proc.matBase('#78909C'));
    ammo.position.set(0.22, 0.08, 0.05);
    this.root.add(ammo);
  }

  update(dt: number, ctx: TurretContext, stats: TurretStats): void {
    // ---- 锁敌（最近目标，GDD 5.3） ----
    this.muzzle.getWorldPosition(this._muzzleW);
    this.target = ctx.world.queryTarget(this._muzzleW, stats.range);

    // ---- 转向（偏航 + 俯仰） ----
    if (this.target) {
      this.target.root.getWorldPosition(this._tW);
      const dx = this._tW.x - this._muzzleW.x;
      const dy = this._tW.y - this._muzzleW.y;
      const dz = this._tW.z - this._muzzleW.z;
      const horiz = Math.max(0.01, Math.sqrt(dx * dx + dz * dz));
      yawTo(this.parts.rotator, yawToTarget(dx, dz), YAW_SPEED, dt);
      pitchTo(this.pivot, Math.atan2(dy, horiz), PITCH_SPEED, PITCH_MIN, PITCH_MAX, dt);
    }

    // ---- 转管自旋（开火加速 / 停火缓停，2.1 ④） ----
    if (this.target) this.spin = Math.min(SPIN_RATE, this.spin + SPIN_ACCEL * dt);
    else this.spin = Math.max(0, this.spin - SPIN_DECEL * dt);
    this.barrelGroup.rotation.z += this.spin * dt;

    // ---- 持续射击（cooldown 0.125s） ----
    this.fireTimer += dt;
    while (this.target && this.fireTimer >= stats.cooldown) {
      this.fireTimer -= stats.cooldown;
      this.fire(ctx, stats);
    }

    // ---- 炮口闪光衰减 ----
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      const k = Math.max(0, this.flashTimer) / FLASH_TIME;
      this.flashMat.opacity = 0.25 + 0.75 * k;
      this.flash.scale.setScalar(1 + (1 - k) * 0.6);
      if (this.flashTimer <= 0) this.flash.visible = false;
    }

    // ---- 充能环（冷却极短几乎常亮；开火瞬间全环） ----
    const p = 1 - this.fireTimer / Math.max(stats.cooldown, 0.001);
    this.parts.charge.update(this.target ? Math.max(0.25, p) : 0, this.target !== null);
  }

  private fire(ctx: TurretContext, stats: TurretStats): void {
    this.shootAt(ctx, stats, this._tW);
    // 双目标压制（gatling_twin：同时锁定 2 个目标）
    if (stats.targets > 1) {
      const t2 = queryTargetExcluding(ctx.world, this._muzzleW, stats.range, this.target);
      if (t2) {
        t2.root.getWorldPosition(this._t2W);
        this.shootAt(ctx, stats, this._t2W);
      }
    }
    // 视觉 + 事件
    this.flash.visible = true;
    this.flashTimer = FLASH_TIME;
    ctx.events.emit('turret:fire', { mountId: ctx.mountId, turretType: 'gatling' });
    ctx.events.emit('audio:sfx', { name: 'gunshot' });
  }

  private shootAt(ctx: TurretContext, stats: TurretStats, at: THREE.Vector3): void {
    this._dir.copy(at).sub(this._muzzleW);
    const lenSq = this._dir.lengthSq();
    if (lenSq < 1e-4) return;
    this._dir.multiplyScalar(1 / Math.sqrt(lenSq));
    ctx.proj.spawnBullet(this._muzzleW, this._dir, {
      damage: stats.damage,
      speed: stats.projectileSpeed,
      range: stats.range,
      pierce: stats.pierce,
      hitKind: 'normal',
      blastSize: 0,
    });
  }

  dispose(): void {
    this.parts.charge.dispose();
    disposeObject(this.root);
  }
}
