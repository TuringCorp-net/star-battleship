// 波次导演：3 分钟航程，45s 一区，45/105/165 精英，180s Boss；生成用编队而不是单点涓流
import { DIRECTOR, ENEMIES, type EnemyKey } from '../data/balance';
import type { World } from '../world/world';
import type { EnemySystem } from './system';
import { Boss } from './boss';
import { C } from '../render/palette';

const ELITES: EnemyKey[] = ['rock_giant', 'rock_giant', 'pirate_flagship', 'swarm_hive'];

type Formation = 'line' | 'arc' | 'dive' | 'pair';

export class Director {
  private spawnCd = 1.2;
  private elitesDone = new Set<number>();
  private boss: Boss;
  private bossSpawned = false;
  private infoCd = 0;
  private formCd = 0;

  constructor(private world: World, private enemies: EnemySystem) {
    this.boss = new Boss(world);
  }

  reset(): void {
    this.spawnCd = 1.2;
    this.elitesDone.clear();
    this.bossSpawned = false;
    this.infoCd = 0;
    this.formCd = 1.2;
    this.boss.reset();
    this.world.emitter.emit('boss:health', { hp: 0, max: 1, phase: 1, visible: false });
  }

  update(dt: number): void {
    const t = this.world.time;
    const sector = Math.min(DIRECTOR.families.length - 1, Math.floor(t / 45));

    this.infoCd -= dt;
    if (this.infoCd <= 0) {
      this.infoCd = 0.25;
      this.world.sector = sector;
      this.world.emitter.emit('wave:info', { sector, timeLeft: Math.max(0, DIRECTOR.bossAt - t) });
    }

    if (!this.bossSpawned && t >= DIRECTOR.bossAt) {
      this.bossSpawned = true;
      this.boss.spawn();
      return;
    }
    if (this.bossSpawned) {
      this.boss.update(dt);
      return;
    }

    // 精英节点
    for (let i = 0; i < DIRECTOR.eliteAt.length; i++) {
      if (t >= DIRECTOR.eliteAt[i] && !this.elitesDone.has(i)) {
        this.elitesDone.add(i);
        const kind = ELITES[Math.min(ELITES.length - 1, i + 1)];
        const e = this.enemies.spawn(kind, (Math.random() - 0.5) * 500, 470, true);
        e.data.dir = Math.PI / 2;
        this.world.emitter.emit('elite:spawn', { name: ENEMIES[kind].name });
        this.world.emitter.emit('sfx', { name: 'elite_horn' });
        this.world.shake(10);
        this.world.fx.ring(0, 380, 30, 420, C.danger, 0.9);
      }
    }

    const alive = this.world.enemies.reduce((n, e) => n + (e.alive && !e.boss ? 1 : 0), 0);
    if (alive >= DIRECTOR.maxEnemies) return;

    // 编队节奏：每 ~7s 一波编队，中间用零星单位填充
    this.formCd -= dt;
    if (this.formCd <= 0) {
      this.formCd = 4.2 + Math.random() * 2.2;
      this.spawnFormation(sector, t);
      return;
    }

    this.spawnCd -= dt;
    if (this.spawnCd > 0) return;
    const k = Math.min(1, t / DIRECTOR.rampSeconds);
    this.spawnCd = DIRECTOR.spawnBase + (DIRECTOR.spawnMin - DIRECTOR.spawnBase) * k;
    const family = DIRECTOR.families[sector];
    const kind = family[Math.floor(Math.random() * family.length)] as EnemyKey;
    this.enemies.spawn(kind, (Math.random() - 0.5) * 1200, 480);
  }

  private spawnFormation(sector: number, t: number): void {
    const family = DIRECTOR.families[sector];
    const pick = (): EnemyKey => family[Math.floor(Math.random() * family.length)] as EnemyKey;
    const forms: Formation[] = t < 30 ? ['line', 'dive'] : ['line', 'arc', 'dive', 'pair'];
    const form = forms[Math.floor(Math.random() * forms.length)];
    const eliteChance = t > 90 ? 0.12 : 0;
    const elite = Math.random() < eliteChance;

    switch (form) {
      case 'line': {
        const n = 4 + Math.floor(Math.random() * 3);
        const kind = pick();
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * 190;
          this.telegraph(x, 430);
          this.enemies.spawn(kind, x, 480);
        }
        break;
      }
      case 'arc': {
        const n = 5;
        const kind = pick();
        for (let i = 0; i < n; i++) {
          const a = Math.PI * (0.15 + (i / (n - 1)) * 0.7);
          const x = Math.cos(a) * 620;
          const y = 520 - Math.sin(a) * 60;
          this.telegraph(x, 430);
          this.enemies.spawn(kind, x, y);
        }
        break;
      }
      case 'dive': {
        const kind: EnemyKey = sector >= 2 ? 'rock_spike' : 'rock_spike';
        for (let i = 0; i < 3; i++) {
          const x = (Math.random() - 0.5) * 900;
          this.telegraph(x, 430);
          const e = this.enemies.spawn(kind, x, 470);
          e.data.dir = Math.atan2(this.world.player.y - 500, this.world.player.x - x);
        }
        break;
      }
      case 'pair': {
        const kind: EnemyKey = sector >= 3 ? 'pirate_gunboat' : 'pirate_fighter';
        for (const x of [-380, 380]) {
          this.telegraph(x, 430);
          this.enemies.spawn(kind, x, 470);
        }
        break;
      }
    }
    if (elite) {
      const kind = pick();
      this.enemies.spawn(kind, (Math.random() - 0.5) * 600, 480, true);
      this.world.emitter.emit('toast', { text: '精英单位接近', kind: 'warn' });
    }
  }

  private telegraph(x: number, y: number): void {
    this.world.fx.ring(x, y, 8, 46, C.danger, 0.5);
  }
}