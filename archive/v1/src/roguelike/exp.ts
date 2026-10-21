// ============================================================
// roguelike/exp.ts — 经验与升级（GDD 13.3 / 8.1）
// 升级曲线读 BALANCE.xp.xpCurve；每 3 级（BALANCE.choice.guaranteeEvery）标记"保底新炮塔"。
// 事件：'xp:change'（进度变化）/ 'level:up'（升级，含等级）。
// ============================================================
import type { EventBus } from '../core/contracts';
import { BALANCE } from '../../data/balance';

export class ExpSystem {
  /** 当前等级（1 起步） */
  level = 1;
  /** 当前等级内已积累经验（0..next） */
  xp = 0;
  /** 升到下一级所需经验 */
  next = BALANCE.xp.xpCurve(1);

  /** 保底标记：升级到 3/6/9… 级时置位，由三选一生成消费 */
  private guaranteePending = false;

  constructor(private events: EventBus) {}

  /**
   * 获得经验。跨级时逐级结算：每级 emit 'level:up'；
   * 每 BALANCE.choice.guaranteeEvery 级标记一次保底新炮塔（可跨次累加保留）。
   * @returns 是否发生升级（任意级）
   */
  addXp(n: number): boolean {
    if (!(n > 0)) return false;
    this.xp += n;
    let leveled = false;
    while (this.xp >= this.next) {
      this.xp -= this.next;
      this.level += 1;
      this.next = BALANCE.xp.xpCurve(this.level);
      if (this.level % BALANCE.choice.guaranteeEvery === 0) this.guaranteePending = true;
      leveled = true;
      this.events.emit('level:up', { level: this.level });
    }
    this.events.emit('xp:change', { xp: this.xp, next: this.next, level: this.level });
    return leveled;
  }

  /** 是否挂着"保底新炮塔"标记（供三选一生成读取，仅查询不消费） */
  get hasGuarantee(): boolean { return this.guaranteePending; }

  /** 消费保底标记（onLevelUp 生成三选一时调用一次） */
  consumeGuarantee(): boolean {
    const g = this.guaranteePending;
    this.guaranteePending = false;
    return g;
  }

  /** 新一局：等级/经验/保底全部重置 */
  reset(): void {
    this.level = 1;
    this.xp = 0;
    this.next = BALANCE.xp.xpCurve(1);
    this.guaranteePending = false;
  }
}
