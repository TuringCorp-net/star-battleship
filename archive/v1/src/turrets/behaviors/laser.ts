// ============================================================
// turrets/behaviors/laser.ts — 脉冲激光塔（视觉文档 2.3）
// 持续光束：聚焦环充能（lockTime 0.6s，3 步点亮）后锁定照射，
// 每 0.1s 结算伤害（BALANCE cooldown=0.1, damage=0.6 → 6 DPS）。
// 光束 = 发光圆柱从炮口到目标（3.3），命中点火花持续。
// 技能：laser_damage / laser_pierce（线扫伤害）/ laser_ramp（持续增伤）/
// laser_scatter（分裂散射光束）。
// ============================================================
import * as THREE from 'three';
import type { EnemyEntity, ProcGen } from '../../core/contracts';
import {
  beamLineDamage, buildTurretBase, DEG, disposeObject, raycastFirstEnemy, yawTo, yawToTarget,
  type TurretBehavior, type TurretContext, type TurretParts,
} from './common';
import type { TurretStats } from '../registry';

// ---- 局部旋钮（视觉文档 2.3/3.3；balance.ts 未提供的常量） ----
const LOCK_STEP = 0.2;            // 每步点亮时长（3 步 = 0.6s 锁定）
const RING_INNER_SPEED = 20 * DEG;   // 内圈旋转
const RING_OUTER_SPEED = -15 * DEG;  // 外圈旋转
const YAW_SPEED = 180 * DEG;         // 转向速度
const BEAM_HALF_WIDTH = 0.04;
const BEAM_FADE = 0.1;               // 光束淡出
const SCATTER_ANGLE = 0.15;          // 散射偏角（rad）

type LaserState = 'idle' | 'locking' | 'firing';

export class LaserBehavior implements TurretBehavior {
  readonly root: THREE.Group;
  private parts: TurretParts;
  private lens: THREE.Mesh;
  private lensGlow: THREE.Mesh;
  private lensGlowMat: THREE.MeshBasicMaterial;
  private focusRings: THREE.Mesh[] = [];
  private focusMats: THREE.MeshBasicMaterial[] = [];
  private muzzle: THREE.Object3D;
  private beams: THREE.Mesh[] = [];        // 主束 + 散射束（预创建，复用）
  private beamMats: THREE.MeshBasicMaterial[] = [];
  private sparks: THREE.Mesh[] = [];
  private sparkMats: THREE.MeshBasicMaterial[] = [];

  private state: LaserState = 'idle';
  private lockProgress = 0;      // 0..3 聚焦环点亮步数
  private lockTimer = 0;
  private tickTimer = 0;         // 伤害结算间隔（0.1s）
  private rampTime = 0;          // 同一目标持续照射时间（laser_ramp）
  private gapTimer = 0;          // 脱锁计时
  private beamFade = -1;
  private target: EnemyEntity | null = null;
  private scatterTargets: (EnemyEntity | null)[] = [null, null];

  // 预分配
  private _muzzleW = new THREE.Vector3();
  private _tW = new THREE.Vector3();
  private _dir = new THREE.Vector3();
  private _offDir = new THREE.Vector3();
  private _mid = new THREE.Vector3();
  private _sparkPos = new THREE.Vector3();

  constructor(proc: ProcGen) {
    this.parts = buildTurretBase(proc);
    this.root = this.parts.root;

    // 旋转体 + 透镜（2.3 ①）
    const rot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 12), proc.matDark());
    rot.position.y = 0.3;
    this.parts.rotator.add(rot);
    const lensGlass = proc.matGlass('#80D8FF', 0.5, '#00E5FF');
    this.lens = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), lensGlass);
    this.lens.position.set(0, 0.3, -0.32);
    this.parts.rotator.add(this.lens);

    // 透镜端发光点（持续照射亮度 1.5，3.3 起点）
    this.lensGlowMat = proc.matGlow('#00E5FF');
    this.lensGlowMat.transparent = true;
    this.lensGlow = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), this.lensGlowMat);
    this.lensGlow.position.set(0, 0.3, -0.46);
    this.lensGlow.visible = false;
    this.parts.rotator.add(this.lensGlow);

    // 聚焦环 x3（2.3 ①：同心嵌套，围绕透镜；绕发射轴反向旋转）
    const radii = [0.3, 0.34, 0.38];
    for (let i = 0; i < 3; i++) {
      const mat = proc.matGlow('#00E5FF');
      mat.transparent = true;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radii[i], 0.015, 6, 24), mat);
      ring.position.set(0, 0.3, -0.32);
      this.parts.rotator.add(ring);
      this.focusRings.push(ring);
      this.focusMats.push(mat);
    }

    // 散热片 x2（2.3 ①）
    const finGeom = proc.roundedBox(0.1, 0.12, 0.24);
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(finGeom, proc.matBase('#78909C'));
      fin.position.set(sx * 0.2, 0.3, 0.08);
      this.parts.rotator.add(fin);
    }

    // 炮口锚点
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0.3, -0.46);
    this.parts.rotator.add(this.muzzle);

    // 光束（3.3：拉伸发光圆柱，轴向 Z；预创建主束 + 2 散射束）
    const beamGeom = new THREE.CylinderGeometry(BEAM_HALF_WIDTH, BEAM_HALF_WIDTH, 1, 8);
    beamGeom.rotateX(Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const mat = proc.matGlow('#00E5FF');
      mat.transparent = true;
      mat.opacity = 0.6;
      const beam = new THREE.Mesh(beamGeom, mat);
      beam.visible = false;
      this.parts.root.add(beam);
      this.beams.push(beam);
      this.beamMats.push(mat);
    }
    // 命中点火花（每束一个）
    for (let i = 0; i < 3; i++) {
      const mat = proc.matGlow('#FFFFFF');
      mat.transparent = true;
      const spark = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mat);
      spark.visible = false;
      this.parts.root.add(spark);
      this.sparks.push(spark);
      this.sparkMats.push(mat);
    }
  }

  update(dt: number, ctx: TurretContext, stats: TurretStats): void {
    this.muzzle.getWorldPosition(this._muzzleW);
    const inRange = this.target !== null && this.inRange(stats);
    this.target = inRange ? this.target : ctx.world.queryTarget(this._muzzleW, stats.range);

    // ---- 转向 ----
    if (this.target) {
      this.target.root.getWorldPosition(this._tW);
      const dx = this._tW.x - this._muzzleW.x;
      const dz = this._tW.z - this._muzzleW.z;
      yawTo(this.parts.rotator, yawToTarget(dx, dz), YAW_SPEED, dt);
    }

    // ---- 状态机：idle → locking（聚焦环点亮）→ firing ----
    if (this.target) {
      if (this.state === 'idle') {
        this.state = 'locking';
        this.lockTimer = 0;
        this.lockProgress = 0;
      }
      if (this.state === 'locking') {
        this.lockTimer += dt;
        this.lockProgress = Math.min(3, Math.floor(this.lockTimer / LOCK_STEP));
        if (this.lockProgress >= 3) {
          this.state = 'firing';
          this.onBeamStart(ctx);
        }
      }
      if (this.state === 'firing') {
        this.fireBeam(dt, ctx, stats);
        this.gapTimer = 0;
      }
    } else {
      if (this.state !== 'idle') {
        // 脱锁：聚焦环熄灭（0.3s） + 光束淡出
        this.state = 'idle';
        this.lockProgress = 0;
        this.gapTimer += dt;
        this.fadeBeams(dt);
      }
      this.rampTime = 0;
      if (this.beamFade >= 0) this.fadeBeams(dt);
    }

    // ---- 聚焦环动画（点亮/熄灭 + 反向旋转，2.3 ④） ----
    for (let i = 0; i < 3; i++) {
      const lit = this.state === 'locking' ? i < this.lockProgress : this.state === 'firing';
      this.focusMats[i].opacity = lit ? 0.95 : 0.12;
      const speed = i === 0 ? RING_INNER_SPEED : i === 1 ? 0 : RING_OUTER_SPEED;
      this.focusRings[i].rotation.z += speed * dt;
    }
    // 透镜发光脉动（照射中 1.0~1.6，周期 0.4s）
    const firing = this.state === 'firing';
    this.lensGlow.visible = firing;
    if (firing) {
      const pulse = 1.0 + 0.6 * (0.5 + 0.5 * Math.sin(ctx.time * Math.PI * 5));
      this.lensGlowMat.color.set('#00E5FF').multiplyScalar(pulse);
    }

    // ---- 充能环：持续型（无冷却环）——工作中常亮青环 / 待机暗 ----
    this.parts.charge.update(firing ? 1 : 0, firing);
  }

  private inRange(stats: TurretStats): boolean {
    if (!this.target) return false;
    this._tW.copy(this.target.root.position);
    return this._muzzleW.distanceToSquared(this._tW) <= stats.range * stats.range;
  }

  private onBeamStart(ctx: TurretContext): void {
    ctx.events.emit('turret:fire', { mountId: ctx.mountId, turretType: 'laser' });
    ctx.events.emit('audio:sfx', { name: 'laser' });
  }

  /** 持续照射：每 0.1s 结算伤害 + 光束视觉 */
  private fireBeam(dt: number, ctx: TurretContext, stats: TurretStats): void {
    this.target!.root.getWorldPosition(this._tW);
    // 持续增伤（laser_ramp：每秒 +rampDps）
    this.rampTime += dt;
    const dmg = stats.damage + stats.rampDps * this.rampTime;

    let ticked = false;
    this.tickTimer += dt;
    if (this.tickTimer >= stats.cooldown) {
      this.tickTimer = 0;
      ticked = true;
      // 主目标伤害（穿透伤害类型，GDD 5.4）
      this._hitPos.copy(this._muzzleW);
      this.target!.takeDamage(dmg, { from: this._hitPos, kind: 'pierce' });
      // 穿透（laser_pierce）：线扫路径上所有敌人
      if (stats.pierce > 0) {
        this._dir.copy(this._tW).sub(this._muzzleW).normalize();
        const len = this._muzzleW.distanceTo(this._tW);
        beamLineDamage(ctx.world, this._muzzleW, this._dir, len, dmg, 'pierce', this.target);
      }
    }
    // 散射（laser_scatter：分裂 2 道；ticked 帧才结算伤害）
    this.updateScatter(ctx, stats, dmg, ticked);

    // ---- 主束视觉 ----
    this.updateBeam(0, this._muzzleW, this._tW);
    // 命中点火花
    this.sparks[0].visible = true;
    this.sparks[0].position.copy(this._tW);
    this.parts.root.worldToLocal(this.sparks[0].position);
    const s = 1 + 0.4 * Math.sin(ctx.time * 20);
    this.sparks[0].scale.setScalar(s);
    this.sparkMats[0].opacity = 0.5 + 0.5 * Math.abs(Math.sin(ctx.time * 30));
  }

  /** 散射光束：偏角方向射线命中第一个敌人并伤害 */
  private updateScatter(ctx: TurretContext, stats: TurretStats, dmg: number, ticked: boolean): void {
    const count = Math.max(0, stats.scatterCount - 1);
    for (let i = 0; i < 2; i++) {
      const beam = this.beams[i + 1];
      const spark = this.sparks[i + 1];
      if (i >= count) { beam.visible = false; spark.visible = false; continue; }
      // 偏角方向（绕 Y 轴 ±SCATTER_ANGLE）
      this._dir.copy(this._tW).sub(this._muzzleW).normalize();
      this._offDir.copy(this._dir).applyAxisAngle(this._yAxis, (i === 0 ? -1 : 1) * SCATTER_ANGLE);
      // 射线首个敌人
      const hit = raycastFirstEnemy(ctx.world, this._muzzleW, this._offDir, stats.range);
      this.scatterTargets[i] = hit;
      if (hit) {
        hit.root.getWorldPosition(this._sparkPos);
        if (ticked) hit.takeDamage(dmg, { from: this._muzzleW, kind: 'pierce' });
        this.updateBeam(i + 1, this._muzzleW, this._sparkPos);
        spark.visible = true;
        spark.position.copy(this._sparkPos);
        this.parts.root.worldToLocal(spark.position);
        spark.scale.setScalar(0.8);
        this.sparkMats[i + 1].opacity = 0.6;
      } else {
        // 无命中：光束延伸到射程末端
        this._sparkPos.copy(this._muzzleW).addScaledVector(this._offDir, stats.range);
        this.updateBeam(i + 1, this._muzzleW, this._sparkPos);
        spark.visible = false;
      }
    }
  }

  /** 光束 mesh：世界坐标 → 炮塔局部坐标 + 沿 Z 拉伸（3.3） */
  private updateBeam(idx: number, from: THREE.Vector3, to: THREE.Vector3): void {
    const beam = this.beams[idx];
    this._mid.copy(from).add(to).multiplyScalar(0.5);
    this.parts.root.worldToLocal(this._mid); // 锚点带旋转/位移，须换算局部
    beam.position.copy(this._mid);
    beam.lookAt(to); // lookAt 接收世界坐标，内部自行换算
    beam.scale.set(1, 1, Math.max(0.02, from.distanceTo(to)));
    beam.visible = true;
    this.beamMats[idx].opacity = 0.6;
  }

  private fadeBeams(dt: number): void {
    if (this.beamFade < 0) this.beamFade = BEAM_FADE;
    this.beamFade -= dt;
    const k = Math.max(0, this.beamFade) / BEAM_FADE;
    for (let i = 0; i < this.beams.length; i++) {
      if (this.beams[i].visible) this.beamMats[i].opacity = 0.6 * k;
      if (k <= 0) this.beams[i].visible = false;
    }
    for (const s of this.sparks) s.visible = false;
    if (this.beamFade <= 0) this.beamFade = -1;
  }

  private _yAxis = new THREE.Vector3(0, 1, 0);
  private _hitPos = new THREE.Vector3();

  dispose(): void {
    this.parts.charge.dispose();
    disposeObject(this.root);
  }
}