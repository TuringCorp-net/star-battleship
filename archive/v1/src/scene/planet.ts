// ============================================================
// scene/planet.ts — 程序化球体行星远景（视觉文档 5.3）
// Sphere(6,24,24) 位置 (9,5,-100)；行星纹理（基色渐变+大陆+环形山+
// 极冠）+ 大气外球（matGlass 半透明 + emissive 微弱边缘光）；
// 极慢自转 0.01 rad/s。Draw call 2。
// Boss 节点由外部把 visible 置 false（替换为碎星巨岩母体远景）。
// ============================================================
import * as THREE from 'three';
import type { ProcGen } from '../core/contracts';
import { createPlanetTexture } from '../procgen/texture';

const RADIUS = 6;
const ATMOS_SCALE = 1.05;            // 大气球半径 6.3
const SEG = 24;
const POS: [number, number, number] = [9, 5, -100];
const ROT_SPEED = 0.01;              // rad/s
const MAIN = '#4FC3F7';              // 蓝绿基色
const ACCENT = '#26A69A';
const ATMOS_EMISSIVE = 0.25;         // 大气边缘光强度（5.3）

export interface Planet {
  group: THREE.Group;
  /** Boss 节点时置 false 隐藏行星（5.3 替换为巨岩母体） */
  visible: boolean;
  update(dt: number): void;
  dispose(): void;
}

export function createPlanet(proc: ProcGen, seed = 4242): Planet {
  const group = new THREE.Group();
  const tex = createPlanetTexture(seed, MAIN, ACCENT);

  // 行星本体：受光 + 纹理
  const bodyMat = proc.matBase('#ffffff', 0.9, 0.05);
  bodyMat.map = tex;
  const body = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, SEG, SEG), bodyMat);

  // 大气：半透明外球 + 微弱自发光（菲涅尔简化版）
  const atmosMat = proc.matGlass(MAIN, 0.12, MAIN);
  atmosMat.emissiveIntensity = ATMOS_EMISSIVE;
  const atmos = new THREE.Mesh(new THREE.SphereGeometry(RADIUS * ATMOS_SCALE, SEG, SEG), atmosMat);

  group.add(body, atmos);
  group.position.set(...POS);

  return {
    group,
    get visible(): boolean { return group.visible; },
    set visible(v: boolean) { group.visible = v; },
    update(dt: number): void {
      group.rotation.y += ROT_SPEED * dt;
    },
    dispose(): void {
      group.clear();
      body.geometry.dispose();
      atmos.geometry.dispose();
      bodyMat.dispose();
      atmosMat.dispose();
      tex.dispose();
    },
  };
}
