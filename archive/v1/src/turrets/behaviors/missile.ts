// ============================================================
// turrets/behaviors/missile.ts — 追踪导弹塔（视觉文档 2.2）
// 锁定高价值目标（GDD 5.3：精英/Boss 优先，queryHighestValue），
// 冷却 3.5s 发射追踪导弹（弹道带转向 2.5 rad/s + 绕轴摆动，3.2），
// 命中/到达后范围爆炸（aoeRadius 2.0）。
// 技能：missile_damage / missile_cool / missile_aoe / missile_salvo 齐射。
// ============================================================
import * as THREE from 'three';
import type { EnemyEntity, ProcGen } from '../../core/contracts';
import {
  buildTurretBase, DEG, disposeObject, queryHighestValue, yawTo, yawToTarget,
  type TurretBehavior, type TurretContext, type TurretParts,
} from './common';
import type { TurretStats } from '../registry';

// ---- 局部旋钮（视觉文档 2.2/3.2；balance.ts 未提供的常量） ----
const YAW_SPEED = 120 * DEG;      // 舱体转向速度
const FLASH_TIME = 0.08;          // 舱口闪光
const MISSILE_MODELS = 4;         // 舱内导弹模型数
const MISSILE_SPACING = 0.19;     // 2x2 排列间距

export class MissileBehavior implements TurretBehavior {
  readonly root: THREE.Group;
  private parts: TurretParts;
  private pod: THREE.Mesh;
  private missileModels: THREE.Mesh[] = [];
  private muzzle: THREE.Object3D;
  private flash: THREE.Mesh;
  private flashMat: THREE.MeshBasicMaterial;
  private indicator: THREE.Mesh;
  private indicatorMat: THREE.MeshBasicMaterial;

  private fireTimer = 0;
  private flashTimer = 0;
  private ammoLeft = MISSILE_MODELS;
  private target: EnemyEntity | null = null;
  private reloadDone = true;      // 冷却完成标志（补弹动画/重新显示模型）

  // 预分配
  private _muzzleW = new THREE.Vector3();
  private _tW = new THREE.Vector3();
  private _dir = new THREE.Vector3();

  constructor(proc: ProcGen) {
    this.parts = buildTurretBase(proc);
    this.root = this.parts.root;

    // 导弹舱（2.2 ①：Box 舱体 + 舱内 4 枚导弹 2x2 + 发射管 + 舱门 + 指示灯）
    this.pod = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.24, 0.75, 2, 2, 2), proc.matDark('#455A64'));
    this.pod.position.y = 0.32;
    this.parts.rotator.add(this.pod);

    const bodyGeom = new THREE.CylinderGeometry(0.05, 0.07, 0.32, 8);
    bodyGeom.rotateX(-Math.PI / 2); // 轴向 -Z（朝前）
    const noseGeom = new THREE.ConeGeometry(0.05, 0.08, 6);
    noseGeom.rotateX(-Math.PI / 2); // 尖端朝 -Z
    const ringGeom = new THREE.TorusGeometry(0.05, 0.008, 6, 10);
    const missileMat = proc.matBase('#ECEFF1');
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeom, missileMat);
      const nose = new THREE.Mesh(noseGeom, proc.matBase('#2979FF'));
      nose.position.z = -0.2;
      const ring = new THREE.Mesh(ringGeom, proc.matGlow('#00E5FF'));
      g.add(body, nose, ring);
      const col = i % 2;
      const row = Math.floor(i / 2);
      g.position.set((col - 0.5) * MISSILE_SPACING, 0.32 + (row - 0.5) * MISSILE_SPACING, 0.1);
      this.parts.rotator.add(g);
      this.missileModels.push(g as unknown as THREE.Mesh);
    }

    // 发射管（舱前端上方）
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.22, 10), proc.matDark('#546E7A'));
    tube.rotation.x = -Math.PI / 2;
    tube.position.set(0, 0.44, -0.42);
    this.parts.rotator.add(tube);
    // 舱门（发射时前移 0.06）
    const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.02), proc.matDark('#546E7A'));
    hatch.position.set(0, 0.44, -0.54);
    this.parts.rotator.add(hatch);

    // 舱口闪光
    this.flashMat = proc.matGlow('#00E5FF');
    this.flashMat.transparent = true;
    this.flash = new THREE.Mesh(new THREE.CircleGeometry(0.09, 12), this.flashMat);
    this.flash.rotation.y = Math.PI;
    this.flash.position.set(0, 0.44, -0.53);
    this.flash.visible = false;
    this.parts.rotator.add(this.flash);

    // 枪口锚点
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0.44, -0.54);
    this.parts.rotator.add(this.muzzle);

    // 舱顶指示灯（金色 = 有弹，2.2 ②）
    this.indicatorMat = proc.matGlow('#FFD54F');
    this.indicator = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), this.indicatorMat);
    this.indicator.position.set(0, 0.46, 0.15);
    this.parts.rotator.add(this.indicator);
  }

  update(dt: number, ctx: TurretContext, stats: TurretStats): void {
    this.muzzle.getWorldPosition(this._muzzleW);
    // ---- 锁敌：高价值目标（精英/Boss 优先） ----
    this.target = queryHighestValue(ctx.world, this._muzzleW, stats.range);

    // ---- 转向（最大 120°/s，导弹飞行中可微调） ----
    if (this.target) {
      this.target.root.getWorldPosition(this._tW);
      const dx = this._tW.x - this._muzzleW.x;
      const dz = this._tW.z - this._muzzleW.z;
      yawTo(this.parts.rotator, yawToTarget(dx, dz), YAW_SPEED, dt);
    }

    // ---- 冷却 ----
    this.fireTimer += dt;
    if (this.target && this.fireTimer >= stats.cooldown) {
      this.fireTimer = 0;
      this.fire(ctx, stats);
      this.reloadDone = false;
    }
    if (!this.reloadDone && this.fireTimer >= stats.cooldown) {
      // 冷却完成：补弹（重新显示全部导弹模型，2.2 ④）
      this.reloadDone = true;
      this.ammoLeft = MISSILE_MODELS;
    }

    // ---- 弹药显示 + 指示灯 ----
    for (let i = 0; i < this.missileModels.length; i++) {
      this.missileModels[i].visible = i < this.ammoLeft;
    }
    this.indicatorMat.color.set(this.ammoLeft > 0 ? '#FFD54F' : '#FF5252');

    // ---- 闪光衰减 ----
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      const k = Math.max(0, this.flashTimer) / FLASH_TIME;
      this.flashMat.opacity = 0.3 + 0.7 * k;
      if (this.flashTimer <= 0) this.flash.visible = false;
    }

    // ---- 充能环：长冷却红→青→满圈金（2.2 ④） ----
    const p = this.reloadDone ? 1 - this.fireTimer / Math.max(stats.cooldown, 0.001) : 0;
    this.parts.charge.update(p, this.target !== null || !this.reloadDone);
  }

  private fire(ctx: TurretContext, stats: TurretStats): void {
    // 齐射（missile_salvo：+2 发）
    const n = Math.max(1, stats.salvo);
    for (let i = 0; i < n; i++) {
      // 微散布：齐射弹道略微偏移，避免完全重叠
      this._dir.copy(this._tW).sub(this._muzzleW);
      const lenSq = this._dir.lengthSq();
      if (lenSq < 1e-4) continue;
      this._dir.multiplyScalar(1 / Math.sqrt(lenSq));
      if (i > 0) {
        this._dir.applyAxisAngle(this._upTmp, (i % 2 === 0 ? 1 : -1) * 0.06);
      }
      if (!this.target) continue;
      ctx.proj.spawnMissile(this._muzzleW, this.target, {
        damage: stats.damage,
        speed: stats.projectileSpeed,
        range: stats.range,
        aoeRadius: stats.aoeRadius,
        hitKind: 'pierce',
        blastSize: 1,
      });
    }
    // 弹药消耗 + 视觉 + 事件
    this.ammoLeft = Math.max(0, this.ammoLeft - n);
    this.flash.visible = true;
    this.flashTimer = FLASH_TIME;
    ctx.events.emit('turret:fire', { mountId: ctx.mountId, turretType: 'missile' });
    ctx.events.emit('audio:sfx', { name: 'missile' });
  }

  private _upTmp = new THREE.Vector3(0, 1, 0);

  dispose(): void {
    this.parts.charge.dispose();
    disposeObject(this.root);
  }
}