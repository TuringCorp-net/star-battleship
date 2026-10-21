// 敌人行为：3 族群 × 4 型 + 精英；全部程序化
import { ENEMIES, type EnemyKey } from '../data/balance';
import { C } from '../render/palette';
import { clamp } from '../core/math2';
import type { World } from '../world/world';
import type { Enemy } from '../world/types';

export class EnemySystem {
  constructor(private world: World) {}

  spawn(kind: EnemyKey, x: number, y: number, elite = false): Enemy {
    const e = this.world.spawnEnemy(kind, x, y, elite);
    // 初始速度/姿态
    switch (kind) {
      case 'rock_spike':
        e.data.dir = Math.atan2(this.world.player.y - y, this.world.player.x - x);
        break;
      case 'pirate_raider':
        e.data.dir = Math.atan2(this.world.player.y - y, this.world.player.x - x);
        break;
      case 'swarm_bee':
        e.data.phase = Math.random() * Math.PI * 2;
        break;
      default:
        break;
    }
    return e;
  }

  update(dt: number): void {
    const w = this.world;
    const p = w.player;
    for (const e of w.enemies) {
      if (!e.alive) continue;
      if (e.boss) continue; // Boss 由 Boss 控制器驱动
      e.view.position.set(e.x, e.y, 10);
      e.view.rotation.z = Math.atan2(e.vy, e.vx) - Math.PI / 2;
      e.view.scale.setScalar(1 + Math.min(0.08, e.flash * 0.7));
      const slow = e.status.slow > 0 ? 0.6 : 1;
      const speed = ENEMIES[e.kind].speed * slow;

      switch (e.kind) {
        case 'rock_drift': {
          e.vy = -speed;
          e.vx = Math.sin(e.t * 0.6) * 26;
          e.view.rotation.z += dt * 0.4;
          break;
        }
        case 'rock_split': {
          e.vy = -speed * 0.8;
          e.vx = Math.sin(e.t * 0.4) * 18;
          e.view.rotation.z += dt * 0.25;
          break;
        }
        case 'rock_spike': {
          if (e.t < 0.5) {
            e.vx *= 0.96;
            e.vy *= 0.96;
          } else {
            const a = e.data.dir ?? 0;
            e.vx = Math.cos(a) * speed;
            e.vy = Math.sin(a) * speed;
          }
          e.view.rotation.z += dt * 3;
          break;
        }
        case 'rock_giant': {
          e.vy = -speed * 0.5;
          e.vx = Math.sin(e.t * 0.3) * 20;
          e.view.rotation.z += dt * 0.12;
          // 陨石雨
          e.fireCd -= dt;
          if (e.fireCd <= 0) {
            e.fireCd = e.elite ? 1.5 : 2.6;
            for (let i = 0; i < (e.elite ? 5 : 3); i++) {
              const a = Math.PI / 2 + (i - 1) * 0.42;
              this.world.spawnBullet({
                x: e.x, y: e.y - e.radius * 0.5,
                vx: Math.cos(a) * 210, vy: Math.sin(a) * 210,
                damage: 12, team: 'enemy', kind: 'orb', color: C.danger, size: 24, r: 12, life: 4,
              });
            }
          }
          break;
        }
        case 'pirate_raider': {
          const a = e.data.dir ?? Math.PI / 2;
          if (e.t < 2.2) {
            e.vx = Math.cos(a) * speed;
            e.vy = Math.sin(a) * speed;
          } else {
            e.vx *= 0.94;
            e.vy *= 0.94;
            e.fireCd -= dt;
            if (e.fireCd <= 0 && Math.hypot(p.x - e.x, p.y - e.y) < 600) {
              e.fireCd = 1.1;
              this.shootAt(e, p.x, p.y, 300, 10);
            }
          }
          break;
        }
        case 'pirate_fighter': {
          const d = Math.hypot(p.x - e.x, p.y - e.y);
          const a = Math.atan2(p.y - e.y, p.x - e.x);
          if (d > 420) {
            e.vx += Math.cos(a) * speed * dt * 1.6;
            e.vy += Math.sin(a) * speed * dt * 1.6;
          } else if (d < 240) {
            e.vx -= Math.cos(a) * speed * dt * 2.4;
            e.vy -= Math.sin(a) * speed * dt * 2.4;
          } else {
            e.vx += Math.cos(a + Math.PI / 2) * speed * dt * 1.1;
            e.vy += Math.sin(a + Math.PI / 2) * speed * dt * 1.1;
          }
          e.vx = clamp(e.vx, -speed, speed);
          e.vy = clamp(e.vy, -speed, speed);
          e.fireCd -= dt;
          if (e.fireCd <= 0 && d < 560) {
            e.fireCd = 1.5;
            this.shootAt(e, p.x, p.y, 340, 9);
          }
          break;
        }
        case 'pirate_gunboat': {
          const d = Math.hypot(p.x - e.x, p.y - e.y);
          if (d > 500) { e.vy = -speed; e.vx *= 0.95; }
          else { e.vx *= 0.94; e.vy *= 0.94; }
          e.fireCd -= dt;
          if (e.fireCd <= 0 && d < 700) {
            e.fireCd = e.elite ? 1.8 : 2.6;
            const base = Math.atan2(p.y - e.y, p.x - e.x);
            const n = e.elite ? 5 : 3;
            for (let i = 0; i < n; i++) {
              const a = base + (i - (n - 1) / 2) * 0.22;
              this.world.spawnBullet({
                x: e.x, y: e.y - 10,
                vx: Math.cos(a) * 250, vy: Math.sin(a) * 250,
                damage: 10, team: 'enemy', kind: 'orb', color: C.pirate, size: 18, r: 9, life: 4,
              });
            }
          }
          break;
        }
        case 'pirate_flagship': {
          e.vy = -speed * 0.6;
          e.fireCd -= dt;
          if (e.fireCd <= 0) {
            e.fireCd = 1.4;
            const base = Math.atan2(p.y - e.y, p.x - e.x);
            for (let i = 0; i < 7; i++) {
              const a = base + (i - 3) * 0.2;
              this.world.spawnBullet({
                x: e.x, y: e.y, vx: Math.cos(a) * 260, vy: Math.sin(a) * 260,
                damage: 12, team: 'enemy', kind: 'orb', color: C.pirate, size: 20, r: 10, life: 4.5,
              });
            }
          }
          break;
        }
        case 'swarm_bee': {
          const a = Math.atan2(p.y - e.y, p.x - e.x);
          const wob = Math.sin(e.t * 6 + (e.data.phase ?? 0)) * 0.7;
          e.vx = Math.cos(a + wob) * speed;
          e.vy = Math.sin(a + wob) * speed;
          break;
        }
        case 'swarm_beetle': {
          const a = Math.atan2(p.y - e.y, p.x - e.x);
          e.vx += Math.cos(a) * speed * dt * 0.8;
          e.vy += Math.sin(a) * speed * dt * 0.8;
          e.vx = clamp(e.vx, -speed, speed);
          e.vy = clamp(e.vy, -speed, speed);
          break;
        }
        case 'swarm_spitter': {
          const d = Math.hypot(p.x - e.x, p.y - e.y);
          const a = Math.atan2(p.y - e.y, p.x - e.x);
          if (d < 380) { e.vx -= Math.cos(a) * speed * dt * 2; e.vy -= Math.sin(a) * speed * dt * 2; }
          else if (d > 560) { e.vx += Math.cos(a) * speed * dt * 1.5; e.vy += Math.sin(a) * speed * dt * 1.5; }
          e.vx = clamp(e.vx, -speed, speed);
          e.vy = clamp(e.vy, -speed, speed);
          e.fireCd -= dt;
          if (e.fireCd <= 0 && d < 620) {
            e.fireCd = 2.2;
            const lead = 0.35;
            const tx = p.x + p.vx * lead;
            const ty = p.y + p.vy * lead;
            const ba = Math.atan2(ty - e.y, tx - e.x);
            this.world.spawnBullet({
              x: e.x, y: e.y, vx: Math.cos(ba) * 230, vy: Math.sin(ba) * 230,
              damage: 14, team: 'enemy', kind: 'acid', color: C.swarm, size: 22, r: 11, life: 4, aoe: 54,
            });
            this.world.sfx('shoot_missile', e.x, e.y, 0.25);
          }
          break;
        }
        case 'swarm_hive': {
          e.vy = -speed * 0.4;
          e.fireCd -= dt;
          if (e.fireCd <= 0) {
            e.fireCd = 2.8;
            for (let i = 0; i < 3; i++) {
              const a = Math.random() * Math.PI * 2;
              const child = this.spawn('swarm_bee', e.x + Math.cos(a) * 50, e.y + Math.sin(a) * 50);
              child.vx = Math.cos(a) * 200;
              child.vy = Math.sin(a) * 200;
            }
          }
          break;
        }
      }

      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.x = clamp(e.x, -1200, 1200);
      if (e.y < -700 || e.y > 1100) {
        e.x = clamp(e.x, -800, 800);
      }
      // 出界回收（从下方/侧面离开）
      if (e.y < -820 || Math.abs(e.x) > 1300) {
        e.alive = false;
        this.world.removeEnemyView(e);
      }
    }
  }

  private shootAt(e: Enemy, tx: number, ty: number, speed: number, dmg: number): void {
    const a = Math.atan2(ty - e.y, tx - e.x);
    this.world.spawnBullet({
      x: e.x, y: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      damage: dmg, team: 'enemy', kind: 'orb', color: C.danger, size: 18, r: 9, life: 4,
    });
  }

  clear(): void {
    // 由 World.clear() 统一清理
  }
}
