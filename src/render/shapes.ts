// 矢量造型：所有舰船/敌人/炮塔由多边形拼成（暗色填充 + 亮边 = 霓虹蓝图）
// 每个物体合并成两层几何：实色层（填充+轮廓）与加色层（肋线/裂纹/灯光），控制 draw call。
import * as THREE from 'three';
import { C, shade } from './palette';
import { glowTexture } from './textures';
import { mulberry32 } from '../core/rng';

export type Pt = [number, number];
type RGB = readonly [number, number, number];

const TAU = Math.PI * 2;

// ---------------- 颜色 ----------------
const colorCache = new Map<string, RGB>();
function rgb(hex: string): RGB {
  let c = colorCache.get(hex);
  if (!c) {
    const col = new THREE.Color(hex);
    c = [col.r, col.g, col.b];
    colorCache.set(hex, c);
  }
  return c;
}

// ---------------- 顶点缓冲构建器 ----------------
class VG {
  readonly pos: number[] = [];
  readonly col: number[] = [];

  private vert(x: number, y: number, z: number, c: RGB, a: number): void {
    this.pos.push(x, y, z);
    this.col.push(c[0], c[1], c[2], a);
  }

  tri(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, color: string, alpha = 1, z = 0): void {
    const c = rgb(color);
    this.vert(ax, ay, z, c, alpha);
    this.vert(bx, by, z, c, alpha);
    this.vert(cx, cy, z, c, alpha);
  }

  quad(a: Pt, b: Pt, c: Pt, d: Pt, color: string, alpha = 1, z = 0): void {
    this.tri(a[0], a[1], b[0], b[1], c[0], c[1], color, alpha, z);
    this.tri(a[0], a[1], c[0], c[1], d[0], d[1], color, alpha, z);
  }

  poly(points: Pt[], color: string, alpha = 1, z = 0): void {
    if (points.length < 3) return;
    const contour: THREE.Vector2[] = points.map(([x, y]) => new THREE.Vector2(x, y));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const c = rgb(color);
    for (const f of faces) {
      for (const i of f) this.vert(points[i][0], points[i][1], z, c, alpha);
    }
  }

  stroke(points: Pt[], width: number, color: string, alpha = 1, z = 0, closed = false): void {
    const hw = Math.max(0.05, width * 0.5);
    const list: Pt[] = closed ? [...points, points[0]] : points;
    for (let i = 0; i < list.length - 1; i++) {
      const [x1, y1] = list[i];
      const [x2, y2] = list[i + 1];
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 1e-5) continue;
      const nx = (-dy / len) * hw, ny = (dx / len) * hw;
      this.quad([x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny], color, alpha, z);
    }
    // 圆角接头（避免锐角处出现缺口）
    for (const [x, y] of points) this.disc(x, y, hw * 0.9, color, alpha, z, 6);
  }

  disc(cx: number, cy: number, r: number, color: string, alpha = 1, z = 0, seg = 12): void {
    const c = rgb(color);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU;
      const a1 = ((i + 1) / seg) * TAU;
      this.vert(cx, cy, z, c, alpha);
      this.vert(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, z, c, alpha);
      this.vert(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, z, c, alpha);
    }
  }

  band(cx: number, cy: number, r0: number, r1: number, color: string, alpha = 1, z = 0, seg = 40, a0 = 0, a1 = TAU): void {
    const step = (a1 - a0) / seg;
    for (let i = 0; i < seg; i++) {
      const t0 = a0 + i * step;
      const t1 = t0 + step;
      this.quad(
        [cx + Math.cos(t0) * r0, cy + Math.sin(t0) * r0],
        [cx + Math.cos(t1) * r0, cy + Math.sin(t1) * r0],
        [cx + Math.cos(t1) * r1, cy + Math.sin(t1) * r1],
        [cx + Math.cos(t0) * r1, cy + Math.sin(t0) * r1],
        color, alpha, z,
      );
    }
  }

  arc(cx: number, cy: number, r: number, a0: number, a1: number, width: number, color: string, alpha = 1, z = 0, seg = 18): void {
    const pts: Pt[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (a1 - a0) * (i / seg);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    this.stroke(pts, width, color, alpha, z, false);
  }

  dashes(cx: number, cy: number, r: number, count: number, frac: number, width: number, color: string, alpha = 1, z = 0, a0 = 0, a1 = TAU): void {
    const step = (a1 - a0) / count;
    for (let i = 0; i < count; i++) {
      const s = a0 + i * step;
      this.arc(cx, cy, r, s, s + step * frac, width, color, alpha, z, 3);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4));
    return g;
  }
}

// ---------------- 共享材质 ----------------
let solidRef: THREE.MeshBasicMaterial | null = null;
function solidMat(): THREE.MeshBasicMaterial {
  if (!solidRef) solidRef = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  return solidRef;
}

let fadeRef: THREE.MeshBasicMaterial | null = null;
function fadeMat(): THREE.MeshBasicMaterial {
  if (!fadeRef) {
    fadeRef = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
  }
  return fadeRef;
}

let addRef: THREE.MeshBasicMaterial | null = null;
function addMat(): THREE.MeshBasicMaterial {
  if (!addRef) {
    addRef = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }
  return addRef;
}

function fillMesh(vg: VG, fade = false): THREE.Mesh {
  const m = new THREE.Mesh(vg.geometry(), fade ? fadeMat() : solidMat());
  m.renderOrder = 0;
  return m;
}

function addMesh(vg: VG): THREE.Mesh {
  const m = new THREE.Mesh(vg.geometry(), addMat());
  m.renderOrder = 1;
  return m;
}

function assemble(g: THREE.Group, s: VG, a: VG): THREE.Group {
  if (s.pos.length) g.add(fillMesh(s));
  if (a.pos.length) g.add(addMesh(a));
  return g;
}

// ---------------- 几何辅助 ----------------
function centroid(points: Pt[]): Pt {
  let x = 0, y = 0;
  for (const p of points) { x += p[0]; y += p[1]; }
  return [x / points.length, y / points.length];
}

function scalePoly(points: Pt[], k: number): Pt[] {
  const [cx, cy] = centroid(points);
  return points.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k] as Pt);
}

function translatePoly(points: Pt[], dx: number, dy: number): Pt[] {
  return points.map(([x, y]) => [x + dx, y + dy] as Pt);
}

function mirrorX(points: Pt[]): Pt[] {
  return points.map(([x, y]) => [-x, y] as Pt);
}

function jagged(seed: number, r: number, n: number, amp: number): Pt[] {
  const rnd = mulberry32(seed);
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * TAU + (rnd() - 0.5) * 0.14;
    const rr = r * (1 - amp + rnd() * amp * 2);
    pts.push([Math.cos(ang) * rr, Math.sin(ang) * rr]);
  }
  return pts;
}

function blobPoints(seed: number, r: number, n: number, lobes: number, amp: number): Pt[] {
  const rnd = mulberry32(seed);
  const ph1 = rnd() * TAU;
  const ph2 = rnd() * TAU;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const rr = r * (1 + Math.sin(a * lobes + ph1) * amp + Math.sin(a * (lobes + 2) + ph2) * amp * 0.45);
    out.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  return out;
}

function ellipsePts(rx: number, ry: number, seg = 24, rot = 0, cx = 0, cy = 0): Pt[] {
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const out: Pt[] = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU;
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    out.push([cx + x * cr - y * sr, cy + x * sr + y * cr]);
  }
  return out;
}

function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt, steps = 8): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const it = 1 - t;
    const a = it * it * it, b = 3 * it * it * t, c = 3 * it * t * t, d = t * t * t;
    out.push([
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
    ]);
  }
  return out;
}

function diamond(x: number, y: number, r: number): Pt[] {
  return [[x, y + r], [x + r * 0.62, y], [x, y - r], [x - r * 0.62, y]];
}

function rectPts(x0: number, y0: number, x1: number, y1: number): Pt[] {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

// 裂纹网络：暗色沟槽 + 冷光内芯
function crackWeb(s: VG, a: VG, r: number, seed: number, count: number, dark: string, hot: string, scale = 1): void {
  const rnd = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const a0 = rnd() * TAU;
    const p0: Pt = [Math.cos(a0) * r * 0.08, Math.sin(a0) * r * 0.08];
    const a1 = a0 + (rnd() - 0.5) * 1.15;
    const r1 = r * (0.28 + rnd() * 0.25);
    const p1: Pt = [Math.cos(a1) * r1, Math.sin(a1) * r1];
    const a2 = a1 + (rnd() - 0.5) * 1.15;
    const r2 = r * (0.62 + rnd() * 0.33);
    const p2: Pt = [Math.cos(a2) * r2, Math.sin(a2) * r2];
    const w = Math.max(0.7, r * 0.034 * scale);
    s.stroke([p0, p1, p2], w * 1.9, dark, 1, 0.045);
    a.stroke([p0, p1, p2], w * 0.24, hot, 0.36, 0.075);
    if (rnd() > 0.32) {
      const bx = p1[0] + (rnd() - 0.5) * r * 0.5;
      const by = p1[1] + (rnd() - 0.5) * r * 0.5;
      s.stroke([p1, [bx, by]], w * 1.3, dark, 0.9, 0.045);
      a.stroke([p1, [bx, by]], w * 0.36, hot, 0.2, 0.075);
    }
  }
}

// 精英警示环：分段环 + 四角括号 + 内圈刻度
function eliteRing(a: VG, r: number, color: string): void {
  a.dashes(0, 0, r * 1.12, 18, 0.5, 1.7, color, 0.34, 0.09);
  a.dashes(0, 0, r * 1.2, 4, 0.13, 3.2, color, 0.7, 0.09);
  for (let i = 0; i < 4; i++) {
    const ang = Math.PI * 0.25 + i * Math.PI * 0.5;
    const c = Math.cos(ang), sn = Math.sin(ang);
    const outer: Pt = [c * r * 1.27, sn * r * 1.27];
    a.stroke([[c * r * 1.07, sn * r * 1.07], outer], 2, color, 0.6, 0.09);
    for (const d of [-0.13, 0.13]) {
      a.stroke([outer, [Math.cos(ang + d) * r * 1.27, Math.sin(ang + d) * r * 1.27]], 2, color, 0.45, 0.09);
    }
  }
  a.dashes(0, 0, r * 1.03, 36, 0.16, 1, color, 0.22, 0.09);
}

// ---------------- 公开 API ----------------
export interface PolyOpts {
  fill?: string;
  edge?: string;
  edgeWidth?: number;
  opacity?: number;
  z?: number;
}

/** 双多边形：暗填充 + 描边（保留旧接口，内部走合并几何） */
export function poly(points: Pt[], opts: PolyOpts = {}): THREE.Group {
  const g = new THREE.Group();
  const alpha = opts.opacity ?? 1;
  const vg = new VG();
  vg.poly(points, opts.fill ?? C.ink, alpha, 0);
  if (opts.edge) vg.stroke(points, opts.edgeWidth ?? 3, opts.edge, alpha, 0.03, true);
  g.add(fillMesh(vg, alpha < 0.999));
  g.position.z = opts.z ?? 0;
  return g;
}

/** 细线（肋线、裂纹、辐条） */
export function lineMesh(pts: Pt[], color: string, opacity = 0.9, width = 1.4, z = 0.05): THREE.Mesh {
  const vg = new VG();
  vg.stroke(pts, width, '#FFFFFF', 1, 0);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color),
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const m = new THREE.Mesh(vg.geometry(), mat);
  m.position.z = z;
  m.renderOrder = 2;
  return m;
}

/** 加色光斑（引擎、核心、炮口） */
export function glowSprite(color: string, size: number, opacity = 0.85): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: glowTexture(),
    color: new THREE.Color(color),
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const s = new THREE.Sprite(mat);
  s.scale.set(size, size, 1);
  s.renderOrder = 3;
  return s;
}

// 火焰贴图：竖直水滴，避免精灵方形边缘
let flameRef: THREE.Texture | null = null;
function flameTexture(): THREE.Texture {
  if (flameRef) return flameRef;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.5)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.14)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 128);
  const h = x.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, 'rgba(255,255,255,0)');
  h.addColorStop(0.45, 'rgba(255,255,255,1)');
  h.addColorStop(0.55, 'rgba(255,255,255,1)');
  h.addColorStop(1, 'rgba(255,255,255,0)');
  x.globalCompositeOperation = 'destination-in';
  x.fillStyle = h;
  x.fillRect(0, 0, 64, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  flameRef = t;
  return t;
}

function flameSprite(sizeX: number, sizeY: number, opacity: number): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: flameTexture(),
    color: new THREE.Color(C.cyan),
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const s = new THREE.Sprite(mat);
  s.scale.set(sizeX, sizeY, 1);
  s.renderOrder = 3;
  return s;
}

// ---------------- 玩家战舰 ----------------
export interface ShipView {
  group: THREE.Group;
  mounts: THREE.Object3D[];
  turrets: { group: THREE.Group; barrel: THREE.Group; base: THREE.Mesh }[];
  engines: THREE.Sprite[];
  shield: THREE.Mesh;
  shieldMat: THREE.MeshBasicMaterial;
  core: THREE.Sprite;
}

const TURRET_SLOTS: Pt[] = [
  [-16.5, -5],
  [16.5, -5],
  [0, -30],
];

const HULL: Pt[] = [
  [0, 50], [4.6, 40], [8.2, 29], [11.6, 16], [14.2, 2], [15, -12], [13.4, -26],
  [10.2, -37], [6, -45], [0, -48], [-6, -45], [-10.2, -37], [-13.4, -26],
  [-15, -12], [-14.2, 2], [-11.6, 16], [-8.2, 29], [-4.6, 40],
];

export function makeShip(): ShipView {
  const group = new THREE.Group();
  const s = new VG();
  const a = new VG();

  // 舰体
  s.poly(HULL, C.hullFill, 1, 0);
  const deck: Pt[] = [
    [0, 44], [5.2, 33], [6.6, 10], [5.6, -10], [4.2, -32], [0, -42],
    [-4.2, -32], [-5.6, -10], [-6.6, 10], [-5.2, 33],
  ];
  s.poly(deck, C.hullPlate, 1, 0.02);
  s.poly([[0, 42], [2.4, 32], [2, 0], [1.4, -30], [0, -38], [-1.4, -30], [-2, 0], [-2.4, 32]], C.hullLit, 0.9, 0.03);

  // 肋线（横）+ 纵梁
  for (const y of [26, 16, 4, -8, -20, -32]) {
    const xEdge = 11.6 - Math.abs(y + 2) * 0.075;
    a.stroke([[-xEdge, y], [-3.1, y - 1.1]], 0.9, C.rimDim, 0.5, 0.05);
    a.stroke([[3.1, y - 1.1], [xEdge, y]], 0.9, C.rimDim, 0.5, 0.05);
  }
  a.stroke([[-7.2, 34], [-9.4, 2], [-8.2, -34]], 0.8, C.cyan, 0.24, 0.05);
  a.stroke([[7.2, 34], [9.4, 2], [8.2, -34]], 0.8, C.cyan, 0.24, 0.05);
  a.stroke([[0, 44], [0, -40]], 0.9, C.cyan, 0.32, 0.06);

  // 机翼
  const wing: Pt[] = [
    [12.4, 14], [20.5, 9], [32.5, -8], [35, -21], [29, -26], [22.5, -20], [14.4, -12], [11.6, 2],
  ];
  for (const w of [wing, mirrorX(wing)]) {
    s.poly(w, C.hullFill, 1, 0.01);
    s.poly(scalePoly(w, 0.72), C.hullPlate, 1, 0.02);
    s.stroke(w, 1.7, C.rim, 1, 0.07, true);
    a.stroke([[w[1][0] * 0.9, w[1][1] * 0.7], [w[2][0] * 0.84, w[2][1] * 0.7]], 0.8, C.rimDim, 0.45, 0.08);
    a.stroke([[w[0][0] * 0.9, w[0][1] * 0.55], [w[4][0] * 0.86, w[4][1] * 0.8]], 0.8, C.rimDim, 0.35, 0.08);
    // 翼尖灯
    const tipX = Math.sign(w[3][0]) * 33.4;
    a.poly(diamond(tipX, -20, 3.1), C.cyan, 0.95, 0.1);
    a.disc(tipX, -20, 4.6, C.cyan, 0.2, 0.095, 8);
  }

  // 鸭翼
  const canard: Pt[] = [[8.6, 31], [18.6, 24], [17, 16.6], [9.4, 18.4]];
  for (const c of [canard, mirrorX(canard)]) {
    s.poly(c, C.hullPlate, 1, 0.03);
    s.stroke(c, 1.2, C.rim, 0.9, 0.08, true);
  }

  // 驾驶舱
  const cock: Pt[] = [[0, 35], [4, 28], [4.6, 20], [3.2, 13.6], [0, 10.6], [-3.2, 13.6], [-4.6, 20], [-4, 28]];
  s.poly(cock, '#07242F', 1, 0.05);
  s.stroke(cock, 1.3, C.cyan, 1, 0.09, true);
  a.stroke([[0, 33.6], [0, 11.4]], 0.7, C.cyan, 0.45, 0.1);
  a.poly([[-2.3, 29.4], [-0.9, 28.2], [0.5, 14.8], [-1.5, 17]], C.cyan, 0.3, 0.1);

  // 引擎舱
  s.poly([[-9.4, -36], [9.4, -36], [8.6, -45], [-8.6, -45]], '#0D1922', 1, 0.03);
  s.stroke([[-9.4, -36], [9.4, -36], [8.6, -45], [-8.6, -45]], 1.3, C.rim, 0.85, 0.07, true);
  for (let i = 0; i < 3; i++) {
    const y = -38.5 - i * 2.1;
    a.stroke([[-6.2, y], [6.2, y]], 0.8, C.rimDim, 0.55 - i * 0.12, 0.08);
  }

  // 喷口
  for (const x of [-7.2, 7.2]) {
    const noz: Pt[] = [[x - 3.2, -39], [x + 3.2, -39], [x + 2.6, -47.5], [x - 2.6, -47.5]];
    s.poly(noz, '#061018', 1, 0.04);
    s.stroke(noz, 1.2, C.cyan, 0.95, 0.09, true);
    a.disc(x, -44.6, 2.1, C.cyan, 0.85, 0.1, 12);
    a.disc(x, -44.6, 3.6, C.cyan, 0.22, 0.095, 12);
  }

  // 轮廓（最后画，压住内部细节）
  s.stroke(HULL, 2.1, C.rim, 1, 0.12, true);
  a.stroke(scalePoly(HULL, 0.94), 0.7, C.cyan, 0.2, 0.13, true);

  assemble(group, s, a);

  // 引擎双焰（4 个精灵：内焰 + 外焰，由 Player 每帧呼吸）
  const engines: THREE.Sprite[] = [];
  for (const x of [-7.2, 7.2]) {
    const inner = flameSprite(24, 34, 0.85);
    inner.position.set(x, -54, 0.3);
    group.add(inner);
    engines.push(inner);
    const outer = flameSprite(24, 34, 0.5);
    outer.position.set(x, -63, 0.28);
    group.add(outer);
    engines.push(outer);
    const port = glowSprite(C.cyan, 6.5, 0.22);
    port.position.set(x, -46, 0.32);
    group.add(port);
  }

  // 驾驶舱核心光
  const core = glowSprite(C.cyan, 8, 0.24);
  core.position.set(0, 23, 0.35);
  group.add(core);

  // 翼尖光
  for (const x of [-34.4, 34.4]) {
    const l = glowSprite(C.cyan, 9, 0.5);
    l.position.set(x, -20, 0.35);
    group.add(l);
  }

  // 炮塔
  const mounts: THREE.Object3D[] = [];
  const turrets: ShipView['turrets'] = [];
  for (const [x, y] of TURRET_SLOTS) {
    const t = makeTurret(C.cyan);
    t.group.position.set(x, y, 0.5);
    group.add(t.group);
    mounts.push(t.group);
    turrets.push(t);
  }

  // 护盾：六边形环
  const shieldMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(C.cyan),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const shield = new THREE.Mesh(new THREE.RingGeometry(57, 63, 6), shieldMat);
  shield.position.z = 1.5;
  group.add(shield);

  return { group, mounts, turrets, engines, shield, shieldMat, core };
}

export function makeTurret(color: string): { group: THREE.Group; barrel: THREE.Group; base: THREE.Mesh } {
  const group = new THREE.Group();
  const s = new VG();
  const a = new VG();

  // 底座：六角装甲 + 内环
  const basePts = ellipsePts(7.4, 7.4, 6, Math.PI / 6);
  s.poly(basePts, C.hullDeep, 1, 0);
  s.stroke(basePts, 1.5, C.rim, 0.95, 0.02, true);
  a.band(0, 0, 4.6, 5.1, color, 0.4, 0.03, 20);
  a.disc(0, 0, 1.4, color, 0.5, 0.03, 8);
  for (const sgn of [-1, 1]) {
    s.poly(rectPts(sgn * 3.2 - 1, -3.8, sgn * 3.2 + 1, -1.2), C.hullPlate, 1, 0.02);
  }
  const base = fillMesh(s);

  const barrel = new THREE.Group();
  const bs = new VG();
  const ba = new VG();
  const barrelPts: Pt[] = [[-1.5, 1.5], [1.5, 1.5], [1.2, 12.4], [0, 14.6], [-1.2, 12.4]];
  bs.poly(barrelPts, '#9FB6C4', 1, 0);
  bs.stroke(barrelPts, 0.9, C.hullDeep, 1, 0.02, true);
  ba.stroke([[-0.5, 2], [-0.4, 11]], 0.7, color, 0.8, 0.03);
  ba.disc(0, 12.6, 1.5, color, 0.6, 0.03, 8);
  barrel.add(fillMesh(bs));
  barrel.add(addMesh(ba));
  const tip = glowSprite(color, 5, 0.4);
  tip.position.set(0, 13.6, 0.1);
  barrel.add(tip);
  barrel.position.z = 0.1;
  group.add(base);
  group.add(barrel);
  return { group, barrel, base };
}

// ---------------- 敌人 ----------------
export function makeEnemy(kind: string, r: number): THREE.Group {
  const g = new THREE.Group();
  const s = new VG();
  const a = new VG();
  const R = r;

  switch (kind) {
    case 'rock_drift': {
      const pts = jagged(11, R, 9, 0.24);
      rockShell(s, a, pts, C.rockEdge, C.rockFill, C.rockPlate, 11);
      crackWeb(s, a, R, 211, 3, '#0B0806', '#7E6653', 1.2);
      a.stroke(scalePoly(pts, 0.6), 0.8, C.rockEdge, 0.22, 0.07, true);
      s.stroke(pts, 2.3, C.rockEdge, 1, 0.1, true);
      // 边缘碎屑
      const rnd = mulberry32(311);
      for (let i = 0; i < 4; i++) {
        const ang = rnd() * TAU;
        const d = R * (1.08 + rnd() * 0.2);
        const chunk = translatePoly(jagged(400 + i, R * (0.05 + rnd() * 0.05), 5, 0.35), Math.cos(ang) * d, Math.sin(ang) * d);
        s.poly(chunk, C.rockDeep, 1, 0.03);
        s.stroke(chunk, 0.9, C.rockEdge, 0.6, 0.08, true);
      }
      break;
    }
    case 'rock_spike': {
      const pts: Pt[] = [];
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * TAU - Math.PI / 2;
        const rr = i % 2 === 0 ? R * (0.95 + (i % 4 === 0 ? 0.12 : 0)) : R * 0.4;
        pts.push([Math.cos(ang) * rr, Math.sin(ang) * rr]);
      }
      s.poly(pts, '#241A16', 1, 0);
      s.poly(scalePoly(pts, 0.55), '#35251C', 0.95, 0.02);
      crackWeb(s, a, R, 217, 3, '#0B0806', '#8E7460', 1);
      a.stroke(scalePoly(pts, 0.35), 1.1, C.danger, 0.3, 0.06, true);
      for (let i = 0; i < 12; i += 2) {
        const [x, y] = pts[i];
        a.poly(diamond(x * 0.94, y * 0.94, R * 0.09), '#D9C3B0', 0.7, 0.08);
      }
      s.stroke(pts, 2.2, '#D9C3B0', 1, 0.1, true);
      break;
    }
    case 'rock_split': {
      const pts = jagged(29, R, 8, 0.28);
      s.poly(pts, C.rockFill, 1, 0);
      // 两半不同的岩层
      s.poly(translatePoly(scalePoly(pts, 0.62), -R * 0.18, R * 0.08), C.rockPlate, 0.95, 0.02);
      s.poly(translatePoly(scalePoly(pts, 0.48), R * 0.22, -R * 0.2), '#241C17', 1, 0.025);
      // 分裂缝
      const seam: Pt[] = [
        [-R * 0.34, R * 0.95], [-R * 0.14, R * 0.44], [R * 0.06, R * 0.04], [-R * 0.05, -R * 0.42], [R * 0.1, -R * 0.95],
      ];
      s.stroke(seam, Math.max(2.6, R * 0.11), '#080605', 1, 0.05);
      a.stroke(seam, Math.max(1, R * 0.026), C.rockEdge, 0.45, 0.08);
      // 内部晶簇
      a.disc(0, 0, R * 0.17, C.cyan, 0.16, 0.07, 12);
      a.poly(diamond(0, 0, R * 0.14), C.cyan, 0.55, 0.08);
      a.poly(diamond(R * 0.02, -R * 0.05, R * 0.07), C.white, 0.35, 0.085);
      crackWeb(s, a, R, 229, 2, '#0B0806', '#7E6653', 1);
      s.stroke(pts, 2.3, '#A98F7C', 1, 0.1, true);
      break;
    }
    case 'rock_giant': {
      const pts = jagged(7, R, 12, 0.18);
      rockShell(s, a, pts, '#B79A86', C.rockFill, C.rockPlate, 7);
      a.stroke(scalePoly(pts, 0.78), 1.2, C.rockEdge, 0.26, 0.06, true);
      a.stroke(scalePoly(pts, 0.56), 1, C.rockEdge, 0.2, 0.06, true);
      crackWeb(s, a, R, 233, 6, '#0A0705', '#8E7460', 1.5);
      // 碎石环
      const rnd = mulberry32(707);
      for (let i = 0; i < 11; i++) {
        const ang = (i / 11) * TAU + rnd() * 0.22;
        const d = R * (1.05 + rnd() * 0.19);
        const chunk = translatePoly(jagged(500 + i, R * (0.05 + rnd() * 0.06), 5, 0.35), Math.cos(ang) * d, Math.sin(ang) * d);
        s.poly(chunk, C.rockDeep, 1, 0.03);
        s.stroke(chunk, 1.1, C.rockEdge, 0.65, 0.09, true);
      }
      // 内部熔核（冷光）
      a.disc(0, 0, R * 0.16, C.cyan, 0.18, 0.07, 14);
      eliteRing(a, R, C.danger);
      s.stroke(pts, 3.2, '#B79A86', 1, 0.11, true);
      break;
    }

    case 'pirate_raider': {
      const body: Pt[] = [
        [-R * 0.04, R * 0.95], [R * 0.3, R * 0.5], [R * 0.62, R * 0.42], [R * 0.88, -R * 0.05],
        [R * 0.66, -R * 0.26], [R * 0.42, -R * 0.2], [R * 0.34, -R * 0.72], [R * 0.02, -R * 0.55],
        [-R * 0.3, -R * 0.85], [-R * 0.44, -R * 0.3], [-R * 0.86, -R * 0.12], [-R * 0.6, R * 0.38], [-R * 0.3, R * 0.55],
      ];
      s.poly(body, C.pirateFill, 1, 0);
      s.poly(scalePoly(body, 0.62), C.piratePlate, 0.95, 0.02);
      // 外露炮管
      const gun: Pt[] = [[R * 0.08, R * 0.42], [R * 0.27, R * 0.42], [R * 0.23, R * 1.08], [R * 0.07, R * 1.12]];
      s.poly(gun, C.hullDeep, 1, 0.03);
      s.stroke(gun, 1.1, C.pirateLit, 0.85, 0.08, true);
      a.disc(R * 0.15, R * 1.08, R * 0.05, C.pink, 0.9, 0.09, 8);
      // 驾驶舱 + 舷灯
      s.poly(diamond(0, R * 0.28, R * 0.16), C.pirateDeep, 1, 0.04);
      s.stroke(diamond(0, R * 0.28, R * 0.16), 0.8, C.pink, 0.8, 0.09, true);
      a.poly(diamond(R * 0.72, -R * 0.06, R * 0.075), C.pink, 0.95, 0.09);
      a.poly(diamond(-R * 0.66, R * 0.05, R * 0.06), C.pirate, 0.9, 0.09);
      a.poly(diamond(-R * 0.32, -R * 0.62, R * 0.05), C.pirate, 0.7, 0.09);
      a.stroke([[R * 0.3, R * 0.5], [-R * 0.3, R * 0.5]], 0.8, C.pirateLit, 0.35, 0.07);
      s.stroke(body, 2.2, C.pirate, 1, 0.1, true);
      // 尾部推进
      a.disc(-R * 0.05, -R * 0.52, R * 0.12, C.pirate, 0.4, 0.07, 10);
      break;
    }
    case 'pirate_fighter': {
      const body: Pt[] = [
        [0, R * 0.95], [R * 0.22, R * 0.5], [R * 0.5, R * 0.56], [R * 0.72, R * 0.14],
        [R * 0.86, -R * 0.3], [R * 0.5, -R * 0.22], [R * 0.28, -R * 0.62], [0, -R * 0.4],
        [-R * 0.28, -R * 0.62], [-R * 0.5, -R * 0.22], [-R * 0.86, -R * 0.3], [-R * 0.72, R * 0.14],
        [-R * 0.5, R * 0.56], [-R * 0.22, R * 0.5],
      ];
      s.poly(body, C.pirateFill, 1, 0);
      s.poly(scalePoly(body, 0.58), C.piratePlate, 0.95, 0.02);
      // 双前叉
      for (const sgn of [-1, 1]) {
        const prong: Pt[] = [
          [sgn * R * 0.3, R * 0.22], [sgn * R * 0.56, R * 0.3], [sgn * R * 0.44, R * 0.92], [sgn * R * 0.3, R * 0.86],
        ];
        s.poly(prong, C.hullDeep, 1, 0.03);
        s.stroke(prong, 1, C.pirateLit, 0.8, 0.08, true);
        a.disc(sgn * R * 0.37, R * 0.9, R * 0.04, C.pink, 0.85, 0.09, 8);
        a.poly(diamond(sgn * R * 0.72, R * 0.02, R * 0.07), C.pink, 0.9, 0.09);
      }
      // 座舱
      s.poly(diamond(0, R * 0.18, R * 0.2), C.pirateDeep, 1, 0.04);
      s.stroke(diamond(0, R * 0.18, R * 0.2), 0.9, C.pink, 0.75, 0.09, true);
      a.stroke([[-R * 0.5, -R * 0.18], [0, R * 0.3], [R * 0.5, -R * 0.18]], 0.9, C.pirateLit, 0.3, 0.07);
      s.stroke(body, 2.1, C.pirate, 1, 0.1, true);
      break;
    }
    case 'pirate_gunboat': {
      const body: Pt[] = [
        [-R * 0.9, R * 0.38], [R * 0.9, R * 0.38], [R * 0.78, -R * 0.5], [R * 0.42, -R * 0.72],
        [-R * 0.42, -R * 0.72], [-R * 0.78, -R * 0.5],
      ];
      s.poly(body, C.pirateFill, 1, 0);
      s.poly(scalePoly(body, 0.82), C.piratePlate, 0.95, 0.02);
      // 双炮管
      for (const sgn of [-1, 1]) {
        const barrel: Pt[] = [
          [sgn * R * 0.24, R * 0.3], [sgn * R * 0.44, R * 0.3], [sgn * R * 0.4, R * 1.0], [sgn * R * 0.28, R * 1.0],
        ];
        s.poly(barrel, C.hullDeep, 1, 0.03);
        s.stroke(barrel, 1.1, C.pirate, 0.95, 0.08, true);
        a.band(sgn * R * 0.34, R * 0.62, R * 0.1, R * 0.13, C.pirateLit, 0.5, 0.085, 16);
      }
      // 舰桥
      s.poly([[-R * 0.3, R * 0.26], [R * 0.3, R * 0.26], [R * 0.22, -R * 0.1], [-R * 0.22, -R * 0.1]], C.hullDeep, 1, 0.04);
      s.stroke([[-R * 0.3, R * 0.26], [R * 0.3, R * 0.26], [R * 0.22, -R * 0.1], [-R * 0.22, -R * 0.1]], 1, C.pirateLit, 0.75, 0.09, true);
      for (let i = 0; i < 3; i++) {
        a.stroke([[-R * 0.16 + i * R * 0.16, R * 0.2], [-R * 0.16 + i * R * 0.16, R * 0.1]], 1, C.pink, 0.7, 0.095);
      }
      // 舷灯
      for (const sgn of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          a.poly(diamond(sgn * R * 0.78, R * 0.2 - i * R * 0.3, R * 0.06), C.pink, 0.85, 0.09);
        }
      }
      // 尾部散热
      for (let i = 0; i < 3; i++) {
        a.stroke([[-R * 0.3 + i * R * 0.3, -R * 0.66], [-R * 0.26 + i * R * 0.3, -R * 0.52]], 1.2, C.pirate, 0.5, 0.085);
      }
      a.stroke([[-R * 0.7, R * 0.3], [R * 0.7, R * 0.3]], 0.8, C.pirateLit, 0.3, 0.07);
      s.stroke(body, 2.8, C.pirate, 1, 0.1, true);
      break;
    }
    case 'pirate_flagship': {
      const body: Pt[] = [
        [0, R * 1.02], [R * 0.42, R * 0.72], [R * 0.92, R * 0.22], [R * 0.88, -R * 0.32],
        [R * 0.52, -R * 0.62], [R * 0.22, -R * 0.92], [-R * 0.22, -R * 0.92], [-R * 0.52, -R * 0.62],
        [-R * 0.88, -R * 0.32], [-R * 0.92, R * 0.22], [-R * 0.42, R * 0.72],
      ];
      s.poly(body, C.pirateFill, 1, 0);
      s.poly(scalePoly(body, 0.84), C.piratePlate, 0.95, 0.02);
      s.poly(scalePoly(body, 0.56), '#2A0C18', 1, 0.03);
      // 舰桥塔
      const bridge: Pt[] = [[-R * 0.2, R * 0.5], [R * 0.2, R * 0.5], [R * 0.16, R * 0.06], [-R * 0.16, R * 0.06]];
      s.poly(bridge, C.hullDeep, 1, 0.05);
      s.stroke(bridge, 1.3, C.pirateLit, 0.85, 0.1, true);
      for (let i = 0; i < 3; i++) {
        a.stroke([[-R * 0.11 + i * R * 0.11, R * 0.44], [-R * 0.11 + i * R * 0.11, R * 0.2]], 1.1, C.pink, 0.7, 0.105);
      }
      // 双主炮
      for (const sgn of [-1, 1]) {
        const barrel: Pt[] = [
          [sgn * R * 0.2, R * 0.6], [sgn * R * 0.4, R * 0.58], [sgn * R * 0.36, R * 1.12], [sgn * R * 0.24, R * 1.14],
        ];
        s.poly(barrel, C.hullDeep, 1, 0.04);
        s.stroke(barrel, 1.2, C.pirate, 0.95, 0.09, true);
        a.band(sgn * R * 0.31, R * 0.82, R * 0.09, R * 0.12, C.pirateLit, 0.55, 0.095, 16);
        a.disc(sgn * R * 0.3, R * 1.13, R * 0.055, C.pink, 0.85, 0.1, 8);
      }
      // 舷灯 6 枚
      for (const sgn of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          a.poly(diamond(sgn * R * 0.8, R * 0.14 - i * R * 0.3, R * 0.07), C.pink, 0.9, 0.1);
          a.disc(sgn * R * 0.8, R * 0.14 - i * R * 0.3, R * 0.13, C.pirate, 0.2, 0.095, 8);
        }
      }
      a.stroke([[-R * 0.72, R * 0.3], [0, R * 0.1], [R * 0.72, R * 0.3]], 0.9, C.pirateLit, 0.3, 0.07);
      a.stroke([[-R * 0.6, -R * 0.3], [0, -R * 0.5], [R * 0.6, -R * 0.3]], 0.9, C.pirateLit, 0.25, 0.07);
      a.disc(0, -R * 0.15, R * 0.14, C.pirate, 0.35, 0.08, 12);
      eliteRing(a, R, C.danger);
      s.stroke(body, 3.4, C.pirate, 1, 0.11, true);
      break;
    }

    case 'swarm_bee': {
      const body = ellipsePts(R * 0.4, R * 0.78, 18);
      // 双翼（曲线）
      const wl = [
        ...bezier([0, R * 0.34], [-R * 0.55, R * 0.5], [-R * 1.06, R * 0.08], [-R * 0.92, -R * 0.4], 8),
        ...bezier([-R * 0.92, -R * 0.4], [-R * 0.6, -R * 0.56], [-R * 0.24, -R * 0.46], [-R * 0.02, -R * 0.12], 6),
      ];
      for (const w of [wl, mirrorX(wl)]) {
        s.poly(w, C.swarmPlate, 0.85, 0.01);
        s.stroke(w, 1.1, C.swarm, 0.7, 0.05, true);
      }
      s.poly(body, C.swarmFill, 1, 0.02);
      s.stroke(body, 1.6, C.swarm, 0.95, 0.06, true);
      // 尾刺
      const stinger: Pt[] = [[-R * 0.13, -R * 0.72], [0, -R * 1.12], [R * 0.13, -R * 0.72]];
      s.poly(stinger, C.swarmPlate, 1, 0.03);
      s.stroke(stinger, 1, C.swarm, 0.85, 0.07, true);
      // 复眼 + 腹节
      a.disc(R * 0.15, R * 0.44, R * 0.1, C.swarmCore, 0.9, 0.08, 8);
      a.disc(-R * 0.15, R * 0.44, R * 0.1, C.swarmCore, 0.9, 0.08, 8);
      for (let i = 0; i < 3; i++) {
        a.arc(0, R * 0.1, R * (0.2 + i * 0.16), Math.PI * 1.15, Math.PI * 1.85, 0.8, C.swarm, 0.35, 0.07);
      }
      // 发光核
      a.disc(0, 0, R * 0.2, C.swarm, 0.7, 0.07, 12);
      a.disc(0, 0, R * 0.38, C.swarm, 0.16, 0.065, 12);
      // 触须
      for (const sgn of [-1, 1]) {
        a.stroke(bezier([sgn * R * 0.12, R * 0.62], [sgn * R * 0.4, R * 0.95], [sgn * R * 0.6, R * 1.0], [sgn * R * 0.72, R * 0.72], 6), 0.8, C.swarm, 0.55, 0.08);
      }
      break;
    }
    case 'swarm_beetle': {
      const body = ellipsePts(R * 0.82, R * 0.95, 22);
      s.poly(body, C.swarmFill, 1, 0);
      s.poly(scalePoly(body, 0.72), C.swarmPlate, 0.95, 0.02);
      // 甲壳分段
      for (let k = 0; k < 3; k++) {
        a.arc(0, R * 0.1, R * (0.5 + k * 0.13), Math.PI * 0.14, Math.PI * 0.86, 1.1, C.swarm, 0.45, 0.06);
      }
      a.stroke([[0, R * 0.86], [0, -R * 0.9]], 1.2, C.swarm, 0.5, 0.07);
      // 前甲盾
      const shield: Pt[] = [[0, R * 1.0], [R * 0.55, R * 0.55], [R * 0.42, R * 0.16], [-R * 0.42, R * 0.16], [-R * 0.55, R * 0.55]];
      s.poly(shield, '#172A1B', 1, 0.03);
      s.stroke(shield, 1.6, C.swarmDeep, 0.9, 0.075, true);
      // 大颚
      for (const sgn of [-1, 1]) {
        s.stroke(bezier([sgn * R * 0.42, R * 0.52], [sgn * R * 0.92, R * 0.84], [sgn * R * 0.78, R * 1.14], [sgn * R * 0.36, R * 1.04], 7), 2.4, C.swarm, 0.85, 0.08);
        a.disc(sgn * R * 0.36, R * 1.04, R * 0.05, C.swarmCore, 0.9, 0.09, 8);
        // 六足
        for (let i = 0; i < 3; i++) {
          const y = R * 0.3 - i * R * 0.32;
          s.stroke([[sgn * R * 0.62, y], [sgn * R * 0.9, y - R * 0.12]], 1.6, C.swarm, 0.55, 0.05);
        }
      }
      a.disc(0, -R * 0.1, R * 0.2, C.swarm, 0.5, 0.07, 12);
      a.disc(0, -R * 0.1, R * 0.4, C.swarm, 0.12, 0.065, 12);
      s.stroke(body, 2.4, C.swarm, 1, 0.09, true);
      break;
    }
    case 'swarm_spitter': {
      const body = ellipsePts(R * 0.62, R * 0.72, 20, 0, 0, -R * 0.18);
      s.poly(body, C.swarmFill, 1, 0);
      s.poly(scalePoly(body, 0.66), C.swarmPlate, 0.9, 0.02);
      // 吐息管
      const tube: Pt[] = [[-R * 0.22, R * 0.25], [R * 0.22, R * 0.25], [R * 0.16, R * 0.95], [0, R * 1.12], [-R * 0.16, R * 0.95]];
      s.poly(tube, '#1B2C1E', 1, 0.03);
      s.stroke(tube, 1.4, C.swarm, 0.9, 0.08, true);
      a.disc(0, R * 1.06, R * 0.09, C.swarmDeep, 0.9, 0.09, 10);
      // 酸囊
      a.disc(0, -R * 0.2, R * 0.28, C.swarmDeep, 0.85, 0.07, 14);
      a.disc(0, -R * 0.2, R * 0.42, C.swarmDeep, 0.2, 0.065, 14);
      // 腹环
      for (let k = 0; k < 3; k++) {
        a.arc(0, -R * 0.18, R * (0.3 + k * 0.15), Math.PI * 1.08, Math.PI * 1.92, 1, C.swarm, 0.4, 0.06);
      }
      // 侧肢
      for (const sgn of [-1, 1]) {
        for (let i = 0; i < 2; i++) {
          s.stroke([[sgn * R * 0.5, -R * 0.1 - i * R * 0.22], [sgn * R * 0.8, -R * 0.22 - i * R * 0.22]], 1.5, C.swarm, 0.5, 0.05);
        }
      }
      s.stroke(body, 1.9, C.swarm, 0.95, 0.08, true);
      break;
    }
    case 'swarm_hive': {
      const body = blobPoints(63, R, 28, 3, 0.12);
      s.poly(body, C.swarmFill, 1, 0);
      s.poly(scalePoly(body, 0.78), C.swarmPlate, 0.95, 0.02);
      s.poly(scalePoly(body, 0.52), '#203A24', 1, 0.03);
      // 脉纹
      const rnd = mulberry32(636);
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * TAU + rnd() * 0.25;
        a.stroke([[Math.cos(ang + 0.4) * R * 0.3, Math.sin(ang + 0.4) * R * 0.3], [Math.cos(ang) * R * 0.94, Math.sin(ang) * R * 0.94]], 0.9, C.swarm, 0.28, 0.05);
      }
      // 三个发光核
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * TAU + 0.4;
        const x = Math.cos(ang) * R * 0.34, y = Math.sin(ang) * R * 0.34;
        a.disc(x, y, R * 0.14, C.swarmCore, 0.85, 0.08, 12);
        a.disc(x, y, R * 0.26, C.swarm, 0.2, 0.075, 12);
      }
      a.disc(0, 0, R * 0.1, C.swarmCore, 0.9, 0.09, 10);
      // 触须
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * TAU + 0.25;
        const p0: Pt = [Math.cos(ang) * R * 0.9, Math.sin(ang) * R * 0.9];
        const p3: Pt = [Math.cos(ang + 0.35) * R * 1.18, Math.sin(ang + 0.35) * R * 1.18];
        s.stroke(bezier(p0, [Math.cos(ang) * R * 1.06, Math.sin(ang) * R * 1.06], [Math.cos(ang + 0.28) * R * 1.14, Math.sin(ang + 0.28) * R * 1.14], p3, 6), 1.8, C.swarm, 0.6, 0.06);
      }
      eliteRing(a, R, C.danger);
      s.stroke(body, 2.6, C.swarm, 1, 0.1, true);
      break;
    }
    default: {
      const pts = jagged(3, R, 8, 0.2);
      s.poly(pts, C.ink, 1, 0);
      s.stroke(pts, 2, C.steel, 0.9, 0.06, true);
    }
  }

  // 精英/大型敌人补一层柔光核（不额外加精灵，保持 draw call）
  assemble(g, s, a);
  return g;
}

function rockShell(s: VG, a: VG, pts: Pt[], edge: string, fill: string, plate: string, seed: number): void {
  s.poly(pts, fill, 1, 0);
  const rnd = mulberry32(seed + 77);
  const n = pts.length;
  const [cx, cy] = centroid(pts);
  for (let i = 0; i < 3; i++) {
    const i0 = Math.floor(rnd() * n) % n;
    const p0 = pts[i0];
    const p1 = pts[(i0 + 1) % n];
    const mx = (p0[0] + p1[0]) * 0.5;
    const my = (p0[1] + p1[1]) * 0.5;
    const qx = mx + (cx - mx) * 0.55 + (rnd() - 0.5) * 4;
    const qy = my + (cy - my) * 0.55 + (rnd() - 0.5) * 4;
    s.poly([p0, p1, [qx, qy]], plate, 0.95, 0.02);
  }
  a.stroke(scalePoly(pts, 0.88), 0.6, edge, 0.18, 0.06, true);
}

// ---------------- Boss ----------------
export function makeBoss(r: number): THREE.Group {
  const g = new THREE.Group();
  const s = new VG();
  const a = new VG();
  const R = r;

  // 0) 底部暗影：让巨物从背景里浮出来
  s.poly(jagged(99, R * 1.12, 18, 0.12), '#0A0705', 0.85, -0.02);

  // 1) 外圈尖刺（长短交替）
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * TAU + 0.19;
    const half = 0.14 + (i % 2) * 0.04;
    const tipR = R * (i % 2 === 0 ? 1.38 : 1.22);
    const tri: Pt[] = [
      [Math.cos(ang - half) * R * 0.88, Math.sin(ang - half) * R * 0.88],
      [Math.cos(ang) * tipR, Math.sin(ang) * tipR],
      [Math.cos(ang + half) * R * 0.88, Math.sin(ang + half) * R * 0.88],
    ];
    s.poly(tri, '#2E211B', 1, 0);
    s.stroke(tri, 2.4, '#8E7261', 0.9, 0.06, true);
    a.stroke([[Math.cos(ang) * R * 0.98, Math.sin(ang) * R * 0.98], [Math.cos(ang) * tipR * 0.97, Math.sin(ang) * tipR * 0.97]], 1.3, C.bossCrack, 0.3, 0.08);
  }

  // 2) 外层壳体
  const outer = jagged(99, R, 16, 0.17);
  s.poly(outer, '#1C1410', 1, 0.01);
  a.stroke(scalePoly(outer, 0.9), 1.4, '#6E5546', 0.35, 0.05, true);

  // 3) 破碎岩板（不等宽、不等距，板缝露出暗壳）
  const prnd = mulberry32(9090);
  const PLATES = 5;
  for (let i = 0; i < PLATES; i++) {
    const a0 = (i / PLATES) * TAU + 0.1 + prnd() * 0.16;
    const span = (TAU / PLATES) * (0.68 + prnd() * 0.2);
    const a1 = a0 + span;
    const seg = 4;
    const op: Pt[] = [];
    const ip: Pt[] = [];
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      const aa = a0 + (a1 - a0) * t;
      const ro = R * (0.8 + prnd() * 0.12 + Math.sin(t * Math.PI) * 0.05);
      const ri = R * (0.42 + prnd() * 0.1);
      op.push([Math.cos(aa) * ro, Math.sin(aa) * ro]);
      ip.push([Math.cos(aa) * ri, Math.sin(aa) * ri]);
    }
    ip.reverse();
    const plate = [...op, ...ip];
    // 投影：让每块板压在下层上
    s.poly(translatePoly(plate, R * 0.018, -R * 0.022), '#080505', 0.6, 0.014 + i * 0.0015);
    s.poly(plate, i % 2 === 0 ? '#2E221B' : '#221A15', 1, 0.02 + i * 0.0015);
    s.stroke(plate, 2.4, i % 2 === 0 ? '#9C8069' : '#6E5546', 0.9, 0.075, true);
    for (let k = 0; k < 3; k++) {
      const aa = a0 + (a1 - a0) * (0.22 + k * 0.28);
      a.disc(Math.cos(aa) * R * 0.7, Math.sin(aa) * R * 0.7, R * 0.011, '#E8D3C2', 0.4, 0.09, 6);
    }
  }
  // 3) b 前景碎岩板：打破圆形对称
  for (let i = 0; i < 3; i++) {
    const ang = 0.9 + (i / 3) * TAU;
    const d = R * 0.72;
    const shard = translatePoly(jagged(1200 + i, R * (0.17 + i * 0.03), 6, 0.3), Math.cos(ang) * d, Math.sin(ang) * d);
    s.poly(shard, i % 2 ? '#423026' : '#33241C', 1, 0.055);
    s.stroke(shard, 2, '#B08E77', 0.85, 0.09, true);
  }

  // 4) 中层岩体
  const mid = jagged(98, R * 0.6, 11, 0.16);
  s.poly(mid, '#16100D', 1, 0.04);
  s.stroke(mid, 2.2, C.bossEdge, 0.55, 0.08, true);
  a.stroke(scalePoly(mid, 0.72), 1, C.bossEdge, 0.22, 0.09, true);

  // 5) 深沟裂纹（从核心放射）
  crackWeb(s, a, R * 0.93, 131, 5, '#050303', C.bossCrack, 3.6);

  // 6) 核心凹坑
  const crater = ellipsePts(R * 0.21, R * 0.21, 20);
  s.poly(crater, '#0C0706', 1, 0.07);
  s.stroke(crater, 2.2, '#E0C4AE', 0.6, 0.1, true);
  a.band(0, 0, R * 0.225, R * 0.25, C.bossCrack, 0.22, 0.095, 40);
  a.disc(0, 0, R * 0.06, '#FFFFFF', 0.9, 0.115, 18);
  a.band(0, 0, R * 0.1, R * 0.122, C.bossCrack, 0.55, 0.11, 32);
  a.dashes(0, 0, R * 0.17, 12, 0.22, 2.2, C.danger, 0.45, 0.115);
  a.band(0, 0, R * 0.28, R * 0.29, C.bossCrack, 0.16, 0.1, 48);
  // 核心周围的碎齿（向内咬合）
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * TAU + 0.2;
    const p0: Pt = [Math.cos(ang - 0.06) * R * 0.36, Math.sin(ang - 0.06) * R * 0.36];
    const p1: Pt = [Math.cos(ang) * R * 0.27, Math.sin(ang) * R * 0.27];
    const p2: Pt = [Math.cos(ang + 0.06) * R * 0.36, Math.sin(ang + 0.06) * R * 0.36];
    s.poly([p0, p1, p2], '#241A15', 1, 0.085);
    s.stroke([p0, p1, p2], 1.2, '#8E7261', 0.7, 0.095, true);
  }

  // 7) 受光弧 + 外缘警示
  a.arc(0, 0, R * 0.955, Math.PI * 0.58, Math.PI * 1.02, R * 0.022, '#E8D3C2', 0.35, 0.095, 26);
  a.dashes(0, 0, R * 1.08, 20, 0.26, 3.2, C.danger, 0.32, 0.09);
  a.dashes(0, 0, R * 1.14, 40, 0.1, 1.4, C.danger, 0.18, 0.09);

  // 8) 轨道碎石
  const rnd = mulberry32(4242);
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * TAU + rnd() * 0.2;
    const dist = R * (1.06 + rnd() * 0.26);
    const chunk = translatePoly(jagged(300 + i, R * (0.032 + rnd() * 0.055), 5, 0.35), Math.cos(ang) * dist, Math.sin(ang) * dist);
    s.poly(chunk, '#241A15', 1, 0.03);
    s.stroke(chunk, 1.1, C.bossEdge, 0.5, 0.08, true);
  }

  // 9) 外轮廓：暗色分离边 + 石质亮边（两层叠出体积）
  s.stroke(outer, 7.5, '#0A0705', 0.9, 0.125, true);
  s.stroke(outer, 3.4, '#C9A48E', 1, 0.13, true);

  assemble(g, s, a);

  const coreGlow = glowSprite(C.cyan, R * 0.32, 0.32);
  coreGlow.position.z = 0.3;
  g.add(coreGlow);
  const ember = glowSprite(C.danger, R * 0.32, 0.18);
  ember.position.z = 0.32;
  g.add(ember);
  return g;
}

export function makeWarnRing(radius: number, color: string): THREE.Mesh {
  const vg = new VG();
  const w = Math.max(1.4, radius * 0.045);
  vg.dashes(0, 0, radius * 0.98, 16, 0.62, w, color, 1, 0);
  vg.dashes(0, 0, radius * 1.03, 4, 0.16, w * 1.9, color, 0.9, 0);
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * TAU;
    vg.stroke(
      [[Math.cos(ang) * radius * 0.9, Math.sin(ang) * radius * 0.9], [Math.cos(ang) * radius * 0.97, Math.sin(ang) * radius * 0.97]],
      w * 0.7, color, 0.8, 0,
    );
  }
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color),
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(vg.geometry(), mat);
  m.renderOrder = 2;
  return m;
}

export { shade };
