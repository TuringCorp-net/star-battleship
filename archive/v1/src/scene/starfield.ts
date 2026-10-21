// ============================================================
// scene/starfield.ts — 两层 Points 星空（视觉文档 5.1）
// 远层 1500 颗 r80~120 size1.0 亮度0.4；近层 800 颗 r50~80
// size1.6 亮度0.8；白 70% / 淡蓝 20% / 淡暖 10%；球壳体积均匀分布；
// 正前方 -Z 15° 圆锥内剔除（弹道可读性）；视差系数近 0.1 / 远 0.02。
// 缓冲 Float32Array 预分配、Draw call 2、每帧零 new。
// ============================================================
import * as THREE from 'three';
import { mulberry32 } from '../core/contracts';

const FAR = { count: 1500, rMin: 80, rMax: 120, size: 1.0, bright: 0.4 };
const NEAR = { count: 800, rMin: 50, rMax: 80, size: 1.6, bright: 0.8 };
const STAR_COLORS = ['#FFFFFF', '#90CAF9', '#FFE0B2'] as const;
const PARALLAX = { near: 0.1, far: 0.02 };
// 正前方 -Z 方向 15° 圆锥剔除阈值（cos15° ≈ 0.9659）
const AVOID_CONE = Math.cos((15 * Math.PI) / 180);
const NODE_ROTATION = (2 * Math.PI) / 180; // 星图推进：每节点整体旋转 2°

export interface Starfield {
  group: THREE.Group;
  /** 视差：层位置 = cameraPos * 系数；cameraPos 传相机世界坐标 */
  update(_dt: number, cameraPos: THREE.Vector3): void;
  /** 节点推进：整体旋转 2°/节点表示换区（seed 固定，星空可复现） */
  setNode(n: number): void;
  dispose(): void;
}

export function createStarfield(seed = 1337): Starfield {
  const group = new THREE.Group();
  const far = buildLayer(seed, FAR);
  const near = buildLayer(seed + 1, NEAR);
  group.add(far, near);

  return {
    group,
    update(_dt: number, cameraPos: THREE.Vector3): void {
      far.position.copy(cameraPos).multiplyScalar(PARALLAX.far);
      near.position.copy(cameraPos).multiplyScalar(PARALLAX.near);
    },
    setNode(n: number): void {
      group.rotation.y = n * NODE_ROTATION;
    },
    dispose(): void {
      group.remove(far, near);
      far.geometry.dispose();
      near.geometry.dispose();
      (far.material as THREE.Material).dispose();
      (near.material as THREE.Material).dispose();
    },
  };
}

function buildLayer(seed: number, cfg: { count: number; rMin: number; rMax: number; size: number; bright: number }): THREE.Points {
  const rng = mulberry32(seed);
  const pos = new Float32Array(cfg.count * 3);
  const col = new Float32Array(cfg.count * 3);
  const c = new THREE.Color();
  const dir = new THREE.Vector3();
  let i3 = 0;
  for (let i = 0; i < cfg.count; i++) {
    // 均匀球面方向，剔除正前方 -Z 15° 圆锥（u < -cos15°）
    let u = 0, phi = 0;
    do {
      u = rng() * 2 - 1;
      phi = rng() * Math.PI * 2;
    } while (u < -AVOID_CONE);
    const s = Math.sqrt(1 - u * u);
    dir.set(s * Math.cos(phi), s * Math.sin(phi), u);
    // 球壳体积均匀半径
    const r = cfg.rMin + (cfg.rMax - cfg.rMin) * Math.cbrt(rng());
    pos[i3] = dir.x * r;
    pos[i3 + 1] = dir.y * r;
    pos[i3 + 2] = dir.z * r;
    // 颜色：白 70% / 淡蓝 20% / 淡暖 10%，亮度乘入颜色（r170 无 material.intensity）
    const pick = rng();
    const hex = pick < 0.7 ? STAR_COLORS[0] : pick < 0.9 ? STAR_COLORS[1] : STAR_COLORS[2];
    c.set(hex).multiplyScalar(cfg.bright);
    col[i3] = c.r;
    col[i3 + 1] = c.g;
    col[i3 + 2] = c.b;
    i3 += 3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: cfg.size,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; // 星星环绕相机，关闭视锥剔除避免闪没
  pts.renderOrder = -10;     // 最先绘制
  return pts;
}
