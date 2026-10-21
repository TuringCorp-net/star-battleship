// 局内成长：经验 → 升级 → 三选一（新武器 / 武器强化 / 舰体强化）
// 抽卡为 seeded Rng：同一 runSeed 的卡序可复现；暴击另开一条随机流，
// 战斗行为不会打乱抽卡序列。
import { WEAPON_LEVELS, WEAPONS, xpForLevel, type WeaponKey } from '../data/balance';
import type { Emitter, ChoiceOption } from '../core/events';
import { Rng } from '../core/rng';
import type { WeaponSystem } from '../weapons/system';
import type { World } from '../world/world';
import {
  CARDS,
  CARD_BY_ID,
  RARITY_WEIGHT,
  WEAPON_KEYS,
  applyCard,
  cardStacks,
  getShipMods,
  getWeaponMods,
  isCardMaxed,
  resetBuild,
  type Card,
  type Rarity,
  type ShipCard,
  type ShipMods,
  type UpgradeCard,
  type WeaponMods,
  type WeaponUnlockCard,
} from './cards';

const MAX_WEAPONS = 6;

/** 三选一类别权重（不可用类别会被剔除并重新归一） */
const CATEGORY_WEIGHT = { weapon: 0.35, upgrade: 0.45, ship: 0.2 } as const;
type Category = keyof typeof CATEGORY_WEIGHT;
type ChoiceSource = 'level' | 'elite';

/** 精英奖励：稀有度整体上浮 */
const NORMAL_BOOST: Readonly<Record<Rarity, number>> = { common: 1, rare: 1, epic: 1 };
const ELITE_BOOST: Readonly<Record<Rarity, number>> = { common: 1, rare: 1.7, epic: 2.2 };

const DEFAULT_SEED = 0x5b4a7;

export class Progression {
  xp = 0;
  level = 1;
  next = xpForLevel(1);
  /** 待兑现的三选一次数（与 pendingQueue 同步） */
  pending = 0;
  currentOptions: ChoiceOption[] = [];
  opened = false;

  /** 舰体强化累计值（与 cards.getShipMods() 是同一个对象） */
  readonly mods: ShipMods = getShipMods();

  private readonly baseSeed: number;
  private runIndex = 0;
  private rollRng: Rng;
  private combatRng: Rng;
  private pendingQueue: ChoiceSource[] = [];
  /** 连续多少次三选一没有出现新武器（保底计数） */
  private offersSinceWeapon = 0;

  constructor(
    private emitter: Emitter,
    private weapons: WeaponSystem,
    private world: World,
    seed: number = DEFAULT_SEED,
  ) {
    this.baseSeed = seed >>> 0;
    this.rollRng = new Rng(this.baseSeed);
    this.combatRng = new Rng((this.baseSeed + 0x9e3779b9) >>> 0);
  }

  reset(seed?: number): void {
    this.runIndex++;
    const s = seed === undefined
      ? (this.baseSeed + Math.imul(this.runIndex, 0x9e3779b1)) >>> 0
      : seed >>> 0;
    this.rollRng = new Rng(s);
    this.combatRng = new Rng((s + 0x9e3779b9) >>> 0);

    this.xp = 0;
    this.level = 1;
    this.next = xpForLevel(1);
    this.pending = 0;
    this.pendingQueue = [];
    this.currentOptions = [];
    this.opened = false;
    this.offersSinceWeapon = 0;
    resetBuild();
    this.emitXp();
  }

  addXp(n: number): void {
    if (!Number.isFinite(n) || n <= 0) return;
    this.xp += n;
    while (this.xp >= this.next) {
      this.xp -= this.next;
      this.level++;
      this.next = xpForLevel(this.level);
      this.enqueue('level');
      this.emitter.emit('level:up', { level: this.level });
    }
    this.emitXp();
    if (this.pending > 0 && !this.opened) this.openChoices('level');
  }

  private emitXp(): void {
    this.emitter.emit('xp:change', { xp: this.xp, next: this.next, level: this.level });
    this.world.statsLevel = this.level;
  }

  private enqueue(source: ChoiceSource): void {
    this.pendingQueue.push(source);
    this.pending = this.pendingQueue.length;
  }

  /** 精英击杀额外奖励：多一次三选一，且卡池稀有度上浮 */
  bonusChoice(): void {
    this.enqueue('elite');
    if (!this.opened) this.openChoices('elite');
  }

  openChoices(source: ChoiceSource): void {
    if (this.opened) return;
    const queued = this.pendingQueue.shift();
    const src = queued ?? source;
    this.pending = this.pendingQueue.length;

    const options = this.roll(src);
    if (options.length === 0) {
      // 所有卡都满级：不再弹窗，直接关闭（避免死循环）
      this.currentOptions = [];
      this.opened = false;
      this.pendingQueue.length = 0;
      this.pending = 0;
      this.emitter.emit('choice:close', {});
      return;
    }

    this.currentOptions = options;
    this.opened = true;
    this.emitter.emit('choice:open', { options, source: src });
  }

  // ----------------------------------------------------------
  // 抽卡
  // ----------------------------------------------------------
  private roll(source: ChoiceSource): ChoiceOption[] {
    const owned = this.weapons.types;
    const free = MAX_WEAPONS - owned.length;
    const elite = source === 'elite';
    const boost = elite ? ELITE_BOOST : NORMAL_BOOST;

    const unlocks: WeaponUnlockCard[] = [];
    const upgrades: UpgradeCard[] = [];
    const ships: ShipCard[] = [];

    for (const card of CARDS) {
      if (card.kind === 'weapon') {
        if (free > 0 && !owned.includes(card.weapon)) unlocks.push(card);
      } else if (card.kind === 'upgrade') {
        if (!owned.includes(card.weapon)) continue;
        if (this.weaponLevel(card.weapon) >= WEAPON_LEVELS) continue;
        if (isCardMaxed(card)) continue;
        upgrades.push(card);
      } else if (!isCardMaxed(card)) {
        ships.push(card);
      }
    }

    const chosen: Card[] = [];
    const used = new Set<string>();

    // 每 3 级保底新武器；另加「连续 3 次没见到新武器」兜底
    const forcedNew = unlocks.length > 0 && (this.level % 3 === 0 || this.offersSinceWeapon >= 3);
    if (forcedNew) {
      const card = this.pickCard(unlocks, boost, used);
      if (card) chosen.push(card);
    }

    while (chosen.length < 3) {
      const pools: { cat: Category; cards: Card[]; weight: number }[] = [];
      if (unlocks.length > 0) {
        pools.push({ cat: 'weapon', cards: unlocks, weight: CATEGORY_WEIGHT.weapon });
      }
      if (upgrades.length > 0) {
        pools.push({ cat: 'upgrade', cards: upgrades, weight: CATEGORY_WEIGHT.upgrade });
      }
      if (ships.length > 0) {
        pools.push({ cat: 'ship', cards: ships, weight: CATEGORY_WEIGHT.ship });
      }

      const usable = pools.filter((p) => p.cards.some((c) => !used.has(c.id)));
      if (usable.length === 0) break;

      const total = usable.reduce((sum, p) => sum + p.weight, 0);
      let r = this.rollRng.next() * total;
      let pool = usable[usable.length - 1];
      for (const p of usable) {
        r -= p.weight;
        if (r <= 0) {
          pool = p;
          break;
        }
      }

      const card = this.pickCard(pool.cards, boost, used);
      if (!card) break;
      chosen.push(card);
    }

    const offeredNew = chosen.some((c) => c.kind === 'weapon');
    if (offeredNew) this.offersSinceWeapon = 0;
    else if (unlocks.length > 0) this.offersSinceWeapon++;

    return chosen.map((c) => this.toOption(c));
  }

  private pickCard(pool: readonly Card[], boost: Readonly<Record<Rarity, number>>, used: Set<string>): Card | null {
    const avail = pool.filter((c) => !used.has(c.id));
    if (avail.length === 0) return null;
    const weights = avail.map((c) => RARITY_WEIGHT[c.rarity] * boost[c.rarity]);
    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.rollRng.next() * total;
    let idx = avail.length - 1;
    for (let i = 0; i < avail.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    const card = avail[idx];
    used.add(card.id);
    return card;
  }

  private toOption(card: Card): ChoiceOption {
    const stack = cardStacks(card.id);
    // UI 目前只渲染 desc，把已叠层数写进描述，满级前能看见 build 进度
    const desc = card.kind !== 'weapon' && stack > 0 ? card.desc + '（已叠 ' + stack + '/' + card.maxStacks + '）' : card.desc;
    const opt: ChoiceOption = {
      id: card.id,
      kind: card.kind,
      name: card.name,
      desc,
      rarity: card.rarity,
      icon: card.icon,
      detail: this.describe(card, stack),
    };
    if (card.kind !== 'ship') opt.weapon = card.weapon;
    return opt;
  }

  private describe(card: Card, stack: number): string {
    if (card.kind === 'weapon') return '新武器 · 自动挂载';
    const tag = card.kind === 'upgrade' ? (card.route === 'a' ? '路线 A' : '路线 B') : '舰体强化';
    return tag + ' · ' + stack + '/' + card.maxStacks;
  }

  private weaponLevel(type: WeaponKey): number {
    const i = this.weapons.types.indexOf(type);
    return i < 0 ? 0 : (this.weapons.levels[i] ?? 1);
  }

  // ----------------------------------------------------------
  // 选择
  // ----------------------------------------------------------
  pick(id: string): void {
    const card = CARD_BY_ID.get(id);

    if (card) {
      if (card.kind === 'weapon') {
        this.weapons.add(card.weapon);
        applyCard(card);
      } else if (card.kind === 'upgrade') {
        if (this.weapons.has(card.weapon)) {
          this.weapons.upgrade(card.weapon);
          applyCard(card);
        }
      } else {
        applyCard(card);
        this.onShipCard(card);
      }
    } else if (id.startsWith('new_')) {
      // 兼容旧卡 id
      const type = id.slice(4);
      if (this.isWeaponKey(type)) this.weapons.add(type);
    } else if (id.startsWith('up_')) {
      // 兼容旧卡 id：通用 +1 级
      const type = id.slice(3);
      if (this.isWeaponKey(type)) this.weapons.upgrade(type);
    }

    this.emitter.emit('choice:pick', { id });
    this.opened = false;
    this.currentOptions = [];
    if (this.pending > 0) this.openChoices('level');
    else this.emitter.emit('choice:close', {});
  }

  private onShipCard(card: ShipCard): void {
    const p = this.world.player;
    if (card.mod === 'shield') {
      // 用比例缩放当前上限：保留局外/其它来源的护盾加成，不会被局内卡覆盖
      const prev = this.mods.shield - card.value;
      const ratio = prev > 0 ? this.mods.shield / prev : 1;
      p.maxShield = Math.max(1, Math.round(p.maxShield * ratio));
      p.shield = p.maxShield;
      this.emitter.emit('hp:change', { hp: p.shield, max: p.maxShield });
    } else if (card.mod === 'charge') {
      p.chargeScale = this.mods.charge;
    } else if (card.mod === 'dash') {
      // 与局外冲刺缩减相乘，避免互相覆盖
      p.dashCdScale = Math.max(0.35, p.dashCdScale * (1 - card.value));
    }
    this.emitter.emit('toast', { text: card.name + ' 已装配', kind: 'good' });
  }

  private isWeaponKey(v: string): v is WeaponKey {
    return (WEAPON_KEYS as readonly string[]).includes(v) && Object.prototype.hasOwnProperty.call(WEAPONS, v);
  }

  // ----------------------------------------------------------
  // 对外数值
  // ----------------------------------------------------------
  /** 武器伤害总倍率（含舰体强化） */
  damageScale(): number {
    return this.mods.damage;
  }

  /** 某武器累计强化（与 cards.getWeaponMods 同源，便于调试与外部系统读取） */
  weaponMods(type: WeaponKey): WeaponMods {
    return getWeaponMods(type);
  }

  rollCrit(): boolean {
    return this.combatRng.chance(this.mods.crit);
  }
}
