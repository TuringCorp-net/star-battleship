// 战斗世界：实体容器 + 空间网格 + 碰撞 + 伤害结算 + 光矛
import * as THREE from 'three';
import { Player } from './player';
import { Bullets } from './bullets';
import { Pickups } from './pickups';
import { Fx } from './fx';
import { Renderer } from '../render/renderer';
import { Emitter, type SfxName } from '../core/events';
import { CAMERA, COMBO, PLAYER, WORLD, ENEMIES, TUNING } from '../data/balance';
import { segPointDist, clamp } from '../core/math2';
import { C } from '../render/palette';
import { makeEnemy, makeBoss, makeWarnRing } from '../render/shapes';
import type { Enemy, Bullet, BulletSpec, DamageOpts, Pickup } from './types';
import type { RunStats } from '../core/types';

const CELL = 170;

export class World {
  readonly emitter = new Emitter();
  readonly bullets: Bullets;
  readonly pickups: Pickups;
  readonly fx: Fx;
  readonly player: Player;
  readonly enemies: Enemy[] = [];
  time = 0;
  combo = 0;
  comboTimer = 0;
  maxCombo = 0;
  kills = 0;
  elitesKilled = 0;
  damageDealt = 0;
  victory = false;
  paused = false;
  /** 供 HUD / 波次使用的星区与倒计时 */
  sector = 0;
  sectorTime = 0;
  bossRef: Enemy | null = null;
  statsLevel = 1;
  onKill: ((e: Enemy) => void) | null = null;
  onXpGain: ((n: number) => void) | null = null;
  magnetScale = 1;

  private grid = new Map<number, Enemy[]>();
  private enemyId = 1;
  private shakeCb: (n: number) => void;
  private hitstopCb: (s: number) => void;

  constructor(
    private renderer: Renderer,
    callbacks: { shake: (n: number) => void; hitstop: (s: number) => void },
  ) {
    this.shakeCb = callbacks.shake;
    this.hitstopCb = callbacks.hitstop;
    this.bullets = new Bullets(renderer);
    this.pickups = new Pickups(renderer);
    this.fx = new Fx(renderer);
    this.player = new Player(renderer, this);
  }

  // ---------- 生成 ----------
  spawnEnemy(kind: keyof typeof ENEMIES, x: number, y: number, elite = false, boss = false): Enemy {
    const def = ENEMIES[kind];
    const scaleHp = 1 + (this.time / 60) * 0.85;
    const scaleDmg = 1 + (this.time / 60) * 0.09;
    const hp = def.hp * TUNING.enemyHp * scaleHp * (elite ? 6 : 1);
    const radius = def.radius * (elite ? 1.35 : 1);
    const view = this.createEnemyView(kind, radius, elite, boss);
    view.position.set(x, y, 10);
    this.renderer.scene.add(view);
    const e: Enemy = {
      id: this.enemyId++,
      kind,
      x, y, vx: 0, vy: 0,
      hp, maxHp: hp,
      radius,
      dmg: def.dmg * scaleDmg,
      xp: Math.round(def.xp * TUNING.enemyXp * (elite ? 6 : 1)),
      score: def.score * (elite ? 5 : 1),
      elite, boss,
      alive: true,
      flash: 0,
      t: 0,
      status: { burn: 0, shock: 0, slow: 0, breakArmor: 0, burnTick: 0 },
      view,
      data: {},
      fireCd: 0,
      phase: 0,
    };
    this.enemies.push(e);
    return e;
  }

  createEnemyView(kind: string, radius: number, elite: boolean, boss: boolean): THREE.Group {
    const g = boss ? makeBoss(radius) : makeEnemy(kind, radius);
    if (elite && !boss) {
      const ring = makeWarnRing(radius * 1.25, C.danger);
      ring.position.z = -0.2;
      g.add(ring);
    }
    return g;
  }

  addBossView(radius: number): THREE.Group {
    return this.createEnemyView('boss', radius, false, true);
  }

  get scene(): THREE.Scene {
    return this.renderer.scene;
  }

  removeEnemyView(e: Enemy): void {
    this.renderer.scene.remove(e.view);
  }

  // ---------- 查询 ----------
  rebuildGrid(): void {
    this.grid.clear();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const key = this.cellKey(e.x, e.y);
      let arr = this.grid.get(key);
      if (!arr) {
        arr = [];
        this.grid.set(key, arr);
      }
      arr.push(e);
    }
  }

  private cellKey(x: number, y: number): number {
    const cx = Math.floor((x + 2000) / CELL);
    const cy = Math.floor((y + 2000) / CELL);
    return cx * 4096 + cy;
  }

  nearestEnemy(x: number, y: number, maxDist: number, filter?: (e: Enemy) => boolean): Enemy | null {
    let best: Enemy | null = null;
    let bestD = maxDist * maxDist;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (filter && !filter(e)) continue;
      const dx = e.x - x, dy = e.y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  enemiesInRadius(x: number, y: number, r: number, out: Enemy[] = []): Enemy[] {
    out.length = 0;
    const r2 = r * r;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - x, dy = e.y - y;
      if (dx * dx + dy * dy <= r2) out.push(e);
    }
    return out;
  }

  /** 网格加速版：半径查询 */
  queryRadius(x: number, y: number, r: number, out: Enemy[] = []): Enemy[] {
    out.length = 0;
    const r2 = r * r;
    const minCx = Math.floor((x - r + 2000) / CELL);
    const maxCx = Math.floor((x + r + 2000) / CELL);
    const minCy = Math.floor((y - r + 2000) / CELL);
    const maxCy = Math.floor((y + r + 2000) / CELL);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const arr = this.grid.get(cx * 4096 + cy);
        if (!arr) continue;
        for (const e of arr) {
          if (!e.alive) continue;
          const dx = e.x - x, dy = e.y - y;
          if (dx * dx + dy * dy <= r2) out.push(e);
        }
      }
    }
    return out;
  }

  // ---------- 伤害 ----------
  damageEnemy(e: Enemy, dmg: number, opts: DamageOpts = {}): void {
    if (!e.alive) return;
    let final = dmg;
    if (e.status.shock > 0) final *= 1.25;
    if (e.status.breakArmor > 0) final *= 1.2;
    if (opts.crit) final *= 1.8;
    e.hp -= final;
    e.flash = 0.09;
    this.damageDealt += final;
    if (!opts.silent) {
      if (final > 40) {
        // 重击：白色闪光（比缩放更有"打中"的感觉）
        this.fx.spawn(e.x, e.y, 0, 0, 0.09, e.radius * 1.6, '#FFFFFF');
      }
      this.fx.sparks(e.x, e.y, 2, e.elite ? C.gold : C.bone, 0, 1);
    }
    if (e.hp <= 0) this.killEnemy(e);
  }

  killEnemy(e: Enemy): void {
    if (!e.alive) return;
    e.alive = false;
    this.kills++;
    if (e.elite) this.elitesKilled++;
    const big = e.boss ? 3 : e.elite ? 2 : 1;
    this.fx.burst(e.x, e.y, big === 3 ? 90 : big === 2 ? 40 : 14, big === 3 ? 520 : 260, e.boss ? C.gold : e.elite ? C.gold : C.cyan, 0.7, big === 3 ? 26 : 14);
    this.fx.ring(e.x, e.y, e.radius * 0.6, e.radius * (big === 3 ? 12 : 4), e.elite ? C.gold : C.cyan, big === 3 ? 1.2 : 0.45);
    this.shake(big === 3 ? 22 : big === 2 ? 10 : CAMERA.killShake);
    this.hitstop(big === 3 ? 0.22 : big === 2 ? 0.09 : 0.045);
    this.sfx(big === 3 ? 'kill_l' : big === 2 ? 'kill_m' : 'kill_s', e.x, e.y);
    this.addCombo();
    const orbs = e.boss ? 26 : e.elite ? 8 : 1;
    for (let i = 0; i < orbs; i++) {
      this.pickups.spawn(e.x + (Math.random() - 0.5) * e.radius, e.y + (Math.random() - 0.5) * e.radius, Math.max(1, Math.round(e.xp / orbs)), e.boss);
    }
    this.renderer.scene.remove(e.view);
    this.disposeView(e.view);
    if (e.boss) {
      this.bossRef = null;
      this.victory = true;
      this.emitter.emit('boss:health', { hp: 0, max: 1, phase: 3, visible: false });
    }
    this.onKill?.(e);
  }

  private disposeView(v: THREE.Object3D): void {
    v.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose?.();
    });
  }

  addCombo(): void {
    this.combo++;
    this.comboTimer = COMBO.window;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    if (this.combo % COMBO.step === 0) {
      this.emitter.emit('combo:change', { combo: this.combo, mult: this.comboMult() });
    }
  }

  comboMult(): number {
    return Math.min(COMBO.maxMult, 1 + Math.floor(this.combo / COMBO.step) * 0.5);
  }

  damagePlayer(dmg: number): void {
    this.player.takeDamage(dmg);
  }

  // ---------- 服务 ----------
  spawnBullet(spec: BulletSpec): Bullet | null {
    return this.bullets.spawn(spec);
  }

  shake(n: number): void {
    this.shakeCb(n);
  }

  hitstop(s: number): void {
    this.hitstopCb(s);
  }

  sfx(name: SfxName, x?: number, y?: number, vol?: number): void {
    this.emitter.emit('sfx', { name, x, y, vol });
  }

  /** 贯穿光矛：沿角度扫过全场 */
  fireLance(angle: number, charge: number): void {
    const p = this.player;
    const dmg = PLAYER.lanceDamage * charge * p.lanceScale;
    const halfW = PLAYER.lanceWidth * 0.5;
    const ex = p.x + Math.cos(angle) * PLAYER.lanceLength;
    const ey = p.y + Math.sin(angle) * PLAYER.lanceLength;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = segPointDist(p.x, p.y, ex, ey, e.x, e.y);
      if (d <= halfW + e.radius) {
        const along = (e.x - p.x) * Math.cos(angle) + (e.y - p.y) * Math.sin(angle);
        if (along < -20) continue;
        this.damageEnemy(e, dmg, { source: 'lance' });
        e.vx += Math.cos(angle) * PLAYER.lanceKnockback;
        e.vy += Math.sin(angle) * PLAYER.lanceKnockback;
        this.fx.burst(e.x, e.y, 18, 320, C.gold, 0.5, 18);
      }
    }
    this.fx.beam(p.x, p.y, angle, PLAYER.lanceLength, PLAYER.lanceWidth, C.gold, 0.3);
    this.fx.ring(p.x, p.y, 20, 220, C.gold, 0.5);
    this.fx.burst(p.x, p.y, 40, 420, C.gold, 0.6, 22);
    this.shake(CAMERA.lanceShake);
    this.hitstop(0.07);
    this.emitter.emit('flash', { color: '#FFC24B', seconds: 0.18, alpha: 0.16 });
    this.sfx('lance_fire', p.x, p.y);
    this.player.energy = 0;
  }

  addTime(dt: number): void {
    this.time += dt;
  }

  stats(): RunStats {
    return {
      kills: this.kills,
      elites: this.elitesKilled,
      level: 1,
      time: this.time,
      maxCombo: this.maxCombo,
      damageDealt: this.damageDealt,
      victory: this.victory,
    };
  }

  // ---------- 主更新 ----------
  update(dt: number): void {
    if (this.paused) return;
    this.time += dt;
    this.tickStatuses(dt);
    this.bullets.update(dt);
    for (const b of this.bullets.player) {
      if (!b.active || b.pull <= 0) continue;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const dx = b.x - e.x, dy = b.y - e.y;
        const d = Math.hypot(dx, dy);
        if (d > b.pull || d < 1) continue;
        const f = (1 - d / b.pull) * 900 * dt;
        e.vx += (dx / d) * f;
        e.vy += (dy / d) * f;
      }
    }
    this.collideBullets();
    this.collidePlayerEnemies();
    this.handleGraze();
    const gained = this.pickups.update(dt, this.player.x, this.player.y, 240 * this.magnetScale);
    if (gained > 0) this.onXpGain?.(gained);
    this.fx.update(dt);
    this.rebuildGrid();
    // 连击衰减
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0 && this.combo > 0) {
        this.combo = 0;
        this.emitter.emit('combo:change', { combo: 0, mult: 1 });
      }
    }
  }

  private tickStatuses(dt: number): void {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.flash = Math.max(0, e.flash - dt);
      e.t += dt;
      const s = e.status;
      if (s.burn > 0) {
        s.burn -= dt;
        s.burnTick += dt;
        if (s.burnTick >= 0.4) {
          s.burnTick = 0;
          this.damageEnemy(e, 4, { silent: true });
          this.fx.spawn(e.x + (Math.random() - 0.5) * e.radius, e.y + (Math.random() - 0.5) * e.radius, 0, 40, 0.4, 10, C.goldDeep, { drag: 3 });
        }
      }
      if (s.shock > 0) s.shock -= dt;
      if (s.slow > 0) s.slow -= dt;
      if (s.breakArmor > 0) s.breakArmor -= dt;
    }
  }

  private collideBullets(): void {
    const p = this.player;
    for (const b of this.bullets.player) {
      if (!b.active) continue;
      const cx = Math.floor((b.x + 2000) / CELL);
      const cy = Math.floor((b.y + 2000) / CELL);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const arr = this.grid.get(gx * 4096 + gy);
          if (!arr) continue;
          for (const e of arr) {
            if (!e.alive) continue;
            if (b.hit && b.hit.has(e.id)) continue;
            const dx = e.x - b.x, dy = e.y - b.y;
            const rr = e.radius + b.r;
            if (dx * dx + dy * dy > rr * rr) continue;
            this.damageEnemy(e, b.damage, { source: b.kind });
            if (b.burn) e.status.burn = Math.max(e.status.burn, 3);
            if (b.aoe > 0) {
              this.explode(b.x, b.y, b.aoe, b.damage * 0.6, C.gold);
            }
            if (b.bounces > 0) {
              b.bounces--;
              let next: Enemy | null = null;
              let best = 340 * 340;
              for (const other of this.enemies) {
                if (!other.alive || other === e || b.hit?.has(other.id)) continue;
                const dd = (other.x - b.x) ** 2 + (other.y - b.y) ** 2;
                if (dd < best) { best = dd; next = other; }
              }
              if (next) {
                b.hit?.add(e.id);
                const ang = Math.atan2(next.y - b.y, next.x - b.x);
                const sp = Math.hypot(b.vx, b.vy);
                b.vx = Math.cos(ang) * sp;
                b.vy = Math.sin(ang) * sp;
                b.angle = ang;
                b.target = next;
                this.fx.sparks(b.x, b.y, 4, C.cyan, b.vx, b.vy);
                break;
              }
            }
            if (b.pierce > 0) {
              b.hit?.add(e.id);
              b.pierce--;
            } else {
              b.active = false;
            }
            break;
          }
          if (!b.active) break;
        }
        if (!b.active) break;
      }
    }

    for (const b of this.bullets.enemy) {
      if (!b.active) continue;
      const dx = p.x - b.x, dy = p.y - b.y;
      const rr = p.radius + b.r;
      if (dx * dx + dy * dy <= rr * rr) {
        if (p.invuln > 0 || p.dashT > 0) continue;
        b.active = false;
        this.damagePlayer(b.damage);
        if (b.aoe > 0) this.explode(b.x, b.y, b.aoe, b.damage * 0.5, C.danger);
        else this.fx.burst(b.x, b.y, 8, 160, C.danger, 0.3, 10);
      }
    }
  }

  explode(x: number, y: number, radius: number, damage: number, color: string): void {
    const hits = this.queryRadius(x, y, radius);
    for (const e of hits) {
      const d = Math.hypot(e.x - x, e.y - y);
      const falloff = clamp(1 - d / radius, 0.35, 1);
      this.damageEnemy(e, damage * falloff, { source: 'aoe' });
    }
    this.fx.ring(x, y, radius * 0.25, radius, color, 0.4);
    this.fx.burst(x, y, 16, 300, color, 0.4, 14);
  }

  private collidePlayerEnemies(): void {
    const p = this.player;
    if (p.invuln > 0) return;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = p.x - e.x, dy = p.y - e.y;
      const rr = p.radius + e.radius * 0.82;
      if (dx * dx + dy * dy > rr * rr) continue;
      this.damagePlayer(e.dmg * PLAYER.contactDamageScale);
      if (!e.boss) {
        // 撞击后敌人被推开
        const d = Math.hypot(dx, dy) || 1;
        e.vx += (dx / d) * 120;
        e.vy += (dy / d) * 120;
      }
      break;
    }
  }

  private handleGraze(): void {
    const p = this.player;
    for (const b of this.bullets.enemy) {
      if (!b.active || b.grazed) continue;
      const dx = p.x - b.x, dy = p.y - b.y;
      const d2 = dx * dx + dy * dy;
      const gr = PLAYER.grazeRadius + b.r;
      if (d2 < gr * gr) {
        b.grazed = true;
        p.addEnergy(PLAYER.grazeGain);
        this.addCombo();
        this.fx.sparks(p.x + (b.x - p.x) * 0.5, p.y + (b.y - p.y) * 0.5, 4, C.cyan, 0, 1);
        this.sfx('graze', p.x, p.y, 0.5);
      }
    }
  }

  clear(): void {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.alive = false;
      this.renderer.scene.remove(e.view);
      this.disposeView(e.view);
    }
    this.enemies.length = 0;
    this.bullets.clear();
    this.pickups.clear();
    this.combo = 0;
    this.kills = 0;
    this.elitesKilled = 0;
    this.damageDealt = 0;
    this.time = 0;
    this.bossRef = null;
    this.victory = false;
  }
}

export type { Pickup };
export { WORLD };
