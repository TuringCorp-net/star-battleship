// 经验晶体：磁吸 + 吸附动画
import * as THREE from 'three';
import { Renderer } from '../render/renderer';
import { glowTexture } from '../render/textures';
import { C } from '../render/palette';
import { XP } from '../data/balance';
import type { Pickup } from './types';

export class Pickups {
  readonly list: Pickup[] = [];
  constructor(renderer: Renderer) {
    for (let i = 0; i < 220; i++) {
      const mat = new THREE.SpriteMaterial({
        map: glowTexture(),
        color: new THREE.Color(C.cyan),
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.position.z = 22;
      renderer.scene.add(sprite);
      this.list.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, xp: 1, t: 0, view: sprite });
    }
  }

  spawn(x: number, y: number, xp: number, elite = false): void {
    for (const p of this.list) {
      if (p.active) continue;
      p.active = true;
      p.x = x; p.y = y;
      p.vx = (Math.random() - 0.5) * 90;
      p.vy = (Math.random() - 0.5) * 90;
      p.xp = xp;
      p.t = 0;
      p.view.visible = true;
      const big = elite || xp >= 20;
      p.view.scale.set(big ? 34 : 18, big ? 34 : 18, 1);
      p.view.material.color.set(big ? C.gold : C.cyan);
      return;
    }
  }

  update(dt: number, px: number, py: number, magnet: number): number {
    let gained = 0;
    for (const p of this.list) {
      if (!p.active) continue;
      p.t += dt;
      const dx = px - p.x;
      const dy = py - p.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < magnet) {
        const pull = 900 + (1 - d / magnet) * 1500;
        p.vx += (dx / d) * pull * dt;
        p.vy += (dy / d) * pull * dt;
      } else {
        p.vx *= Math.exp(-2.2 * dt);
        p.vy *= Math.exp(-2.2 * dt);
        // 0.5s 后开始缓慢追向玩家，保证经验不会丢
        if (p.t > 0.5) {
          p.vx += (dx / d) * 320 * dt;
          p.vy += (dy / d) * 320 * dt;
        }
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (d < 26) {
        p.active = false;
        p.view.visible = false;
        gained += p.xp;
        continue;
      }
      if (p.t > 14) {
        p.active = false;
        p.view.visible = false;
        continue;
      }
      p.view.position.set(p.x, p.y, 22);
      const s = (p.xp >= 20 ? 34 : 18) * (0.85 + Math.sin(p.t * 8) * 0.15);
      p.view.scale.set(s, s, 1);
    }
    return gained;
  }

  clear(): void {
    for (const p of this.list) {
      p.active = false;
      p.view.visible = false;
    }
  }
}

export { XP };
