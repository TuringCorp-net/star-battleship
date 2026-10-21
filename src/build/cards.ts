// ============================================================
// 卡池：新武器 / 武器强化（每武器两条路线）/ 舰体强化
// 数据即契约：
//   · 武器系统通过 getWeaponMods(type) 读取强化参数（基准 1，加成线性叠加）
//   · 舰体强化通过 getShipMods() 读取（Progression.mods 就是同一个对象）
// 卡牌本身不含随机：随机只发生在 Progression 的抽卡里（seeded Rng）。
// ============================================================
import { WEAPONS, type WeaponKey } from '../data/balance';

export type CardKind = 'weapon' | 'upgrade' | 'ship';
export type Rarity = 'common' | 'rare' | 'epic';

export const WEAPON_KEYS = Object.keys(WEAPONS) as WeaponKey[];

/**
 * 武器强化参数（所有倍率以 1 为基准，加成相加，不做指数放大）。
 * 武器系统每次开火时读取即可，叠加顺序无关。
 */
export interface WeaponMods {
  /** 伤害倍率 */
  damage: number;
  /** 射速/频率倍率（>1 更快） */
  fireRate: number;
  /** AoE 半径倍率 */
  aoe: number;
  /** 额外穿透目标数 */
  pierce: number;
  /** 额外投射物 / 跳数 / 无人机数量（各武器自行解释） */
  salvo: number;
  /** 射程倍率 */
  range: number;
  /** 特殊词条（去重） */
  special: string[];
  /** 特殊词条层数，例如 specialStacks.bounce = 弹跳次数 */
  specialStacks: Record<string, number>;
}

/** 一张卡对单武器的一次加成 */
export interface WeaponModEffect {
  damage?: number;
  fireRate?: number;
  aoe?: number;
  pierce?: number;
  salvo?: number;
  range?: number;
  special?: string;
}

/** 舰体强化（Progression.mods 的结构；主流程与 UI 直接读） */
export interface ShipMods {
  /** 全武器伤害倍率 */
  damage: number;
  /** 护盾上限倍率 */
  shield: number;
  /** 护盾回复倍率 */
  regen: number;
  /** 移速倍率 */
  speed: number;
  /** 光矛充能倍率 */
  charge: number;
  /** 暴击率（加算） */
  crit: number;
  /** 碎片收益倍率 */
  shards: number;
  /** 经验磁吸半径倍率 */
  magnet: number;
  /** 冲刺冷却缩减（加算，0.08 = -8%） */
  dash: number;
  /** 光矛伤害倍率 */
  lance: number;
}

export type ShipModKey = keyof ShipMods;

export const BASE_SHIP_MODS: Readonly<ShipMods> = {
  damage: 1,
  shield: 1,
  regen: 1,
  speed: 1,
  charge: 1,
  crit: 0.05,
  shards: 1,
  magnet: 1,
  dash: 0,
  lance: 1,
};

interface CardBase {
  id: string;
  name: string;
  desc: string;
  rarity: Rarity;
  /** 单次三选一里最多叠到几层（满级后不再进池） */
  maxStacks: number;
  /** 与 ui ICONS 对齐：武器图标的 key，或 'ship' */
  icon: string;
  detail?: string;
}

export interface WeaponUnlockCard extends CardBase {
  kind: 'weapon';
  weapon: WeaponKey;
}

export interface UpgradeCard extends CardBase {
  kind: 'upgrade';
  weapon: WeaponKey;
  /** 两条差异化路线 */
  route: 'a' | 'b';
  effect: WeaponModEffect;
}

export interface ShipCard extends CardBase {
  kind: 'ship';
  mod: ShipModKey;
  /** 每层加算值 */
  value: number;
}

export type Card = WeaponUnlockCard | UpgradeCard | ShipCard;

// ------------------------------------------------------------
// 新武器（6 张）：拿到即挂载，稀有度 epic
// ------------------------------------------------------------
function unlockCard(weapon: WeaponKey): WeaponUnlockCard {
  const def = WEAPONS[weapon];
  return {
    id: 'new_' + weapon,
    kind: 'weapon',
    weapon,
    name: def.name,
    desc: def.blurb,
    rarity: 'epic',
    icon: weapon,
    maxStacks: 1,
    detail: '新武器 · 自动挂载',
  };
}

// ------------------------------------------------------------
// 武器强化（6 武器 × 2 路线 = 12 张，每张最多 3 层）
// 设计约束：路线给的是“动词”，不是纯数值。
// ------------------------------------------------------------
export const UPGRADE_CARDS: readonly UpgradeCard[] = [
  // 链炮：弹跳 / 穿透
  {
    id: 'mod_chain_bounce',
    kind: 'upgrade',
    weapon: 'chain',
    route: 'a',
    name: '链炮 · 弹跳弹道',
    desc: '子弹命中后弹向邻近目标：弹跳 +1，射程 +10%',
    rarity: 'rare',
    icon: 'chain',
    maxStacks: 3,
    detail: '链炮路线 A · 弹跳',
    effect: { special: 'bounce', range: 0.1 },
  },
  {
    id: 'mod_chain_pierce',
    kind: 'upgrade',
    weapon: 'chain',
    route: 'b',
    name: '链炮 · 穿甲弹芯',
    desc: '子弹可多穿透 1 个目标，伤害 +8%',
    rarity: 'common',
    icon: 'chain',
    maxStacks: 3,
    detail: '链炮路线 B · 穿透',
    effect: { pierce: 1, damage: 0.08 },
  },

  // 导弹：齐射 / 燃烧
  {
    id: 'mod_swarm_salvo',
    kind: 'upgrade',
    weapon: 'swarm',
    route: 'a',
    name: '蜂群 · 饱和齐射',
    desc: '每轮多发射 2 枚导弹，射速 +6%',
    rarity: 'common',
    icon: 'swarm',
    maxStacks: 3,
    detail: '蜂群路线 A · 齐射',
    effect: { salvo: 2, fireRate: 0.06 },
  },
  {
    id: 'mod_swarm_burn',
    kind: 'upgrade',
    weapon: 'swarm',
    route: 'b',
    name: '蜂群 · 燃烧战斗部',
    desc: '爆炸点燃目标：附加燃烧，爆炸半径 +12%，伤害 +10%',
    rarity: 'rare',
    icon: 'swarm',
    maxStacks: 3,
    detail: '蜂群路线 B · 燃烧',
    effect: { special: 'burn', aoe: 0.12, damage: 0.1 },
  },

  // 激光：分裂 / 破甲
  {
    id: 'mod_prism_split',
    kind: 'upgrade',
    weapon: 'prism',
    route: 'a',
    name: '棱镜 · 分光棱镜',
    desc: '分裂出 1 道副光束，射程 +8%',
    rarity: 'rare',
    icon: 'prism',
    maxStacks: 3,
    detail: '棱镜路线 A · 分裂',
    effect: { special: 'split', salvo: 1, range: 0.08 },
  },
  {
    id: 'mod_prism_sunder',
    kind: 'upgrade',
    weapon: 'prism',
    route: 'b',
    name: '棱镜 · 破甲聚焦',
    desc: '光束使目标破甲（受击 +20%），伤害 +18%',
    rarity: 'common',
    icon: 'prism',
    maxStacks: 3,
    detail: '棱镜路线 B · 破甲',
    effect: { special: 'sunder', damage: 0.18 },
  },

  // 引力：吸力 / 坍缩爆炸
  {
    id: 'mod_singularity_pull',
    kind: 'upgrade',
    weapon: 'singularity',
    route: 'a',
    name: '引力 · 奇点引力',
    desc: '坍缩牵引更强：作用半径 +20%，聚怪更稳',
    rarity: 'common',
    icon: 'singularity',
    maxStacks: 3,
    detail: '引力路线 A · 吸力',
    effect: { special: 'pull', aoe: 0.2 },
  },
  {
    id: 'mod_singularity_collapse',
    kind: 'upgrade',
    weapon: 'singularity',
    route: 'b',
    name: '引力 · 坍缩殉爆',
    desc: '坍缩后二次爆炸：伤害 +22%，半径 +8%',
    rarity: 'rare',
    icon: 'singularity',
    maxStacks: 3,
    detail: '引力路线 B · 坍缩',
    effect: { special: 'collapse', damage: 0.22, aoe: 0.08 },
  },

  // 电弧：跳数 / 感电扩散
  {
    id: 'mod_arc_jump',
    kind: 'upgrade',
    weapon: 'arc',
    route: 'a',
    name: '电弧 · 链式增幅',
    desc: '电弧额外跳跃 2 个目标，射程 +6%',
    rarity: 'common',
    icon: 'arc',
    maxStacks: 3,
    detail: '电弧路线 A · 跳数',
    effect: { salvo: 2, range: 0.06 },
  },
  {
    id: 'mod_arc_shock',
    kind: 'upgrade',
    weapon: 'arc',
    route: 'b',
    name: '电弧 · 感电扩散',
    desc: '命中附感电并扩散到邻近目标，伤害 +10%，射程 +8%',
    rarity: 'rare',
    icon: 'arc',
    maxStacks: 3,
    detail: '电弧路线 B · 感电',
    effect: { special: 'shock', damage: 0.1, range: 0.08 },
  },

  // 无人机：数量 / 拦截
  {
    id: 'mod_drone_count',
    kind: 'upgrade',
    weapon: 'drone',
    route: 'a',
    name: '无人机 · 僚机扩编',
    desc: '无人机 +1 架，射速 +5%',
    rarity: 'rare',
    icon: 'drone',
    maxStacks: 3,
    detail: '无人机路线 A · 数量',
    effect: { salvo: 1, fireRate: 0.05 },
  },
  {
    id: 'mod_drone_intercept',
    kind: 'upgrade',
    weapon: 'drone',
    route: 'b',
    name: '无人机 · 拦截协议',
    desc: '无人机优先拦截敌弹，射速 +12%，伤害 +6%',
    rarity: 'common',
    icon: 'drone',
    maxStacks: 3,
    detail: '无人机路线 B · 拦截',
    effect: { special: 'intercept', fireRate: 0.12, damage: 0.06 },
  },
];

// ------------------------------------------------------------
// 舰体强化（10 张）
// ------------------------------------------------------------
export const SHIP_CARDS: readonly ShipCard[] = [
  { id: 'ship_dmg', kind: 'ship', mod: 'damage', value: 0.12, name: '火力校准', desc: '全武器伤害 +12%', rarity: 'common', icon: 'ship', maxStacks: 3, detail: '舰体强化 · 输出' },
  { id: 'ship_shield', kind: 'ship', mod: 'shield', value: 0.15, name: '护盾扩容', desc: '护盾上限 +15%', rarity: 'common', icon: 'ship', maxStacks: 5, detail: '舰体强化 · 生存' },
  { id: 'ship_regen', kind: 'ship', mod: 'regen', value: 0.25, name: '快速回充', desc: '护盾回复 +25%', rarity: 'common', icon: 'ship', maxStacks: 3, detail: '舰体强化 · 生存' },
  { id: 'ship_speed', kind: 'ship', mod: 'speed', value: 0.08, name: '矢量推进', desc: '移动速度 +8%', rarity: 'common', icon: 'ship', maxStacks: 4, detail: '舰体强化 · 机动' },
  { id: 'ship_charge', kind: 'ship', mod: 'charge', value: 0.2, name: '聚能核心', desc: '光矛充能 +20%', rarity: 'rare', icon: 'ship', maxStacks: 3, detail: '舰体强化 · 主炮' },
  { id: 'ship_crit', kind: 'ship', mod: 'crit', value: 0.06, name: '弱点扫描', desc: '暴击率 +6%', rarity: 'rare', icon: 'ship', maxStacks: 4, detail: '舰体强化 · 输出' },
  { id: 'ship_shards', kind: 'ship', mod: 'shards', value: 0.1, name: '回收协议', desc: '碎片收益 +10%', rarity: 'rare', icon: 'ship', maxStacks: 3, detail: '舰体强化 · 收益' },
  { id: 'ship_magnet', kind: 'ship', mod: 'magnet', value: 0.3, name: '磁吸线圈', desc: '经验磁吸半径 +30%', rarity: 'common', icon: 'ship', maxStacks: 2, detail: '舰体强化 · 成长' },
  { id: 'ship_dash', kind: 'ship', mod: 'dash', value: 0.08, name: '推进超频', desc: '冲刺冷却 -8%', rarity: 'rare', icon: 'ship', maxStacks: 3, detail: '舰体强化 · 机动' },
  { id: 'ship_lance', kind: 'ship', mod: 'lance', value: 0.18, name: '主炮校准', desc: '光矛伤害 +18%', rarity: 'rare', icon: 'ship', maxStacks: 3, detail: '舰体强化 · 主炮' },
];

export const CARDS: readonly Card[] = [
  ...WEAPON_KEYS.map(unlockCard),
  ...UPGRADE_CARDS,
  ...SHIP_CARDS,
];

export const CARD_BY_ID: ReadonlyMap<string, Card> = new Map(CARDS.map((c) => [c.id, c]));

/** 稀有度权重（同时用于卡面分级与抽卡权重） */
export const RARITY_WEIGHT: Readonly<Record<Rarity, number>> = {
  common: 100,
  rare: 55,
  epic: 26,
};

// ------------------------------------------------------------
// 构建状态（全局单例：Progression.reset() 会就地重置）
// getWeaponMods 返回的是活对象，武器系统可直接每帧读取；
// 请勿在外部改写（只读约定）。
// ------------------------------------------------------------
function createWeaponMods(): WeaponMods {
  return { damage: 1, fireRate: 1, aoe: 1, pierce: 0, salvo: 0, range: 1, special: [], specialStacks: {} };
}

const weaponMods: Record<WeaponKey, WeaponMods> = {} as Record<WeaponKey, WeaponMods>;
for (const k of WEAPON_KEYS) weaponMods[k] = createWeaponMods();

const shipMods: ShipMods = { ...BASE_SHIP_MODS };

const stacks = new Map<string, number>();

/** 查询某武器的累计强化（引用稳定，reset 时就地清零） */
export function getWeaponMods(type: WeaponKey): WeaponMods {
  return weaponMods[type];
}

/** 舰体强化累计值（Progression.mods 的同一对象） */
export function getShipMods(): ShipMods {
  return shipMods;
}

/** 某张卡已叠层数 */
export function cardStacks(id: string): number {
  return stacks.get(id) ?? 0;
}

/** 是否已叠满（满级卡不再进池） */
export function isCardMaxed(card: Card): boolean {
  return cardStacks(card.id) >= card.maxStacks;
}

/** 某武器的两条强化路线（按 a/b 顺序） */
export function getWeaponRoutes(type: WeaponKey): [UpgradeCard, UpgradeCard] | null {
  const a = UPGRADE_CARDS.find((c) => c.weapon === type && c.route === 'a');
  const b = UPGRADE_CARDS.find((c) => c.weapon === type && c.route === 'b');
  return a && b ? [a, b] : null;
}

/** 特殊词条层数，例如 'bounce' 弹跳次数 */
export function weaponSpecialStacks(type: WeaponKey, tag: string): number {
  return weaponMods[type].specialStacks[tag] ?? 0;
}

export function hasWeaponSpecial(type: WeaponKey, tag: string): boolean {
  return weaponMods[type].special.includes(tag);
}

function applyEffect(mods: WeaponMods, effect: WeaponModEffect): void {
  if (effect.damage) mods.damage += effect.damage;
  if (effect.fireRate) mods.fireRate += effect.fireRate;
  if (effect.aoe) mods.aoe += effect.aoe;
  if (effect.range) mods.range += effect.range;
  if (effect.pierce) mods.pierce += effect.pierce;
  if (effect.salvo) mods.salvo += effect.salvo;
  if (effect.special) {
    mods.specialStacks[effect.special] = (mods.specialStacks[effect.special] ?? 0) + 1;
    if (!mods.special.includes(effect.special)) mods.special.push(effect.special);
  }
}

/** 应用一张卡：叠层 + 累加数值（Progression 在玩家选中时调用） */
export function applyCard(card: Card): void {
  stacks.set(card.id, cardStacks(card.id) + 1);
  if (card.kind === 'upgrade') {
    applyEffect(weaponMods[card.weapon], card.effect);
  } else if (card.kind === 'ship') {
    shipMods[card.mod] += card.value;
  }
}

function resetWeaponMods(mods: WeaponMods): void {
  mods.damage = 1;
  mods.fireRate = 1;
  mods.aoe = 1;
  mods.pierce = 0;
  mods.salvo = 0;
  mods.range = 1;
  mods.special.length = 0;
  for (const k of Object.keys(mods.specialStacks)) delete mods.specialStacks[k];
}

/** 新一局开始：清空所有强化与叠层（对象引用保持不变） */
export function resetBuild(): void {
  for (const k of WEAPON_KEYS) resetWeaponMods(weaponMods[k]);
  Object.assign(shipMods, BASE_SHIP_MODS);
  stacks.clear();
}

/** 调试/展示用：某武器当前 build 摘要 */
export function weaponModSummary(type: WeaponKey): string {
  const m = weaponMods[type];
  const parts: string[] = [];
  if (m.damage !== 1) parts.push('DMG+' + Math.round((m.damage - 1) * 100) + '%');
  if (m.fireRate !== 1) parts.push('RATE+' + Math.round((m.fireRate - 1) * 100) + '%');
  if (m.aoe !== 1) parts.push('AOE+' + Math.round((m.aoe - 1) * 100) + '%');
  if (m.range !== 1) parts.push('RNG+' + Math.round((m.range - 1) * 100) + '%');
  if (m.pierce) parts.push('PIERCE+' + m.pierce);
  if (m.salvo) parts.push('SALVO+' + m.salvo);
  for (const s of m.special) parts.push(s.toUpperCase() + '×' + (m.specialStacks[s] ?? 1));
  return parts.join(' ');
}
