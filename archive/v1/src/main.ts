// ============================================================
// 星际战舰 — 主入口：装配所有系统
// 装配顺序：基础 → procgen → scene → audio → meta → roguelike
//           → ship → turrets → enemies → fx → ui → 事件连线
// ============================================================
import * as THREE from 'three';
import { EventBus } from './core/contracts';
import { GameLoop } from './core/loop';
import { KeyboardInput } from './core/input';
import { GameState } from './core/state';
import { BattleWorldImpl } from './core/world';
import { ProcGenImpl } from './procgen';
import { createBackground, createLights } from './scene';
import { camera } from './scene/camera';
import { createShip } from './ship';
import { RoguelikeSystem } from './roguelike';
import { MetaSystem } from './meta';
import { audioSys as audio } from './audio';
import { TurretSystem } from './turrets';
import { EnemySystem } from './enemies';
import { FXSystem } from './fx';
import { UISystem } from './ui';

// 调试钩子类型（冒烟测试用）
declare global {
  interface Window {
    __game?: Record<string, unknown>;
  }
}

// ---- 基础 ----
const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
const events = new EventBus();
const world = new BattleWorldImpl(scene, events);
const input = new KeyboardInput();
const state = new GameState(events);
const debugMode = new URLSearchParams(location.search).has('debug');
void debugMode; // 调试钩子启用标记（冒烟测试）

// ---- 程序化工厂 ----
const proc = new ProcGenImpl();

// ---- 场景与相机 ----
camera.cam.aspect = window.innerWidth / window.innerHeight;
camera.cam.updateProjectionMatrix();
scene.add(camera.cam);
const background = createBackground(scene, proc);
const lights = createLights(scene);

// ---- 音频（用户手势后 init） ----
audio.attach?.(events);
let audioStarted = false;

// ---- 系统 ----
const meta = new MetaSystem(events);
const rogue = new RoguelikeSystem(events);
const ship = createShip(world, proc, input, events);
world.ship = ship;
const turretSys = new TurretSystem(world, proc, events, rogue.loadout);
turretSys.attachToShip(ship);
const enemySys = new EnemySystem(world, proc, events);
const fxSys = new FXSystem(scene, camera, events);
new UISystem(document.getElementById('ui-root')!, events, state, meta); // 构造即订阅

// ---- 每帧更新 ----
const loop = new GameLoop((dt) => {
  if (state.isPaused()) {
    renderer.render(scene, camera.cam);
    return;
  }
  background.update(dt, camera.cam.position);
  lights.update(ship.position);
  camera.update(dt);
  ship.update(dt);
  turretSys.update(dt);
  enemySys.update(dt);
  fxSys.update(dt);
  world.update(dt);
  renderer.render(scene, camera.cam);
});

// ---- 事件连线（核心循环） ----
events.on('enemy:killed', (p) => { rogue.onEnemyKilled(p.xp); });
events.on('level:up', () => { audio.play('levelup'); });
events.on('choice:open', () => { state.pause('choice'); audio.play('choice'); });
events.on('shop:open', () => { state.pause('shop'); });
events.on('ui:choiceSelected', (p) => {
  if (rogue.applyChoice(p.optionId)) {
    state.resume();
  }
});
events.on('ui:retry', () => { startRun(); });
events.on('ui:menu', () => {
  state.set('menu');
  audio.setMusicLevel(0);
});
events.on('run:start', () => {
  rogue.reset();
  enemySys.start(0);          // 第 0 节点开始
  turretSys.update(0);        // 强制同步挂载点（清空构筑）
  background.setNode(0);
  state.set('battle');
  audio.setMusicLevel(1);
});
events.on('run:end', () => {
  // 碎片结算由 MetaSystem 内部订阅 run:end 自动入账（见 meta/index.ts）
  state.set('result');
  audio.setMusicLevel(0);
});
events.on('node:complete', ({ nodeIndex }) => {
  const next = nodeIndex + 1;
  if (next >= 8) {
    // 所有节点完成 → 通关（Boss 死时 enemySys 已发 run:end victory）
    return;
  }
  background.setNode(next);
  enemySys.start(next);
  audio.play('choice');
});

// 音频手势初始化
const initAudioOnce = () => {
  if (!audioStarted) { audio.init(); audioStarted = true; }
  audio.setMusicLevel(0);
};
window.addEventListener('pointerdown', initAudioOnce, { once: true });
window.addEventListener('keydown', initAudioOnce, { once: true });

// ---- 启动 ----
state.set('menu');
loop.start();

// ---- 调试钩子（冒烟测试，?debug=1 时启用） ----
let godMode = false;
const realTakeDamage = ship.takeDamage.bind(ship);
ship.takeDamage = ((dmg: number, from: THREE.Vector3) => {
  if (godMode) return;
  realTakeDamage(dmg, from);
}) as typeof ship.takeDamage;

window.__game = {
  state, world, ship,
  _renderer: renderer, _scene: scene, _camera: camera.cam,
  debug: {
    addXp: (n: number) => rogue.onEnemyKilled(n),
    killAll: () => enemySys.killAll?.(),
    skipNode: () => enemySys.skipNode?.(),
    godMode: () => { godMode = true; },
  },
};

function startRun() {
  events.emit('run:start', {});
}

// 窗口自适应
window.addEventListener('resize', () => {
  camera.cam.aspect = window.innerWidth / window.innerHeight;
  camera.cam.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
