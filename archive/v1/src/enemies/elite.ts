// ============================================================
// enemies/elite.ts — 精英升级层（视觉文档 4.4 / GDD 6.4）
// 首版简化：体积 +40%（scale 1.4）、生命 x5、发光核心脉动 + 脚下标记环；
// 多段血条留给 UI（HUD）；击败奖励由 'enemy:killed' 的 elite:true 标识，
// 后续由 roguelike 层触发额外技能三选一。
// ============================================================
import * as THREE from 'three';
import type { EnemyEntity } from '../core/contracts';
import { BALANCE } from '../../data/balance';
import { BaseEnemy } from './base';
import { ENEMY_DEFS, type EnemyCtx } from './registry';

export function applyElite(e: EnemyEntity, ctx: EnemyCtx): void {
  if (!(e instanceof BaseEnemy)) return;
  const sc = BALANCE.elite.scale;
  e.root.scale.multiplyScalar(sc);
  e.radius *= sc;
  e.hp = Math.round(e.hp * BALANCE.elite.hpMult);
  e.maxHp = e.hp;
  e.elite = true;

  // 发光核心（阵营色，BaseEnemy.update 驱动脉动 1.0~1.8 / 1.2s）
  const coreR = Math.max(0.15, e.radius * 0.35);
  const core = new THREE.Mesh(new THREE.SphereGeometry(coreR, 12, 10), ctx.proc.matGlow(ENEMY_DEFS[e.kind].glow, 1.8));
  e.root.add(core);
  e.core = core;

  // 脚下精英标记环（警示红，缓慢旋转，任何距离一眼识别）
  const ring = new THREE.Mesh(new THREE.TorusGeometry(e.radius * 1.2, 0.02, 6, 24), ctx.proc.matGlow('#FF1744', 1.6));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.06;
  e.root.add(ring);
  e.ring = ring;
}
