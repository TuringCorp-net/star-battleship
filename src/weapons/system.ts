// 武器系统：6 个挂载点，每种武器一个实例；强化来自 build/cards 的 getWeaponMods
import { WEAPONS, type WeaponKey } from '../data/balance';
import { C } from '../render/palette';
import { getWeaponMods } from '../build/cards';
import type { World } from '../world/world';
import type { Enemy } from '../world/types';

export class WeaponSystem {
  readonly types: WeaponKey[] = [];
  readonly levels: number[] = [];
  readonly cooldowns: number[] = [];
  /** 舰体强化带来的全局伤害倍率（主流程写入） */
  damageScale = 1;
  /** 暴击率（主流程写入 prog.mods.crit） */
  critChance = 0.05;
  private links = new Map<number, number>();

  constructor(private world: World) {}

  get count(): number {
    return this.types.length;
  }

  has(type: WeaponKey): boolean {
    return this.types.indexOf(type) >= 0;
  }

  add(type: WeaponKey): boolean {
    if (this.types.length >= 6 || this.has(type)) return false;
    this.types.push(type);
    this.levels.push(1);
    this.cooldowns.push(0);
    this.world.emitter.emit('weapon:add', { type, name: WEAPONS[type].name });
    return true;
  }

  upgrade(type: WeaponKey): void {
    const i = this.types.indexOf(type);
    if (i < 0) return;
    this.levels[i] = Math.min(5, this.levels[i] + 1);
    this.world.emitter.emit('weapon:up', { type, level: this.levels[i] });
  }

  reset(startTypes: WeaponKey[] = []): void {
    this.types.length = 0;
    this.levels.length = 0;
    this.cooldowns.length = 0;
    this.links.clear();
    for (const t of startTypes.slice(0, 6)) this.add(t);
  }

  update(dt: number): void {
    const p = this.world.player;
    const mounts = p.view.mounts;
    for (let i = 0; i < this.types.length; i++) {
      const type = this.types[i];
      const lvl = this.levels[i];
      const def = WEAPONS[type];
      const m = getWeaponMods(type);
      const mount = mounts[i % mounts.length];
      const mx = p.x + mount.position.x;
      const my = p.y + mount.position.y;
      const range = def.range * m.range;
      const dmg = def.damage * (1 + (lvl - 1) * 0.32) * m.damage * this.damageScale;
      this.cooldowns[i] -= dt;
      if (this.cooldowns[i] > 0) continue;

      switch (type) {
        case 'chain': {
          const target = this.world.nearestEnemy(mx, my, range);
          if (!target) continue;
          const rate = 1 + Math.min(0.6, (this.links.get(target.id) ?? 0) * 0.08);
          this.cooldowns[i] = (def.cooldown / (rate * (1 + (lvl - 1) * 0.12))) / m.fireRate;
          this.fireAt(mx, my, target, this.critRoll(dmg), def.speed, '#BFF3FF', { bounces: m.specialStacks['bounce'] ?? 0, pierce: m.pierce });
          this.links.set(target.id, (this.links.get(target.id) ?? 0) + 1);
          this.world.sfx('shoot_chain', mx, my, 0.32);
          this.world.fx.sparks(mx, my, 2, C.cyan, 0, 1);
          break;
        }
        case 'swarm': {
          const target = this.world.nearestEnemy(mx, my, range, (e) => e.elite || e.boss) ?? this.world.nearestEnemy(mx, my, range);
          if (!target) continue;
          this.cooldowns[i] = (def.cooldown * (1 - (lvl - 1) * 0.07)) / m.fireRate;
          const salvo = 2 + lvl + m.salvo;
          for (let s = 0; s < salvo; s++) {
            const spread = (s - (salvo - 1) / 2) * 0.16;
            const ang = Math.atan2(target.y - my, target.x - mx) + spread;
            this.world.spawnBullet({
              x: mx, y: my,
              vx: Math.cos(ang) * def.speed, vy: Math.sin(ang) * def.speed,
              damage: this.critRoll(dmg), team: 'player', kind: 'missile', color: C.gold, size: 16, r: 8,
              aoe: def.aoe * m.aoe * (1 + 0.3 * (m.specialStacks['collapse'] ?? 0)), homing: 3.4, target,
              burn: (m.specialStacks['burn'] ?? 0) > 0,
            });
          }
          this.world.sfx('shoot_missile', mx, my, 0.5);
          this.world.fx.burst(mx, my, 6, 120, C.gold, 0.3, 10);
          break;
        }
        case 'prism': {
          const target = this.world.nearestEnemy(mx, my, range);
          if (!target) continue;
          const ang = Math.atan2(target.y - my, target.x - mx);
          this.cooldowns[i] = 0.12 / m.fireRate;
          const dps = dmg * 0.12;
          this.world.damageEnemy(target, dps, { source: 'prism' });
          if ((m.specialStacks['sunder'] ?? 0) > 0) target.status.breakArmor = Math.max(target.status.breakArmor, 4);
          this.world.fx.beam(mx, my, ang, range * 0.75, 15, C.cyan, 0.1);
          const splits = 1 + (m.specialStacks['split'] ?? 0);
          for (let s = 1; s < splits; s++) {
            const other = this.world.nearestEnemy(mx, my, range, (e) => e !== target);
            if (!other) break;
            const a2 = Math.atan2(other.y - my, other.x - mx);
            this.world.damageEnemy(other, dps * 0.6, { source: 'prism' });
            this.world.fx.beam(mx, my, a2, range * 0.7, 10, C.cyan, 0.1);
          }
          break;
        }
        case 'singularity': {
          const target = this.world.nearestEnemy(mx, my, range) ?? this.world.nearestEnemy(mx, my, 1200);
          if (!target) continue;
          this.cooldowns[i] = (def.cooldown * (1 - (lvl - 1) * 0.06)) / m.fireRate;
          const ang = Math.atan2(target.y - my, target.x - mx);
          this.world.spawnBullet({
            x: mx, y: my,
            vx: Math.cos(ang) * def.speed, vy: Math.sin(ang) * def.speed,
            damage: dmg, team: 'player', kind: 'orb', color: C.violet, size: 26, r: 26,
            aoe: def.aoe * m.aoe * (1 + 0.35 * (m.specialStacks['collapse'] ?? 0)), life: 1.1,
            pull: def.aoe * m.aoe * (1.15 + 0.25 * (m.specialStacks['pull'] ?? 0)),
          });
          this.world.sfx('implode', mx, my, 0.5);
          break;
        }
        case 'arc': {
          const first = this.world.nearestEnemy(mx, my, range);
          if (!first) continue;
          this.cooldowns[i] = (def.cooldown * (1 - (lvl - 1) * 0.06)) / m.fireRate;
          const jumps = 3 + lvl + m.salvo + (m.specialStacks['shock'] ?? 0);
          const hit = new Set<number>();
          let cur: Enemy | null = first;
          let curDmg = dmg;
          let fromX = mx, fromY = my;
          for (let j = 0; j < jumps && cur; j++) {
            hit.add(cur.id);
            this.world.damageEnemy(cur, curDmg, { source: 'arc' });
            cur.status.shock = 2.5;
            this.world.fx.beam(fromX, fromY, Math.atan2(cur.y - fromY, cur.x - fromX), Math.hypot(cur.x - fromX, cur.y - fromY), 7, C.green, 0.12);
            fromX = cur.x;
            fromY = cur.y;
            curDmg *= 0.88;
            let next: Enemy | null = null;
            let best = 240 * 240;
            for (const e of this.world.enemies) {
              if (!e.alive || hit.has(e.id)) continue;
              const dd = (e.x - fromX) ** 2 + (e.y - fromY) ** 2;
              if (dd < best) { best = dd; next = e; }
            }
            cur = next;
          }
          this.world.sfx('arc', mx, my, 0.4);
          break;
        }
        case 'drone': {
          this.cooldowns[i] = def.cooldown / m.fireRate;
          const n = 2 + lvl + m.salvo;
          for (let d = 0; d < n; d++) {
            const a = (d / n) * Math.PI * 2 + this.world.time * 0.8;
            const ox = Math.cos(a) * 46;
            const oy = Math.sin(a) * 46 + 20;
            const target = this.world.nearestEnemy(p.x + ox, p.y + oy, range);
            if (!target) continue;
            const ang = Math.atan2(target.y - (p.y + oy), target.x - (p.x + ox));
            this.world.spawnBullet({
              x: p.x + ox, y: p.y + oy,
              vx: Math.cos(ang) * def.speed, vy: Math.sin(ang) * def.speed,
              damage: dmg, team: 'player', kind: 'streak', color: C.pink, size: 12, r: 7,
            });
          }
          if ((m.specialStacks['intercept'] ?? 0) > 0) {
            for (const b of this.world.bullets.enemy) {
              if (!b.active) continue;
              if (Math.hypot(b.x - p.x, b.y - p.y) < 260) {
                b.active = false;
                this.world.fx.sparks(b.x, b.y, 4, C.pink, 0, 1);
                break;
              }
            }
          }
          break;
        }
      }
    }
  }

  private critRoll(dmg: number): number {
    return Math.random() < this.critChance ? dmg * 1.8 : dmg;
  }

  private fireAt(x: number, y: number, target: Enemy, damage: number, speed: number, color: string, opts: { bounces?: number; pierce?: number } = {}): void {
    let dx = target.x - x;
    let dy = target.y - y;
    for (let i = 0; i < 2; i++) {
      const t = Math.hypot(dx, dy) / speed;
      dx = target.x + target.vx * t - x;
      dy = target.y + target.vy * t - y;
    }
    const ang = Math.atan2(dy, dx);
    this.world.spawnBullet({
      x, y,
      vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      damage, team: 'player', kind: 'streak', color, size: 13, r: 8,
      bounces: opts.bounces ?? 0, pierce: opts.pierce ?? 0,
    });
  }
}
