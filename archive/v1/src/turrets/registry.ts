// ============================================================
// turrets/registry.ts — 5 种炮塔定义表 + 有效数值计算
// 数值来源：data/balance.ts（turrets 段，禁止硬编码）；
// 技能叠加：roguelike/cards.ts（SKILL_CARDS）+ loadout.hasSkill 查询，
// 倍率/数量参数约定见 cards.ts 文件头注释。
// targeting 按 contracts：gatling=nearest、missile=highestValue、
// laser=nearest、flak=areaCenter、drone=autonomous。
// ============================================================
import type { TurretDef, TurretType } from '../core/contracts';
import { BALANCE } from '../../data/balance';
import { SKILL_CARDS } from '../roguelike/cards';
import type { Loadout } from '../roguelike/loadout';

/** 5 种炮塔定义（GDD 5.1 + 视觉文档第 2 章；数值全部来自 BALANCE.turrets） */
export const TURRET_DEFS: Record<TurretType, TurretDef> = {
  gatling: {
    type: 'gatling',
    name: '密集阵机枪塔',
    desc: '近距离持续输出：六管转管机枪，高速直射弹幕压制单体目标。',
    cooldown: BALANCE.turrets.gatling.cooldown,
    damage: BALANCE.turrets.gatling.damage,
    range: BALANCE.turrets.gatling.range,
    projectileSpeed: BALANCE.turrets.gatling.projectileSpeed,
    targeting: 'nearest',
    skills: ['gatling'],
  },
  missile: {
    type: 'missile',
    name: '追踪导弹塔',
    desc: '锁定高价值目标，发射带尾焰的追踪导弹，命中后范围爆炸。',
    cooldown: BALANCE.turrets.missile.cooldown,
    damage: BALANCE.turrets.missile.damage,
    range: BALANCE.turrets.missile.range,
    projectileSpeed: BALANCE.turrets.missile.projectileSpeed,
    aoeRadius: BALANCE.turrets.missile.aoeRadius,
    targeting: 'highestValue',
    skills: ['missile'],
  },
  laser: {
    type: 'laser',
    name: '脉冲激光塔',
    desc: '远距持续锁定：聚焦环充能后射出持续光束，命中期间持续伤害。',
    cooldown: BALANCE.turrets.laser.cooldown,
    damage: BALANCE.turrets.laser.damage,
    range: BALANCE.turrets.laser.range,
    targeting: 'nearest',
    skills: ['laser'],
  },
  flak: {
    type: 'flak',
    name: '防空炮塔',
    desc: '瞄准敌群中心，发射大口径炮弹，到达目标区域后范围爆炸清场。',
    cooldown: BALANCE.turrets.flak.cooldown,
    damage: BALANCE.turrets.flak.damage,
    range: BALANCE.turrets.flak.range,
    projectileSpeed: BALANCE.turrets.flak.projectileSpeed,
    aoeRadius: BALANCE.turrets.flak.aoeRadius,
    targeting: 'areaCenter',
    skills: ['flak'],
  },
  drone: {
    type: 'drone',
    name: '战术无人机',
    desc: '部署自主索敌攻击的无人机编队，无人机独立存活、自行补充。',
    cooldown: BALANCE.turrets.drone.cooldown,
    damage: BALANCE.turrets.drone.damage,
    range: BALANCE.turrets.drone.range,
    targeting: 'autonomous',
    skills: ['drone'],
  },
};

/**
 * 炮塔有效数值：基础值（BALANCE.turrets）+ 技能卡叠加（倍率乘 / 数量加）+
 * 通用强化（loadout.shipMods：atkMult 乘伤害、fireRateMult 除冷却）。
 * 由 TurretSystem 每帧复用同一对象（零每帧分配）。
 */
export interface TurretStats {
  cooldown: number;         // 秒
  damage: number;
  range: number;            // 场景单位
  projectileSpeed: number;
  aoeRadius: number;
  salvo: number;            // 齐射数（missile）
  targets: number;          // 同时目标数（gatling）
  pierce: number;           // 穿透次数（laser）
  scatterCount: number;     // 散射光束数（laser）
  slowFactor: number;       // 减速系数（1 = 无减速；flak_slow = 0.7）
  rampDps: number;          // 激光持续照射每秒增伤
  droneHp: number;
  droneCount: number;
  redeployInterval: number; // 无人机补充间隔（秒）
  droneLifetime: number;    // 无人机在场时间（秒）
}

export function emptyTurretStats(): TurretStats {
  return {
    cooldown: 0, damage: 0, range: 0, projectileSpeed: 0, aoeRadius: 0,
    salvo: 1, targets: 1, pierce: 0, scatterCount: 1, slowFactor: 1,
    rampDps: 0, droneHp: 0, droneCount: 0, redeployInterval: 0, droneLifetime: 0,
  };
}

function num(v: number | string | boolean | undefined, d: number): number {
  return typeof v === 'number' ? v : d;
}

/** 在 out 上计算有效数值（原地写，每帧复用 out 对象） */
export function computeTurretStats(type: TurretType, loadout: Loadout, out: TurretStats): void {
  const b = BALANCE.turrets[type] as unknown as Record<string, number>;
  out.cooldown = b.cooldown;
  out.damage = b.damage;
  out.range = b.range;
  out.projectileSpeed = b.projectileSpeed ?? 0;
  out.aoeRadius = b.aoeRadius ?? 0;
  out.salvo = 1;
  out.targets = 1;
  out.pierce = 0;
  out.scatterCount = 1;
  out.slowFactor = 1;
  out.rampDps = 0;
  out.droneHp = b.droneHp ?? 0;
  out.droneCount = b.droneCount ?? 0;
  out.redeployInterval = b.redeployInterval ?? 0;
  out.droneLifetime = b.droneLifetime ?? 0;

  for (const card of SKILL_CARDS) {
    if (card.appliesTo !== type) continue;
    if (!loadout.hasSkill(card.id)) continue;
    const p = card.params;
    out.cooldown *= num(p.cooldownMult, 1);
    out.damage *= num(p.dmgMult, 1);
    out.range *= num(p.rangeMult, 1);
    out.aoeRadius *= num(p.aoeMult, 1);
    out.salvo += num(p.salvo, 0);
    out.targets += num(p.targets, 0);
    out.pierce += num(p.pierce, 0);
    out.scatterCount += num(p.scatterCount, 0);
    out.slowFactor *= num(p.slowFactor, 1);
    out.rampDps += num(p.rampDps, 0);
    out.droneHp *= num(p.hpMult, 1);
    out.droneCount += num(p.droneCount, 0);
    out.redeployInterval *= num(p.redeployMult, 1);
  }

  // 通用强化（loadout.shipMods）
  out.damage *= loadout.shipMods.atkMult;
  out.cooldown /= loadout.shipMods.fireRateMult;
  // 无人机上限 4（视觉文档 2.5 技术提示）
  out.droneCount = Math.min(4, out.droneCount);
}
