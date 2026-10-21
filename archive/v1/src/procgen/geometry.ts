// ============================================================
// procgen/geometry.ts — 低多边形基础体（视觉文档 0.3.1）
// roundedBox：顶点圆角；lumpySphere：顶点扰动；capsule：胶囊。
// 全部在构建期完成，运行期零分配。
// ============================================================
import * as THREE from 'three';
import { mulberry32 } from '../core/contracts';
import { noise2D } from './rng';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * 圆角长方体：把 BoxGeometry 顶点投影到"内盒 + 半径 r 球面"，
 * 面心保持平面、棱边圆弧、角点球面（r = 最小边长 * 0.18）。
 */
export function roundedBox(w: number, h: number, d: number, seg = 3): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const minDim = Math.min(w, h, d);
  const r = Math.min(minDim * 0.18, minDim / 2 - 1e-4);
  const hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = clamp(x, -hw, hw), ny = clamp(y, -hh, hh), nz = clamp(z, -hd, hd);
    const dx = x - nx, dy = y - ny, dz = z - nz;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len > 1e-6) {
      const s = r / len;
      pos.setXYZ(i, nx + dx * s, ny + dy * s, nz + dz * s);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * 顶点扰动球：p += normal * (noise2D(p.x*f + ox, p.y*f + oy, seed) - 0.5) * amp
 * （视觉文档 0.3.1 通用扰动式；ox/oy 由 seed 派生，避免噪声轴对齐）。
 */
export function lumpySphere(
  radius: number, segX: number, segY: number,
  seed: number, freq: number, amp: number,
): THREE.SphereGeometry {
  const geo = new THREE.SphereGeometry(radius, segX, segY);
  const rng = mulberry32(seed);
  const ox = rng() * 1000, oy = rng() * 1000;
  const pos = geo.attributes.position;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    n.set(x, y, z).normalize();
    const d = noise2D(x * freq + ox, y * freq + oy, seed) - 0.5;
    pos.setXYZ(i, x + n.x * d * amp, y + n.y * d * amp, z + n.z * d * amp);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 胶囊（r170 CapsuleGeometry：radius, length, capSegments, radialSegments） */
export function capsule(r: number, len: number, seg = 6): THREE.CapsuleGeometry {
  return new THREE.CapsuleGeometry(r, len, seg, seg * 2);
}
