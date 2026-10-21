// ============================================================
// 星际战舰 — 集中数值表（GDD v2 第 13 章草案）
// 所有模块必须从这里读数值，禁止在模块内硬编码
// 调参只改本文件
// ============================================================


export const BALANCE = {
  // ---------- 战舰（GDD 4.3） ----------
  ship: {
    maxShield: 100,
    shieldRegenDelay: 3,        // 脱离受击后延迟回复（秒）
    shieldRegenRate: 4,         // 每秒回复
    moveSpeed: 9,               // 场景单位/秒（全屏宽约 12u，1.3 秒横穿）
    mainDamage: 10,             // 主武器 DPS
    mainFireInterval: 0.5,      // 秒/次
    mainEnergyGainPerHit: 0.005,// 命中 +0.5%
    mainEnergyTimeFull: 20,     // 纯时间充满（秒）
    mainBeamDamage: 300,        // 主炮贯穿光束伤害
    mainBeamWidth: 2.8,
    mainWeaponRange: 15,        // 主武器射程（覆盖敌人出生纵深）
    mainCooldown: 0.8,          // 主炮硬冷却
  },

  // ---------- 5 种炮塔（GDD 5.1 草案） ----------
  turrets: {
    gatling: { cooldown: 0.125, damage: 4, range: 4.0, projectileSpeed: 22 },
    missile: { cooldown: 3.5, damage: 25, range: 10, projectileSpeed: 9, aoeRadius: 2.0 },
    laser:   { cooldown: 0.1, damage: 0.6, range: 11, dps: 6 },
    flak:    { cooldown: 1.5, damage: 18, range: 6, projectileSpeed: 10, aoeRadius: 3.0 },
    drone:   { cooldown: 1.5, damage: 3, range: 5, droneHp: 20, droneCount: 2, redeployInterval: 12, droneLifetime: 8 },
  },

  // ---------- 敌人（GDD 13.2 基线） ----------
  enemies: {
    rock_round:  { hp: 50, speed: 1.2, radius: 1.0, dmg: 15, xp: 8 },
    rock_spiky:  { hp: 25, speed: 3.5, radius: 0.8, dmg: 20, xp: 10 },
    rock_split:  { hp: 60, speed: 0.8, radius: 1.1, dmg: 18, xp: 14 },
    raider:      { hp: 30, speed: 4.0, radius: 0.6, dmg: 10, xp: 10 },
    fighter:     { hp: 40, speed: 1.5, radius: 0.7, dmg: 8, xp: 14 },
    gunboat:     { hp: 40, speed: 0.6, radius: 1.1, dmg: 12, xp: 22 },
    swarmling:   { hp: 20, speed: 6.0, radius: 0.4, dmg: 6, xp: 8 },
    beetle:      { hp: 80, speed: 0.8, radius: 1.1, dmg: 18, xp: 20 },
    spitter:     { hp: 30, speed: 0.7, radius: 0.7, dmg: 14, xp: 18 },
  } as Record<string, { hp: number; speed: number; radius: number; dmg: number; xp: number }>,

  // 难度曲线（GDD 13.1）：生命与伤害随节点号增长
  difficulty: {
    hpScale: 0.35,    // 生命 = 基础 x (1 + 0.35 x 节点号)
    dmgScale: 0.25,
    wavesPerNode: [3, 3, 4, 4, 5, 5, 6, 6],     // 8 个节点各自波次数
    waveGap: 3,       // 波间间隔秒
  },

  // ---------- 精英（GDD 6.4） ----------
  elite: { hpMult: 5, scale: 1.4 },

  // ---------- Boss 碎星巨岩（GDD 6.5） ----------
  boss: {
    hp: 1200, radius: 2.3,
    phase2At: 0.5, phase3At: 0.2,
    advanceSpeed: 0.09,
    meteorInterval: [3, 2, 1.2],      // 三阶段
    meteorCount: [[3, 5], [5, 8], [8, 12]],
    crashInterval: 5,
  },

  // ---------- 经验与升级（GDD 13.3） ----------
  xp: {
    base: 50, growth: 1.7,           // 升级需求 = 50, 85, 145, ...
    xpCurve(n: number): number { return Math.round(BALANCE.xp.base * Math.pow(BALANCE.xp.growth, n - 1)); },
  },

  // ---------- 三选一权重（GDD 13.3） ----------
  choice: {
    newTurretW: 35, skillW: 45, shipW: 20,
    guaranteeEvery: 3,               // 每 3 级保底一个新炮塔候选
    phaseCardChance: 0.15,           // 阶段技能卡出现率
  },

  // ---------- 局外成长（GDD 8.2/8.4） ----------
  meta: {
    shardDrop: { combat: [5, 10], elite: [15, 25], boss: [30, 50] },
    turretLevelCost: [10, 25, 50],   // 1->2, 2->3, 3->4
    milestone: [
      { shards: 200, name: '攻击强化', desc: '全武器伤害 +5%', atk: 1.05 },
      { shards: 500, name: '护盾强化', desc: '护盾上限 +10%', shield: 1.10 },
      { shards: 1000, name: '充能强化', desc: '主炮充能 +20%', energy: 1.2 },
    ],
  },

  // ---------- 补给站（GDD 7.4） ----------
  shop: {
    starDustPerKill: [1, 3],
    nodeBonus: [10, 20],
    repairPrice: 30, repairAmount: 0.5,
    skillPrice: 25, shipPrice: 20,
    atNode: 5,                       // 第 5 节点后出现
  },

  // ---------- 波次生成（敌人出现位置/间隔） ----------
  spawn: {
    zMin: 14, zMax: 20,              // 敌人出生纵深（-Z 前方）
    xMin: -5, xMax: 5,
    yBase: 0.8,                      // 基准高度（斜 45° 俯视）
    intervalBase: 1.6,               // 生成间隔基准（秒，随节点递减）
  },

  // ---------- 视野与相机（GDD 第 8 章） ----------
  camera: {
    pos: [0, 5.6, 5.4],
    lookAt: [0, 0.3, -4],
    fov: 55,
  },
};

// 每节点升级次数期望 ≈1.5，用来校准经验曲线
export const NODE_COUNT = 8;
export const SUPPLY_NODE = 5;

export default BALANCE;
