// 存档：localStorage（碎片、最佳记录、局外升级）
import type { SaveData } from '../core/types';

const KEY = 'star-battleship-v2-save';

const DEFAULT: SaveData = { shards: 0, best: 0, runs: 0, wins: 0, upgrades: {} };

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT, upgrades: {} };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      shards: Math.max(0, Math.floor(parsed.shards ?? 0)),
      best: Math.max(0, Math.floor(parsed.best ?? 0)),
      runs: Math.max(0, Math.floor(parsed.runs ?? 0)),
      wins: Math.max(0, Math.floor(parsed.wins ?? 0)),
      upgrades: parsed.upgrades ?? {},
    };
  } catch {
    return { ...DEFAULT, upgrades: {} };
  }
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* 隐私模式忽略 */
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
