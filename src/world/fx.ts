// 特效：粒子 / 冲击波环 / 光束 / 数字（全部池化，零每帧分配）
import * as THREE from 'three';
import { Renderer } from '../render/renderer';
import { ringTexture, streakTexture } from '../render/textures';
import { C } from '../render/palette';

const MAX_PARTICLES = 1600;
const MAX_RINGS = 20;

const PART_VERT = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aAlpha;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio;
    vColor = aColor;
    vAlpha = aAlpha;
  }
`;

const PART_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d);
    float a = smoothstep(0.5, 0.05, r);
    a = pow(a, 1.6);
    gl_FragColor = vec4(vColor * (0.6 + a), a * vAlpha);
  }
`;

interface Ring {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  from: number;
  to: number;
}

interface Beam {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  width: number;
}

export class Fx {
  private particleGeo: THREE.BufferGeometry;
  private particlePoints: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private px: Float32Array;
  private py: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private baseSize: Float32Array;
  private head = 0;
  private pMat: THREE.ShaderMaterial;

  private rings: Ring[] = [];
  private beams: Beam[] = [];
  private time = 0;

  constructor(renderer: Renderer) {
    this.pos = new Float32Array(MAX_PARTICLES * 3);
    this.col = new Float32Array(MAX_PARTICLES * 3);
    this.size = new Float32Array(MAX_PARTICLES);
    this.alpha = new Float32Array(MAX_PARTICLES);
    this.px = new Float32Array(MAX_PARTICLES);
    this.py = new Float32Array(MAX_PARTICLES);
    this.vx = new Float32Array(MAX_PARTICLES);
    this.vy = new Float32Array(MAX_PARTICLES);
    this.life = new Float32Array(MAX_PARTICLES);
    this.maxLife = new Float32Array(MAX_PARTICLES);
    this.drag = new Float32Array(MAX_PARTICLES);
    this.grav = new Float32Array(MAX_PARTICLES);
    this.baseSize = new Float32Array(MAX_PARTICLES);

    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.particleGeo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    this.particleGeo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.particleGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.pMat = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) } },
      vertexShader: PART_VERT,
      fragmentShader: PART_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.particlePoints = new THREE.Points(this.particleGeo, this.pMat);
    this.particlePoints.frustumCulled = false;
    this.particlePoints.position.z = 30;
    renderer.scene.add(this.particlePoints);

    const ringTex = ringTexture();
    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new THREE.SpriteMaterial({
        map: ringTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.position.z = 28;
      renderer.scene.add(sprite);
      this.rings.push({ sprite, life: 0, maxLife: 1, from: 0, to: 1 });
    }

    const beamMat = new THREE.MeshBasicMaterial({
      map: streakTexture(),
      color: new THREE.Color(C.gold),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), beamMat.clone());
      mesh.visible = false;
      mesh.position.z = 26;
      renderer.scene.add(mesh);
      this.beams.push({ mesh, life: 0, maxLife: 1, width: 1 });
    }
  }

  resize(): void {
    this.pMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
  }

  spawn(
    x: number, y: number, vx: number, vy: number, life: number,
    size: number, color: string, opts: { drag?: number; grav?: number; add?: boolean } = {},
  ): void {
    const i = this.head;
    this.head = (this.head + 1) % MAX_PARTICLES;
    const c = new THREE.Color(color);
    this.px[i] = x; this.py[i] = y;
    this.vx[i] = vx; this.vy[i] = vy;
    this.life[i] = life; this.maxLife[i] = life;
    this.baseSize[i] = size * (0.75 + Math.random() * 0.5);
    this.drag[i] = opts.drag ?? 2.2;
    this.grav[i] = opts.grav ?? 0;
    this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
    this.alpha[i] = 1;
    this.size[i] = this.baseSize[i];
  }

  burst(x: number, y: number, n: number, speed: number, color: string, life = 0.5, size = 12): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.85);
      this.spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + Math.random() * 0.7), size, color, { drag: 2.6 });
    }
  }

  sparks(x: number, y: number, n: number, color: string, dirX = 0, dirY = 1): void {
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(dirY, dirX) + (Math.random() - 0.5) * 1.5;
      const s = 120 + Math.random() * 260;
      this.spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.18 + Math.random() * 0.22, 8, color, { drag: 5 });
    }
  }

  ring(x: number, y: number, from: number, to: number, color: string, life = 0.45): void {
    for (const r of this.rings) {
      if (r.life > 0) continue;
      r.life = life;
      r.maxLife = life;
      r.from = from;
      r.to = to;
      r.sprite.visible = true;
      r.sprite.position.set(x, y, 28);
      (r.sprite.material as THREE.SpriteMaterial).color.set(color);
      (r.sprite.material as THREE.SpriteMaterial).opacity = 0.8;
      r.sprite.scale.set(from, from, 1);
      return;
    }
  }

  beam(x: number, y: number, angle: number, length: number, width: number, color: string, life = 0.22): void {
    for (const b of this.beams) {
      if (b.life > 0) continue;
      b.life = life;
      b.maxLife = life;
      b.width = width;
      b.mesh.visible = true;
      (b.mesh.material as THREE.MeshBasicMaterial).color.set(color);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = 0.95;
      b.mesh.position.set(x, y, 26);
      b.mesh.rotation.z = angle - Math.PI / 2;
      b.mesh.scale.set(width, length, 1);
      // 让平面以起点为锚点向目标方向延伸
      b.mesh.position.x += Math.cos(angle) * length * 0.5;
      b.mesh.position.y += Math.sin(angle) * length * 0.5;
      return;
    }
  }

  update(dt: number): void {
    this.time += dt;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      const damp = Math.exp(-this.drag[i] * dt);
      this.vx[i] *= damp;
      this.vy[i] = this.vy[i] * damp - this.grav[i] * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pos[i * 3] = this.px[i];
      this.pos[i * 3 + 1] = this.py[i];
      this.alpha[i] = k * k;
      this.size[i] = this.baseSize[i] * (0.35 + k * 0.9);
    }
    this.particleGeo.attributes.position.needsUpdate = true;
    this.particleGeo.attributes.aColor.needsUpdate = true;
    this.particleGeo.attributes.aSize.needsUpdate = true;
    this.particleGeo.attributes.aAlpha.needsUpdate = true;

    for (const r of this.rings) {
      if (r.life <= 0) {
        r.sprite.visible = false;
        continue;
      }
      r.life -= dt;
      const k = 1 - Math.max(0, r.life) / r.maxLife;
      const s = r.from + (r.to - r.from) * (1 - Math.pow(1 - k, 3));
      r.sprite.scale.set(s, s, 1);
      (r.sprite.material as THREE.SpriteMaterial).opacity = 0.85 * (1 - k) * (1 - k);
      if (r.life <= 0) r.sprite.visible = false;
    }

    for (const b of this.beams) {
      if (b.life <= 0) {
        b.mesh.visible = false;
        continue;
      }
      b.life -= dt;
      const k = Math.max(0, b.life / b.maxLife);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = 0.95 * k;
      b.mesh.scale.x = b.width * (0.55 + 0.45 * k);
      if (b.life <= 0) b.mesh.visible = false;
    }
  }
}
