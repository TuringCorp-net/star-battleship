// 渲染器：正交相机 + 后处理链（fx=low 时直出）
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { POST, WORLD } from '../data/balance';

export type FxLevel = 'high' | 'low';

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  readonly fx: FxLevel;
  viewW: number = WORLD.width;
  viewH: number = WORLD.height;

  private composer: EffectComposer | null = null;

  constructor(canvas: HTMLCanvasElement, fx: FxLevel) {
    this.fx = fx;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: fx === 'high', powerPreference: 'high-performance' });
    this.gl.setClearColor(0x05070c, 1);
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.05;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.OrthographicCamera(-800, 800, 450, -450, 0.1, 400);
    this.camera.position.set(0, 0, 100);
    this.scene.add(this.camera);

    this.resize();

    if (fx === 'high') {
      const composer = new EffectComposer(this.gl);
      composer.addPass(new RenderPass(this.scene, this.camera));
      if (!new URLSearchParams(location.search).has('nobloom')) {
        const bloom = new UnrealBloomPass(
          new THREE.Vector2(window.innerWidth, window.innerHeight),
          POST.bloomStrength,
          0.55,
          POST.bloomThreshold,
        );
        composer.addPass(bloom);
      }
      composer.addPass(new OutputPass());
      this.composer = composer;
    }
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, this.fx === 'high' ? 1.75 : 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.gl.setPixelRatio(dpr);
    this.gl.setSize(w, h, false);

    const aspect = w / h;
    let viewH = WORLD.height;
    let viewW = viewH * aspect;
    if (viewW < 1240) {
      viewW = 1240;
      viewH = viewW / aspect;
    }
    this.viewW = viewW;
    this.viewH = viewH;
    const cam = this.camera;
    cam.left = -viewW / 2;
    cam.right = viewW / 2;
    cam.top = viewH / 2;
    cam.bottom = -viewH / 2;
    cam.updateProjectionMatrix();
    this.composer?.setSize(w, h);
  }

  /** 屏幕像素 → 世界坐标 */
  screenToWorld(px: number, py: number, out?: THREE.Vector3): THREE.Vector3 {
    const v = out ?? new THREE.Vector3();
    const nx = (px / window.innerWidth) * 2 - 1;
    const ny = -((py / window.innerHeight) * 2 - 1);
    v.set(nx * this.viewW * 0.5, ny * this.viewH * 0.5, 0);
    return v;
  }

  render(_time: number): void {
    if (this.composer) this.composer.render();
    else this.gl.render(this.scene, this.camera);
  }
}
