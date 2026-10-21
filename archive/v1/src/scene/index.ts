// ============================================================
// scene/index.ts — 背景装配（starfield + nebula + planet）与氛围光
// createBackground(scene, proc)：把三层背景挂进 scene，驱动
// update/setNode；createLights(scene)：5.4 氛围光（光源 ≤5）。
// ============================================================
import * as THREE from 'three';
import type { ProcGen } from '../core/contracts';
import { createStarfield } from './starfield';
import type { Starfield } from './starfield';
import { createNebula } from './nebula';
import type { Nebula } from './nebula';
import { createPlanet } from './planet';
import type { Planet } from './planet';

const SKY = '#0A0E1A'; // 0.2 UI 底：深空底色

// 5.4 氛围光参数
const AMBIENT = { color: '#88AACC', intensity: 0.5 };
const KEY = { color: '#FFFFFF', intensity: 1.2, pos: [3, 8, 6] as const };
const RIM = { color: '#4FC3F7', intensity: 0.25, pos: [-2, 3, -6] as const };
const SHIP_LIGHT = { color: '#00E5FF', intensity: 0.6, distance: 8, dy: -1.2 };

export interface Background {
  group: THREE.Group;
  starfield: Starfield;
  nebula: Nebula;
  planet: Planet;
  /** 每帧驱动：starfield 视差 + 星云漂移/滚动 + 行星自转 */
  update(dt: number, cameraPos: THREE.Vector3): void;
  /** 节点推进：星云色调过渡 + 星空整体旋转 */
  setNode(n: number): void;
  dispose(): void;
}

export function createBackground(scene: THREE.Scene, proc: ProcGen): Background {
  scene.background = new THREE.Color(SKY);
  const starfield = createStarfield();
  const nebula = createNebula();
  const planet = createPlanet(proc);
  const group = new THREE.Group();
  group.add(starfield.group, nebula.group, planet.group);
  scene.add(group);

  return {
    group,
    starfield,
    nebula,
    planet,
    update(dt: number, cameraPos: THREE.Vector3): void {
      starfield.update(dt, cameraPos);
      nebula.update(dt);
      planet.update(dt);
    },
    setNode(n: number): void {
      starfield.setNode(n);
      nebula.setNode(n);
    },
    dispose(): void {
      scene.remove(group);
      starfield.dispose();
      nebula.dispose();
      planet.dispose();
    },
  };
}

export interface SceneLights {
  ambient: THREE.AmbientLight;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  /** 战舰下方青色点光：随 shipPos 每帧跟随 */
  shipLight: THREE.PointLight;
  update(shipPos: THREE.Vector3): void;
}

export function createLights(scene: THREE.Scene): SceneLights {
  const ambient = new THREE.AmbientLight(AMBIENT.color, AMBIENT.intensity);
  const key = new THREE.DirectionalLight(KEY.color, KEY.intensity);
  key.position.set(...KEY.pos);
  const rim = new THREE.DirectionalLight(RIM.color, RIM.intensity);
  rim.position.set(...RIM.pos);
  const shipLight = new THREE.PointLight(SHIP_LIGHT.color, SHIP_LIGHT.intensity, SHIP_LIGHT.distance);
  shipLight.position.set(0, SHIP_LIGHT.dy, 0);
  scene.add(ambient, key, rim, shipLight);

  return {
    ambient,
    key,
    rim,
    shipLight,
    update(shipPos: THREE.Vector3): void {
      shipLight.position.set(shipPos.x, shipPos.y + SHIP_LIGHT.dy, shipPos.z);
    },
  };
}
