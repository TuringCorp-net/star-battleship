// ============================================================
// turrets/index.ts — TurretSystem：管理所有已装炮塔实例
// 按 mountId（1..6，对应 ship/hull MOUNT_POINTS）索引；loadout.mounts
// 槽位 i（0..5）↔ mountId i+1。
// 兼容两种装配方式（main.ts 用位置参数 + attachToShip(ship)；
// 规格接口 update(dt, world, loadout) / attachToShip(Map) 同样可用）。
// 事件：'turret:fire' / 'audio:sfx' / 'fx:explosion' / 'fx:shake'。
// ============================================================
import * as THREE from 'three';
import type { BattleWorld, EventBus, ProcGen, ShipEntity, TurretType } from '../core/contracts';
import type { Loadout } from '../roguelike/loadout';
import { MOUNT_POINTS, getMountAnchor } from '../ship/hull';
import { computeTurretStats, emptyTurretStats, type TurretStats } from './registry';
import type { TurretBehavior, TurretContext } from './behaviors/common';
import { GatlingBehavior } from './behaviors/gatling';
import { MissileBehavior } from './behaviors/missile';
import { LaserBehavior } from './behaviors/laser';
import { FlakBehavior } from './behaviors/flak';
import { DroneBehavior } from './behaviors/drone';
import { ProjectileSystem } from './projectiles';

/** 单个已装炮塔实例 */
class TurretInstance {
  readonly mountId: number;
  readonly type: TurretType;
  readonly behavior: TurretBehavior;
  readonly stats: TurretStats;

  constructor(mountId: number, type: TurretType, behavior: TurretBehavior) {
    this.mountId = mountId;
    this.type = type;
    this.behavior = behavior;
    this.stats = emptyTurretStats();
  }
}

export interface TurretSystemOptions {
  world: BattleWorld;
  proc: ProcGen;
  events: EventBus;
  loadout?: Loadout;
}

export class TurretSystem {
  private world: BattleWorld;
  private events: EventBus;
  private proc: ProcGen;
  private loadout: Loadout | null = null;
  private instances = new Map<number, TurretInstance>();
  private anchors = new Map<number, THREE.Object3D>();
  private proj: ProjectileSystem;
  private ctx: TurretContext;
  private time = 0;
  private lastMounts: (TurretType | null)[] | null = null;

  constructor(world: BattleWorld, proc: ProcGen, events: EventBus, loadout?: Loadout);
  constructor(opts: TurretSystemOptions);
  constructor(a: BattleWorld | TurretSystemOptions, proc?: ProcGen, events?: EventBus, loadout?: Loadout) {
    if (a !== null && typeof a === 'object' && 'world' in a && 'proc' in a && 'events' in a) {
      const opts = a as TurretSystemOptions;
      this.world = opts.world;
      this.proc = opts.proc;
      this.events = opts.events;
      this.loadout = opts.loadout ?? null;
    } else {
      this.world = a as BattleWorld;
      this.proc = proc as ProcGen;
      this.events = events as EventBus;
      this.loadout = loadout ?? null;
    }
    this.proj = new ProjectileSystem(this.world, this.events, this.proc);
    this.ctx = {
      world: this.world,
      events: this.events,
      proc: this.proc,
      proj: this.proj,
      mountId: 0,
      time: 0,
    };
  }

  /** 挂载锚点表（mountId → Object3D） */
  attachToShip(shipAnchors: Map<number, THREE.Object3D>): void;
  /** 直接挂到战舰实体（从 ship/hull MOUNT_POINTS 提取锚点） */
  attachToShip(ship: ShipEntity): void;
  attachToShip(a: Map<number, THREE.Object3D> | ShipEntity): void {
    if (a instanceof Map) {
      this.anchors = a;
    } else {
      const map = new Map<number, THREE.Object3D>();
      for (const mp of MOUNT_POINTS) map.set(mp.id, getMountAnchor(a.root, mp.id));
      this.anchors = map;
    }
    this.lastMounts = null; // 锚点更新 → 强制重新同步
  }

  /** 显式同步挂载（loadout.mounts ↔ 实例）；update 内也会自动检测 */
  syncLoadout(loadout: Loadout): void {
    // 期望：槽位 i → mountId i+1
    const want = new Map<number, TurretType>();
    loadout.mounts.forEach((t, i) => { if (t !== null) want.set(i + 1, t); });
    // 移除不符/多余的
    for (const [id, inst] of [...this.instances]) {
      if (want.get(id) !== inst.type) {
        inst.behavior.dispose();
        this.instances.delete(id);
      }
    }
    // 新建缺失
    for (const [id, type] of want) {
      if (this.instances.has(id)) continue;
      const anchor = this.anchors.get(id);
      if (!anchor) continue;
      const behavior = this.makeBehavior(type);
      if (behavior.attach) behavior.attach(anchor);
      anchor.add(behavior.root);
      this.instances.set(id, new TurretInstance(id, type, behavior));
    }
  }

  /** 每帧驱动（main.ts 用单参形式：world/loadout 取构造时引用） */
  update(dt: number): void;
  /** 每帧驱动（规格形式：显式传入 world/loadout） */
  update(dt: number, world: BattleWorld, loadout: Loadout): void;
  update(dt: number, world?: BattleWorld, loadout?: Loadout): void {
    const w = world ?? this.world;
    const l = loadout ?? this.loadout;
    if (!l) return; // 无构筑信息（尚未开始一局）时跳过
    this.time += dt;

    // ---- 轻量挂载变化检测（6 项比较；升级/换塔时重建） ----
    const mounts = l.mounts;
    let changed = this.lastMounts === null;
    if (!changed) {
      for (let i = 0; i < mounts.length; i++) {
        if (mounts[i] !== this.lastMounts![i]) { changed = true; break; }
      }
    }
    if (changed) {
      this.lastMounts = mounts.slice();
      this.syncLoadout(l);
    }

    // ---- 驱动炮塔 ----
    this.ctx.world = w;
    this.ctx.time = this.time;
    for (const inst of this.instances.values()) {
      this.ctx.mountId = inst.mountId;
      computeTurretStats(inst.type, l, inst.stats);
      inst.behavior.update(dt, this.ctx, inst.stats);
    }
    this.proj.update(dt);
  }

  dispose(): void {
    for (const inst of this.instances.values()) inst.behavior.dispose();
    this.instances.clear();
    this.proj.dispose();
  }

  private makeBehavior(type: TurretType): TurretBehavior {
    switch (type) {
      case 'gatling': return new GatlingBehavior(this.proc);
      case 'missile': return new MissileBehavior(this.proc);
      case 'laser': return new LaserBehavior(this.proc);
      case 'flak': return new FlakBehavior(this.proc);
      case 'drone': return new DroneBehavior(this.proc);
    }
  }
}
