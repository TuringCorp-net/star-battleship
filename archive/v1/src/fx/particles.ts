// ============================================================
// fx/particles.ts — 粒子系统（THREE.Points + 自定义着色器，对象池复用）
// 订阅事件：
//   'fx:explosion' {pos, size, palette?} — 爆炸三档 12/30/80 粒子 + 冲击波环
//   'fx:trail'     {pos, color, kind}    — kind: 'engine' 引擎尾焰 /
//                                          'projectile' 弹道拖尾 / 'spark' 命中火花 /
//                                          'shield' 护盾涟漪（RingGeometry 扩散淡出）
// 性能纪律：预分配 Float32Array + 槽位复用，update() 内零 new（GDD 9.2）。
// ============================================================
import { mulberry32, type EventBus } from '../core/contracts';
import * as THREE from 'three';

const MAX_PARTICLES = 2048;
const MAX_RINGS = 16;
const POOL_CAMERA_SCALE = 300.0; // gl_PointSize 距离缩放常数（float，避免 GLSL int*float 报错）

interface ExplosionCfg {
  count: number;
  speed: number;
  life: [number, number];
  size: number;
  palette: string[];
}

/** 三档爆炸（GDD 9.3）：12 / 30 / 80 粒子 */
const EXPLOSION_CFG: Record<0 | 1 | 2, ExplosionCfg> = {
  0: { count: 12, speed: 5, life: [0.4, 0.7], size: 0.08, palette: ['#FFFFFF', '#FFD54F', '#FF9E80'] },
  1: { count: 30, speed: 7, life: [0.6, 1.0], size: 0.12, palette: ['#FFD54F', '#FF9800', '#FF5252', '#FFFFFF'] },
  2: { count: 80, speed: 10, life: [0.8, 1.4], size: 0.16, palette: ['#FF5252', '#FF9800', '#FFD54F', '#FFFFFF', '#4FC3F7'] },
};

const VERT = `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * float(${POOL_CAMERA_SCALE}) / max(1.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - vec2(0.5);
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, 0.0, d) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor, a);
}`;

interface Ring {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  t: number;
  dur: number;
  s0: number;
  s1: number;
}

function hexColor(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

export class ParticleSystem {
  private group = new THREE.Group();
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private points: THREE.Points;

  // GPU 缓冲（预分配，update 直接覆写）
  private pos = new Float32Array(MAX_PARTICLES * 3);
  private col = new Float32Array(MAX_PARTICLES * 3);
  private size = new Float32Array(MAX_PARTICLES);
  private alpha = new Float32Array(MAX_PARTICLES);
  // CPU 状态
  private vel = new Float32Array(MAX_PARTICLES * 3);
  private life = new Float32Array(MAX_PARTICLES);
  private maxLife = new Float32Array(MAX_PARTICLES);
  private active = new Uint8Array(MAX_PARTICLES);
  private cursor = 0;
  private rings: Ring[] = [];
  private unsubs: (() => void)[] = [];
  private rng: () => number = mulberry32((Date.now() ^ 0x9e3779b9) >>> 0);

  constructor(scene: THREE.Scene, events: EventBus) {
    this.createPool(MAX_PARTICLES);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    // 护盾涟漪环池
    const ringGeo = new THREE.RingGeometry(0.85, 1, 48);
    for (let i = 0; i < MAX_RINGS; i++) {
      const m = new THREE.MeshBasicMaterial({
        color: '#4FC3F7', transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, m);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, mat: m, active: false, t: 0, dur: 1, s0: 1, s1: 1 });
    }
    scene.add(this.group);

    this.unsubs.push(events.on('fx:explosion', (e) => {
      this.explode(e.pos[0], e.pos[1], e.pos[2], e.size, e.palette);
    }));
    this.unsubs.push(events.on('fx:trail', (e) => this.onTrail(e)));
  }

  /** 粒子池初始化（构造时调用；容量固定后重复调用安全） */
  createPool(max: number): void {
    const n = Math.max(1, Math.floor(max));
    this.cursor = 0;
    this.active.fill(0);
    this.life.fill(0);
    this.maxLife.fill(0);
    this.alpha.fill(0);
    this.size.fill(0);
    void n; // 容量上限以 MAX_PARTICLES 为准，池槽位预分配
  }

  /** 爆炸：三档粒子 + 冲击波环（size>=1 一环，size=2 双环）；palette 为可选单色覆盖 */
  explode(x: number, y: number, z: number, size: 0 | 1 | 2, palette?: string): void {
    const cfg = EXPLOSION_CFG[size];
    const pal = palette ? [palette] : cfg.palette;
    for (let i = 0; i < cfg.count; i++) {
      const dx = this.rng() * 2 - 1;
      const dy = this.rng() * 2 - 1;
      const dz = this.rng() * 2 - 1;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const speed = cfg.speed * (0.6 + this.rng() * 0.8);
      this.spawn(
        x, y, z,
        (dx / len) * speed, (dy / len) * speed, (dz / len) * speed,
        cfg.life[0] + this.rng() * (cfg.life[1] - cfg.life[0]),
        cfg.size * (0.6 + this.rng() * 0.8),
        pal[Math.floor(this.rng() * pal.length)],
      );
    }
    if (size >= 1) this.spawnRing(x, y, z, '#FFD54F', 0.2, 4 + size * 2.5, 0.5);
    if (size >= 2) this.spawnRing(x, y, z, '#4FC3F7', 0.1, 7, 0.7);
  }

  /** 拖尾事件分发：engine 尾焰 / projectile 弹道拖尾 / spark 命中火花 / shield 涟漪 */
  private onTrail(e: { pos: [number, number, number]; color: string; kind: string }): void {
    const [x, y, z] = e.pos;
    switch (e.kind) {
      case 'engine':
        this.spawn(x, y, z, (this.rng() - 0.5) * 0.6, (this.rng() - 0.5) * 0.6, 0.8 + this.rng() * 1.2,
          0.22 + this.rng() * 0.12, 0.06, '#4FC3F7');
        break;
      case 'projectile':
        this.spawn(x, y, z, 0, 0, 0, 0.12 + this.rng() * 0.08, 0.05, e.color);
        break;
      case 'spark':
        for (let i = 0; i < 3; i++) {
          this.spawn(x, y, z, (this.rng() - 0.5) * 6, (this.rng() - 0.5) * 6, (this.rng() - 0.5) * 6,
            0.25 + this.rng() * 0.15, 0.06, e.color);
        }
        break;
      case 'shield':
        this.spawnRing(x, y, z, e.color, 0.6, 1.6, 0.4);
        break;
      default:
        break;
    }
  }

  /** 槽位获取：环形游标线性探测（预分配，无 new） */
  private nextSlot(): number {
    for (let k = 0; k < MAX_PARTICLES; k++) {
      const i = (this.cursor + k) % MAX_PARTICLES;
      if (!this.active[i]) { this.cursor = (i + 1) % MAX_PARTICLES; return i; }
    }
    return -1;
  }

  private spawn(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, size: number, hex: string,
  ): void {
    const i = this.nextSlot();
    if (i < 0) return;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    const c = hexColor(hex);
    this.col[i3] = c[0]; this.col[i3 + 1] = c[1]; this.col[i3 + 2] = c[2];
    this.size[i] = size;
    this.life[i] = life; this.maxLife[i] = life;
    this.alpha[i] = 1;
    this.active[i] = 1;
  }

  private spawnRing(x: number, y: number, z: number, color: string, s0: number, s1: number, dur: number): void {
    for (const r of this.rings) {
      if (r.active) continue;
      r.active = true; r.t = 0; r.dur = dur; r.s0 = s0; r.s1 = s1;
      r.mat.color.set(color);
      r.mesh.position.set(x, y, z);
      r.mesh.scale.setScalar(s0);
      r.mesh.visible = true;
      r.mat.opacity = 1;
      return;
    }
  }

  /** 每帧推进（固定步长由 GameLoop 驱动；update 内零 new） */
  update(dt: number): void {
    let dirty = false;
    const damping = Math.exp(-1.4 * dt);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (!this.active[i]) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.active[i] = 0;
        this.alpha[i] = 0;
        dirty = true;
        continue;
      }
      const i3 = i * 3;
      this.vel[i3] *= damping; this.vel[i3 + 1] *= damping; this.vel[i3 + 2] *= damping;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      this.alpha[i] = this.life[i] / this.maxLife[i];
      dirty = true;
    }
    if (dirty) {
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.aColor.needsUpdate = true;
      this.geo.attributes.aSize.needsUpdate = true;
      this.geo.attributes.aAlpha.needsUpdate = true;
    }
    // 护盾涟漪：扩散 + 淡出
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const k = Math.min(r.t / r.dur, 1);
      const e = 1 - Math.pow(1 - k, 3);
      r.mesh.scale.setScalar(r.s0 + (r.s1 - r.s0) * e);
      r.mat.opacity = 1 - k;
      if (k >= 1) { r.active = false; r.mesh.visible = false; r.mat.opacity = 0; }
    }
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
    this.group.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    for (const r of this.rings) { r.mat.dispose(); r.mesh.geometry.dispose(); }
  }
}
