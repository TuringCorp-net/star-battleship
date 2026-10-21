// ============================================================
// roguelike/index.ts — RoguelikeSystem：组合 exp + choices + loadout
// 对外唯一入口：击杀给经验 → 升级生成三选一 → 玩家选择应用。
// 事件：'choice:open' / 'choice:closed' / 'hud:mounts'（'level:up'、'xp:change' 由 exp 发出）。
// ============================================================
import type { ChoiceOption, EventBus } from '../core/contracts';
import { ExpSystem } from './exp';
import { Loadout } from './loadout';
import { genChoices } from './choices';

export interface RoguelikeSystemOptions {
  /** 注入随机源（可复现测试用） */
  rng?: () => number;
}

export class RoguelikeSystem {
  readonly loadout: Loadout;
  readonly exp: ExpSystem;
  /** 当前待选择的三选一（applyChoice 消费后清空） */
  private pending: ChoiceOption[] = [];
  private rng: () => number;

  constructor(private events: EventBus, opts: RoguelikeSystemOptions = {}) {
    this.rng = opts.rng ?? Math.random;
    this.loadout = new Loadout(events);
    this.exp = new ExpSystem(events);
  }

  get pendingChoices(): readonly ChoiceOption[] { return this.pending; }
  get level(): number { return this.exp.level; }

  /** 击杀敌人获得经验；若升级则立即生成三选一（同步 emit 'choice:open'） */
  onEnemyKilled(xp: number): boolean {
    const leveled = this.exp.addXp(xp);
    if (leveled) this.onLevelUp();
    return leveled;
  }

  /** 升级：消费保底标记 → 生成三选一 → emit 'choice:open'（reason: 'guarantee' | 'level:N'） */
  onLevelUp(): void {
    const guaranteed = this.exp.consumeGuarantee();
    this.pending = genChoices(this.loadout, this.exp.level, { rng: this.rng, forceTurret: guaranteed });
    this.events.emit('choice:open', {
      choices: this.pending,
      reason: guaranteed ? 'guarantee' : `level:${this.exp.level}`,
    });
  }

  /** 应用选项 id（ui/choices.ts 点击回调）；成功则关闭选择并推送挂载点状态 */
  applyChoice(id: string): boolean {
    const opt = this.pending.find((o) => o.id === id);
    if (!opt) return false;
    const applied = this.loadout.applyChoice(opt);
    if (applied) {
      this.pending = [];
      this.events.emit('choice:closed', {});
      this.emitMounts();
    }
    return applied;
  }

  /** 当前挂载点状态 emit 'hud:mounts'（HUD 底部 6 格图标行订阅） */
  emitMounts(): void {
    this.events.emit('hud:mounts', { mountTypes: this.loadout.mounts.map((m) => m) });
  }

  /** 新一局：重置经验与构筑 */
  reset(): void {
    this.loadout.reset();
    this.exp.reset();
    this.pending = [];
  }
}
