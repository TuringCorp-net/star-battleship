// ============================================================
// procgen/texture.ts — Canvas 256x256 程序化纹理（视觉文档 0.3.2）
// 五步生成法：基色径向渐变 → 3 层噪声斑块 → 类型化细节 → wrap → 缓存
// 缓存 key = kind + seed + palette.join（斜杠分隔防碰撞）。
// 另提供 nebula（5.2）/ planet（5.3）两类场景纹理工厂，scene/ 复用。
// ============================================================
import * as THREE from 'three';
import { mulberry32 } from '../core/contracts';
import { noise2D } from './rng';

export type TextureKind = 'crack' | 'crater' | 'stripes' | 'organic';

const SIZE = 256;
const cache = new Map<string, CachedTex>();

interface CachedTex {
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
}

function keyOf(kind: string, seed: number, palette: string[]): string {
  return kind + '/' + seed + '/' + palette.join('/');
}

function makeCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('procgen/texture: 2d context unavailable');
  return [canvas, ctx];
}

function withAlpha(hex: string, a: number): string {
  const c = new THREE.Color(hex);
  return 'rgba(' + Math.round(c.r * 255) + ',' + Math.round(c.g * 255) + ',' + Math.round(c.b * 255) + ',' + a + ')';
}

// 3 层半透明噪声斑块：octave 4/8/16，alpha 0.08/0.12/0.16，dark/light 交替
function drawNoiseBlotches(ctx: CanvasRenderingContext2D, rng: () => number, dark: string, light: string, alphas: number[]): void {
  const cell0 = SIZE / 4;
  for (let oct = 0; oct < alphas.length; oct++) {
    const cell = cell0 / Math.pow(2, oct);
    const cols = Math.ceil(SIZE / cell);
    const alpha = alphas[oct];
    for (let iy = 0; iy < cols; iy++) {
      for (let ix = 0; ix < cols; ix++) {
        const col = (ix + iy) % 2 === 0 ? dark : light;
        const jx = ix * cell + rng() * cell * 0.5;
        const jy = iy * cell + rng() * cell * 0.5;
        const r = cell * (0.55 + rng() * 0.4);
        const g = ctx.createRadialGradient(jx, jy, 0, jx, jy, r);
        g.addColorStop(0, withAlpha(col, alpha));
        g.addColorStop(1, withAlpha(col, 0));
        ctx.fillStyle = g;
        ctx.fillRect(jx - r, jy - r, r * 2, r * 2);
      }
    }
  }
}

// 陨坑：径向渐变 暗→亮环（5.2/5.3 复用）
function drawCraters(ctx: CanvasRenderingContext2D, rng: () => number, count: number, dark: string, light: string): void {
  for (let i = 0; i < count; i++) {
    const cx = 24 + rng() * (SIZE - 48);
    const cy = 24 + rng() * (SIZE - 48);
    const r = 8 + rng() * 20;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, withAlpha(dark, 0.5));
    g.addColorStop(0.7, withAlpha(dark, 0.22));
    g.addColorStop(0.85, withAlpha(light, 0.35)); // 亮环
    g.addColorStop(1, withAlpha(dark, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function toTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------- 0.3.2 五步生成法 ----------
// palette: [base, edge, dark, light, line, glow]
function makeCanvasTexture(kind: TextureKind, seed: number, palette: string[]): CachedTex {
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas();
  const base = palette[0] ?? '#888888';
  const edge = palette[1] ?? '#222222';
  const dark = palette[2] ?? '#222222';
  const light = palette[3] ?? '#cccccc';
  const line = palette[4] ?? '#000000';
  const glow = palette[5] ?? '#ffffff';

  // 2. 基色：径向渐变 中心 base -> 边缘 edge
  const g = ctx.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE * 0.707);
  g.addColorStop(0, base);
  g.addColorStop(1, edge);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // 3. 噪声叠加：3 层半透明斑块
  drawNoiseBlotches(ctx, rng, dark, light, [0.08, 0.12, 0.16]);

  // 4. 类型化细节
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (kind === 'crack') {
    // 2~4 条随机折线（线宽 2~3px，色 line，末端变细）+ 1~2 条亮色分支（glow）
    const cracks = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < cracks; i++) {
      let x = rng() * SIZE, y = rng() * SIZE;
      let ang = rng() * Math.PI * 2;
      const nSeg = 3 + Math.floor(rng() * 3);
      const p = new Path2D();
      p.moveTo(x, y);
      for (let s = 0; s < nSeg; s++) {
        const len = 12 + rng() * 14;
        ang += (rng() - 0.5) * 1.2;
        x += Math.cos(ang) * len;
        y += Math.sin(ang) * len;
        p.lineTo(x, y);
      }
      // 末端变细：同路径三段递减线宽
      ctx.strokeStyle = line;
      ctx.globalAlpha = 0.55; ctx.lineWidth = 3; ctx.stroke(p);
      ctx.globalAlpha = 0.8;  ctx.lineWidth = 2; ctx.stroke(p);
      ctx.globalAlpha = 1;    ctx.lineWidth = 1; ctx.stroke(p);
      // 亮色分支
      if (rng() < 0.7) {
        const bp = new Path2D();
        bp.moveTo(x, y);
        const blen = 8 + rng() * 12;
        bp.lineTo(x + Math.cos(ang + 0.6) * blen, y + Math.sin(ang + 0.6) * blen);
        ctx.strokeStyle = glow;
        ctx.globalAlpha = 0.6; ctx.lineWidth = 1.5; ctx.stroke(bp);
      }
      ctx.globalAlpha = 1;
    }
  } else if (kind === 'crater') {
    // 2~5 个暗圆斑（radialGradient 暗→亮环，半径 8~28px）
    drawCraters(ctx, rng, 2 + Math.floor(rng() * 4), dark, light);
  } else if (kind === 'stripes') {
    // 3~6 条平行线（宽 4~8px，line/glow 交替），随机方向
    const n = 3 + Math.floor(rng() * 4);
    const ang = rng() * Math.PI;
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const off = rng() * SIZE;
    const spacing = 14 + rng() * 10;
    const perp = ang + Math.PI / 2;
    const half = SIZE * 1.5;
    for (let i = 0; i < n; i++) {
      const d = off + i * spacing;
      const cx = cos * d, cy = sin * d;
      ctx.strokeStyle = withAlpha(i % 2 === 0 ? line : glow, 0.7);
      ctx.lineWidth = 4 + rng() * 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(perp) * half, cy + Math.sin(perp) * half);
      ctx.lineTo(cx - Math.cos(perp) * half, cy - Math.sin(perp) * half);
      ctx.stroke();
    }
  } else if (kind === 'organic') {
    // 2~3 个半透明同心起伏环（半径用 noise2D 调制，做出甲壳起伏感）
    const n = 2 + Math.floor(rng() * 2);
    for (let i = 0; i < n; i++) {
      const cx = 40 + rng() * (SIZE - 80);
      const cy = 40 + rng() * (SIZE - 80);
      const rings = 3 + Math.floor(rng() * 3);
      for (let k = 1; k <= rings; k++) {
        const R = (k / rings) * (26 + rng() * 18);
        const wav = 3 + rng() * 4;
        const segs = 48;
        ctx.strokeStyle = withAlpha(k % 2 === 0 ? dark : light, 0.18);
        ctx.lineWidth = 3 + rng() * 3;
        ctx.beginPath();
        for (let a = 0; a <= segs; a++) {
          const th = (a / segs) * Math.PI * 2;
          const rr = R + (noise2D(Math.cos(th) * 2 + k * 1.7, Math.sin(th) * 2 + k * 0.9, seed) - 0.5) * wav;
          const px = cx + Math.cos(th) * rr;
          const py = cy + Math.sin(th) * rr;
          if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
  }

  // 5. wrap + colorSpace，返回 { texture, canvas }
  const texture = toTexture(canvas);
  return { texture, canvas };
}

function getOrCreate(kind: TextureKind, seed: number, palette: string[]): CachedTex {
  const key = keyOf(kind, seed, palette);
  let entry = cache.get(key);
  if (!entry) {
    entry = makeCanvasTexture(kind, seed, palette);
    cache.set(key, entry);
  }
  return entry;
}

/** ProcGen.texture 实现：返回缓存的 CanvasTexture */
export function createTexture(kind: TextureKind, seed: number, palette: string[]): THREE.CanvasTexture {
  return getOrCreate(kind, seed, palette).texture;
}

/** 取同 key 的 canvas（UI 缩略图复用，0.3.2 约定） */
export function getTextureCanvas(kind: TextureKind, seed: number, palette: string[]): HTMLCanvasElement {
  return getOrCreate(kind, seed, palette).canvas;
}

// ---------- 5.2 星云纹理（白色底 + alpha 形状，运行时由 material.color 染色） ----------
export function createNebulaTexture(seed: number): THREE.CanvasTexture {
  const key = 'nebula/' + seed;
  const hit = cache.get(key);
  if (hit) return hit.texture;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas();
  ctx.clearRect(0, 0, SIZE, SIZE); // 透明底

  // 2~3 团径向渐变（中心 alpha 0.25 → 0）
  const blobs = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < blobs; i++) {
    const cx = SIZE * (0.25 + rng() * 0.5);
    const cy = SIZE * (0.25 + rng() * 0.5);
    const r = SIZE * (0.25 + rng() * 0.25);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.25)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.10)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  // 噪声斑块 3 层 alpha 0.06/0.08/0.1
  drawNoiseBlotches(ctx, rng, '#ffffff', '#ffffff', [0.06, 0.08, 0.1]);
  // 2~3 条细丝（线宽 2，alpha 0.05，随机曲线）
  const fila = 2 + Math.floor(rng() * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 2;
  for (let i = 0; i < fila; i++) {
    let x = rng() * SIZE, y = rng() * SIZE;
    let ang = rng() * Math.PI * 2;
    const nSeg = 6 + Math.floor(rng() * 5);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < nSeg; s++) {
      ang += (rng() - 0.5) * 0.9;
      const len = 8 + rng() * 14;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const texture = toTexture(canvas);
  cache.set(key, { texture, canvas });
  return texture;
}

// ---------- 5.3 行星纹理（基色渐变 + 大陆斑块 + 环形山 + 极冠） ----------
export function createPlanetTexture(seed: number, main: string, accent: string): THREE.CanvasTexture {
  const key = 'planet/' + seed + '/' + main + '/' + accent;
  const hit = cache.get(key);
  if (hit) return hit.texture;
  const rng = mulberry32(seed);
  const [canvas, ctx] = makeCanvas();

  // 基色：径向渐变 main -> accent（偏下方高光）
  const g = ctx.createRadialGradient(SIZE / 2, SIZE * 0.55, SIZE * 0.05, SIZE / 2, SIZE * 0.55, SIZE * 0.75);
  g.addColorStop(0, main);
  g.addColorStop(1, accent);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // 大陆斑块：3~5 团噪声斑（亮化色调）
  const land = new THREE.Color(main).lerp(new THREE.Color('#ffffff'), 0.35);
  const landStr = land.getStyle();
  const blobs = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < blobs; i++) {
    const cx = rng() * SIZE;
    const cy = SIZE * (0.2 + rng() * 0.7);
    const r = 24 + rng() * 42;
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    bg.addColorStop(0, withAlpha(landStr, 0.55));
    bg.addColorStop(0.7, withAlpha(landStr, 0.25));
    bg.addColorStop(1, withAlpha(landStr, 0));
    ctx.fillStyle = bg;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  // 环形山：5~8 个
  drawCraters(ctx, rng, 5 + Math.floor(rng() * 4), '#1a2a3a', landStr);

  // 极冠：顶部 15% 白色渐变
  const pg = ctx.createLinearGradient(0, 0, 0, SIZE * 0.35);
  pg.addColorStop(0, 'rgba(255,255,255,0.9)');
  pg.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  pg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = pg;
  ctx.fillRect(0, 0, SIZE, SIZE * 0.35);

  const texture = toTexture(canvas);
  cache.set(key, { texture, canvas });
  return texture;
}

/** 清空纹理缓存（重开一局或测试用） */
export function clearTextureCache(): void {
  for (const e of cache.values()) e.texture.dispose();
  cache.clear();
}
