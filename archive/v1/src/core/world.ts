import * as THREE from 'three';
import type { BattleWorld, EnemyEntity, Projectile, ShipEntity } from './contracts';
import { EventBus } from './contracts';

// 空间网格：16x16 格覆盖 ±6 x、-2..10 z（战斗区域）
const GRID = 16;
const CELL = 12 / GRID;
const Z_MIN = -2;

function cellIndex(x: number, z: number): [number, number] {
  const gx = Math.max(0, Math.min(GRID - 1, Math.floor((x + 6) / CELL)));
  const gz = Math.max(0, Math.min(GRID - 1, Math.floor((z - Z_MIN) / CELL)));
  return [gx, gz];
}

export class BattleWorldImpl implements BattleWorld {
  scene: THREE.Scene;
  enemies: EnemyEntity[] = [];
  projectiles: Projectile[] = [];
  ship: ShipEntity | null = null;

  private grid: Set<EnemyEntity>[][] = Array.from({ length: GRID }, () =>
    Array.from({ length: GRID }, () => new Set<EnemyEntity>())
  );
  private tmpVec = new THREE.Vector3();
  private events: EventBus;

  constructor(scene: THREE.Scene, events: EventBus) {
    this.scene = scene;
    this.events = events;
  }

  addEnemy(e: EnemyEntity): void {
    this.enemies.push(e);
    const [gx, gz] = cellIndex(e.root.position.x, e.root.position.z);
    this.grid[gx][gz].add(e);
  }

  removeEnemy(e: EnemyEntity): void {
    const i = this.enemies.indexOf(e);
    if (i >= 0) this.enemies.splice(i, 1);
    for (let gx = 0; gx < GRID; gx++) for (let gz = 0; gz < GRID; gz++) this.grid[gx][gz].delete(e);
    this.events.emit('enemy:count', { remaining: this.enemies.length });
  }

  addProjectile(p: Projectile): void { this.projectiles.push(p); }
  removeProjectile(p: Projectile): void {
    const i = this.projectiles.indexOf(p);
    if (i >= 0) this.projectiles.splice(i, 1);
  }

  private refreshGrid(e: EnemyEntity): void {
    for (let gx = 0; gx < GRID; gx++) for (let gz = 0; gz < GRID; gz++) this.grid[gx][gz].delete(e);
    const [gx, gz] = cellIndex(e.root.position.x, e.root.position.z);
    this.grid[gx][gz].add(e);
  }

  /** 每帧调用：更新网格 + 清理死亡实体 */
  update(dt: number): void {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      this.refreshGrid(e);
    }
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.alive) {
        this.enemies.splice(i, 1);
        this.events.emit('enemy:count', { remaining: this.enemies.length });
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p.alive) {
        this.projectiles.splice(i, 1);
        this.scene.remove(p.root);
      }
    }
    void dt;
  }

  /** 锁敌查询：返回距 pos 最近、射程内、且未被遮挡的敌人 */
  queryTarget(pos: THREE.Vector3, maxDist: number, _prefer?: EnemyEntity): EnemyEntity | null {
    let best: EnemyEntity | null = null;
    let bestDist = maxDist;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = pos.distanceTo(e.root.position);
      if (d > bestDist) continue;
      if (this.isBlocked(pos, e)) continue;
      best = e; bestDist = d;
    }
    return best;
  }

  /** 遮挡检测：pos 到 target 之间是否有其他敌人挡路 */
  isBlocked(pos: THREE.Vector3, target: EnemyEntity): boolean {
    const dir = this.tmpVec.copy(target.root.position).sub(pos);
    const dist = dir.length();
    if (dist < 0.01) return false;
    dir.normalize();
    for (const e of this.enemies) {
      if (e === target || !e.alive) continue;
      const toE = new THREE.Vector3().copy(e.root.position).sub(pos);
      const t = toE.dot(dir);
      if (t <= 0.2 || t >= dist - 0.2) continue;
      const lateral = toE.lengthSq() - t * t;
      const r = e.radius + 0.25;
      if (lateral < r * r) return true;
    }
    return false;
  }

  queryArea(pos: THREE.Vector3, radius: number): EnemyEntity[] {
    const out: EnemyEntity[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (pos.distanceTo(e.root.position) <= radius + e.radius) out.push(e);
    }
    return out;
  }

  /** 主炮贯穿光束：x 为中心，halfWidth 为半宽，伤害路径上所有敌人；返回命中数 */
  beamAll(damage: number, x: number, halfWidth: number): number {
    let hits = 0;
    for (const e of [...this.enemies]) {
      if (!e.alive) continue;
      const p = e.root.position;
      if (Math.abs(p.x - x) <= halfWidth + e.radius && p.z > -12 && p.z < 4) {
        e.takeDamage(damage, { kind: 'pierce' });
        hits++;
      }
    }
    return hits;
  }

  clear(): void {
    for (const e of this.enemies) { this.scene.remove(e.root); e.dispose(); }
    for (const p of this.projectiles) this.scene.remove(p.root);
    this.enemies.length = 0;
    this.projectiles.length = 0;
    for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) this.grid[i][j].clear();
    this.ship = null;
  }
}
