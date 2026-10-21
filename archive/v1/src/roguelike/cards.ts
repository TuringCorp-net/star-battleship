// ============================================================
// roguelike/cards.ts — 局内技能卡定义表（GDD 8.6：白普通 / 紫阶段）
// 纯数据模块：不 import three.js、不碰 DOM、不 emit 事件。
// params 由战斗模块（turrets/behaviors/）解释，约定见下方注释。
// ============================================================
import type { SkillCardDef, TurretType } from '../core/contracts';

/** 5 种炮塔的稳定顺序（三选一 / 加载 / 存档共用，勿改顺序） */
export const TURRET_TYPES: TurretType[] = ['gatling', 'missile', 'laser', 'flak', 'drone'];

/**
 * params 数值约定（战斗模块按此解释）：
 * - 倍率类（乘法累计，1.2 = +20%）：dmgMult / fireRateMult / cooldownMult / rangeMult /
 *   aoeMult / hpMult / redeployMult / shieldMaxMult / shieldRegenMult / atkMult /
 *   moveSpeedMult / energyMult —— cooldownMult 0.75 = 冷却缩短 25%
 * - 数量类（加法）：salvo（齐射数）/ targets（同时目标数）/ scatterCount（散射束数）/
 *   droneCount（无人机数）/ pierce（穿透次数）
 * - 特殊：slowFactor 减速系数（0.7 = 敌人减速 30%）；rampDps 激光持续照射每秒增伤
 * 炮塔卡作用域 = 对应炮塔；通用强化（appliesTo:'ship'）作用域 = 全舰。
 */
export const SKILL_CARDS: SkillCardDef[] = [
  // ---------- 密集阵机枪塔 gatling（2 阶段紫 + 2 普通白） ----------
  { id: 'gatling_dmg', name: '强化弹头', desc: '机枪伤害 +25%', rarity: 'common', appliesTo: 'gatling', params: { dmgMult: 1.25 } },
  { id: 'gatling_firerate', name: '转管加速', desc: '机枪射速 +20%', rarity: 'common', appliesTo: 'gatling', params: { fireRateMult: 1.2 } },
  { id: 'gatling_range', name: '超远程弹道', desc: '机枪射程翻倍', rarity: 'phase', appliesTo: 'gatling', params: { rangeMult: 2 } },
  { id: 'gatling_twin', name: '双目标压制', desc: '机枪同时锁定并攻击 2 个目标', rarity: 'phase', appliesTo: 'gatling', params: { targets: 2 } },
  // ---------- 追踪导弹塔 missile（1 阶段紫 + 3 普通白） ----------
  { id: 'missile_damage', name: '高爆弹头', desc: '导弹伤害 +20%', rarity: 'common', appliesTo: 'missile', params: { dmgMult: 1.2 } },
  { id: 'missile_cool', name: '快速装填', desc: '导弹冷却 -25%', rarity: 'common', appliesTo: 'missile', params: { cooldownMult: 0.75 } },
  { id: 'missile_aoe', name: '大范围爆破', desc: '导弹爆炸半径 +50%', rarity: 'common', appliesTo: 'missile', params: { aoeMult: 1.5 } },
  { id: 'missile_salvo', name: '饱和齐射', desc: '导弹齐射数量 +2', rarity: 'phase', appliesTo: 'missile', params: { salvo: 2 } },
  // ---------- 脉冲激光塔 laser（1 阶段紫 + 3 普通白） ----------
  { id: 'laser_damage', name: '功率提升', desc: '激光伤害 +30%', rarity: 'common', appliesTo: 'laser', params: { dmgMult: 1.3 } },
  { id: 'laser_pierce', name: '贯穿光束', desc: '激光穿透 +1（可同时伤害路径上敌人）', rarity: 'common', appliesTo: 'laser', params: { pierce: 1 } },
  { id: 'laser_ramp', name: '持续灼烧', desc: '激光持续照射同一目标每秒增伤', rarity: 'common', appliesTo: 'laser', params: { rampDps: 0.2 } },
  { id: 'laser_scatter', name: '稳定散射', desc: '激光分裂为 2 道散射光束', rarity: 'phase', appliesTo: 'laser', params: { scatterCount: 2 } },
  // ---------- 防空炮塔 flak（1 阶段紫 + 3 普通白） ----------
  { id: 'flak_damage', name: '重装药', desc: '防空炮弹伤害 +25%', rarity: 'common', appliesTo: 'flak', params: { dmgMult: 1.25 } },
  { id: 'flak_aoe', name: '扩大爆区', desc: '防空爆炸半径 +30%', rarity: 'common', appliesTo: 'flak', params: { aoeMult: 1.3 } },
  { id: 'flak_cool', name: '快速装填', desc: '防空冷却 -20%', rarity: 'common', appliesTo: 'flak', params: { cooldownMult: 0.8 } },
  { id: 'flak_slow', name: '凝滞爆雾', desc: '防空命中减速敌人 30%', rarity: 'phase', appliesTo: 'flak', params: { slowFactor: 0.7 } },
  // ---------- 战术无人机 drone（1 阶段紫 + 3 普通白） ----------
  { id: 'drone_damage', name: '武装升级', desc: '无人机攻击伤害 +30%', rarity: 'common', appliesTo: 'drone', params: { dmgMult: 1.3 } },
  { id: 'drone_hp', name: '加固装甲', desc: '无人机耐久 +40%', rarity: 'common', appliesTo: 'drone', params: { hpMult: 1.4 } },
  { id: 'drone_redeploy', name: '快速补充', desc: '无人机补充间隔 -30%', rarity: 'common', appliesTo: 'drone', params: { redeployMult: 0.7 } },
  { id: 'drone_extra', name: '编队扩编', desc: '无人机数量 +1（上限 4）', rarity: 'phase', appliesTo: 'drone', params: { droneCount: 1 } },
  // ---------- 通用强化卡（appliesTo:'ship'，GDD 8.1 第三类） ----------
  { id: 'shield_cap', name: '能量护盾扩容', desc: '护盾上限 +15%', rarity: 'common', appliesTo: 'ship', params: { shieldMaxMult: 1.15 } },
  { id: 'shield_regen', name: '护盾快充', desc: '护盾回复速度 +20%', rarity: 'common', appliesTo: 'ship', params: { shieldRegenMult: 1.2 } },
  { id: 'all_damage', name: '全武器强化', desc: '全武器伤害 +8%', rarity: 'common', appliesTo: 'ship', params: { atkMult: 1.08 } },
  { id: 'fire_rate', name: '火控超频', desc: '全武器射速 +10%', rarity: 'common', appliesTo: 'ship', params: { fireRateMult: 1.1 } },
  { id: 'move_speed', name: '矢量推进', desc: '移动速度 +10%', rarity: 'common', appliesTo: 'ship', params: { moveSpeedMult: 1.1 } },
  { id: 'charge_speed', name: '聚能核心', desc: '主炮充能速度 +15%', rarity: 'common', appliesTo: 'ship', params: { energyMult: 1.15 } },
];

/** 通用强化卡池（三选一 ship 类 / 补给站复用） */
export const SHIP_CARDS: SkillCardDef[] = SKILL_CARDS.filter((c) => c.appliesTo === 'ship');

/** 类型守卫：某卡是否作用于具体炮塔（'ship'/'global' 返回 false） */
export function isTurretCard(c: SkillCardDef): c is SkillCardDef & { appliesTo: TurretType } {
  return c.appliesTo !== 'ship' && c.appliesTo !== 'global';
}

/** 按 id 查卡（loadout.addSkill 校验用） */
export function findCard(id: string): SkillCardDef | undefined {
  return SKILL_CARDS.find((c) => c.id === id);
}
