// Boss「碎星巨岩」：三阶段，全部攻击带预警/前摇
import { BOSS, TUNING } from '../data/balance';
import { C } from '../render/palette';
import { clamp } from '../core/math2';
import type { World } from '../world/world';
import type { Enemy } from '../world/types';

export class Boss {
  constructor(private world: World) {}

  spawn(): Enemy {
    const e = this.world.spawnEnemy('rock_giant', 0, 620, false);
    // 替换为 Boss 实体参数
    e.boss = true;
    e.hp = TUNING.bossHp;
    e.maxHp = BOSS.hp;
    e.radius = BOSS.radius;
    e.dmg = BOSS.contactDamage;
    e.xp = BOSS.xp;
    e.score = 100;
    e.data.enter = 1;
    this.world.scene.remove(e.view);
    e.view = this.world.addBossView(BOSS.radius);
    e.view.position.set(0, 620, 10);
    this.world.scene.add(e.view);
    this.world.bossRef = e;
    this.world.emitter.emit('boss:health', { hp: e.hp, max: e.maxHp, phase: 1, visible: true });
    this.world.emitter.emit('sfx', { name: 'boss_horn' });
    this.world.shake(18);
    this.world.hitstop(0.25);
    return e;
  }

  update(dt: number): void {
    const e = this.world.bossRef;
    if (!e || !e.alive) return;
    const p = this.world.player;
    const hpK = e.hp / e.maxHp;
    const phase = hpK > BOSS.phase2 ? 1 : hpK > BOSS.phase3 ? 2 : 3;
    if (phase !== e.phase) {
      e.phase = phase;
      this.world.emitter.emit('boss:health', { hp: e.hp, max: e.maxHp, phase, visible: true });
      this.world.shake(16);
      this.world.hitstop(0.2);
      this.world.fx.ring(e.x, e.y, 100, 520, C.gold, 0.8);
      this.world.sfx('warning');
      if (phase >= 2) {
        for (let i = 0; i < 4; i++) {
          const a = Math.random() * Math.PI * 2;
          const minion = this.world.spawnEnemy('rock_spike', e.x + Math.cos(a) * 180, e.y + Math.sin(a) * 180);
          minion.data.dir = Math.atan2(p.y - minion.y, p.x - minion.x);
        }
      }
    }

    // 入场：下沉到 y=280 后悬停
    if (e.data.enter) {
      e.y -= 90 * dt;
      if (e.y <= 270) {
        e.y = 270;
        e.data.enter = 0;
      }
    } else {
      const drift = phase >= 3 ? 1.6 : 1;
      e.x = Math.sin(e.t * 0.55 * drift) * 300;
      e.y = 270 + Math.sin(e.t * 0.8) * 34;
    }

    e.view.position.set(e.x, e.y, 10);
    e.view.rotation.z += dt * (0.05 + phase * 0.03);

    e.fireCd -= dt;
    if (e.fireCd > 0) return;
    if (phase === 1) {
      e.fireCd = 1.5;
      const base = Math.atan2(p.y - e.y, p.x - e.x);
      for (let i = 0; i < 5; i++) {
        const a = base + (i - 2) * 0.3;
        this.shot(e, a, 220, 12, '#C9A48E');
      }
    } else if (phase === 2) {
      e.fireCd = 1.15;
      const n = 14;
      const off = e.t * 1.2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + off;
        this.shot(e, a, 190, 11, C.pirate);
      }
      if (Math.random() < 0.3) {
        const a = Math.atan2(p.y - e.y, p.x - e.x);
        for (let i = 0; i < 3; i++) this.shot(e, a + (i - 1) * 0.16, 330, 14, C.gold);
      }
    } else {
      e.fireCd = 0.55;
      const a = e.t * 3.6;
      this.shot(e, a, 230, 12, C.gold);
      this.shot(e, a + Math.PI * 0.66, 230, 12, C.gold);
      this.shot(e, a + Math.PI * 1.33, 230, 12, C.gold);
      if (Math.random() < 0.25) {
        for (let i = 0; i < 6; i++) this.shot(e, Math.random() * Math.PI * 2, 160, 16, C.danger);
      }
    }
    this.world.sfx('shoot_missile', e.x, e.y, 0.3);
    this.world.fx.ring(e.x, e.y, 40, 120, C.gold, 0.3);
  }

  private shot(e: Enemy, a: number, speed: number, dmg: number, color: string): void {
    this.world.spawnBullet({
      x: e.x + Math.cos(a) * e.radius * 0.6,
      y: e.y + Math.sin(a) * e.radius * 0.6,
      vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      damage: dmg, team: 'enemy', kind: 'orb', color, size: 22, r: 11, life: 6,
    });
  }

  reset(): void {
    void clamp;
  }
}
