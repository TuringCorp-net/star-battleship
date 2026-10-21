// ============================================================
// 星际战舰 — 核心契约（所有模块必须遵守的接口定义）
// 修改本文件前必须三思：这是多模块并行开发的“宪法”
// ============================================================
// 追加事件（Agent: ui/fx）：'elite:health' —— 精英/敌人头顶 x5 段血条
// （HUD 订阅；x/y 为归一化屏幕坐标 0..1；hp<=0 表示移除该血条）。
import * as THREE from 'three';

// ---------- 事件总线 ----------
export type Handler<T = unknown> = (payload: T) => void;

export interface GameEvents {
  'shield:change': { hp: number; max: number };
  'energy:change': { energy: number; max: number };       // 0..1
  'energy:ready': {};
  'mainCannon:fire': {};
  'turret:fire': { mountId: number; turretType: string };
  'enemy:killed': { xp: number; pos: THREE.Vector3; elite: boolean };
  'enemy:count': { remaining: number };
  'wave:start': { wave: number; total: number };
  'wave:clear': { wave: number };
  'xp:change': { xp: number; next: number; level: number };
  'level:up': { level: number };
  'choice:open': { choices: ChoiceOption[]; reason: string };
  'choice:closed': {};
  'shop:open': { balance: number; choices: ChoiceOption[] };
  'run:start': {};
  'run:end': { victory: boolean; nodesReached: number; kills: number; shards: number };
  'node:complete': { nodeIndex: number; nodeType: NodeType };
  'boss:health': { hp: number; max: number };
  'boss:phase': { phase: number };
  'elite:health': { id: string; hp: number; max: number; x: number; y: number };
  'fx:shake': { amp: number; dur: number };
  'fx:flash': { color: string; dur: number };
  'fx:slowmo': { scale: number; dur: number };
  'fx:explosion': { pos: [number, number, number]; size: 0 | 1 | 2; palette?: string };
  'fx:trail': { pos: [number, number, number]; color: string; kind: string };
  'ui:choiceSelected': { optionId: string };
  'ui:retry': {};
  'ui:menu': {};
  'ui:pause': {};
  'ui:resume': {};
  'audio:sfx': { name: string };
  'hud:mounts': { mountTypes: (string | null)[] };
  'toast': { text: string; kind: 'info' | 'success' | 'warn' };
}

// ---------- 实体 ----------
export interface Entity {
  readonly root: THREE.Object3D;
  update(dt: number): void;
  dispose(): void;
}

// ---------- 数据定义 ----------
export type TurretType = 'gatling' | 'missile' | 'laser' | 'flak' | 'drone';
export type EnemyKind = 'rock_round' | 'rock_spiky' | 'rock_split'
  | 'raider' | 'fighter' | 'gunboat'
  | 'swarmling' | 'beetle' | 'spitter';

export type NodeType = 'combat' | 'elite' | 'boss' | 'supply';

export interface TurretDef {
  type: TurretType;
  name: string;
  desc: string;
  // 基础数值（data/balance.ts 提供）
  cooldown: number;        // 秒
  damage: number;
  range: number;           // 场景单位
  projectileSpeed?: number;
  aoeRadius?: number;      // 范围攻击
  // 锁敌规则
  targeting: 'nearest' | 'highestValue' | 'areaCenter' | 'autonomous';
  // 技能卡池（skill card 前缀字符串）
  skills: string[];
}

export interface SkillCardDef {
  id: string;
  name: string;
  desc: string;
  rarity: 'common' | 'phase';
  appliesTo: TurretType | 'ship' | 'global';
  // 效果参数（由实现方解释）
  params: Record<string, number | string | boolean>;
}

export interface ChoiceOption {
  id: string;
  kind: 'turret' | 'skill' | 'ship' | 'shop' | 'repair';
  name: string;
  desc: string;
  rarity: 'common' | 'phase' | 'turret' | 'ship';
  turretType?: TurretType;
  skillId?: string;
  price?: number;
  params?: Record<string, number | string | boolean>;
}

// ---------- 战斗世界（所有战斗模块的共享舞台） ----------
export interface BattleWorld {
  scene: THREE.Scene;
  enemies: EnemyEntity[];
  projectiles: Projectile[];
  ship: ShipEntity | null;
  addEnemy(e: EnemyEntity): void;
  removeEnemy(e: EnemyEntity): void;
  addProjectile(p: Projectile): void;
  removeProjectile(p: Projectile): void;
  // 锁敌查询：返回距离 pos 最近的合法目标（可遮挡）
  queryTarget(pos: THREE.Vector3, maxDist: number, prefer?: EnemyEntity): EnemyEntity | null;
  // 范围内所有敌人（防空炮用）
  queryArea(pos: THREE.Vector3, radius: number): EnemyEntity[];
  // 全屏冲击（主炮用）：伤害路径上所有敌人
  beamAll(damage: number, x: number, halfWidth: number): number;
}

// ---------- 敌人 ----------
export interface EnemyEntity extends Entity {
  readonly kind: EnemyKind;
  hp: number;
  maxHp: number;
  elite: boolean;
  speed: number;
  radius: number;
  alive: boolean;
  takeDamage(dmg: number, opts?: { from?: THREE.Vector3; kind?: 'normal' | 'pierce' }): void;
  isVisible(): boolean;   // 是否在视锥内（UI 血条用）
}

// ---------- 弹道 ----------
export interface Projectile extends Entity {
  readonly from: 'player' | 'enemy';
  damage: number;
  pierce: number;         // 可穿透次数（0=单体）
  aoeRadius: number;
  alive: boolean;
}

// ---------- 玩家战舰 ----------
export interface ShipEntity extends Entity {
  shield: number;
  maxShield: number;
  energy: number;         // 0..1
  canFireMain: boolean;
  takeDamage(dmg: number, from: THREE.Vector3): void;
  addEnergy(v: number): void;
  fireMain(): void;
  position: THREE.Vector3;
}

// ---------- 音频系统 ----------
export type SfxName = 'gunshot' | 'missile' | 'laser' | 'flak' | 'explosion_s' | 'explosion_m'
  | 'explosion_l' | 'shield_hit' | 'shield_break' | 'warning' | 'lock' | 'levelup'
  | 'choice' | 'main_cannon' | 'boss_horn' | 'elite_horn' | 'ui_click' | 'engine';

export interface AudioSys {
  init(): void;                        // 用户手势后调用
  play(name: SfxName): void;
  setMusicLevel(level: 0 | 1 | 2): void;  // 0 菜单/1 战斗/2 Boss
  dispose(): void;
}

// ---------- 程序化资源工厂（procgen 模块实现） ----------
export interface ProcGen {
  matBase(hex: string, rough?: number, metal?: number): THREE.MeshStandardMaterial;
  matDark(hex?: string): THREE.MeshStandardMaterial;
  matGlow(hex: string, intensity?: number): THREE.MeshBasicMaterial;
  matGlass(hex: string, opacity: number, emissive?: string): THREE.MeshPhongMaterial;
  matEmissive(hex: string, emissiveHex: string, intensity?: number): THREE.MeshStandardMaterial;
  texture(kind: 'crack' | 'crater' | 'stripes' | 'organic', seed: number, palette: string[]): THREE.CanvasTexture;
  // 低多边形基础体
  roundedBox(w: number, h: number, d: number, seg?: number): THREE.BoxGeometry;
  lumpySphere(radius: number, segX: number, segY: number, seed: number, freq: number, amp: number): THREE.SphereGeometry;
  capsule(r: number, len: number, seg?: number): THREE.CapsuleGeometry;
  rng(): () => number;
}

// ---------- 全局上下文 ----------
export interface GameCtx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  events: EventBus;
  world: BattleWorld;
  proc: ProcGen;
  audio: AudioSys;
  timeScale: number;
  debug: boolean;
}

// ============ 事件总线实现 ============
export class EventBus {
  private handlers = new Map<string, Set<Handler>>();
  on<K extends keyof GameEvents>(evt: K, h: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(evt);
    if (!set) { set = new Set(); this.handlers.set(evt, set); }
    set.add(h as Handler);
    return () => { set.delete(h as Handler); };
  }
  emit<K extends keyof GameEvents>(evt: K, payload: GameEvents[K]): void {
    const set = this.handlers.get(evt);
    if (!set) return;
    for (const h of [...set]) (h as Handler<GameEvents[K]>)(payload);
  }
  clear(): void { this.handlers.clear(); }
}

// ============ 可复现随机 ============
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============ 对象池（性能纪律：每帧零分配） ============
export class ObjectPool<T> {
  private free: T[] = [];
  constructor(private make: () => T, private reset: (o: T) => void) {}
  get(): T { return this.free.pop() ?? this.make(); }
  release(o: T): void { this.reset(o); this.free.push(o); }
  clear(): void { this.free.length = 0; }
}
