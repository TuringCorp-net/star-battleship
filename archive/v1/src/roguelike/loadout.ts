// ============================================================
// roguelike/loadout.ts — 本局构筑状态（挂载点 / 拥有炮塔 / 技能 / 舰体强化）
// 纯逻辑：不 import three.js、不碰 DOM。战斗模块（turrets/）读它解释伤害与行为。
// 挂载点数量 6 = GDD 4.4.1 定案（舰首1 中央2 左右翼各1 尾部1），与 ship/hull 的 MOUNT_POINTS 对应。
// ============================================================
import type { ChoiceOption, EventBus, TurretType } from '../core/contracts';
import { findCard, isTurretCard, TURRET_TYPES } from './cards';

/** 挂载点数量（GDD 4.4.1：8 → 6） */
export const MOUNT_COUNT = 6;

/** 舰体通用强化累计（乘法系数，默认 1 = 无加成） */
export interface ShipMods {
  /** 全武器伤害倍率 */
  atkMult: number;
  /** 护盾上限倍率 */
  shieldMaxMult: number;
  /** 护盾回复速度倍率 */
  shieldRegenMult: number;
  /** 全武器射速倍率 */
  fireRateMult: number;
  /** 移动速度倍率 */
  moveSpeedMult: number;
  /** 主炮充能速度倍率 */
  energyMult: number;
}

export function defaultShipMods(): ShipMods {
  return { atkMult: 1, shieldMaxMult: 1, shieldRegenMult: 1, fireRateMult: 1, moveSpeedMult: 1, energyMult: 1 };
}

const SHIP_MOD_KEYS = ['atkMult', 'shieldMaxMult', 'shieldRegenMult', 'fireRateMult', 'moveSpeedMult', 'energyMult'] as const;

/** 本局构筑状态：随 run:start 重建，随 run:end 清空（GDD 3.4 局内成长） */
export class Loadout {
  /** 6 个挂载点：null = 空槽；新炮塔占用第一个空槽 */
  readonly mounts: (TurretType | null)[] = Array.from({ length: MOUNT_COUNT }, () => null);
  /** 已拥有炮塔集合（= 已装载炮塔；5 种炮塔最多各 1） */
  readonly ownedTurrets: Set<TurretType> = new Set();
  /** 局内炮塔等级：每抽到 1 张该炮塔技能卡 +1（技能卡叠加层数，供战斗/UI 读取） */
  readonly turretLevels: Record<TurretType, number> = { gatling: 0, missile: 0, laser: 0, flak: 0, drone: 0 };
  /** 本局已获得技能卡 id 集合（战斗模块查 hasSkill） */
  readonly skills: Set<string> = new Set();
  /** 舰体通用强化累计（乘法） */
  shipMods: ShipMods = defaultShipMods();

  constructor(private events?: EventBus) {}

  hasTurret(t: TurretType): boolean { return this.ownedTurrets.has(t); }

  /** 该炮塔所在挂载点下标；未装载返回 -1 */
  mountIndex(t: TurretType): number { return this.mounts.indexOf(t); }

  /** 挂载点是否全部占用（满则三选一不再出新炮塔，GDD 4.4.1） */
  get mountsFull(): boolean { return this.mounts.every((m) => m !== null); }

  get freeMountCount(): number { return this.mounts.filter((m) => m === null).length; }

  /** 已拥有某炮塔对应的局内技能层数 */
  getSkillCount(t: TurretType): number { return this.turretLevels[t]; }

  /** 是否已获得指定技能卡 */
  hasSkill(skillId: string): boolean { return this.skills.has(skillId); }

  /**
   * 装载新炮塔：占用第一个空挂载点。
   * 满（6 个）或已拥有时返回 false；成功时 emit 'hud:mounts' 通知 HUD。
   */
  addTurret(t: TurretType): boolean {
    if (this.hasTurret(t)) return false;
    const idx = this.mounts.indexOf(null);
    if (idx < 0) return false;
    this.mounts[idx] = t;
    this.ownedTurrets.add(t);
    this.emitMounts();
    return true;
  }

  /**
   * 习得技能卡（含阶段紫卡）。严格前置校验（GDD 8.1）：未拥有对应炮塔时拒绝。
   * 通用强化（appliesTo:'ship'）直接累乘进 shipMods。
   */
  addSkill(skillId: string): boolean {
    const card = findCard(skillId);
    if (!card) return false;
    if (!isTurretCard(card)) {
      // 通用强化卡
      return this.applyShipCard(card.params);
    }
    if (!this.hasTurret(card.appliesTo)) return false; // 前置：必须已拥有对应炮塔
    this.skills.add(skillId);
    this.turretLevels[card.appliesTo] += 1;
    return true;
  }

  /** 应用一个三选一选项（ui/choices.ts 点击后由 RoguelikeSystem.applyChoice 调用） */
  applyChoice(opt: ChoiceOption): boolean {
    switch (opt.kind) {
      case 'turret':
        return opt.turretType ? this.addTurret(opt.turretType) : false;
      case 'skill':
        return opt.skillId ? this.addSkill(opt.skillId) : false;
      case 'ship':
        return this.applyShipCard(opt.params ?? {});
      default:
        return false; // shop / repair 由补给站系统处理，本类不接管
    }
  }

  /** 新一局：清空全部局内构筑 */
  reset(): void {
    this.mounts.fill(null);
    this.ownedTurrets.clear();
    this.skills.clear();
    for (const t of TURRET_TYPES) this.turretLevels[t] = 0;
    this.shipMods = defaultShipMods();
    this.emitMounts();
  }

  /** 通用强化：把 params 中已知倍率键乘进 shipMods */
  private applyShipCard(params: Record<string, number | string | boolean>): boolean {
    for (const k of SHIP_MOD_KEYS) {
      const v = params[k];
      if (typeof v === 'number') this.shipMods[k] *= v;
    }
    return true;
  }

  private emitMounts(): void {
    this.events?.emit('hud:mounts', { mountTypes: this.mounts.map((m) => m) });
  }
}
