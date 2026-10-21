// ============================================================
// enemies/index.ts — EnemySystem：波次推进 + Boss 触发 + 每帧更新
// 装配（ASSEMBLY.md）：const enemySys = new EnemySystem(world, proc, events, { nodeIndex });
// 节点推进：main 监听 'node:complete' 后调用 enemySys.start(nextNode)
// ============================================================
import * as THREE from 'three';
import type { BattleWorld, EnemyEntity, EventBus, ProcGen, ShipEntity } from '../core/contracts';
import { EnemyShotPool } from './projectile';
import { WaveDirector, getNodeType } from './waves';
import { BossRock } from './boss';
import type { EnemyCtx } from './registry';

export { ENEMY_DEFS, createEnemy, scaleHp, scaleDmg } from './registry';
export type { EnemyDef, EnemyCtx, EnemyOpts, EnemyFamily } from './registry';
export { WaveDirector, getNodeType } from './waves';
export { BossRock, createBoss } from './boss';
export { EnemyShotPool, EnemyShot } from './projectile';
export type { EnemyShotKind } from './projectile';
export { applyElite } from './elite';
export { BaseEnemy } from './base';
export type { KillableEnemy } from './base';

export interface EnemySystemOptions {
  nodeIndex?: number;
}

/** 由自身驱动（Boss 陨石）的实体标记：EnemySystem 跳过其 update/撞击 */
interface SelfDriven {
  selfDriven: boolean;
}

interface Ramable {
  ram(): void;
  readonly dmg: number;
}

export class EnemySystem {
  private world: BattleWorld;
  private events: EventBus;
  private ctx: EnemyCtx;
  private director: WaveDirector;
  private shots: EnemyShotPool;
  private boss: BossRock | null = null;
  private kills = 0;
  private over = false;
  private tmp = new THREE.Vector3();
  private unsubKill: () => void;

  constructor(world: BattleWorld, proc: ProcGen, events: EventBus, opts: EnemySystemOptions = {}) {
    this.world = world;
    this.events = events;
    this.shots = new EnemyShotPool(world, proc, events);
    this.ctx = { world, proc, events, shots: this.shots };
    this.director = new WaveDirector(this.ctx, (ni, nt) => {
      events.emit('node:complete', { nodeIndex: ni, nodeType: nt });
    });
    this.unsubKill = events.on('enemy:killed', () => { this.kills++; });
    void opts;
  }

  /** 开始一个新节点（Boss 节点自动生成 Boss；节点推进由 main 驱动） */
  start(nodeIndex: number): void {
    this.over = false;
    this.clearEnemies();
    this.shots.clear();
    this.director.start(nodeIndex);
    if (getNodeType(nodeIndex) === 'boss') {
      this.boss = new BossRock(this.ctx, () => this.onBossDeath());
    }
  }

  update(dt: number): void {
    if (this.over) return;
    this.director.update(dt);
    this.boss?.update(dt);
    this.shots.update(dt);
    this.updateEnemies(dt);
  }

  /** 调试钩子：击杀当前所有敌人 */
  killAll(): void {
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      if (e.alive) e.takeDamage(99999);
    }
    this.shots.clear();
  }

  /** 调试钩子：跳过当前节点（Boss 节点由 killAll 触发 run:end） */
  skipNode(): void {
    this.killAll();
    if (this.boss) return;
    this.director.skip();
  }

  dispose(): void {
    this.clearEnemies();
    this.shots.dispose();
    this.boss?.dispose();
    this.boss = null;
    this.unsubKill();
  }

  // ---------- 内部 ----------

  private updateEnemies(dt: number): void {
    const ship = this.world.ship;
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      if (!e.alive || e === this.boss) continue;
      const sd = e as EnemyEntity & SelfDriven;
      if (sd.selfDriven) continue;   // Boss 陨石由 MeteorPool 驱动
      e.update(dt);
      if (!e.alive || !ship) continue;
      this.collideShip(e, ship);
    }
  }

  /** 敌人在 z<2.5 靠近战舰时撞击；飞过镜头（z>8.5）静默回收 */
  private collideShip(e: EnemyEntity, ship: ShipEntity): void {
    const p = e.root.position;
    const sp = ship.root.position;
    const ram = (e as EnemyEntity & Ramable).ram;
    if (p.z >= 8.5) { ram.call(e); return; }
    if (p.z < 2.5 || Math.abs(p.y - sp.y) > 2.2) return;
    if (Math.abs(p.x - sp.x) >= e.radius + 1.6) return;
    ship.takeDamage((e as EnemyEntity & Ramable).dmg, this.tmp.copy(p));
    this.events.emit('audio:sfx', { name: 'shield_hit' });
    this.events.emit('fx:shake', { amp: 0.06, dur: 0.12 });
    ram.call(e);
  }

  private clearEnemies(): void {
    for (let i = this.world.enemies.length - 1; i >= 0; i--) {
      const e = this.world.enemies[i];
      this.world.removeEnemy(e);
      e.dispose();
    }
    this.boss = null;
  }

  private onBossDeath(): void {
    this.boss = null;
    this.over = true;
    this.events.emit('run:end', { victory: true, nodesReached: 8, kills: this.kills, shards: 0 });
  }
}