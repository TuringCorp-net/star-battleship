// 装配：渲染 → 世界 → 系统 → UI → 主循环
import { Renderer, type FxLevel } from './render/renderer';
import { Background } from './render/background';
import { Shake } from './render/shake';
import { World } from './world/world';
import { WeaponSystem } from './weapons/system';
import { EnemySystem } from './enemies/system';
import { Director } from './enemies/director';
import { Progression } from './build/progression';
import { UI } from './ui/index';
import { Dock } from './ui/dock';
import { audio } from './audio/index';
import { Input } from './core/input';
import { Loop } from './core/loop';
import { loadSave, writeSave } from './meta/save';
import { META_UPGRADES } from './data/balance';
import type { WeaponKey } from './data/balance';
import { PLAYER, POST } from './data/balance';
import { C } from './render/palette';
import type { RunStats } from './core/types';
import type { Enemy } from './world/types';

const params = new URLSearchParams(location.search);
const fxLevel: FxLevel = params.get('fx') === 'low' ? 'low' : 'high';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new Renderer(canvas, fxLevel);
const background = new Background(renderer);
renderer.scene.add(background.group);

const shake = new Shake();
const world = new World(renderer, {
  shake: (n) => shake.add(n),
  hitstop: (s) => loop.addFreeze(s),
});
world.bullets['render']; // no-op

const input = new Input();
input.attach(canvas);
const ui = new UI(world.emitter);
const dock = new Dock(world.emitter, () => ui.showMenu());
const weapons = new WeaponSystem(world);
const enemies = new EnemySystem(world);
const director = new Director(world, enemies);
const prog = new Progression(world.emitter, weapons, world);

let phase: 'menu' | 'battle' | 'choice' | 'result' | 'paused' = 'menu';
let debugCam: { x: number; y: number; zoom: number } | null = null;
let paused = false;
let runEnded = false;

// ---------- 循环 ----------
function stepSim(dt: number): void {
  if (phase !== 'battle' || paused) return;
  world.player.update(dt, input);
  if (world.player.dead) {
    endRun(false);
    return;
  }
  weapons.damageScale = prog.mods.damage;
  weapons.critChance = prog.mods.crit;
  world.player.speedScale = prog.mods.speed;
  world.player.regenScale = prog.mods.regen;
  world.player.lanceScale = prog.mods.lance;
  world.player.dashCdScale = 1 - prog.mods.dash;
  world.magnetScale = prog.mods.magnet;
  weapons.update(dt);
  enemies.update(dt);
  director.update(dt);
  world.update(dt);
  ui.update(dt, weapons.types, weapons.levels);
  audio.setMusic(world.bossRef ? 2 : 1);
  input.endFrame();
}

const loop = new Loop(
  (dt) => stepSim(dt),
  (_alpha, realDt) => {
    // 鼠标 → 世界坐标
    if (input.hasMouse) {
      const v = renderer.screenToWorld(input.px, input.py);
      input.mouseX = v.x;
      input.mouseY = v.y;
    }
    shake.update(realDt, performance.now() / 1000);
    background.update(realDt, world.time * 60);
    world.fx.update(phase === 'battle' && !paused ? 0 : realDt);
    world.bullets.render();
    // 相机
    const cam = renderer.camera;
    if (debugCam) {
      cam.position.x = debugCam.x;
      cam.position.y = debugCam.y;
      cam.zoom = debugCam.zoom;
      cam.updateProjectionMatrix();
    } else {
      cam.position.x = shake.x;
      cam.position.y = shake.y;
      cam.rotation.z = shake.rot;
      const wantZoom = world.bossRef ? 0.9 : 1;
      const next = cam.zoom + (wantZoom - cam.zoom) * Math.min(1, realDt * 2.5);
      if (Math.abs(next - cam.zoom) > 0.0005) {
        cam.zoom = next;
        cam.updateProjectionMatrix();
      }
    }
    if (phase !== 'battle' || paused) input.endFrame();
    dock.setVisibleMenu(phase === 'menu');
    renderer.render(performance.now() / 1000);
  },
);

// ---------- 事件 ----------
world.emitter.on('sfx', (p) => {
  audio.play(p.name);
});
world.emitter.on('shake', (p) => shake.add(p.amount));
world.emitter.on('hitstop', (p) => loop.addFreeze(p.seconds));
world.emitter.on('level:up', () => {
  audio.play('level_up');
});
world.emitter.on('choice:open', (p) => {
  phase = 'choice';
  paused = true;
  ui.openChoices(p.options);
  audio.play('level_up');
});
world.emitter.on('ui:pick', (p) => {
  if (phase !== 'choice') return;
  audio.play('pick_card');
  prog.pick(p.id);
  if (!prog.opened) {
    paused = false;
    phase = 'battle';
    ui.closeChoices();
  } else {
    ui.openChoices(prog.currentOptions);
  }
});
world.emitter.on('ui:start', () => startRun());
world.emitter.on('ui:retry', () => startRun());
world.emitter.on('ui:quit', () => toMenu());
world.emitter.on('ui:resume', () => setPaused(false));
const flashEl = document.getElementById('fx-flash') as HTMLElement | null;
let desatTimer = 0;
world.emitter.on('flash', (p) => {
  if (!flashEl) return;
  flashEl.style.setProperty('--flash-color', p.color);
  flashEl.style.setProperty('--flash-alpha', String(p.alpha ?? 0.3));
  flashEl.classList.add('on');
  window.setTimeout(() => flashEl.classList.remove('on'), Math.max(40, p.seconds * 1000));
  if (p.color === '#FFC24B') {
    canvas.style.filter = 'saturate(0.12) contrast(1.06)';
    window.clearTimeout(desatTimer);
    desatTimer = window.setTimeout(() => { canvas.style.filter = ''; }, 140);
  }
});

world.emitter.on('elite:spawn', () => {
  audio.play('elite_horn');
  ui.showToast('精英信号接近', 'warn');
});
world.emitter.on('boss:health', (p) => {
  if (p.visible && p.hp === p.max) ui.showToast('碎星巨岩 接近中', 'warn');
});

world.onXpGain = (n: number) => prog.addXp(n);

// 精英击杀奖励
world.onKill = (e: Enemy) => {
  if (e.boss) {
    window.setTimeout(() => endRun(true), 1400);
    return;
  }
  if (e.elite) {
    ui.showToast('精英击破 · 额外强化', 'good');
    prog.bonusChoice();
  }
};

function metaLevel(id: string): number {
  void META_UPGRADES;
  return loadSave().upgrades[id] ?? 0;
}

function startRun(): void {
  world.clear();
  enemies.clear();
  shake.reset();
  prog.reset();
  const save = loadSave();
  const weaponKeys: WeaponKey[] = ['chain', 'swarm', 'prism', 'singularity', 'arc', 'drone'];
  const starters: WeaponKey[] = ['chain'];
  const extra = save.upgrades['start'] ?? 0;
  for (let i = 0; i < extra; i++) {
    const pick = weaponKeys[Math.floor(Math.random() * weaponKeys.length)];
    if (!starters.includes(pick)) starters.push(pick);
  }
  weapons.reset(starters);
  prog.mods.damage = 1 + 0.04 * metaLevel('damage');
  prog.mods.charge = 1 + 0.08 * metaLevel('charge');
  world.player.dashCdScale = 1 - 0.08 * metaLevel('dash');
  world.player.chargeScale = prog.mods.charge;
  world.player.maxShield = Math.round((PLAYER.shield + 8 * metaLevel('shield')) * prog.mods.shield);
  world.player.reset();
  director.reset();
  ui.showBattle();
  dock.setVisibleMenu(false);
  paused = false;
  ui.setPaused(false);
  phase = 'battle';
  runEnded = false;
  unlockAudio();
  audio.setMusic(1);
  renderer.gl.domElement.focus();
  ui.showToast('航程开始 · WASD 机动', 'info');
}

function setPaused(p: boolean): void {
  if (phase !== 'battle' && phase !== 'paused') return;
  paused = p;
  phase = p ? 'paused' : 'battle';
  ui.setPaused(p);
}

function endRun(victory: boolean): void {
  if (runEnded) return;
  runEnded = true;
  const saved = loadSave();
  const stats: RunStats = world.stats();
  stats.level = prog.level;
  stats.victory = victory;
  const mult = (1 + 0.1 * metaLevel('shards')) * prog.mods.shards;
  const shards = Math.max(1, Math.round((stats.kills * 0.35 + stats.time * 0.45 + stats.elites * 6 + (victory ? 45 : 0)) * mult));
  saved.shards += shards;
  saved.runs += 1;
  if (victory) saved.wins += 1;
  saved.best = Math.max(saved.best, Math.floor(stats.time));
  writeSave(saved);
  phase = 'result';
  paused = true;
  world.emitter.emit('boss:health', { hp: 0, max: 1, phase: 1, visible: false });
  ui.showResult(victory, stats, shards);
  audio.setMusic(0);
  audio.play(victory ? 'victory' : 'game_over');
}

function toMenu(): void {
  phase = 'menu';
  dock.setVisibleMenu(true);
  paused = true;
  world.clear();
  enemies.clear();
  ui.showMenu();
  audio.setMusic(0);
}

// 失焦暂停
window.addEventListener('blur', () => {
  if (phase === 'battle') setPaused(true);
});

// 暂停键
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (phase === 'battle') setPaused(true);
    else if (phase === 'paused') setPaused(false);
  }
  if (e.code === 'Enter' && phase === 'menu') startRun();
  if (e.code === 'Enter' && phase === 'result') startRun();
});

// 窗口
window.addEventListener('resize', () => {
  renderer.resize();
  background.resize();
  world.fx.resize();
  renderer.camera.updateProjectionMatrix();
});

// 音频解锁（首次手势后进入菜单氛围；开局切战斗档）
let audioUnlocked = false;
const unlockAudio = () => {
  if (audioUnlocked) return;
  audioUnlocked = true;
  audio.init();
  audio.setMusic(phase === 'battle' ? 1 : 0);
};
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

// 首帧
ui.showMenu();
dock.setVisibleMenu(true);
renderer.resize();
background.resize();
loop.start();

// 调试钩子（冒烟测试）
declare global {
  interface Window {
    __game: Record<string, unknown>;
  }
}
window.__game = {
  get phase() { return phase; },
  world,
  weapons,
  prog,
  ui,
  renderer,
  start: startRun,
  addXp: (n: number) => prog.addXp(n),
  killAll: () => {
    for (const e of [...world.enemies]) if (e.alive) world.killEnemy(e);
  },
  god: () => {
    world.player.takeDamage = () => {};
  },
  kill: () => {
    const p = world.player;
    p.invuln = 0;
    p.dashT = 0;
    const proto = Object.getPrototypeOf(p) as { takeDamage: (n: number) => void };
    proto.takeDamage.call(p, 9999);
  },
  skipToBoss: () => {
    world.time = 179.5;
  },
  /** 测试用：同步推进 N 秒（绕过 rAF 帧率限制） */
  tick: (seconds: number) => {
    const step = 1 / 120;
    const n = Math.min(120 * 600, Math.floor(seconds / step));
    for (let i = 0; i < n; i++) stepSim(step);
  },
  pickFirst: () => {
    if (phase === 'choice' && prog.currentOptions[0]) {
      prog.pick(prog.currentOptions[0].id);
      if (!prog.opened) { paused = false; phase = 'battle'; ui.closeChoices(); }
    }
  },
  screenshotReady: true,
  input,
  setCam: (x: number, y: number, zoom: number) => { debugCam = { x, y, zoom }; },
  clearCam: () => { debugCam = null; renderer.camera.zoom = 1; renderer.camera.updateProjectionMatrix(); },
  POST,
  C,
};
