// ============================================================
// procgen/index.ts — ProcGen 接口实现（contracts.ts）
// 聚合 rng/texture/material/geometry 四工厂，供 main.ts 装配与
// 各业务模块经 GameCtx.proc 使用。
// ============================================================
import type { ProcGen } from '../core/contracts';
import { mulberry32 } from '../core/contracts';
import { matBase, matDark, matGlow, matGlass, matEmissive } from './material';
import { createTexture } from './texture';
import { roundedBox, lumpySphere, capsule } from './geometry';

export * from './rng';
export * from './texture';
export * from './material';
export * from './geometry';

export class ProcGenImpl implements ProcGen {
  matBase(hex: string, rough?: number, metal?: number) {
    return matBase(hex, rough, metal);
  }
  matDark(hex?: string) {
    return matDark(hex);
  }
  matGlow(hex: string, intensity?: number) {
    return matGlow(hex, intensity);
  }
  matGlass(hex: string, opacity: number, emissive?: string) {
    return matGlass(hex, opacity, emissive);
  }
  matEmissive(hex: string, emissiveHex: string, intensity?: number) {
    return matEmissive(hex, emissiveHex, intensity);
  }
  texture(kind: 'crack' | 'crater' | 'stripes' | 'organic', seed: number, palette: string[]) {
    return createTexture(kind, seed, palette);
  }
  roundedBox(w: number, h: number, d: number, seg?: number) {
    return roundedBox(w, h, d, seg);
  }
  lumpySphere(radius: number, segX: number, segY: number, seed: number, freq: number, amp: number) {
    return lumpySphere(radius, segX, segY, seed, freq, amp);
  }
  capsule(r: number, len: number, seg?: number) {
    return capsule(r, len, seg);
  }
  rng(): () => number {
    return mulberry32((Math.random() * 0xffffffff) >>> 0);
  }
}

/** 可选单例（main.ts 也可自建实例） */
export const proc: ProcGen = new ProcGenImpl();
