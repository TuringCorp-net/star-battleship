// ============================================================
// roguelike/choices.ts — 三选一候选项生成器（GDD 8.1 / 13.3）
// 三类候选：新炮塔（35% 或保底）/ 已拥有炮塔技能（白 85% + 紫阶段 15%）/ 通用强化。
// 严格前置过滤：未拥有炮塔的技能绝不进入候选池；挂载点满后不再出新炮塔。
// 纯函数生成，不 emit 事件；返回的选项 id 唯一（含随机后缀）。
// ============================================================
import type { ChoiceOption, SkillCardDef, TurretType } from '../core/contracts';
import { BALANCE } from '../../data/balance';
import type { Loadout } from './loadout';
import { isTurretCard, SHIP_CARDS, SKILL_CARDS, TURRET_TYPES } from './cards';

/** 炮塔显示名（turrets/registry.ts 落地后以该表为准；此处先行供三选一 UI 展示） */
const TURRET_NAMES: Record<TurretType, string> = {
  gatling: '密集阵机枪塔',
  missile: '追踪导弹塔',
  laser: '脉冲激光塔',
  flak: '防空炮塔',
  drone: '战术无人机',
};

const TURRET_DESCS: Record<TurretType, string> = {
  gatling: '近距离单体持续输出，射速 8 发/秒',
  missile: '远程追踪，命中爆炸（半径 2m）',
  laser: '远距离持续锁定照射',
  flak: '非追踪范围打击，区域爆炸',
  drone: '自主寻敌的战术无人机',
};

export interface ChoiceGenOptions {
  /** 注入随机源（可复现测试用），默认 Math.random */
  rng?: () => number;
  /** 强制首槽为新炮塔（经验系统每 3 级保底）；默认由 level % guaranteeEvery 推断 */
  forceTurret?: boolean;
}

type Category = 'turret' | 'skill' | 'ship';

/** 已拥有炮塔的技能卡池（严格前置过滤，GDD 8.1；补给站"随机技能卡"可复用） */
export function turretSkillPoolFor(loadout: Loadout): SkillCardDef[] {
  return SKILL_CARDS.filter((c) => isTurretCard(c) && loadout.hasTurret(c.appliesTo));
}

/**
 * 生成 3 个互不重复的三选一候选项。
 * 挂载点满 / 无新炮塔时权重在技能与强化之间重新归一化。
 */
export function genChoices(loadout: Loadout, level: number, opts: ChoiceGenOptions = {}): ChoiceOption[] {
  const rng = opts.rng ?? Math.random;
  const choices: ChoiceOption[] = [];
  const usedIds = new Set<string>();     // 本组已用选项 id（含随机后缀，保证唯一）
  const usedCards = new Set<string>();   // 本组已用技能/强化卡 id（同组不重复）
  let turretUsed = false;
  let shipUsed = false;

  const suffix = (): string => Math.floor(rng() * 0x1000000).toString(16).padStart(6, '0');

  const availTurrets = TURRET_TYPES.filter((t) => !loadout.hasTurret(t));
  const canTurret = !loadout.mountsFull && availTurrets.length > 0;
  const skillPool = turretSkillPoolFor(loadout);

  const unusedTurrets = (): TurretType[] => (turretUsed ? [] : availTurrets);
  const unusedSkills = (): SkillCardDef[] => skillPool.filter((c) => !usedCards.has(c.id));
  // 同组最多 1 张强化卡（保证三选一类别多样性）；池枯竭时在下方放宽
  const shipPool = (): SkillCardDef[] => SHIP_CARDS.filter((c) => !usedCards.has(c.id));
  const unusedShips = (): SkillCardDef[] => (shipUsed ? [] : shipPool());

  // 保底：本组首槽强制新炮塔（无法出新炮塔时自动降级为加权随机）
  const forceTurret = (opts.forceTurret ?? level % BALANCE.choice.guaranteeEvery === 0) && canTurret;

  const buildTurret = (): ChoiceOption | null => {
    const pool = unusedTurrets();
    if (pool.length === 0) return null;
    const t = pool[Math.floor(rng() * pool.length)];
    const id = `turret-${t}-${suffix()}`;
    if (usedIds.has(id)) return buildTurret();
    usedIds.add(id);
    turretUsed = true;
    return { id, kind: 'turret', rarity: 'turret', turretType: t, name: TURRET_NAMES[t], desc: TURRET_DESCS[t] };
  };

  const buildSkill = (): ChoiceOption | null => {
    const pool = unusedSkills();
    if (pool.length === 0) return null;
    const phasePool = pool.filter((c) => c.rarity === 'phase');
    const commonPool = pool.filter((c) => c.rarity === 'common');
    let card: SkillCardDef;
    if (phasePool.length > 0 && commonPool.length > 0) {
      // 紫阶段卡独立概率 15%（GDD 8.6），命中紫卡时从紫池随机
      card = rng() < BALANCE.choice.phaseCardChance
        ? phasePool[Math.floor(rng() * phasePool.length)]
        : commonPool[Math.floor(rng() * commonPool.length)];
    } else {
      const pool2 = phasePool.length > 0 ? phasePool : commonPool;
      card = pool2[Math.floor(rng() * pool2.length)];
    }
    const id = `skill-${card.id}-${suffix()}`;
    if (usedIds.has(id)) return buildSkill();
    usedIds.add(id);
    usedCards.add(card.id);
    return {
      id, kind: 'skill', rarity: card.rarity, skillId: card.id,
      turretType: card.appliesTo as TurretType,
      name: card.name, desc: card.desc, params: card.params,
    };
  };

  const buildShip = (): ChoiceOption | null => {
    // 注意：用 shipPool()（放宽态也可见），否则 shipUsed 后 relax 分支会空转
    const pool = shipPool();
    if (pool.length === 0) return null;
    const card = pool[Math.floor(rng() * pool.length)];
    const id = `ship-${card.id}-${suffix()}`;
    if (usedIds.has(id)) return buildShip();
    usedIds.add(id);
    usedCards.add(card.id);
    shipUsed = true;
    return { id, kind: 'ship', rarity: 'ship', name: card.name, desc: card.desc, params: card.params };
  };

  while (choices.length < 3) {
    let cat: Category | null = null;
    if (choices.length === 0 && forceTurret && unusedTurrets().length > 0) {
      cat = 'turret';
    } else {
      // 组装可用类别：权重来自 BALANCE.choice；同组去重（炮塔/强化各最多 1 张，技能可多张不同卡）
      const cats: { cat: Category; w: number }[] = [];
      if (unusedTurrets().length > 0) cats.push({ cat: 'turret', w: BALANCE.choice.newTurretW });
      if (unusedSkills().length > 0) cats.push({ cat: 'skill', w: BALANCE.choice.skillW });
      if (unusedShips().length > 0) cats.push({ cat: 'ship', w: BALANCE.choice.shipW });
      if (cats.length === 0) {
        // 软性去重放宽：仍允许再出一张不同的强化/技能卡（保证凑满 3 项）
        if (shipPool().length > 0) cats.push({ cat: 'ship', w: BALANCE.choice.shipW });
        if (unusedSkills().length > 0) cats.push({ cat: 'skill', w: BALANCE.choice.skillW });
      }
      if (cats.length === 0) break;
      const total = cats.reduce((s, c) => s + c.w, 0);
      let roll = rng() * total;
      for (const c of cats) { roll -= c.w; if (roll < 0) { cat = c.cat; break; } }
    }
    if (!cat) break;
    const opt = cat === 'turret' ? buildTurret() : cat === 'skill' ? buildSkill() : buildShip();
    if (opt) choices.push(opt);
  }
  return choices;
}
