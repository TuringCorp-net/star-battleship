// ============================================================
// 舰体构建 —— "开拓者"级巡逻舰（视觉文档第 1 章 1.1-1.6）
// 零外部资源：全部 THREE 基元 + ProcGen 材质/圆角盒工厂。
// 导出：MOUNT_POINTS（6 挂载点坐标表）、buildHull、getMountAnchor、
//       getHullAnim、updateHull（动画驱动，t=全局秒，每帧零 new）。
// ============================================================
import * as THREE from 'three';
import type { ProcGen } from '../core/contracts';

// ---------- 六挂载点坐标表（视觉文档 1.6，舰体局部坐标） ----------
export interface MountPointDef {
  id: number;
  pos: [number, number, number];
  label: string;
}

export const MOUNT_POINTS: MountPointDef[] = [
  { id: 1, pos: [0, 0.55, -1.55], label: '舰首' },
  { id: 2, pos: [-0.62, 0.55, -0.1], label: '中央左' },
  { id: 3, pos: [0.62, 0.55, -0.1], label: '中央右' },
  { id: 4, pos: [-1.02, 0.16, -0.25], label: '左翼' },
  { id: 5, pos: [1.02, 0.16, -0.25], label: '右翼' },
  { id: 6, pos: [0, 0.6, 1.15], label: '尾部' },
];

// ---------- 动画句柄（避免每帧遍历查找 mesh/材质） ----------
export interface HullAnim {
  /** 能量核心（emissive 呼吸，1.3） */
  coreMat: THREE.MeshStandardMaterial;
  /** 翼尖灯 x2（呼吸闪烁，1.4） */
  wingLights: { mat: THREE.MeshBasicMaterial; base: THREE.Color }[];
  /** 引擎内腔发光盘 x5（脉动，1.4/1.5） */
  engineGlows: { mat: THREE.MeshBasicMaterial; base: THREE.Color }[];
  /** 传感器顶球（旋转，1.2） */
  sensorBall: THREE.Object3D;
  /** 空挂载点基座环 x6（呼吸，1.6） */
  mountRings: { mat: THREE.MeshBasicMaterial; base: THREE.Color }[];
  /** 双管主炮口端面 x2（主武器闪光，1.2/1.8） */
  muzzleGlows: { mat: THREE.MeshBasicMaterial; base: THREE.Color }[];
  /** 主武器炮口锚点 (0,0.18,-2.15) */
  muzzle: THREE.Object3D;
  /** 动画相位（由 seed 派生，舰船间异步） */
  phase: number;
}

export const HULL_ANIM_KEY = 'hullAnim';

export function getHullAnim(group: THREE.Object3D): HullAnim {
  const anim = (group.userData as Record<string, unknown>)[HULL_ANIM_KEY] as HullAnim | undefined;
  if (!anim) throw new Error('ship/hull: HullAnim missing on group');
  return anim;
}

/** 舰体动画（t = 全局秒；纯函数，每帧零 new） */
export function updateHull(group: THREE.Object3D, t: number): void {
  const anim = getHullAnim(group);
  // 能量核心呼吸：emissiveIntensity 0.8~1.6，周期 3s（1.3）
  anim.coreMat.emissiveIntensity = 0.8 + 0.4 * Math.sin((t * Math.PI * 2) / 3 + anim.phase);
  // 翼尖灯呼吸：亮度 0.6~1.0，周期 0.5s（1.4）
  const wingK = 0.8 + 0.2 * Math.sin(t * Math.PI * 4 + anim.phase);
  for (const l of anim.wingLights) l.mat.color.copy(l.base).multiplyScalar(wingK);
  // 引擎内腔脉动：亮度 0.6~1.0，周期 0.4s（1.5）
  const engK = 0.8 + 0.2 * Math.sin(t * Math.PI * 5 + anim.phase);
  for (const e of anim.engineGlows) e.mat.color.copy(e.base).multiplyScalar(engK);
  // 空挂载点环呼吸：亮度 0.8~1.4，周期 1.5s（1.6）
  const ringK = 1.1 + 0.3 * Math.sin((t * Math.PI * 2) / 1.5 + anim.phase);
  for (const r of anim.mountRings) r.mat.color.copy(r.base).multiplyScalar(ringK);
  // 传感器顶球旋转：0.5 rad/s（1.2）
  anim.sensorBall.rotation.y = t * 0.5;
}

/**
 * 程序化构建完整舰体（视觉文档 1.2-1.5）+ 六挂载点基座（1.6）。
 * 同 seed 完全可复现（seed 仅用于动画相位偏移）。
 */
export function buildHull(proc: ProcGen, seed: number): THREE.Group {
  const root = new THREE.Group();
  root.name = 'playerShip';

  const phase = (seed % 6283) / 1000; // 0..2π，动画异步相位
  const matBody = proc.matBase('#ECEFF1', 0.65, 0.3);
  const matStruct = proc.matBase('#78909C', 0.7, 0.3);
  const matArmor = proc.matBase('#B0BEC5', 0.65, 0.35);
  const matDark = proc.matDark('#37474F');

  const wingLights: HullAnim['wingLights'] = [];
  const engineGlows: HullAnim['engineGlows'] = [];
  const muzzleGlows: HullAnim['muzzleGlows'] = [];

  // ---------- 1.2 舰首（驾驶舱 + 传感器 + 双管主炮口 + 护甲） ----------
  const canopyGeom = new THREE.SphereGeometry(0.42, 16, 12);
  const canopyMat = proc.matGlass('#80D8FF', 0.55, '#4FC3F7');
  canopyMat.emissiveIntensity = 0.2;
  const canopy = new THREE.Mesh(canopyGeom, canopyMat);
  canopy.position.set(0, 0.42, -1.85);
  canopy.scale.set(1, 0.65, 1.35);
  canopy.rotation.x = -0.209; // 前倾 12°（绕 X）
  root.add(canopy);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.025, 8, 20), proc.matGlow('#00E5FF'));
  rim.position.copy(canopy.position);
  rim.rotation.copy(canopy.rotation);
  root.add(rim);

  const sensorGroup = new THREE.Group();
  sensorGroup.position.set(0, 0.72, -2.0);
  const sensorPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 6), matDark);
  sensorPole.position.y = 0.06;
  sensorGroup.add(sensorPole);
  const sensorBall = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), proc.matGlow('#4FC3F7'));
  sensorBall.position.y = 0.16;
  sensorGroup.add(sensorBall);
  root.add(sensorGroup);

  // 双管主炮口（轴向 -Z；rotation.x=-π/2 使圆柱顶面朝 -Z）
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  muzzle.position.set(0, 0.18, -2.15);
  root.add(muzzle);
  for (const sx of [-0.12, 0.12]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.5, 10), matStruct);
    barrel.position.set(sx, 0, 0);
    barrel.rotation.x = -Math.PI / 2;
    muzzle.add(barrel);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.055, 10), proc.matGlow('#00E5FF'));
    disc.position.set(sx, 0, -0.25);
    disc.rotation.x = -Math.PI / 2;
    muzzle.add(disc);
    muzzleGlows.push({ mat: disc.material as THREE.MeshBasicMaterial, base: (disc.material as THREE.MeshBasicMaterial).color.clone() });
  }

  const bowArmor = new THREE.Mesh(proc.roundedBox(0.9, 0.28, 0.8), matArmor);
  bowArmor.position.set(0, 0.16, -1.75);
  root.add(bowArmor);

  // ---------- 1.3 中央舰体（主体 + 发光条带 + 能量核心 + 装甲板） ----------
  const body = new THREE.Mesh(proc.roundedBox(1.5, 0.45, 2.6), matBody);
  body.position.set(0, 0.12, -0.2);
  root.add(body);
  for (const sx of [-0.72, 0.72]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 2.2), proc.matGlow('#2979FF'));
    strip.position.set(sx, 0.32, -0.2);
    root.add(strip);
  }

  const coreMat = proc.matEmissive('#00E5FF', '#00E5FF', 1.2);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.16, 16), coreMat);
  core.rotation.x = -Math.PI / 2; // 轴向 Z
  core.position.set(0, 0.42, 0);
  root.add(core);
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.02, 8, 24), proc.matGlow('#4FC3F7'));
  coreRing.position.set(0, 0.42, 0);
  root.add(coreRing);
  const coreShroud = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), proc.matGlass('#80D8FF', 0.25));
  coreShroud.scale.set(1, 0.5, 1);
  coreShroud.position.set(0, 0.42, 0);
  root.add(coreShroud);
  for (const sx of [-0.45, 0.45]) {
    const plate = new THREE.Mesh(proc.roundedBox(0.5, 0.08, 0.9), matStruct);
    plate.position.set(sx, 0.28, 0.5);
    root.add(plate);
  }

  // ---------- 1.4 左右翼（后掠翼 + 翼尖条带/灯 + 副引擎） ----------
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 1.05, 0.02, -0.15);
    wing.rotation.y = (-side * Math.PI * 18) / 180; // 翼尖后掠 18°
    root.add(wing);
    const wingBody = new THREE.Mesh(proc.roundedBox(0.55, 0.18, 1.4), matBody);
    wing.add(wingBody);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 1.3), proc.matGlow('#00E5FF'));
    strip.position.set(side * 0.31, 0, 0);
    wing.add(strip);
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), proc.matGlow('#4FC3F7'));
    light.position.set(side * 0.36, 0.03, -0.4);
    wing.add(light);
    wingLights.push({ mat: light.material as THREE.MeshBasicMaterial, base: (light.material as THREE.MeshBasicMaterial).color.clone() });

    // 副引擎（轴向 Z，rotation.x=+π/2 使顶面朝 +Z 尾部）
    const sub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.3, 10), matDark);
    sub.position.set(side * 0.9, 0.05, 1.15);
    sub.rotation.x = Math.PI / 2;
    root.add(sub);
    const subGlow = new THREE.Mesh(new THREE.CircleGeometry(0.15, 10), proc.matGlow('#00E5FF'));
    subGlow.position.set(side * 0.9, 0.05, 1.3);
    subGlow.rotation.x = Math.PI / 2;
    root.add(subGlow);
    engineGlows.push({ mat: subGlow.material as THREE.MeshBasicMaterial, base: (subGlow.material as THREE.MeshBasicMaterial).color.clone() });
  }

  // ---------- 1.5 尾部引擎（双主引擎 + 外环 + 尾鳍 + 中央推进器） ----------
  for (const sx of [-0.5, 0.5]) {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.5, 12), matDark);
    eng.position.set(sx, 0.32, 1.65);
    eng.rotation.x = Math.PI / 2;
    root.add(eng);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.08, 12), proc.matGlow('#00E5FF'));
    inner.position.set(sx, 0.32, 1.9);
    inner.rotation.x = Math.PI / 2;
    root.add(inner);
    engineGlows.push({ mat: inner.material as THREE.MeshBasicMaterial, base: (inner.material as THREE.MeshBasicMaterial).color.clone() });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 8, 16), proc.matGlow('#2979FF'));
    ring.position.set(sx, 0.32, 1.9);
    root.add(ring);
  }
  for (const sx of [-0.7, 0.7]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.6), matStruct);
    fin.position.set(sx, 0.45, 1.55);
    root.add(fin);
  }
  const centerThr = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.35, 10), matDark);
  centerThr.position.set(0, 0.2, 1.85);
  centerThr.rotation.x = Math.PI / 2;
  root.add(centerThr);
  const centerGlow = new THREE.Mesh(new THREE.CircleGeometry(0.16, 10), proc.matGlow('#00E5FF'));
  centerGlow.position.set(0, 0.2, 2.025);
  centerGlow.rotation.x = Math.PI / 2;
  root.add(centerGlow);
  engineGlows.push({ mat: centerGlow.material as THREE.MeshBasicMaterial, base: (centerGlow.material as THREE.MeshBasicMaterial).color.clone() });

  // ---------- 1.6 六挂载点基座（锚点 + 基座盘 + 空槽光环） ----------
  const mountRings: HullAnim['mountRings'] = [];
  for (const mp of MOUNT_POINTS) {
    const anchor = new THREE.Object3D();
    anchor.name = `mount_${mp.id}`;
    anchor.position.set(mp.pos[0], mp.pos[1], mp.pos[2]);
    anchor.userData.mountId = mp.id;
    root.add(anchor);
    // 基座盘：锚点 y = 盘底面 → 盘心在锚点上方 0.05
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.1, 14), matDark);
    plate.position.y = 0.05;
    anchor.add(plate);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.02, 6, 18), proc.matGlow('#2979FF'));
    ring.position.y = 0.1;
    anchor.add(ring);
    mountRings.push({ mat: ring.material as THREE.MeshBasicMaterial, base: (ring.material as THREE.MeshBasicMaterial).color.clone() });
  }

  const anim: HullAnim = { coreMat, wingLights, engineGlows, sensorBall, mountRings, muzzleGlows, muzzle, phase };
  root.userData[HULL_ANIM_KEY] = anim;
  return root;
}

/** 按 id（1-6）取挂载点锚点 Object3D（炮塔挂载到锚点子级） */
export function getMountAnchor(group: THREE.Object3D, id: number): THREE.Object3D {
  let found: THREE.Object3D | null = null;
  group.traverse(o => {
    if (o.userData.mountId === id) found = o;
  });
  if (!found) throw new Error(`ship/hull: mount point ${id} not found`);
  return found;
}