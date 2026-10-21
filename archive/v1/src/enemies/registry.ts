// ============================================================
// enemies/registry.ts — 9 种敌人定义表 + 创建入口
// 数值：data/balance.ts（BALANCE.enemies / difficulty / elite）
// 造型参数：Docs/Space-Battleship-Visual-Design.md 第 4 章
// ============================================================
import type * as THREE from 'three';
import type { BattleWorld, EnemyEntity, EnemyKind, EventBus, ProcGen } from '../core/contracts';
import { BALANCE } from '../../data/balance';
import type { EnemyShotPool } from './projectile';
import { makeRock } from './behaviors/rocks';
import { makePirate } from './behaviors/pirates';
import { makeSwarm } from './behaviors/swarm';
import { applyElite } from './elite';

export type EnemyFamily = 'rock' | 'pirate' | 'swarm';

/** 敌人行为上下文（EnemySystem 组装后注入） */
export interface EnemyCtx {
  world: BattleWorld;
  proc: ProcGen;
  events: EventBus;
  shots: EnemyShotPool;
}

export interface EnemyDef {
  kind: EnemyKind;
  family: EnemyFamily;
  name: string;
  hp: number;
  speed: number;
  radius: number;
  dmg: number;
  xp: number;
  // 造型（视觉文档第 4 章参数）
  color: string;
  dark: string;
  glow: string;
  textureKind: 'crack' | 'organic' | null;
  palette: string[];
  noiseFreq: number;
  noiseAmp: number;
  spin: number;
  // 行为旋钮（无远程攻击的敌人 fireRange=0）
  fireRange: number;
  fireCooldown: number;
  turnRate: number;      // 追踪转向速率（蜂群虫）
  splitCount: number;    // 分裂数量（分裂陨石）
  childScale: number;    // 分裂子体缩放
}

export interface EnemyOpts {
  nodeIndex: number;
  elite?: boolean;
  pos?: THREE.Vector3;
  scale?: number;
  speedOverride?: number;
  hpOverride?: number;
  dmgOverride?: number;
  xpOverride?: number;
  seed?: number;
}

const E = BALANCE.enemies;

export const ENEMY_DEFS: Record<EnemyKind, EnemyDef> = {
  rock_round: {
    kind: 'rock_round', family: 'rock', name: '圆形陨石',
    hp: E.rock_round.hp, speed: E.rock_round.speed, radius: E.rock_round.radius,
    dmg: E.rock_round.dmg, xp: E.rock_round.xp,
    color: '#9E9E9E', dark: '#616161', glow: '#BDBDBD',
    textureKind: 'crack', palette: ['#9E9E9E', '#616161', '#795548', '#BDBDBD'],
    noiseFreq: 2.0, noiseAmp: 0.25, spin: 0.3,
    fireRange: 0, fireCooldown: 0, turnRate: 0, splitCount: 0, childScale: 0,
  },
  rock_spiky: {
    kind: 'rock_spiky', family: 'rock', name: '尖锐陨石',
    hp: E.rock_spiky.hp, speed: E.rock_spiky.speed, radius: E.rock_spiky.radius,
    dmg: E.rock_spiky.dmg, xp: E.rock_spiky.xp,
    color: '#8D6E63', dark: '#616161', glow: '#BDBDBD',
    textureKind: 'crack', palette: ['#8D6E63', '#616161', '#6D4C41', '#BDBDBD'],
    noiseFreq: 2.5, noiseAmp: 0.4, spin: 0.8,
    fireRange: 0, fireCooldown: 0, turnRate: 0, splitCount: 0, childScale: 0,
  },
  rock_split: {
    kind: 'rock_split', family: 'rock', name: '分裂陨石',
    hp: E.rock_split.hp, speed: E.rock_split.speed, radius: E.rock_split.radius,
    dmg: E.rock_split.dmg, xp: E.rock_split.xp,
    color: '#757575', dark: '#424242', glow: '#BDBDBD',
    textureKind: 'crack', palette: ['#757575', '#424242', '#616161', '#BDBDBD'],
    noiseFreq: 2.2, noiseAmp: 0.3, spin: 0.2,
    fireRange: 0, fireCooldown: 0, turnRate: 0, splitCount: 2, childScale: 0.7,
  },
  raider: {
    kind: 'raider', family: 'pirate', name: '海盗突击艇',
    hp: E.raider.hp, speed: E.raider.speed, radius: E.raider.radius,
    dmg: E.raider.dmg, xp: E.raider.xp,
    color: '#D32F2F', dark: '#B71C1C', glow: '#FF7043',
    textureKind: null, palette: [],
    noiseFreq: 0, noiseAmp: 0, spin: 0,
    fireRange: 2, fireCooldown: 1.2, turnRate: 0, splitCount: 0, childScale: 0,
  },
  fighter: {
    kind: 'fighter', family: 'pirate', name: '海盗战机',
    hp: E.fighter.hp, speed: E.fighter.speed, radius: E.fighter.radius,
    dmg: E.fighter.dmg, xp: E.fighter.xp,
    color: '#E53935', dark: '#B71C1C', glow: '#FF7043',
    textureKind: null, palette: [],
    noiseFreq: 0, noiseAmp: 0, spin: 0,
    fireRange: 6, fireCooldown: 0.7, turnRate: 0, splitCount: 0, childScale: 0,
  },
  gunboat: {
    kind: 'gunboat', family: 'pirate', name: '海盗炮舰',
    hp: E.gunboat.hp, speed: E.gunboat.speed, radius: E.gunboat.radius,
    dmg: E.gunboat.dmg, xp: E.gunboat.xp,
    color: '#B71C1C', dark: '#424242', glow: '#FF9800',
    textureKind: null, palette: [],
    noiseFreq: 0, noiseAmp: 0, spin: 0,
    fireRange: 11, fireCooldown: 2.5, turnRate: 0, splitCount: 0, childScale: 0,
  },
  swarmling: {
    kind: 'swarmling', family: 'swarm', name: '蜂群虫',
    hp: E.swarmling.hp, speed: E.swarmling.speed, radius: E.swarmling.radius,
    dmg: E.swarmling.dmg, xp: E.swarmling.xp,
    color: '#7C4DFF', dark: '#5E35B1', glow: '#69F0AE',
    textureKind: null, palette: [],
    noiseFreq: 3.0, noiseAmp: 0.1, spin: 0,
    fireRange: 0, fireCooldown: 0, turnRate: 1.2, splitCount: 0, childScale: 0,
  },
  beetle: {
    kind: 'beetle', family: 'swarm', name: '甲壳虫',
    hp: E.beetle.hp, speed: E.beetle.speed, radius: E.beetle.radius,
    dmg: E.beetle.dmg, xp: E.beetle.xp,
    color: '#5E35B1', dark: '#4527A0', glow: '#69F0AE',
    textureKind: 'organic', palette: ['#5E35B1', '#4527A0', '#311B92', '#9575CD'],
    noiseFreq: 2.0, noiseAmp: 0.15, spin: 0,
    fireRange: 0, fireCooldown: 0, turnRate: 0, splitCount: 0, childScale: 0,
  },
  spitter: {
    kind: 'spitter', family: 'swarm', name: '吐息虫',
    hp: E.spitter.hp, speed: E.spitter.speed, radius: E.spitter.radius,
    dmg: E.spitter.dmg, xp: E.spitter.xp,
    color: '#9575CD', dark: '#7E57C2', glow: '#00E676',
    textureKind: null, palette: [],
    noiseFreq: 2.5, noiseAmp: 0.12, spin: 0,
    fireRange: 7.5, fireCooldown: 2, turnRate: 0, splitCount: 0, childScale: 0,
  },
};

/** 生命随节点缩放：基础 x (1 + hpScale x 节点号) */
export function scaleHp(base: number, nodeIndex: number): number {
  return Math.round(base * (1 + BALANCE.difficulty.hpScale * nodeIndex));
}

/** 伤害随节点缩放：基础 x (1 + dmgScale x 节点号) */
export function scaleDmg(base: number, nodeIndex: number): number {
  return base * (1 + BALANCE.difficulty.dmgScale * nodeIndex);
}

/** 创建敌人：按 kind 分派到对应行为族，可选精英升级 */
export function createEnemy(kind: EnemyKind, ctx: EnemyCtx, opts: EnemyOpts): EnemyEntity {
  let e: EnemyEntity;
  switch (kind) {
    case 'rock_round':
    case 'rock_spiky':
    case 'rock_split':
      e = makeRock(kind, ctx, opts);
      break;
    case 'raider':
    case 'fighter':
    case 'gunboat':
      e = makePirate(kind, ctx, opts);
      break;
    default:
      e = makeSwarm(kind, ctx, opts);
      break;
  }
  if (opts.elite) {
    applyElite(e, ctx);
    ctx.events.emit('audio:sfx', { name: 'elite_horn' });
  }
  return e;
}
