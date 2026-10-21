// ============================================================
// ship/ 入口：createShip(world, proc, input, events): ShipEntity
// 组合 hull（舰体+动画）、movement（左右平移）、shield（护盾即生命）、
// mainCannon（主武器 + 主炮贯穿光束状态机）。
// 实现 ShipEntity 接口；主炮触发读 input.consumeFire()（空格/回车）。
// ============================================================
import * as THREE from 'three';
import type { BattleWorld, EventBus, ProcGen, ShipEntity } from '../core/contracts';
import type { InputState } from '../core/input';
import { BALANCE } from '../../data/balance';
import { buildHull, getHullAnim, updateHull, type HullAnim } from './hull';
import { ShipMovement } from './movement';
import { Shield } from './shield';
import { MainCannon } from './mainCannon';

export { MOUNT_POINTS, getMountAnchor, buildHull, updateHull } from './hull';

/** 舰体种子（同 seed 完全可复现） */
const HULL_SEED = 20260817;

class Ship implements ShipEntity {
  readonly root: THREE.Group;
  readonly position: THREE.Vector3;
  shield: number;
  maxShield: number;
  energy: number;

  private input: InputState;
  private movement = new ShipMovement();
  private shieldMod: Shield;
  private cannon: MainCannon;
  private time = 0;

  constructor(world: BattleWorld, proc: ProcGen, input: InputState, events: EventBus) {
    this.input = input;
    this.root = buildHull(proc, HULL_SEED);
    this.position = this.root.position;
    world.scene.add(this.root);

    const anim: HullAnim = getHullAnim(this.root);
    this.shieldMod = new Shield(this.root, proc, events);
    this.cannon = new MainCannon(world, events, this.root, proc, anim);

    this.maxShield = BALANCE.ship.maxShield;
    this.shield = this.maxShield;
    this.energy = 0;
  }

  update(dt: number): void {
    this.time += dt;
    this.movement.update(dt, this.root, this.input);
    updateHull(this.root, this.time);
    this.shieldMod.update(dt, this.time);
    this.cannon.update(dt, this.time);
    // 同步接口值
    this.shield = this.shieldMod.hp;
    this.maxShield = this.shieldMod.max;
    this.energy = this.cannon.energy;
    // 玩家主炮触发（空格/回车，边沿触发）
    if (this.input.consumeFire()) this.cannon.fireMain();
  }

  get canFireMain(): boolean {
    return this.cannon.canFire;
  }

  takeDamage(dmg: number, from: THREE.Vector3): void {
    this.shieldMod.takeDamage(dmg, from);
  }

  addEnergy(v: number): void {
    this.cannon.addEnergy(v);
  }

  fireMain(): void {
    this.cannon.fireMain();
  }

  dispose(): void {
    this.cannon.dispose();
    this.shieldMod.dispose();
    this.root.removeFromParent();
    // 释放本模块创建的几何（材质归 procgen 所有，不释放）
    this.root.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
  }
}

/**
 * 创建玩家战舰实体（ship/ 模块入口）。
 * @param world 战斗世界（锁敌/光束伤害/场景挂载）
 * @param proc  程序化工厂（材质/几何；procgen 模块实现）
 * @param input 输入（left/right 布尔 + consumeFire 主炮）
 * @param events 事件总线（事件名与 contracts.GameEvents 一致）
 */
export function createShip(world: BattleWorld, proc: ProcGen, input: InputState, events: EventBus): ShipEntity {
  return new Ship(world, proc, input, events);
}
