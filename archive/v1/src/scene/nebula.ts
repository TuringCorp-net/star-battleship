// ============================================================
// scene/nebula.ts — 3 张 Canvas 纹理星云远景（视觉文档 5.2）
// 平面 90x60 u，z = -150/-135/-120；色调随节点（青蓝→紫→橙红→
// 熔岩红）HSV 空间 2s 过渡；缓慢漂移 0.005 u/s + 纹理 scroll 0.001 u/s。
// 纹理为白底 + alpha 形状（整体 ≤0.3），运行时用 material.color 染色。
// Draw call 3。
// ============================================================
import * as THREE from 'three';
import { mulberry32 } from '../core/contracts';
import { createNebulaTexture } from '../procgen/texture';

// 节点色调表（0-based 节点 0..7）：主色 / 辅色（GDD 7.1）
const NODE_TINTS: [string, string][] = [
  ['#4FC3F7', '#1A237E'], // 0-2 青蓝
  ['#4FC3F7', '#1A237E'],
  ['#4FC3F7', '#1A237E'],
  ['#7C4DFF', '#4A148C'], // 3-4 紫
  ['#7C4DFF', '#4A148C'],
  ['#FF7043', '#BF360C'], // 5-6 橙红
  ['#FF7043', '#BF360C'],
  ['#FF5252', '#4E342E'], // 7 Boss 熔岩红
];

const PLANE_Z = [-150, -135, -120];
const PLANE_W = 90, PLANE_H = 60;
const DRIFT_SPEED = 0.005;   // u/s 横向漂移
const SCROLL_SPEED = 0.001;  // u/s 纹理滚动
const TRANSITION = 2.0;      // 色调过渡秒数
const MAX_NODE = NODE_TINTS.length - 1;

export interface Nebula {
  group: THREE.Group;
  /** 节点推进：目标色调 + 每节点随机漂移方向（2s HSV lerp 过渡） */
  setNode(n: number): void;
  update(dt: number): void;
  dispose(): void;
}

interface NebulaPlane {
  mesh: THREE.Mesh;
  tex: THREE.CanvasTexture;
  driftX: number;
}

export function createNebula(seed = 777): Nebula {
  const group = new THREE.Group();
  const rng = mulberry32(seed);
  const planes: NebulaPlane[] = [];
  for (let i = 0; i < PLANE_Z.length; i++) {
    const tex = createNebulaTexture(seed + i * 31);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: NODE_TINTS[0][0],
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_W, PLANE_H), mat);
    mesh.position.set(rng() * 12 - 6, 2 + rng() * 6, PLANE_Z[i]);
    mesh.rotation.y = (rng() - 0.5) * 0.3;
    mesh.frustumCulled = false;
    group.add(mesh);
    planes.push({ mesh, tex, driftX: (rng() - 0.5) * 2 * DRIFT_SPEED });
  }

  // 预分配颜色与 HSL 容器（每帧零 new）
  const from = new THREE.Color(NODE_TINTS[0][0]);
  const to = new THREE.Color(NODE_TINTS[0][0]);
  const cur = new THREE.Color(NODE_TINTS[0][0]);
  const h1 = { h: 0, s: 0, l: 0 };
  const h2 = { h: 0, s: 0, l: 0 };
  let t = 0;
  let transitioning = false;
  let node = 0;

  const lerpHue = (a: number, b: number): number => {
    let d = b - a;
    if (d > 0.5) d -= 1;
    else if (d < -0.5) d += 1;
    return d;
  };

  const easeInOut = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

  return {
    group,
    setNode(n: number): void {
      node = Math.max(0, Math.min(MAX_NODE, Math.floor(n)));
      from.copy(cur);
      to.set(NODE_TINTS[node][0]);
      t = 0;
      transitioning = true;
      // 每节点随机漂移方向（seed 派生，可复现）
      const dr = mulberry32(seed + node * 131);
      for (const p of planes) p.driftX = (dr() - 0.5) * 2 * DRIFT_SPEED;
    },
    update(dt: number): void {
      if (transitioning) {
        t += dt;
        const k = Math.min(t / TRANSITION, 1);
        const e = easeInOut(k);
        from.getHSL(h1);
        to.getHSL(h2);
        cur.setHSL(
          h1.h + lerpHue(h1.h, h2.h) * e,
          h1.s + (h2.s - h1.s) * e,
          h1.l + (h2.l - h1.l) * e,
        );
        if (k >= 1) transitioning = false;
      }
      for (const p of planes) {
        p.mesh.position.x += p.driftX * dt;
        p.tex.offset.x = (p.tex.offset.x + SCROLL_SPEED * dt) % 1;
        (p.mesh.material as THREE.MeshBasicMaterial).color.copy(cur);
      }
    },
    dispose(): void {
      group.clear();
      for (const p of planes) {
        p.tex.dispose();
        (p.mesh.geometry as THREE.BufferGeometry).dispose();
        (p.mesh.material as THREE.Material).dispose();
      }
    },
  };
}
