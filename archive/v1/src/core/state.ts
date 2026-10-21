import type { EventBus } from './contracts';

export type GamePhase = 'boot' | 'menu' | 'map' | 'battle' | 'choice' | 'shop' | 'result';

// 状态机：驱动 UI 与战斗的切换；战斗内 choice/shop 是暂停态
export class GameState {
  phase: GamePhase = 'boot';
  private prevPhase: GamePhase = 'boot';
  private listeners = new Map<GamePhase, Set<() => void>>();

  constructor(_events: EventBus) { void _events; }

  set(p: GamePhase): void {
    if (p === this.phase) return;
    this.prevPhase = this.phase;
    this.phase = p;
    const set = this.listeners.get(p);
    if (set) for (const fn of [...set]) fn();
  }

  /** 战斗内暂停态（choice/shop）：恢复时回到 battle */
  pause(p: GamePhase): void {
    if (this.phase !== 'battle') return;
    this.prevPhase = 'battle';
    this.phase = p;
    const set = this.listeners.get(p);
    if (set) for (const fn of [...set]) fn();
  }

  resume(): void {
    if (this.phase === 'choice' || this.phase === 'shop') {
      this.set('battle');
    }
  }

  get prev(): GamePhase { return this.prevPhase; }

  on(p: GamePhase, fn: () => void): () => void {
    let set = this.listeners.get(p);
    if (!set) { set = new Set(); this.listeners.set(p, set); }
    set.add(fn);
    return () => { set.delete(fn); };
  }

  isPaused(): boolean { return this.phase === 'choice' || this.phase === 'shop'; }
}
