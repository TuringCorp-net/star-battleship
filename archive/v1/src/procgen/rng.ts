// ============================================================
// procgen/rng.ts — 可复现随机与 value noise（视觉文档 0.3.1）
// mulberry32 已在 contracts.ts 提供，此处直接复用，不再重复实现。
// ============================================================
import { mulberry32 } from '../core/contracts';

export { mulberry32 };

// 整数格点哈希 → [0,1)。确定性、零分配（value noise 的格点值来源；
// 同 seed + 同格点永远同值，保证几何/纹理完全可复现）。
function hash2(ix: number, iy: number, seed: number): number {
  let h = (seed >>> 0) ^ Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

// 单八度 value noise：格点值双线性插值，smoothstep 过渡
function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  const u = smoothstep(fx), v = smoothstep(fy);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * 分形 value noise，默认 3 八度：freq 4/8/16、幅度 1/0.5/0.25
 * （lacunarity 2、gain 0.5，视觉文档 0.3.1）。返回 [0,1)。
 * 同 (x, y, seed) 完全可复现。
 */
export function noise2D(x: number, y: number, seed: number): number {
  let amp = 1, freq = 4, sum = 0, norm = 0;
  for (let i = 0; i < 3; i++) {
    sum += valueNoise(x * freq, y * freq, seed + i * 1013) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}
