// 背景：纯几何 + 精灵（无全屏 shader，杜绝接缝与精度问题）
// 结构：竖向渐变底 → fbm 星云长卷 → 大团柔光 → 四层视差星 → 亮星耀斑 → 前景尘埃
import * as THREE from 'three';
import { Renderer } from './renderer';
import { glowTexture, starTexture } from './textures';
import { C } from './palette';
import { mulberry32 } from '../core/rng';

interface Layer {
  points: THREE.Points;
  pos: Float32Array;
  speed: number;
  halfH: number;
  halfW: number;
  mat: THREE.PointsMaterial;
  phase: number;
  baseOpacity: number;
}

interface Cloud {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  base: number;
}

const canvasTex = (size: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
};

function finishTex(c: HTMLCanvasElement): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}

// 云团：没有硬芯，中心也很淡，避免"圆斑感"
let cloudTexRef: THREE.Texture | null = null;
function cloudTexture(): THREE.Texture {
  if (cloudTexRef) return cloudTexRef;
  const [c, x] = canvasTex(256);
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.5)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.34)');
  g.addColorStop(0.58, 'rgba(255,255,255,0.14)');
  g.addColorStop(0.8, 'rgba(255,255,255,0.04)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  cloudTexRef = finishTex(c);
  return cloudTexRef;
}

// 亮星：十字耀斑
let flareTexRef: THREE.Texture | null = null;
function flareTexture(): THREE.Texture {
  if (flareTexRef) return flareTexRef;
  const [c, x] = canvasTex(256);
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.06, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.16, 'rgba(255,255,255,0.28)');
  g.addColorStop(0.34, 'rgba(255,255,255,0.06)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  x.globalCompositeOperation = 'lighter';
  for (const [sx, sy] of [[1, 0.028], [0.028, 1]] as const) {
    x.save();
    x.translate(128, 128);
    x.scale(sx, sy);
    const sg = x.createRadialGradient(0, 0, 0, 0, 0, 128);
    sg.addColorStop(0, 'rgba(255,255,255,0.95)');
    sg.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    sg.addColorStop(0.62, 'rgba(255,255,255,0.1)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = sg;
    x.beginPath();
    x.arc(0, 0, 128, 0, Math.PI * 2);
    x.fill();
    x.restore();
  }
  flareTexRef = finishTex(c);
  return flareTexRef;
}

// 值噪声（确定性、零依赖）→ fbm 星云
function makeNoise(seed: number): (x: number, y: number) => number {
  const N = 64;
  const rnd = mulberry32(seed);
  const grid = new Float32Array(N * N);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  return (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const i0 = ((xi % N) + N) % N;
    const i1 = (i0 + 1) % N;
    const j0 = ((yi % N) + N) % N;
    const j1 = (j0 + 1) % N;
    const a = grid[j0 * N + i0];
    const b = grid[j0 * N + i1];
    const c = grid[j1 * N + i0];
    const d = grid[j1 * N + i1];
    const top = a + (b - a) * u;
    const bot = c + (d - c) * u;
    return top + (bot - top) * v;
  };
}

/** 星云长卷：域扭曲 + 四倍频 fbm + 银河带，烘焙成一张贴图（零运行时开销） */
function nebulaTexture(seed: number): THREE.Texture {
  const W = 768;
  const H = 384;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const n1 = makeNoise(seed);
  const n2 = makeNoise(seed + 17);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const wx = u * 5.2 + n1(u * 2.6, v * 2.6) * 0.85;
      const wy = v * 2.8 + n2(u * 2.1, v * 2.1) * 0.85;
      let f = n1(wx, wy) * 0.55 + n1(wx * 2.1 + 3.1, wy * 2.1) * 0.27
        + n2(wx * 4.3 + 7.7, wy * 4.3) * 0.12 + n2(wx * 8.4, wy * 8.4) * 0.06;
      const band = Math.exp(-Math.pow((v - 0.46) * 3.4, 2));
      f = f * 0.92 + band * 0.3 - 0.34;
      f = Math.max(0, Math.min(1, f));
      const k = Math.pow(f * f * (3 - 2 * f), 1.15);
      const i = (y * W + x) * 4;
      // 冷色：深蓝 → 青（ACES 会把暗部压得很狠，这里先给足亮度）
      d[i] = 15 + k * 36;
      d[i + 1] = 30 + k * 52;
      d[i + 2] = 44 + k * 64;
      d[i + 3] = k * 185;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finishTex(c);
}

export class Background {
  readonly group = new THREE.Group();
  private layers: Layer[] = [];
  private clouds: Cloud[] = [];
  private nebula: THREE.Mesh;
  private base: THREE.Mesh;
  private dust: THREE.Points;
  private dustPos: Float32Array;
  private nearDust: THREE.Points;
  private nearDustPos: Float32Array;
  private bokeh: THREE.Points;
  private bokehPos: Float32Array;
  private t = 0;
  private viewH = 900;
  private viewW = 1600;

  constructor(private renderer: Renderer, seed = 20261020) {
    const rng = mulberry32(seed);

    // 1) 竖向渐变底（比死黑更有"深海"体积感）
    const bgGeo = new THREE.PlaneGeometry(1, 1);
    const top = new THREE.Color(C.spaceTop);
    const bottom = new THREE.Color(C.spaceBottom);
    const cols = new Float32Array([
      top.r, top.g, top.b,
      top.r, top.g, top.b,
      bottom.r, bottom.g, bottom.b,
      bottom.r, bottom.g, bottom.b,
    ]);
    bgGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    this.base = new THREE.Mesh(bgGeo, new THREE.MeshBasicMaterial({
      vertexColors: true, depthWrite: false, depthTest: false,
    }));
    this.base.position.z = -70;
    this.base.renderOrder = -1000;
    this.group.add(this.base);

    // 2) 星云长卷
    this.nebula = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: nebulaTexture(seed + 5),
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        depthTest: true,
      }),
    );
    this.nebula.position.z = -55;
    this.nebula.renderOrder = -900;
    this.group.add(this.nebula);

    // 3) 大团柔光（1200~2400，低透明度叠加）
    const cloudColors = ['#1E4050', '#22405C', '#1A3648', '#27405E', '#1B3E4E', '#254458'];
    for (let i = 0; i < 9; i++) {
      const mat = new THREE.SpriteMaterial({
        map: cloudTexture(),
        color: new THREE.Color(cloudColors[i % cloudColors.length]),
        transparent: true,
        opacity: 0.1 + rng() * 0.1,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      });
      const s = new THREE.Sprite(mat);
      const size = 1200 + rng() * 1200;
      s.scale.set(size, size * (0.62 + rng() * 0.55), 1);
      s.position.set((rng() - 0.5) * 3200, (rng() - 0.5) * 2000, -46 + rng() * 8);
      s.renderOrder = -800;
      this.group.add(s);
      this.clouds.push({
        sprite: s,
        vx: (rng() - 0.5) * 5,
        vy: -5 - rng() * 9,
        base: mat.opacity,
      });
    }

    // 4) 四层视差星
    this.layers.push(this.makeLayer(1400, 1.8, 2.2, 0.34, 5000, 2600, 0.62, rng, 0.5));
    this.layers.push(this.makeLayer(520, 3.0, 3.6, 0.5, 5000, 2600, 0.82, rng, 1.3));
    this.layers.push(this.makeLayer(160, 5.2, 6.4, 0.72, 5000, 2600, 1, rng, 2.1));
    this.layers.push(this.makeLayer(46, 8.4, 9.5, 0.9, 5000, 2600, 1, rng, 3.4));

    // 亮星耀斑（单批 Points）
    const hn = 22;
    const hPos = new Float32Array(hn * 3);
    const hCol = new Float32Array(hn * 3);
    const hRnd = mulberry32(seed + 91);
    for (let i = 0; i < hn; i++) {
      hPos[i * 3] = (hRnd() - 0.5) * 3400;
      hPos[i * 3 + 1] = (hRnd() - 0.5) * 2200;
      hPos[i * 3 + 2] = -26;
      const tint = hRnd();
      const b = 0.7 + hRnd() * 0.5;
      hCol[i * 3] = (tint > 0.55 ? 1 : 0.78) * b;
      hCol[i * 3 + 1] = (tint > 0.55 ? 1 : 0.9) * b;
      hCol[i * 3 + 2] = b;
    }
    const hGeo = new THREE.BufferGeometry();
    hGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
    hGeo.setAttribute('color', new THREE.BufferAttribute(hCol, 3));
    const heroMat = new THREE.PointsMaterial({
      size: 46,
      map: flareTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: false,
    });
    const heroes = new THREE.Points(hGeo, heroMat);
    heroes.frustumCulled = false;
    heroes.renderOrder = -700;
    this.group.add(heroes);

    // 5) 前景尘埃（两层 + 大颗散景）
    this.dustPos = new Float32Array(120 * 3);
    for (let i = 0; i < 120; i++) {
      this.dustPos[i * 3] = (rng() - 0.5) * 2200;
      this.dustPos[i * 3 + 1] = (rng() - 0.5) * 1800;
      this.dustPos[i * 3 + 2] = 6;
    }
    this.dust = this.makePoints(this.dustPos, 7, C.cyan, 0.16, -600);
    this.group.add(this.dust);

    this.nearDustPos = new Float32Array(34 * 3);
    for (let i = 0; i < 34; i++) {
      this.nearDustPos[i * 3] = (rng() - 0.5) * 2400;
      this.nearDustPos[i * 3 + 1] = (rng() - 0.5) * 1900;
      this.nearDustPos[i * 3 + 2] = 7;
    }
    this.nearDust = this.makePoints(this.nearDustPos, 22, '#9FE8FF', 0.05, -590);
    this.group.add(this.nearDust);

    this.bokehPos = new Float32Array(14 * 3);
    for (let i = 0; i < 14; i++) {
      this.bokehPos[i * 3] = (rng() - 0.5) * 2600;
      this.bokehPos[i * 3 + 1] = (rng() - 0.5) * 2000;
      this.bokehPos[i * 3 + 2] = 8;
    }
    this.bokeh = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
      size: 120,
      map: cloudTexture(),
      color: new THREE.Color('#7FC8E8'),
      transparent: true,
      opacity: 0.05,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: false,
    }));
    this.bokeh.geometry.setAttribute('position', new THREE.BufferAttribute(this.bokehPos, 3));
    this.bokeh.frustumCulled = false;
    this.bokeh.renderOrder = -580;
    this.group.add(this.bokeh);

    this.resize();
  }

  private makePoints(pos: Float32Array, size: number, color: string, opacity: number, order: number): THREE.Points {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size,
      map: glowTexture(),
      color: new THREE.Color(color),
      transparent: true,
      opacity,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: false,
    });
    const p = new THREE.Points(geo, mat);
    p.frustumCulled = false;
    p.renderOrder = order;
    return p;
  }

  private makeLayer(
    count: number, size: number, speed: number, bright: number,
    rangeX: number, rangeY: number, opacity: number, rng: () => number, phase: number,
  ): Layer {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = [[1, 1, 1], [0.66, 0.88, 1], [0.82, 0.94, 1], [0.6, 0.78, 1], [0.92, 0.86, 1]];
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rng() - 0.5) * rangeX;
      pos[i * 3 + 1] = (rng() - 0.5) * rangeY;
      pos[i * 3 + 2] = -30;
      const c = palette[Math.floor(rng() * palette.length) % palette.length];
      const b = bright * (0.42 + rng() * 0.75);
      col[i * 3] = c[0] * b;
      col[i * 3 + 1] = c[1] * b;
      col[i * 3 + 2] = c[2] * b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size,
      map: starTexture(),
      vertexColors: true,
      transparent: true,
      opacity,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: false,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = -700;
    this.group.add(points);
    return { points, pos, speed, halfH: rangeY / 2, halfW: rangeX / 2, mat, phase, baseOpacity: opacity };
  }

  resize(): void {
    const { viewW, viewH } = this.renderer;
    this.viewW = viewW;
    this.viewH = viewH;
    this.base.scale.set(viewW * 2.4, viewH * 2.4, 1);
    this.nebula.scale.set(viewW * 1.75, viewH * 1.75, 1);
  }

  update(dt: number, scrollY: number): void {
    this.t += dt;
    const half = this.viewH * 1.35;
    const halfW = this.viewW * 1.15;

    for (const l of this.layers) {
      const p = l.pos;
      const dy = l.speed * dt;
      for (let i = 1; i < p.length; i += 3) {
        p[i] -= dy;
        if (p[i] < -l.halfH) p[i] += l.halfH * 2;
      }
      (l.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      l.mat.opacity = l.baseOpacity * (0.92 + Math.sin(this.t * 0.7 + l.phase) * 0.08);
    }

    // 星云长卷：极慢呼吸 + 漂移（永不露边）
    this.nebula.position.x = Math.sin(this.t * 0.011) * 60;
    this.nebula.position.y = Math.sin(this.t * 0.017 + 1.3) * 42;

    for (const c of this.clouds) {
      c.sprite.position.x += c.vx * dt;
      c.sprite.position.y += c.vy * dt;
      if (c.sprite.position.y < -half) c.sprite.position.y += half * 2;
      if (c.sprite.position.x < -halfW) c.sprite.position.x += halfW * 2;
      if (c.sprite.position.x > halfW) c.sprite.position.x -= halfW * 2;
      (c.sprite.material as THREE.SpriteMaterial).opacity = c.base * (0.82 + Math.sin(this.t * 0.21 + c.vx) * 0.18);
    }

    this.scroll(this.dustPos, this.dust, 150 * dt, half);
    this.scroll(this.nearDustPos, this.nearDust, 260 * dt + scrollY * 0.00006, half);
    this.scroll(this.bokehPos, this.bokeh, 90 * dt, half);
  }

  private scroll(pos: Float32Array, points: THREE.Points, dy: number, half: number): void {
    for (let i = 1; i < pos.length; i += 3) {
      pos[i] -= dy;
      if (pos[i] < -half) pos[i] += half * 2;
    }
    (points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
