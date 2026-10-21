// ============================================================
// enemies/waves.ts — 波次生成器（BALANCE.difficulty + spawn）
// 按节点生成波次序列；波内逐个生成敌人；清空判定 → 节点完成事件
// ============================================================
import * as THREE from 'three';
import type { EnemyKind, NodeType } from '../core/contracts';
import { BALANCE } from '../../data/balance';
import { createEnemy, type EnemyCtx } from './registry';

/** 8 节点类型：普通 x3 → 精英 → 普通 x2 → 精英 → 普通 → Boss */
export function getNodeType(index: number): NodeType {
  if (index === 7) return 'boss';
  if (index === 3 || index === 6) return 'elite';
  return 'combat';
}

interface SpawnItem {
  kind: EnemyKind;
  elite: boolean;
}

export class WaveDirector {
  private nodeIndex = 0;
  private wavesTotal = 0;
  private waveIdx = 0;
  private state: 'idle' | 'spawning' | 'gapping' | 'done' = 'idle';
  private queue: SpawnItem[] = [];
  private spawnTimer = 0;
  private gapTimer = 0;
  private rng: () => number;
  private tmpPos = new THREE.Vector3();

  constructor(
    private ctx: EnemyCtx,
    private onNodeComplete: (nodeIndex: number, nodeType: NodeType) => void,
  ) {
    this.rng = Math.random;
  }

  get done(): boolean { return this.state === 'done'; }

  /** 开始一个节点（Boss 节点由 EnemySystem 生成 Boss，无波次） */
  start(nodeIndex: number): void {
    this.nodeIndex = nodeIndex;
    this.queue.length = 0;
    if (getNodeType(nodeIndex) === 'boss') { this.state = 'done'; return; }
    this.wavesTotal = BALANCE.difficulty.wavesPerNode[nodeIndex] ?? 3;
    this.waveIdx = 0;
    this.state = 'gapping';
    this.gapTimer = 0;
  }

  update(dt: number): void {
    if (this.state === 'idle' || this.state === 'done') return;
    if (this.state === 'gapping') {
      this.gapTimer -= dt;
      if (this.gapTimer <= 0) this.beginWave();
      return;
    }
    // spawning：逐个生成，全部生成且场上无敌人 → 波次清空
    if (this.queue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const item = this.queue.shift();
        if (item) {
          this.spawnEnemy(item);
          this.spawnTimer = this.spawnInterval();
        }
      }
    } else if (this.ctx.world.enemies.length === 0) {
      this.onWaveCleared();
    }
  }

  /** 调试：立即结束当前节点 */
  skip(): void {
    if (this.state === 'done') return;
    this.queue.length = 0;
    this.state = 'done';
    this.onNodeComplete(this.nodeIndex, getNodeType(this.nodeIndex));
  }

  private beginWave(): void {
    this.ctx.events.emit('wave:start', { wave: this.waveIdx + 1, total: this.wavesTotal });
    this.queue = this.composeWave();
    this.spawnTimer = 0;
    this.state = 'spawning';
  }

  private onWaveCleared(): void {
    this.ctx.events.emit('wave:clear', { wave: this.waveIdx + 1 });
    this.waveIdx++;
    if (this.waveIdx < this.wavesTotal) {
      this.state = 'gapping';
      this.gapTimer = BALANCE.difficulty.waveGap;
    } else {
      this.state = 'done';
      this.onNodeComplete(this.nodeIndex, getNodeType(this.nodeIndex));
    }
  }

  /** 波次构成：解锁池随节点扩充，数量递增，精英节点保底精英 */
  private composeWave(): SpawnItem[] {
    const n = this.nodeIndex;
    const items: SpawnItem[] = [];
    const pool: EnemyKind[] = ['rock_round'];
    if (n >= 1) pool.push('rock_spiky', 'swarmling');
    if (n >= 2) pool.push('rock_split', 'raider');
    if (n >= 3) pool.push('fighter', 'beetle');
    if (n >= 4) pool.push('spitter');
    if (n >= 5) pool.push('gunboat');

    const count = 3 + n * 2 + this.waveIdx;
    for (let i = 0; i < count; i++) {
      items.push({ kind: pool[(this.rng() * pool.length) | 0], elite: false });
    }
    // 威胁保底：至少 1 个高速冲撞单位
    if (n >= 1) {
      items[(this.rng() * items.length) | 0] = { kind: this.rng() < 0.5 ? 'rock_spiky' : 'raider', elite: false };
    }
    // 精英：仅精英节点（GDD 6.4：精英只出现在精英节点与 Boss 前混合波）
    const isEliteNode = getNodeType(n) === 'elite';
    const chance = isEliteNode ? 0.3 : 0;
    for (let i = 0; i < items.length; i++) {
      if (this.rng() < chance) items[i] = { kind: items[i].kind, elite: true };
    }
    if (isEliteNode && !items.some((it) => it.elite) && items.length > 0) {
      items[(this.rng() * items.length) | 0] = { kind: items[0].kind, elite: true };
    }
    return items;
  }

  private spawnInterval(): number {
    return Math.max(0.5, BALANCE.spawn.intervalBase - this.nodeIndex * 0.13);
  }

  private spawnEnemy(item: SpawnItem): void {
    const s = BALANCE.spawn;
    this.tmpPos.set(
      s.xMin + this.rng() * (s.xMax - s.xMin),
      s.yBase,
      -(s.zMin + this.rng() * (s.zMax - s.zMin)),
    );
    createEnemy(item.kind, this.ctx, {
      nodeIndex: this.nodeIndex,
      elite: item.elite,
      pos: this.tmpPos,
      seed: (this.rng() * 0xffffffff) >>> 0,
    });
  }
}
