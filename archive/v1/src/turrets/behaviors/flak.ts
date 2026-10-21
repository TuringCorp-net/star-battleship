// ============================================================
// turrets/behaviors/flak.ts — 防空炮塔（视觉文档 2.4）
// 瞄准敌群中心（GDD 5.3：queryArea 平均位置，不追踪单体），
// 冷却 1.5s 发射大口径炮弹（3.4：直线飞向落点 + 正弦偏摆），
// 到达目标区域爆炸（aoeRadius 3.0）。装填动画：后膛滑块滑动。
// 技能：flak_damage / flak_aoe / flak_cool / flak_slow（命中减速）。
// ============================================================
import * as THREE from 'three';
import type { EnemyEntity, ProcGen } from '../../core/contracts';
import {
  buildTurretBase, DEG, disposeObject, queryAreaCenter, yawTo, yawToTarget,
  type TurretBehavior, type TurretContext, type TurretParts,
} from './common';
import type { TurretStats } from '../registry';

// ---- 局部旋钮（视觉文档 2.4/3.4；balance.ts 未提供的常量） ----
const YAW_SPEED = 90 * DEG;       // 转向速度（不追踪，转群中心）
const BARREL_ELEVATION = 45 * DEG; // 炮管仰角
const FLASH_TIME = 0.08;          // 炮口火光
const RECOIL_TIME = 0.1;          // 后座时长
const RECOIL_DIST = 0.12;
const RELOAD_DELAY = 0.5;         // 发射后装填动画延迟
const RELOAD_TIME = 0.4;          // 后膛滑块滑动时长
const RELOAD_DIST = 0.15;
const SLOW_TIME = 2.5;            // 减速持续时间（flak_slow）

export class FlakBehavior implements TurretBehavior {
  readonly root: THREE.Group;
  private parts: TurretParts;
  private barrelGroup: THREE.Group;   // 炮管 + 后膛（后座/装填动画载体）
  private breech: THREE.Mesh;         // 后膛滑块
  private muzzle: THREE.Object3D;
  private flash: THREE.Mesh;
  private flashMat: THREE.MeshBasicMaterial;

  private fireTimer = 0;
  private flashTimer = 0;
  private recoilT = 0;                // >0 = 后座中
  private reloadT = -1;               // >=0 = 装填动画进行中
  private aim = new THREE.Vector3();
  private hasAim = false;
  /** 减速中敌人（flak_slow；恢复原速） */
  private slowed = new Map<EnemyEntity, { orig: number; t: number }>();

  // 预分配
  private _muzzleW = new THREE.Vector3();
  private _dir = new THREE.Vector3();

  constructor(proc: ProcGen) {
    this.parts = buildTurretBase(proc);
    this.root = this.parts.root;

    // 炮架（2.4 ①）
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.3), proc.matDark('#37474F'));
    carriage.position.y = 0.28;
    this.parts.rotator.add(carriage);

    // 炮管组（仰角 45°，后座/装填动画载体）
    this.barrelGroup = new THREE.Group();
    this.barrelGroup.position.y = 0.34;
    this.barrelGroup.rotation.x = BARREL_ELEVATION;
    this.parts.rotator.add(this.barrelGroup);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.55, 14), proc.matBase('#546E7A'));
    barrel.rotation.x = -Math.PI / 2; // 轴向 -Z（朝前上方）
    barrel.position.z = -0.1;
    this.barrelGroup.add(barrel);
    // 炮口制退器
    const brake = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 8, 16), proc.matDark());
    brake.position.z = -0.38;
    this.barrelGroup.add(brake);
    // 后膛滑块（装填动画主体）
    this.breech = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.16), proc.matBase('#546E7A'));
    this.breech.position.set(0, 0, 0.14);
    this.barrelGroup.add(this.breech);
    // 炮口火光
    this.flashMat = proc.matGlow('#FFD54F');
    this.flashMat.transparent = true;
    this.flash = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), this.flashMat);
    this.flash.rotation.y = Math.PI;
    this.flash.position.z = -0.42;
    this.flash.visible = false;
    this.barrelGroup.add(this.flash);
    // 炮口锚点
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0, -0.42);
    this.barrelGroup.add(this.muzzle);

    // 弹药箱 + 金色条纹（2.4 ①）
    const ammo = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.3), proc.matBase('#78909C'));
    ammo.position.set(0, 0.16, 0.35);
    this.parts.rotator.add(ammo);
    for (const sy of [-0.02, 0.03]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.245, 0.012, 0.04), proc.matGlow('#FFD54F'));
      stripe.position.set(0, 0.16 + sy, 0.38);
      this.parts.rotator.add(stripe);
    }
  }

  update(dt: number, ctx: TurretContext, stats: TurretStats): void {
    this.muzzle.getWorldPosition(this._muzzleW);

    // ---- 敌群中心（queryArea 平均位置，GDD 5.3） ----
    const c = queryAreaCenter(ctx.world, this._muzzleW, stats.range);
    this.hasAim = c !== null;
    if (c) this.aim.copy(c);
    if (this.hasAim) {
      const dx = this.aim.x - this._muzzleW.x;
      const dz = this.aim.z - this._muzzleW.z;
      yawTo(this.parts.rotator, yawToTarget(dx, dz), YAW_SPEED, dt);
    }

    // ---- 冷却 ----
    this.fireTimer += dt;
    if (this.hasAim && this.fireTimer >= stats.cooldown) {
      this.fireTimer = 0;
      this.fire(ctx, stats);
      this.reloadT = RELOAD_DELAY;   // 发射后 0.5s 开始装填动画
    }

    // ---- 后座 + 装填动画（2.4 ④） ----
    let recoilOff = 0;
    if (this.recoilT > 0) {
      this.recoilT -= dt;
      const k = Math.max(0, this.recoilT) / RECOIL_TIME; // 1..0
      recoilOff = RECOIL_DIST * k;   // 后移 0.12 再回弹
    }
    if (this.reloadT >= 0) {
      this.reloadT -= dt;
      const p = 1 - Math.max(0, this.reloadT) / RELOAD_TIME; // 0..1 滑动
      // 前 0.2s 后退弹壳，后 0.2s 归位
      const slide = p < 0.5 ? -RELOAD_DIST * (p / 0.5) : -RELOAD_DIST * (1 - (p - 0.5) / 0.5);
      this.breech.position.z = 0.14 + slide;
      if (this.reloadT <= 0) this.breech.position.z = 0.14;
    }
    this.barrelGroup.position.z = -recoilOff;

    // ---- 闪光衰减 ----
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      const k = Math.max(0, this.flashTimer) / FLASH_TIME;
      this.flashMat.opacity = 0.3 + 0.7 * k;
      if (this.flashTimer <= 0) this.flash.visible = false;
    }

    // ---- 充能环：装填阶段红（active=false 暗红），充能青 ----
    const charging = this.reloadT < 0 && this.fireTimer > 0;
    const p = charging ? this.fireTimer / Math.max(stats.cooldown, 0.001) : 0;
    this.parts.charge.update(p, this.reloadT < 0);

    // ---- 减速计时（flak_slow） ----
    if (this.slowed.size > 0) this.updateSlow(dt);
  }

  private fire(ctx: TurretContext, stats: TurretStats): void {
    this._dir.copy(this.aim).sub(this._muzzleW);
    if (this._dir.lengthSq() < 1e-4) return;
    this._dir.normalize();
    // 减速技能回调（爆炸命中时减速敌人 30%）
    const onAoEHit = stats.slowFactor < 1 ? (e: EnemyEntity) => this.applySlow(e, stats.slowFactor) : undefined;
    ctx.proj.spawnShell(this._muzzleW, this.aim, {
      damage: stats.damage,
      speed: stats.projectileSpeed,
      range: stats.range,
      aoeRadius: stats.aoeRadius,
      hitKind: 'pierce',
      blastSize: 1,
      onAoEHit,
    });
    this.flash.visible = true;
    this.flashTimer = FLASH_TIME;
    this.recoilT = RECOIL_TIME;
    ctx.events.emit('turret:fire', { mountId: ctx.mountId, turretType: 'flak' });
    ctx.events.emit('audio:sfx', { name: 'flak' });
  }

  /** 命中减速：记录原速，倍乘 slowFactor；重复命中刷新时长（flak_slow） */
  private applySlow(e: EnemyEntity, factor: number): void {
    const s = this.slowed.get(e);
    if (s) { s.t = SLOW_TIME; return; }
    this.slowed.set(e, { orig: e.speed, t: SLOW_TIME });
    e.speed *= factor;
  }

  private updateSlow(dt: number): void {
    for (const [e, s] of this.slowed) {
      if (!e.alive) {
        e.speed = s.orig;
        this.slowed.delete(e);
        continue;
      }
      s.t -= dt;
      if (s.t <= 0) {
        e.speed = s.orig;
        this.slowed.delete(e);
      }
    }
  }

  dispose(): void {
    // 恢复被减速敌人的速度
    for (const [e, s] of this.slowed) e.speed = s.orig;
    this.slowed.clear();
    this.parts.charge.dispose();
    disposeObject(this.root);
  }
}
