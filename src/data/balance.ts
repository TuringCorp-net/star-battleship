// ============================================================
// 唯一数值真源。改数值只改这里，不要散落在模块里。
// 世界坐标：1600x900 设计单位，原点居中，y 向上。
// ============================================================

export const WORLD = {
  width: 1600,
  height: 900,
  playLeft: -700,
  playRight: 700,
  playBottom: -400,
  playTop: 430,
} as const;

export const PLAYER = {
  radius: 24,
  speed: 430,
  accelTau: 0.07,
  decelTau: 0.1,
  /** 护盾（即生命） */
  shield: 120,
  shieldRegenDelay: 2.4,
  shieldRegenRate: 9,
  invulnAfterHit: 1.0,
  /** 冲刺 */
  dashSpeed: 1500,
  dashTime: 0.14,
  dashInvuln: 0.22,
  dashCooldown: 1.1,
  /** 光矛 */
  energyMax: 100,
  energyRegenPerSec: 4.4,
  grazeGain: 6,
  grazeRadius: 30,
  lanceChargeTime: 0.35,
  lanceOvercharge: 1.6,
  lanceDamage: 240,
  lanceWidth: 92,
  lanceLength: 2200,
  lanceKnockback: 140,
  lanceCooldown: 0.35,
  /** 受击 */
  contactDamageScale: 1,
} as const;

export type WeaponKey = 'chain' | 'swarm' | 'prism' | 'singularity' | 'arc' | 'drone';

export interface WeaponDef {
  name: string;
  short: string;
  color: string;
  blurb: string;
  cooldown: number;
  damage: number;
  range: number;
  speed: number;
  aoe: number;
}

export const WEAPONS: Record<WeaponKey, WeaponDef> = {
  chain: {
    name: '链式机炮', short: '链炮', color: '#9FE8FF',
    blurb: '高速单体，连续命中同一目标时射速递增',
    cooldown: 0.1, damage: 14, range: 800, speed: 1250, aoe: 0,
  },
  swarm: {
    name: '蜂群导弹', short: '蜂群', color: '#FFC24B',
    blurb: '齐射追踪弹，命中后小范围爆炸',
    cooldown: 2.3, damage: 55, range: 920, speed: 330, aoe: 62,
  },
  prism: {
    name: '棱镜激光', short: '棱镜', color: '#7FE3FF',
    blurb: '持续光束，照射同一目标时伤害持续攀升',
    cooldown: 0.1, damage: 70, range: 880, speed: 0, aoe: 0,
  },
  singularity: {
    name: '引力雷', short: '引力', color: '#B98CFF',
    blurb: '抛射后坍缩，把周围敌人拉向中心再引爆',
    cooldown: 4.6, damage: 180, range: 840, speed: 420, aoe: 230,
  },
  arc: {
    name: '电弧线圈', short: '电弧', color: '#8CFFB0',
    blurb: '放电连锁跳跃，敌人越密越强',
    cooldown: 0.95, damage: 45, range: 580, speed: 0, aoe: 0,
  },
  drone: {
    name: '战术无人机', short: '无人机', color: '#FF9BD2',
    blurb: '环绕护卫，自动开火，可被击落',
    cooldown: 0.55, damage: 20, range: 640, speed: 900, aoe: 0,
  },
};

export const WEAPON_LEVELS = 5;

export const ENEMIES = {
  rock_drift:  { name: '漂移陨石', hp: 45, speed: 125, radius: 34, dmg: 12, xp: 6, score: 1 },
  rock_spike:  { name: '尖刺陨石', hp: 30, speed: 200, radius: 26, dmg: 18, xp: 8, score: 1 },
  rock_split:  { name: '分裂陨石', hp: 75, speed: 120, radius: 40, dmg: 14, xp: 10, score: 2 },
  rock_giant:  { name: '巨岩', hp: 560, speed: 75, radius: 78, dmg: 26, xp: 46, score: 8 },

  pirate_raider:  { name: '海盗突击艇', hp: 46, speed: 230, radius: 26, dmg: 15, xp: 9, score: 1 },
  pirate_fighter: { name: '海盗战机', hp: 62, speed: 130, radius: 28, dmg: 10, xp: 12, score: 2 },
  pirate_gunboat: { name: '海盗炮舰', hp: 120, speed: 62, radius: 40, dmg: 12, xp: 16, score: 2 },
  pirate_flagship:{ name: '海盗旗舰', hp: 760, speed: 44, radius: 92, dmg: 22, xp: 62, score: 10 },

  swarm_bee:    { name: '蜂虫', hp: 24, speed: 270, radius: 18, dmg: 10, xp: 6, score: 1 },
  swarm_beetle: { name: '甲壳虫', hp: 165, speed: 72, radius: 38, dmg: 20, xp: 14, score: 2 },
  swarm_spitter:{ name: '吐息虫', hp: 58, speed: 95, radius: 28, dmg: 11, xp: 12, score: 2 },
  swarm_hive:   { name: '虫巢母体', hp: 640, speed: 34, radius: 88, dmg: 18, xp: 58, score: 9 },
} as const;

export type EnemyKey = keyof typeof ENEMIES;

export const BOSS = {
  name: '碎星巨岩',
  hp: 16000,
  radius: 200,
  speed: 26,
  contactDamage: 30,
  phase2: 0.6,
  phase3: 0.25,
  xp: 200,
} as const;

/** 每 45 秒一个星区；精英在 45/105/165 出现，Boss 在 180 秒 */
export const DIRECTOR = {
  bossAt: 180,
  eliteAt: [45, 105, 165],
  spawnBase: 0.45,       // 基础生成间隔
  spawnMin: 0.3,
  rampSeconds: 150,       // 到最低间隔所用时间
  maxEnemies: 30,
  /** 星区族群权重：index = 星级(0..) */
  families: [
    ['rock_drift', 'swarm_bee'],
    ['rock_drift', 'rock_spike', 'swarm_bee', 'pirate_fighter'],
    ['rock_split', 'pirate_fighter', 'pirate_raider', 'swarm_bee'],
    ['pirate_gunboat', 'pirate_fighter', 'swarm_spitter', 'rock_spike'],
    ['pirate_gunboat', 'swarm_beetle', 'swarm_spitter', 'rock_split'],
  ],
} as const;

/** 全局调参旋钮（不改基础表，便于整体缩放） */
export const TUNING = {
  enemyHp: 1.9,
  enemyXp: 1.5,
  bossHp: 16000,
} as const;

export const DIFFICULTY = {
  hpPerMinute: 0.42,      // 敌人血量随时间增长
  dmgPerMinute: 0.16,
} as const;

export const XP = {
  base: 18,
  growth: 1.5,
  perLevelAdd: 9,
  magnetRadius: 150,
  pickupSpeed: 900,
  /** 精英额外奖励（直接送三选一） */
} as const;

export function xpForLevel(level: number): number {
  return Math.round(XP.base * Math.pow(XP.growth, level - 1) + XP.perLevelAdd * (level - 1));
}

export const COMBO = {
  window: 2.4,
  step: 8,               // 每 8 连击 +1 倍率
  maxMult: 4,
} as const;

export const CAMERA = {
  shakeDecay: 1.6,
  maxShake: 26,
  hitShake: 4,
  killShake: 2,
  lanceShake: 18,
  playerHitShake: 12,
} as const;

export const POST = {
  bloomStrength: 0.62,
  bloomRadius: 0.55,
  bloomThreshold: 0.7,
  grain: 0.02,
  vignette: 0.3,
  aberration: 0.0016,
} as const;

export const AUDIO = {
  master: 0.8,
  music: 0.5,
  sfx: 0.9,
} as const;

export const META_UPGRADES: { id: string; name: string; desc: string; max: number; cost: number[] }[] = [
  { id: 'damage', name: '武器校准', desc: '全武器伤害 +4%/级', max: 5, cost: [20, 35, 55, 80, 120] },
  { id: 'shield', name: '护盾矩阵', desc: '护盾上限 +8/级', max: 5, cost: [20, 35, 55, 80, 120] },
  { id: 'charge', name: '聚能线圈', desc: '光矛充能速度 +8%/级', max: 5, cost: [20, 35, 55, 80, 120] },
  { id: 'dash', name: '推进器', desc: '冲刺冷却 -8%/级', max: 5, cost: [25, 40, 60, 85, 130] },
  { id: 'start', name: '预装挂点', desc: '开局多带一门武器（最多 2 级）', max: 2, cost: [60, 140] },
  { id: 'shards', name: '回收协议', desc: '碎片收益 +10%/级', max: 3, cost: [40, 70, 110] },
];
