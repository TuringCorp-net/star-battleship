// 世界与实体类型（所有模块共享）
import type * as THREE from 'three';
import type { EnemyKey } from '../data/balance';
import type { StatusState, WeaponType } from '../core/types';

export interface Enemy {
  id: number;
  kind: EnemyKey;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  radius: number;
  dmg: number;
  xp: number;
  score: number;
  elite: boolean;
  boss: boolean;
  alive: boolean;
  flash: number;
  t: number;
  status: StatusState;
  view: THREE.Group;
  /** 行为自定义数据 */
  data: Record<string, number>;
  fireCd: number;
  phase: number;
}

export type BulletKind = 'streak' | 'orb' | 'missile' | 'acid';

export interface Bullet {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  damage: number;
  team: 'player' | 'enemy';
  life: number;
  aoe: number;
  pierce: number;
  kind: BulletKind;
  color: string;
  size: number;
  angle: number;
  homing: number;
  target: Enemy | null;
  hit: Set<number> | null;
  grazed: boolean;
  bounces: number;
  burn: boolean;
  pull: number;
}

export interface Pickup {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  xp: number;
  t: number;
  view: THREE.Sprite;
}

export interface BulletSpec {
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  team: 'player' | 'enemy';
  kind?: BulletKind;
  color?: string;
  size?: number;
  r?: number;
  life?: number;
  aoe?: number;
  pierce?: number;
  homing?: number;
  target?: Enemy | null;
  bounces?: number;
  burn?: boolean;
  pull?: number;
}

export interface DamageOpts {
  pierce?: boolean;
  source?: string;
  crit?: boolean;
  silent?: boolean;
}

export interface WeaponHandle {
  type: WeaponType;
  level: number;
  update(dt: number): void;
  dispose(): void;
}
