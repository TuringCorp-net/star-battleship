// 类型化事件总线
import type { RunStats } from './types';

export type SfxName =
  | 'shoot_chain' | 'shoot_missile' | 'shoot_lance' | 'laser_loop' | 'arc' | 'implode'
  | 'hit' | 'kill_s' | 'kill_m' | 'kill_l' | 'graze' | 'player_hit' | 'shield_break'
  | 'level_up' | 'pick_card' | 'ui_hover' | 'ui_click' | 'elite_horn' | 'boss_horn'
  | 'warning' | 'lance_fire' | 'pickup' | 'dash' | 'game_over' | 'victory';

export interface ChoiceOption {
  id: string;
  kind: 'weapon' | 'upgrade' | 'ship';
  name: string;
  desc: string;
  rarity: 'common' | 'rare' | 'epic';
  icon: string;
  weapon?: string;
  detail?: string;
}

export interface GameEvents {
  sfx: { name: SfxName; x?: number; y?: number; vol?: number; rate?: number };
  shake: { amount: number };
  hitstop: { seconds: number };
  flash: { color: string; seconds: number; alpha?: number };
  toast: { text: string; kind?: 'info' | 'good' | 'warn' };
  'level:up': { level: number };
  'xp:change': { xp: number; next: number; level: number };
  'choice:open': { options: ChoiceOption[]; source: 'level' | 'elite' };
  'choice:pick': { id: string };
  'choice:close': Record<string, never>;
  'run:start': Record<string, never>;
  'run:end': { victory: boolean; stats: RunStats; shards: number };
  'hp:change': { hp: number; max: number };
  'energy:change': { energy: number; max: number };
  'weapon:add': { type: string; name: string };
  'weapon:up': { type: string; level: number };
  'boss:health': { hp: number; max: number; phase: number; visible: boolean };
  'elite:spawn': { name: string };
  'wave:info': { sector: number; timeLeft: number };
  'combo:change': { combo: number; mult: number };
  'game:pause': Record<string, never>;
  'game:resume': Record<string, never>;
  'ui:start': Record<string, never>;
  'ui:pick': { id: string };
  'ui:retry': Record<string, never>;
  'ui:quit': Record<string, never>;
  'ui:resume': Record<string, never>;
}

type Handler<T> = (payload: T) => void;

export class Emitter {
  private map = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(evt: K, h: Handler<GameEvents[K]>): () => void {
    let set = this.map.get(evt);
    if (!set) {
      set = new Set();
      this.map.set(evt, set);
    }
    set.add(h as Handler<never>);
    return () => set.delete(h as Handler<never>);
  }

  emit<K extends keyof GameEvents>(evt: K, payload: GameEvents[K]): void {
    const set = this.map.get(evt);
    if (!set) return;
    for (const h of [...set]) (h as Handler<GameEvents[K]>)(payload);
  }
}
