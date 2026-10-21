// ============================================================
// meta/index.ts — MetaSystem：组合 progress + save
// 启动时读档（损坏自动回退新档）；订阅 'run:end' 自动结算碎片并入档（GDD 8.2）。
// 事件：'toast'（里程碑达成，由 MetaProgress 发出）。
// ============================================================
import type { EventBus, TurretType } from '../core/contracts';
import { MetaProgress, type MetaShipMods } from './progress';
import { load, save } from './save';

export class MetaSystem {
  readonly progress: MetaProgress;

  constructor(events: EventBus) {
    this.progress = load(events) ?? new MetaProgress(events);
    // 结算自动入账：按到达节点数计算（普通 5-10、精英 15-25、Boss 30-50，均值取整）
    // 在 UI 订阅之前注册，保证 result 界面能读到 lastGranted
    events.on('run:end', (e) => {
      if (e.victory && e.nodesReached > 0) {
        this.grantShards(Math.max(1, e.nodesReached * 8));
      }
    });
  }

  get shards(): number { return this.progress.shards; }

  /** 最近一次入账的碎片数（结算 UI 显示用） */
  lastGranted = 0;

  /** 入账碎片（触发里程碑检查 + 自动存档） */
  grantShards(n: number): number {
    this.lastGranted = n;
    const newly = this.progress.addShards(n);
    save(this.progress);
    return newly;
  }

  /** 升级炮塔等级；成功即存档 */
  upgradeTurret(t: TurretType): boolean {
    const ok = this.progress.upgradeTurret(t);
    if (ok) save(this.progress);
    return ok;
  }

  turretMetaLevel(t: TurretType): number { return this.progress.turretMetaLevel(t); }

  /** 舰体基础成长加成（攻击 / 护盾 / 充能，来自碎片里程碑） */
  computeShipMods(): MetaShipMods { return this.progress.computeShipMods(); }

  /** 立即落盘（结算 / 菜单离开时调用） */
  saveNow(): boolean { return save(this.progress); }

  /** 重置局外进度并落盘 */
  resetProgress(): void {
    this.progress.reset();
    save(this.progress);
  }
}
