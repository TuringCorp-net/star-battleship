// 全局共享类型
export type Team = 'player' | 'enemy';

export interface Vec2 {
  x: number;
  y: number;
}

export interface StatusState {
  burn: number;
  shock: number;
  slow: number;
  breakArmor: number;
  burnTick: number;
}

export function newStatus(): StatusState {
  return { burn: 0, shock: 0, slow: 0, breakArmor: 0, burnTick: 0 };
}

export interface RunStats {
  kills: number;
  elites: number;
  level: number;
  time: number;
  maxCombo: number;
  damageDealt: number;
  victory: boolean;
}

export type WeaponType = 'chain' | 'swarm' | 'prism' | 'singularity' | 'arc' | 'drone';

export interface SaveData {
  shards: number;
  best: number;
  runs: number;
  wins: number;
  upgrades: Record<string, number>;
}
