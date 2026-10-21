// ============================================================
// meta/save.ts — localStorage 存档（版本化，损坏容错重置）
// key 'sb_save_v1'；JSON 序列化 MetaProgress；任何解析/结构错误一律返回 null（下次保存覆盖）。
// ============================================================
import type { EventBus } from '../core/contracts';
import { MetaProgress } from './progress';

export const SAVE_KEY = 'sb_save_v1';

/** 持久化进度；写入失败（隐私模式/配额满）静默返回 false */
export function save(progress: MetaProgress): boolean {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(progress.toJSON()));
    return true;
  } catch {
    return false;
  }
}

/** 读取存档；无存档 / 损坏 / 版本不符返回 null（由调用方建新进度） */
export function load(events?: EventBus): MetaProgress | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(SAVE_KEY); } catch { return null; }
  if (!raw) return null;
  try {
    return MetaProgress.fromJSON(JSON.parse(raw), events);
  } catch {
    return null;
  }
}

/** 是否有可用存档（主菜单"继续"按钮判断用） */
export function hasSave(): boolean {
  try { return localStorage.getItem(SAVE_KEY) !== null; } catch { return false; }
}

/** 删除存档 */
export function clearSave(): void {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* 忽略 */ }
}
