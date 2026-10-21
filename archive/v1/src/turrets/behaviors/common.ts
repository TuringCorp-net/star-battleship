// ============================================================
// turrets/behaviors/common.ts — 炮塔共享件
// 锁敌辅助（GDD 5.3）：最近 / 高价值 / 敌群中心 / 射线首个敌人 /
// 穿透光束线扫；充能环（视觉文档 2.0 通用充能视觉：4 段环逆时针扫过）；
// 通用底座（基座盘 + 旋转结构 + 充能环）。
// 纪律：模块级预分配向量，每帧零 new。
// ============================================================
import * as THREE from 'three';
import type { BattleWorld, EnemyEntity, EventBus, ProcGen } from '../../core/contracts';
import type { ProjectileSystem } from '../projectiles';
import type { TurretStats } from '../registry';

/** 炮塔共享上下文（TurretSystem 每帧填充，复用同一对象） */
export interface TurretContext {
  world: BattleWorld;
  events: EventBus;
  proc: ProcGen;
  proj: ProjectileSystem;
  mountId: number;
  time: number;
}

/** 炮塔行为接口（root 挂到挂载点锚点；attach 供无人机等需要锚点的行为使用） */
export interface TurretBehavior {
  readonly root: THREE.Object3D;
  attach?(anchor: THREE.Object3D): void;
  update(dt: number, ctx: TurretContext, stats: TurretStats): void;
  dispose(): void;
}

// ---- 模块级预分配（每帧零 new） ----
const _dir = new THREE.Vector3();
const _toE = new THREE.Vector3();
const _center = new THREE.Vector3();

/** 遮挡检测：pos → target 之间是否有其他敌人挡路（与 world 的 isBlocked 同规则） */
export function isBlockedBy(world: BattleWorld, pos: THREE.Vector3, target: EnemyEntity): boolean {
  _dir.copy(target.root.position).sub(pos);
  const dist = _dir.length();
  if (dist < 0.01) return false;
  _dir.multiplyScalar(1 / dist);
  for (const e of world.enemies) {
    if (e === target || !e.alive) continue;
    _toE.copy(e.root.position).sub(pos);
    const t = _toE.dot(_dir);
    if (t <= 0.2 || t >= dist - 0.2) continue;
    const lateral = _toE.lengthSq() - t * t;
    const r = e.radius + 0.25;
    if (lateral < r * r) return true;
  }
  return false;
}

/** 最近目标（排除指定敌人；多目标压制用，GDD 5.6 弹幕风暴） */
export function queryTargetExcluding(world: BattleWorld, pos: THREE.Vector3, maxDist: number,
                                     exclude: EnemyEntity | null): EnemyEntity | null {
  let best: EnemyEntity | null = null;
  let bestD = maxDist;
  for (const e of world.enemies) {
    if (!e.alive || e === exclude) continue;
    const d = pos.distanceTo(e.root.position);
    if (d > bestD) continue;
    if (isBlockedBy(world, pos, e)) continue;
    best = e;
    bestD = d;
  }
  return best;
}

/** 高价值目标（精英/Boss 优先，射程内未被遮挡；导弹塔，GDD 5.3） */
export function queryHighestValue(world: BattleWorld, pos: THREE.Vector3, maxDist: number): EnemyEntity | null {
  let best: EnemyEntity | null = null;
  let bestScore = -1;
  let bestD = maxDist;
  for (const e of world.enemies) {
    if (!e.alive) continue;
    const d = pos.distanceTo(e.root.position);
    if (d > bestD) continue;
    if (isBlockedBy(world, pos, e)) continue;
    const score = e.elite ? 1000 : 1;
    if (score > bestScore || (score === bestScore && d < bestD)) {
      best = e;
      bestScore = score;
      bestD = d;
    }
  }
  return best;
}

/** 敌群中心（防空炮，GDD 5.3：瞄准敌群中心不追踪单体；返回的向量是共享量，须立即复制） */
export function queryAreaCenter(world: BattleWorld, pos: THREE.Vector3, maxDist: number): THREE.Vector3 | null {
  const list = world.queryArea(pos, maxDist);
  if (list.length === 0) return null;
  _center.set(0, 0, 0);
  for (const e of list) _center.add(e.root.position);
  _center.multiplyScalar(1 / list.length);
  return _center;
}

/** 射线首个命中敌人（激光散射束用） */
export function raycastFirstEnemy(world: BattleWorld, from: THREE.Vector3, dir: THREE.Vector3,
                                  maxDist: number): EnemyEntity | null {
  let best: EnemyEntity | null = null;
  let bestT = maxDist;
  for (const e of world.enemies) {
    if (!e.alive) continue;
    _toE.copy(e.root.position).sub(from);
    const t = _toE.dot(dir);
    if (t <= 0.1 || t >= bestT) continue;
    const lateral = _toE.lengthSq() - t * t;
    const r = e.radius + 0.15;
    if (lateral < r * r) { best = e; bestT = t; }
  }
  return best;
}

/** 光束线扫伤害（激光穿透：伤害路径上所有敌人；返回命中数） */
export function beamLineDamage(world: BattleWorld, from: THREE.Vector3, dir: THREE.Vector3, maxLen: number,
                               dmg: number, kind: 'normal' | 'pierce', exclude: EnemyEntity | null): number {
  let hits = 0;
  for (const e of world.enemies) {
    if (!e.alive || e === exclude) continue;
    _toE.copy(e.root.position).sub(from);
    const t = _toE.dot(dir);
    if (t <= 0.2 || t >= maxLen) continue;
    const lateral = _toE.lengthSq() - t * t;
    const r = e.radius + 0.25;
    if (lateral < r * r) {
      e.takeDamage(dmg, { from: _center.copy(from), kind });
      hits++;
    }
  }
  return hits;
}

/** 充能环：4 段 90° 弧，充能进度逆时针扫过；完成时整环金色高亮（视觉文档 2.0） */
export class ChargeRing {
  readonly group = new THREE.Group();
  private segs: THREE.Mesh[] = [];
  private mats: THREE.MeshBasicMaterial[] = [];
  private geom: THREE.BufferGeometry;
  private _from = new THREE.Color();
  private _to = new THREE.Color();
  private _full = new THREE.Color();
  private _c = new THREE.Color();

  constructor(proc: ProcGen, radius = 0.24, color = '#00E5FF', lowColor = '#FF5252', fullColor = '#FFD54F') {
    this.geom = new THREE.TorusGeometry(radius, 0.018, 6, 10, Math.PI / 2);
    this._from.set(lowColor);
    this._to.set(color);
    this._full.set(fullColor);
    for (let i = 0; i < 4; i++) {
      const mat = proc.matGlow(color);
      mat.transparent = true;
      const m = new THREE.Mesh(this.geom, mat);
      m.rotation.y = i * (Math.PI / 2);
      this.group.add(m);
      this.segs.push(m);
      this.mats.push(mat);
    }
  }

  /** p: 充能进度 0..1；active=false = 待机（全暗） */
  update(p: number, active: boolean): void {
    const prog = Math.max(0, Math.min(1, p));
    if (!active) {
      this._c.copy(this._from).multiplyScalar(0.5);
      for (let i = 0; i < 4; i++) {
        this.mats[i].color.copy(this._c);
        this.mats[i].opacity = 0.12;
      }
      return;
    }
    const lit = Math.ceil(prog * 4);
    this._c.copy(this._from).lerp(this._to, prog);
    if (prog >= 1) this._c.copy(this._full);
    this._c.multiplyScalar(prog >= 1 ? 1.6 : 1.0);
    for (let i = 0; i < 4; i++) {
      this.mats[i].color.copy(this._c);
      this.mats[i].opacity = i < lit ? 0.95 : 0.12;
    }
  }

  dispose(): void {
    this.geom.dispose();
    this.group.removeFromParent();
  }
}

/** 通用底座（视觉文档 2.0）：基座盘 + 充能环 + Y 轴旋转结构 */
export interface TurretParts {
  root: THREE.Group;
  rotator: THREE.Group;   // Y 轴旋转（朝向目标）
  charge: ChargeRing;
}

export function buildTurretBase(proc: ProcGen): TurretParts {
  const root = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.18, 14), proc.matDark('#37474F'));
  base.position.y = 0.09;
  root.add(base);
  const charge = new ChargeRing(proc, 0.24);
  charge.group.position.y = 0.2;
  root.add(charge.group);
  const rotator = new THREE.Group();
  root.add(rotator);
  return { root, rotator, charge };
}

// ---- 朝向辅助（模型 -Z 为炮口方向，与舰体一致） ----
export const DEG = Math.PI / 180;

/** 目标偏航角（-Z 朝向目标） */
export function yawToTarget(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

/** 带最大角速度的平滑偏航（返回当前偏航角） */
export function yawTo(rotator: THREE.Object3D, yawTarget: number, maxSpeed: number, dt: number): number {
  let cur = rotator.rotation.y;
  let diff = yawTarget - cur;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  const step = maxSpeed * dt;
  if (Math.abs(diff) <= step) cur = yawTarget;
  else cur += Math.sign(diff) * step;
  rotator.rotation.y = cur;
  return cur;
}

/** 带最大角速度 + 限位的平滑俯仰（pitch 组原点即俯仰轴） */
export function pitchTo(pitch: THREE.Object3D, target: number, maxSpeed: number, min: number, max: number, dt: number): number {
  let cur = pitch.rotation.x;
  const t = Math.max(min, Math.min(max, target));
  let diff = t - cur;
  const step = maxSpeed * dt;
  if (Math.abs(diff) <= step) cur = t;
  else cur += Math.sign(diff) * step;
  pitch.rotation.x = cur;
  return cur;
}

/** 遍历释放几何 + 从场景/父级移除（材质归 procgen 所有，不释放） */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry) m.geometry.dispose();
  });
  root.removeFromParent();
}

