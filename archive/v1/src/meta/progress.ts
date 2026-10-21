// ============================================================
// meta/progress.ts — 局外成长（GDD 8.2 / 8.4）
// 碎片累计 + 炮塔局外等级（1→4）+ 碎片里程碑（200/500/1000）。
// 里程碑达成 emit 'toast'。纯逻辑：不 import three.js、不碰 DOM。
// 注意：TURRET_TYPES 常量从 roguelike/cards 引入（跨模块仅共享常量数组，非业务类）。
// ============================================================
import type { EventBus, TurretType } from '../core/contracts';
import { BALANCE } from '../../data/balance';
import { TURRET_TYPES } from '../roguelike/cards';

/** 炮塔局外等级上限（GDD 8.4：1→4 三级，分别解锁第 1/2/3 个技能卡） */
export const MAX_TURRET_META_LEVEL = 4;

/** 碎片里程碑对舰体的乘法加成 */
export interface MetaShipMods {
  /** 全武器伤害倍率 */
  atkMult: number;
  /** 护盾上限倍率 */
  shieldMult: number;
  /** 主炮充能倍率 */
  energyMult: number;
}

/** 存档结构（save.ts 序列化；version 用于向前兼容） */
export interface MetaProgressData {
  version: 1;
  shards: number;
  turretMetaLevels: Record<TurretType, number>;
  /** 已达成里程碑下标（BALANCE.meta.milestone 索引） */
  achieved: number[];
}

export class MetaProgress {
  /** 碎片累计（结算入账，GDD 8.2） */
  shards = 0;
  /** 炮塔局外等级 1..4（等级 2/3/4 解锁该炮塔第 1/2/3 个技能卡） */
  turretMetaLevels: Record<TurretType, number> = { gatling: 1, missile: 1, laser: 1, flak: 1, drone: 1 };
  private achieved = new Set<number>();
  private events?: EventBus;

  constructor(events?: EventBus) { this.events = events; }

  /**
   * 入账碎片；达到新的累计门槛时 emit 'toast'（GDD 8.4 里程碑）。
   * @returns 本次新达成的里程碑数量
   */
  addShards(n: number): number {
    if (!(n > 0)) return 0;
    this.shards += n;
    let newly = 0;
    BALANCE.meta.milestone.forEach((m, i) => {
      if (!this.achieved.has(i) && this.shards >= m.shards) {
        this.achieved.add(i);
        newly += 1;
        this.events?.emit('toast', { text: `里程碑达成：${m.name}（${m.desc}）`, kind: 'success' });
      }
    });
    return newly;
  }

  /** 升级炮塔等级：花费 BALANCE.meta.turretLevelCost，满级或碎片不足返回 false */
  upgradeTurret(t: TurretType): boolean {
    const cur = this.turretMetaLevels[t];
    if (cur >= MAX_TURRET_META_LEVEL) return false;
    const cost = BALANCE.meta.turretLevelCost[cur - 1];
    if (cost === undefined || this.shards < cost) return false;
    this.shards -= cost;
    this.turretMetaLevels[t] = cur + 1;
    return true;
  }

  turretMetaLevel(t: TurretType): number { return this.turretMetaLevels[t]; }

  isMilestoneAchieved(index: number): boolean { return this.achieved.has(index); }

  /** 已达成里程碑对舰体的乘法加成（默认 1 = 无加成） */
  computeShipMods(): MetaShipMods {
    const mods: MetaShipMods = { atkMult: 1, shieldMult: 1, energyMult: 1 };
    BALANCE.meta.milestone.forEach((m, i) => {
      if (!this.achieved.has(i)) return;
      if ('atk' in m && typeof m.atk === 'number') mods.atkMult *= m.atk;
      if ('shield' in m && typeof m.shield === 'number') mods.shieldMult *= m.shield;
      if ('energy' in m && typeof m.energy === 'number') mods.energyMult *= m.energy;
    });
    return mods;
  }

  /** 序列化（save.ts 用） */
  toJSON(): MetaProgressData {
    return {
      version: 1,
      shards: this.shards,
      turretMetaLevels: { ...this.turretMetaLevels },
      achieved: [...this.achieved].sort((a, b) => a - b),
    };
  }

  /** 反序列化（损坏容错：结构不符返回 null，由 save.load 走重置） */
  static fromJSON(data: unknown, events?: EventBus): MetaProgress | null {
    if (typeof data !== 'object' || data === null) return null;
    const d = data as Record<string, unknown>;
    if (d.version !== 1) return null;
    const p = new MetaProgress(events);
    if (typeof d.shards === 'number' && Number.isFinite(d.shards) && d.shards >= 0) {
      p.shards = Math.floor(d.shards);
    }
    if (typeof d.turretMetaLevels === 'object' && d.turretMetaLevels !== null) {
      const lv = d.turretMetaLevels as Record<string, unknown>;
      for (const t of TURRET_TYPES) {
        const v = lv[t];
        if (typeof v === 'number' && Number.isFinite(v)) {
          p.turretMetaLevels[t] = Math.min(MAX_TURRET_META_LEVEL, Math.max(1, Math.floor(v)));
        }
      }
    }
    if (Array.isArray(d.achieved)) {
      for (const idx of d.achieved) {
        if (typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && idx < BALANCE.meta.milestone.length) {
          p.achieved.add(idx);
        }
      }
    }
    return p;
  }

  /** 清空局外进度（重置档用） */
  reset(): void {
    this.shards = 0;
    this.achieved.clear();
    for (const t of TURRET_TYPES) this.turretMetaLevels[t] = 1;
  }
}
