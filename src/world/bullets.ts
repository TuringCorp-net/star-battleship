// 弹道：对象池 + InstancedMesh（方弹=光条，敌弹=环核）
import * as THREE from 'three';
import { Renderer } from '../render/renderer';
import { ringBulletTexture, streakTexture } from '../render/textures';
import { C } from '../render/palette';
import type { Bullet, BulletSpec, Enemy } from './types';

const MAX_PLAYER = 420;
const MAX_ENEMY = 760;

function emptyBullet(): Bullet {
  return {
    active: false, x: 0, y: 0, vx: 0, vy: 0, r: 6, damage: 0, team: 'player',
    life: 0, aoe: 0, pierce: 0, kind: 'streak', color: C.cyan, size: 10,
    angle: 0, homing: 0, target: null, hit: null, grazed: false,
    bounces: 0, burn: false, pull: 0,
  };
}

export class Bullets {
  readonly player: Bullet[] = [];
  readonly enemy: Bullet[] = [];
  private playerMesh: THREE.InstancedMesh;
  private enemyMesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();

  constructor(renderer: Renderer) {
    for (let i = 0; i < MAX_PLAYER; i++) this.player.push(emptyBullet());
    for (let i = 0; i < MAX_ENEMY; i++) this.enemy.push(emptyBullet());

    const streakMat = new THREE.MeshBasicMaterial({
      map: streakTexture(),
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.playerMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), streakMat, MAX_PLAYER);
    this.playerMesh.frustumCulled = false;
    this.playerMesh.position.z = 20;
    this.playerMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PLAYER * 3), 3);
    renderer.scene.add(this.playerMesh);

    const orbMat = new THREE.MeshBasicMaterial({
      map: ringBulletTexture(),
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.enemyMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), orbMat, MAX_ENEMY);
    this.enemyMesh.frustumCulled = false;
    this.enemyMesh.position.z = 21;
    this.enemyMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_ENEMY * 3), 3);
    renderer.scene.add(this.enemyMesh);
  }

  spawn(spec: BulletSpec): Bullet | null {
    const pool = spec.team === 'player' ? this.player : this.enemy;
    for (const b of pool) {
      if (b.active) continue;
      b.active = true;
      b.x = spec.x; b.y = spec.y;
      b.vx = spec.vx; b.vy = spec.vy;
      b.damage = spec.damage;
      b.team = spec.team;
      b.kind = spec.kind ?? (spec.team === 'player' ? 'streak' : 'orb');
      b.color = spec.color ?? (spec.team === 'player' ? C.cyan : C.danger);
      b.size = spec.size ?? (spec.team === 'player' ? 22 : 24);
      b.r = spec.r ?? (spec.team === 'player' ? 7 : 9);
      b.life = spec.life ?? 2.4;
      b.aoe = spec.aoe ?? 0;
      b.pierce = spec.pierce ?? 0;
      b.homing = spec.homing ?? 0;
      b.target = spec.target ?? null;
      b.angle = Math.atan2(b.vy, b.vx);
      b.hit = b.pierce > 0 || (spec.bounces ?? 0) > 0 ? new Set() : null;
      b.grazed = false;
      b.bounces = spec.bounces ?? 0;
      b.burn = spec.burn ?? false;
      b.pull = spec.pull ?? 0;
      return b;
    }
    return null;
  }

  update(dt: number): void {
    for (const b of this.player) {
      if (!b.active) continue;
      this.step(b, dt);
    }
    for (const b of this.enemy) {
      if (!b.active) continue;
      this.step(b, dt);
    }
  }

  private step(b: Bullet, dt: number): void {
    b.life -= dt;
    if (b.homing > 0) {
      const t: Enemy | null = b.target && b.target.alive ? b.target : null;
      if (t) {
        const want = Math.atan2(t.y - b.y, t.x - b.x);
        let d = want - b.angle;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        b.angle += Math.max(-b.homing * dt, Math.min(b.homing * dt, d));
        const sp = Math.hypot(b.vx, b.vy);
        b.vx = Math.cos(b.angle) * sp;
        b.vy = Math.sin(b.angle) * sp;
      }
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.life <= 0 || b.x < -1400 || b.x > 1400 || b.y < -900 || b.y > 1100) b.active = false;
  }

  kill(b: Bullet): void {
    b.active = false;
  }

  clear(): void {
    for (const b of this.player) b.active = false;
    for (const b of this.enemy) b.active = false;
  }

  render(): void {
    this.sync(this.player, this.playerMesh);
    this.sync(this.enemy, this.enemyMesh);
  }

  private sync(pool: Bullet[], mesh: THREE.InstancedMesh): void {
    let n = 0;
    const colors = mesh.instanceColor!;
    for (const b of pool) {
      if (!b.active) continue;
      const stretch = b.team === 'player' ? 3.4 : 1;
      this.dummy.position.set(b.x, b.y, 0);
      this.dummy.rotation.set(0, 0, b.angle - Math.PI / 2);
      this.dummy.scale.set(b.size, b.size * stretch, 1);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(n, this.dummy.matrix);
      this.color.set(b.color);
      colors.setXYZ(n, this.color.r, this.color.g, this.color.b);
      n++;
      if (n >= mesh.count) break;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    colors.needsUpdate = true;
  }
}
