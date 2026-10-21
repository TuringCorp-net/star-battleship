// UI 层：DOM/CSS 覆盖层 —— 舰载战术终端（菜单 / HUD / 三选一 / 结算 / 暂停）
// 约束：只订阅 core/events.ts 的事件，不改协议；装饰用固定种子伪随机，渲染路径不出现 Math.random。
import type { Emitter, ChoiceOption } from '../core/events';
import { BOSS, DIRECTOR, WEAPONS, xpForLevel, type WeaponKey } from '../data/balance';
import { loadSave } from '../meta/save';
import type { RunStats } from '../core/types';

type Phase = 'menu' | 'battle' | 'choice' | 'result' | 'paused';
type Rarity = ChoiceOption['rarity'];

const RARITY: Record<Rarity, { label: string; cn: string; color: string }> = {
  common: { label: 'COMMON', cn: '普通', color: '#7FE3FF' },
  rare: { label: 'RARE', cn: '稀有', color: '#B98CFF' },
  epic: { label: 'EPIC', cn: '史诗', color: '#FFC24B' },
};

const KIND: Record<ChoiceOption['kind'], { en: string; cn: string }> = {
  weapon: { en: 'NEW WEAPON', cn: '新武器' },
  upgrade: { en: 'WEAPON UPGRADE', cn: '武器强化' },
  ship: { en: 'HULL MODULE', cn: '舰体强化' },
};

/** 纯矢量图标（无 emoji / 无外部资源）；stroke 用 currentColor 跟随稀有度或武器色 */
const GLYPHS: Record<string, string> = {
  chain:
    '<path d="M12 4.6v9.8M20 4.6v9.8"/><path d="M9 14.4h14l-2.4 5H11.4z"/><path d="M16 19.4v7.4"/><circle cx="12" cy="2.8" r="1.3"/><circle cx="20" cy="2.8" r="1.3"/>',
  swarm:
    '<path d="M16 3.2l3.4 6.6h-6.8z"/><path d="M9 13.4l2.8 5.4H6.2z"/><path d="M23 13.4l2.8 5.4h-5.6z"/><path d="M16 11v7M9 20v7M23 20v7" stroke-dasharray="2 2.4"/>',
  prism:
    '<path d="M9 5l7 11-7 11z"/><path d="M16 16h13"/><path d="M16 11.5h6M16 20.5h6" opacity=".5"/><circle cx="4.6" cy="16" r="1.6"/>',
  singularity:
    '<circle cx="16" cy="16" r="3.4"/><circle cx="16" cy="16" r="8.6" stroke-dasharray="3 3.4"/><path d="M3 16h4.4M24.6 16H29M16 3v4.4M16 24.6V29"/><circle cx="16" cy="7.4" r="1.2"/><circle cx="24.6" cy="16" r="1.2"/><circle cx="16" cy="24.6" r="1.2"/><circle cx="7.4" cy="16" r="1.2"/>',
  arc:
    '<path d="M18.5 3L8 18h6.2L13 29l10.8-16h-6.4z"/><circle cx="5" cy="25" r="1.4"/><circle cx="27" cy="7" r="1.4"/>',
  drone:
    '<path d="M16 3.6l9.2 5.3v10.6L16 24.8l-9.2-5.3V8.9z"/><circle cx="16" cy="14.2" r="2.6"/><path d="M16 17v5"/><circle cx="5.2" cy="16" r="1.4"/><circle cx="26.8" cy="16" r="1.4"/><path d="M6.4 15.2L13 14M19 14l6.6 1.2" opacity=".45"/>',
  ship:
    '<path d="M16 3l8.6 13.4L16 29l-8.6-10.6z"/><path d="M16 8.4v15.2M11.4 15.2h9.2"/><path d="M16 3v2.4" opacity=".6"/>',
  warn:
    '<path d="M16 4l11 22H5z"/><path d="M16 12v7"/><path d="M16 22.4v.2" stroke-width="2.6"/>',
};

function glyph(name: string, size: number): string {
  const body = GLYPHS[name] ?? GLYPHS.ship;
  return (
    '<svg class="glyph" viewBox="0 0 32 32" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor"' +
    ' stroke-width="1.4" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false">' +
    body +
    '</svg>'
  );
}

function hexA(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}

function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function kilo(n: number): string {
  if (n >= 100000) return Math.round(n / 1000) + 'K';
  if (n >= 10000) return (n / 1000).toFixed(1) + 'K';
  return String(Math.round(n));
}

/** 固定种子伪随机（mulberry32），只用于菜单星尘等装饰，避免渲染路径出现 Math.random */
function lcg(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class UI {
  phase: Phase = 'menu';

  private root: HTMLElement;
  private hud!: HTMLElement;
  private menu!: HTMLElement;
  private choiceWrap!: HTMLElement;
  private result!: HTMLElement;
  private pause!: HTMLElement;
  private toast!: HTMLElement;

  // HUD 引用
  private bossBar!: HTMLElement;
  private bossFill!: HTMLElement;
  private bossGhost!: HTMLElement;
  private bossPhaseEl!: HTMLElement;
  private bossHpEl!: HTMLElement;
  private bossPips!: HTMLElement[];
  private sectorId!: HTMLElement;
  private threatPips!: HTMLElement[];
  private timeEl!: HTMLElement;
  private timerFill!: HTMLElement;
  private timerLabel!: HTMLElement;
  private shieldPanel!: HTMLElement;
  private shieldFill!: HTMLElement;
  private shieldGhost!: HTMLElement;
  private shieldNum!: HTMLElement;
  private shieldMax!: HTMLElement;
  private shieldStatus!: HTMLElement;
  private xpFill!: HTMLElement;
  private xpNum!: HTMLElement;
  private lvNum!: HTMLElement;
  private lancePanel!: HTMLElement;
  private lanceFill!: HTMLElement;
  private lanceRead!: HTMLElement;
  private slots!: HTMLElement;
  private mountCount!: HTMLElement;
  private combo!: HTMLElement;
  private comboNum!: HTMLElement;
  private comboMult!: HTMLElement;
  private comboPips!: HTMLElement[];
  private shardEl!: HTMLElement;

  // 内部状态
  private choices: ChoiceOption[] = [];
  private locked = false;
  private lastSlots = '';
  private lcache: WeaponKey[] = [];
  private levelCache: number[] = [];
  private energyTarget = 0;
  private energyShown = 0;
  private energyPct = -1;
  private lanceFull = false;
  private prevHp = -1;
  private bossPhase = 0;
  private runStartBest = 0;
  private hurtTimer = 0;
  private phaseTimer = 0;
  private toastHide = 0;
  private countRaf = 0;
  private settleTimer = 0;

  constructor(private emitter: Emitter) {
    this.root = document.getElementById('ui-root')!;
    this.build();
    this.bind();
  }

  // ------------------------------------------------------------------ DOM

  private el(tag: string, cls?: string, text?: string): HTMLElement {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  private q<T extends Element>(parent: ParentNode, sel: string): T {
    const e = parent.querySelector(sel);
    if (!e) throw new Error('UI 缺少节点: ' + sel);
    return e as T;
  }

  private build(): void {
    this.root.innerHTML = '';

    this.hud = this.el('div', 'hud hidden');
    this.buildHud();
    this.root.append(this.hud);

    this.menu = this.el('div', 'screen menu');
    this.buildMenu();
    this.root.append(this.menu);

    this.choiceWrap = this.el('div', 'screen choice hidden');
    this.buildChoice();
    this.root.append(this.choiceWrap);

    this.result = this.el('div', 'screen result hidden');
    this.root.append(this.result);

    this.pause = this.el('div', 'screen pause hidden');
    this.buildPause();
    this.root.append(this.pause);

    this.toast = this.el('div', 'toast');
    this.toast.setAttribute('role', 'status');
    this.toast.setAttribute('aria-live', 'polite');
    this.root.append(this.toast);
  }

  private buildHud(): void {
    this.hud.innerHTML = [
      '<div class="hud-frame" aria-hidden="true">',
      '<i class="f-corner tl"></i><i class="f-corner tr"></i><i class="f-corner bl"></i><i class="f-corner br"></i>',
      '<i class="f-rail top"></i><i class="f-rail bottom"></i>',
      '</div>',

      '<div class="boss hidden">',
      '<div class="boss-head"><span class="boss-kicker">BOSS</span><span class="boss-name">碎星巨岩</span><span class="boss-phase">PHASE I</span></div>',
      '<div class="boss-track">',
      '<div class="boss-ghost"></div><div class="boss-fill"></div>',
      '<span class="boss-mark m1"><b>II</b></span><span class="boss-mark m2"><b>III</b></span>',
      '</div>',
      '<div class="boss-foot"><span class="boss-hp">100%</span><span class="boss-pips" aria-hidden="true"><i></i><i></i><i></i></span></div>',
      '</div>',

      '<div class="hud-top">',
      '<div class="hud-sector">',
      '<div class="sector-line"><span class="hud-kicker"><i class="led"></i>SECTOR</span><b class="sector-id">01</b>',
      '<span class="sector-threat" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span></div>',
      '<div class="timer-row"><span class="timer-value">3:00</span><span class="timer-label">TO BOSS</span></div>',
      '<div class="timer-rail"><i class="timer-fill"></i></div>',
      '</div>',
      '<div class="hud-right">',
      '<div class="hud-shard"><span class="shard-ico" aria-hidden="true"></span><b class="shard-num">0</b><span class="shard-label">碎片</span></div>',
      '</div>',
      '</div>',

      '<div class="combo hidden" aria-hidden="true">',
      '<div class="combo-num">0</div>',
      '<div class="combo-label">CHAIN <em>连击</em></div>',
      '<div class="combo-mult">×1</div>',
      '<div class="combo-pips"><i></i><i></i><i></i><i></i></div>',
      '</div>',

      '<div class="hud-left">',
      '<div class="xp-strip"><span class="lv">LV <b>1</b></span><div class="xp-track"><i></i></div><span class="xp-num">0/11</span></div>',
      '<div class="shield">',
      '<div class="shield-head"><span class="hud-kicker">SHIELD // 护盾</span><span class="shield-status">NOMINAL</span></div>',
      '<div class="shield-read"><b class="shield-num">100</b><span class="shield-max">/ 100</span></div>',
      '<div class="shield-track"><div class="shield-ghost"></div><div class="shield-fill"></div></div>',
      '<div class="shield-ruler" aria-hidden="true"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>',
      '</div>',
      '</div>',

      '<div class="mounts">',
      '<div class="mounts-label"><span>MOUNT</span><b class="mount-count">0/6</b></div>',
      '<div class="mount-row"></div>',
      '</div>',

      '<div class="lance">',
      '<div class="lance-head">LANCE<em>光矛</em></div>',
      '<div class="lance-body">',
      '<div class="lance-track"><div class="lance-fill"></div><div class="lance-grid" aria-hidden="true"></div><div class="lance-tip" aria-hidden="true"></div></div>',
      '<div class="lance-scale" aria-hidden="true"><span>100</span><span>75</span><span>50</span><span>25</span><span>0</span></div>',
      '</div>',
      '<div class="lance-read"><b>0</b><span>%</span></div>',
      '<div class="lance-ready">满蓄 READY</div>',
      '</div>',
    ].join('');

    this.bossBar = this.q<HTMLElement>(this.hud, '.boss');
    this.bossFill = this.q<HTMLElement>(this.hud, '.boss-fill');
    this.bossGhost = this.q<HTMLElement>(this.hud, '.boss-ghost');
    this.bossPhaseEl = this.q<HTMLElement>(this.hud, '.boss-phase');
    this.bossHpEl = this.q<HTMLElement>(this.hud, '.boss-hp');
    this.bossPips = Array.from(this.hud.querySelectorAll<HTMLElement>('.boss-pips i'));
    this.sectorId = this.q<HTMLElement>(this.hud, '.sector-id');
    this.threatPips = Array.from(this.hud.querySelectorAll<HTMLElement>('.sector-threat i'));
    this.timeEl = this.q<HTMLElement>(this.hud, '.timer-value');
    this.timerFill = this.q<HTMLElement>(this.hud, '.timer-fill');
    this.timerLabel = this.q<HTMLElement>(this.hud, '.timer-label');
    this.shieldPanel = this.q<HTMLElement>(this.hud, '.shield');
    this.shieldFill = this.q<HTMLElement>(this.hud, '.shield-fill');
    this.shieldGhost = this.q<HTMLElement>(this.hud, '.shield-ghost');
    this.shieldNum = this.q<HTMLElement>(this.hud, '.shield-num');
    this.shieldMax = this.q<HTMLElement>(this.hud, '.shield-max');
    this.shieldStatus = this.q<HTMLElement>(this.hud, '.shield-status');
    this.xpFill = this.q<HTMLElement>(this.hud, '.xp-track i');
    this.xpNum = this.q<HTMLElement>(this.hud, '.xp-num');
    this.lvNum = this.q<HTMLElement>(this.hud, '.xp-strip .lv b');
    this.lancePanel = this.q<HTMLElement>(this.hud, '.lance');
    this.lanceFill = this.q<HTMLElement>(this.hud, '.lance-fill');
    this.lanceRead = this.q<HTMLElement>(this.hud, '.lance-read b');
    this.slots = this.q<HTMLElement>(this.hud, '.mount-row');
    this.mountCount = this.q<HTMLElement>(this.hud, '.mount-count');
    this.combo = this.q<HTMLElement>(this.hud, '.combo');
    this.comboNum = this.q<HTMLElement>(this.hud, '.combo-num');
    this.comboMult = this.q<HTMLElement>(this.hud, '.combo-mult');
    this.comboPips = Array.from(this.hud.querySelectorAll<HTMLElement>('.combo-pips i'));
    this.shardEl = this.q<HTMLElement>(this.hud, '.shard-num');

    this.q<HTMLElement>(this.hud, '.boss-name').textContent = BOSS.name;
    const marks = this.hud.querySelectorAll<HTMLElement>('.boss-mark');
    if (marks[0]) marks[0].style.left = (BOSS.phase2 * 100).toFixed(2) + '%';
    if (marks[1]) marks[1].style.left = (BOSS.phase3 * 100).toFixed(2) + '%';

    this.renderSlots([], []);
  }

  private buildMenu(): void {
    // 固定种子星尘 / 雷达光点
    const rand = lcg(0x51a7c3);
    let stars = '';
    for (let i = 0; i < 56; i++) {
      const x = (rand() * 100).toFixed(2);
      const y = (rand() * 100).toFixed(2);
      const s = (0.8 + rand() * 1.6).toFixed(2);
      const d = (rand() * 7).toFixed(2);
      const dur = (2.6 + rand() * 4.6).toFixed(2);
      const o = (0.18 + rand() * 0.6).toFixed(2);
      stars +=
        '<i style="left:' + x + '%;top:' + y + '%;width:' + s + 'px;height:' + s + 'px;--d:' + d + 's;--dur:' + dur + 's;--o:' + o + '"></i>';
    }
    let blips = '';
    for (let i = 0; i < 7; i++) {
      const a = rand() * Math.PI * 2;
      const r = 0.16 + rand() * 0.3;
      const x = 50 + Math.cos(a) * r * 100;
      const y = 50 + Math.sin(a) * r * 100;
      blips +=
        '<i class="blip" style="left:' + x.toFixed(2) + '%;top:' + y.toFixed(2) + '%;--b:' + (rand() * 4).toFixed(2) + 's"></i>';
    }

    this.menu.innerHTML = [
      '<div class="menu-bg" aria-hidden="true">',
      '<div class="menu-nebula a"></div><div class="menu-nebula b"></div>',
      '<div class="menu-stars">' + stars + '</div>',
      '<div class="menu-grid"></div>',
      '<div class="menu-radar"><i class="radar-ring r1"></i><i class="radar-ring r2"></i><i class="radar-ring r3"></i>',
      '<i class="radar-cross"></i><i class="radar-sweep"></i>' + blips + '</div>',
      '<div class="menu-scan"></div>',
      '</div>',

      '<div class="menu-shell">',
      '<header class="menu-rail">',
      '<span class="rail-id">SSB-01 // TACTICAL CONSOLE</span>',
      '<span class="rail-mid">DEEP SPACE OPERATIONS</span>',
      '<span class="rail-link"><i class="led"></i>LINK STABLE</span>',
      '</header>',

      '<main class="menu-core">',
      '<span class="eyebrow">DEEP SPACE // SECTOR RUN</span>',
      '<h1 class="title">星际战舰</h1>',
      '<div class="title-rule"><span></span><b>SPACE BATTLESHIP</b><span></span></div>',
      '<p class="lede">三分钟，一条航程。<br />用走位、冲刺与一道金色光矛，穿过陨石、海盗与虫群。</p>',

      '<button class="btn primary launch" data-act="start" type="button">',
      '<span class="launch-scan" aria-hidden="true"></span>',
      '<span class="launch-ico" aria-hidden="true"><i></i><i></i><i></i></span>',
      '<span class="launch-text"><b>开始航程</b><em>ENTER TO LAUNCH</em></span>',
      '</button>',

      '<div class="menu-panels">',
      '<section class="m-panel">',
      '<h2>操作<em>CONTROLS</em></h2>',
      '<ul class="m-keys">',
      '<li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>八向机动</span></li>',
      '<li><kbd>SPACE</kbd><span>冲刺 · 无敌帧</span></li>',
      '<li><kbd>LMB</kbd><span>长按蓄力光矛</span></li>',
      '<li><kbd>ESC</kbd><span>暂停 / 继续</span></li>',
      '</ul>',
      '</section>',
      '<section class="m-panel">',
      '<h2>档案<em>ARCHIVE</em></h2>',
      '<div class="m-archive">',
      '<div><span>碎片</span><b id="menu-shards">0</b></div>',
      '<div><span>最佳</span><b id="menu-best">0:00</b></div>',
      '<div><span>出击</span><b id="menu-runs">0</b></div>',
      '<div><span>通关</span><b id="menu-wins">0</b></div>',
      '</div>',
      '</section>',
      '</div>',
      '</main>',

      '<footer class="menu-foot">',
      '<span>BUILD 2.0.0 // NEON-ORTHO</span>',
      '<span class="motto">「只控制走位、冲刺和光矛」</span>',
      '<span>RENDER: CANVAS + DOM</span>',
      '</footer>',
      '</div>',
    ].join('');
  }

  private buildChoice(): void {
    this.choiceWrap.innerHTML = [
      '<div class="choice-top">',
      '<span class="res-tag">LEVEL UP // 强化协议</span>',
      '<span class="choice-dilate"><i></i>TIME DILATED</span>',
      '</div>',
      '<div class="choice-head"><span class="eyebrow">SELECT MODULE</span><h2>选择强化</h2></div>',
      '<div class="cards" role="group" aria-label="强化三选一"></div>',
      '<div class="choice-hint"><span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 键盘选择</span><span>← → 切换 · 点击亦可</span></div>',
    ].join('');
  }

  private buildPause(): void {
    this.pause.innerHTML = [
      '<div class="pause-panel">',
      '<div class="pause-top"><span class="res-tag">PAUSED // 航程暂停</span><span class="pause-dot"><i></i>HOLD</span></div>',
      '<h2>暂 停</h2>',
      '<p class="pause-sub">世界降速 · 弹幕定帧 · 光矛蓄能保留</p>',
      '<div class="pause-keys">',
      '<span><kbd>WASD</kbd> 机动</span><span><kbd>SPACE</kbd> 冲刺</span>',
      '<span><kbd>LMB</kbd> 蓄力光矛</span><span><kbd>ESC</kbd> 继续</span>',
      '</div>',
      '<div class="pause-actions">',
      '<button class="btn primary" data-act="resume" type="button"><span>继续航程</span><kbd>ESC</kbd></button>',
      '<button class="btn ghost" data-act="quit" type="button">返回主菜单</button>',
      '</div>',
      '</div>',
    ].join('');
  }

  private bind(): void {
    this.menu.addEventListener('click', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest('[data-act="start"]')) this.emitter.emit('ui:start', {});
    });
    this.pause.addEventListener('click', (e) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (t.closest('[data-act="resume"]')) this.emitter.emit('ui:resume', {});
      if (t.closest('[data-act="quit"]')) this.emitter.emit('ui:quit', {});
    });

    window.addEventListener('keydown', (e) => this.onKey(e));

    this.emitter.on('toast', (p) => this.showToast(p.text, p.kind));
    this.emitter.on('hp:change', (p) => this.setShield(p.hp, p.max));
    this.emitter.on('energy:change', (p) => {
      this.energyTarget = Math.max(0, Math.min(1, p.energy / Math.max(1, p.max)));
    });
    this.emitter.on('xp:change', (p) => this.setXp(p.xp, p.next, p.level));
    this.emitter.on('combo:change', (p) => this.setCombo(p.combo, p.mult));
    this.emitter.on('wave:info', (p) => this.setWave(p.sector, p.timeLeft));
    this.emitter.on('boss:health', (p) => this.setBoss(p.hp, p.max, p.phase, p.visible));
    this.emitter.on('weapon:add', (p) => {
      const w = p.type as WeaponKey;
      if (this.lcache.indexOf(w) < 0 && this.lcache.length < 6) {
        this.lcache.push(w);
        this.levelCache.push(1);
      }
      this.lastSlots = '';
      this.renderSlots(this.lcache, this.levelCache);
    });
    this.emitter.on('weapon:up', (p) => {
      const w = p.type as WeaponKey;
      const i = this.lcache.indexOf(w);
      if (i >= 0) this.levelCache[i] = p.level;
      this.lastSlots = '';
      this.renderSlots(this.lcache, this.levelCache);
    });
  }

  private onKey(e: KeyboardEvent): void {
    if (this.phase !== 'choice') return;
    const digit = ['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'].indexOf(e.code);
    if (digit >= 0) {
      const opt = this.choices[digit % 3];
      if (opt) {
        e.preventDefault();
        this.pick(opt.id);
      }
      return;
    }
    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      const cards = Array.from(this.choiceWrap.querySelectorAll<HTMLElement>('.card'));
      if (!cards.length) return;
      e.preventDefault();
      const active = document.activeElement as HTMLElement | null;
      const idx = active ? cards.indexOf(active) : -1;
      const next = e.code === 'ArrowRight' ? (idx + 1) % cards.length : (idx - 1 + cards.length) % cards.length;
      cards[next].focus({ preventScroll: true });
      return;
    }
    if ((e.code === 'Enter' || e.code === 'Space') && !this.choiceWrap.contains(document.activeElement)) {
      const first = this.choices[0];
      if (first) {
        e.preventDefault();
        this.pick(first.id);
      }
    }
  }

  private pick(id: string): void {
    if (this.locked || this.phase !== 'choice') return;
    this.locked = true;
    window.setTimeout(() => {
      this.locked = false;
    }, 600);
    this.emitter.emit('ui:pick', { id });
  }

  // ------------------------------------------------------------- 对外方法

  showMenu(): void {
    this.phase = 'menu';
    document.body.dataset.phase = 'menu';
    delete document.body.dataset.alert;
    this.hideToast();
    this.menu.classList.remove('hidden');
    this.hud.classList.add('hidden');
    this.choiceWrap.classList.add('hidden');
    this.result.classList.add('hidden');
    this.pause.classList.add('hidden');
    this.updateMenuStats();
    this.resetHud();
  }

  showBattle(): void {
    this.phase = 'battle';
    document.body.dataset.phase = 'battle';
    delete document.body.dataset.alert;
    this.hideToast();
    this.menu.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.result.classList.add('hidden');
    this.choiceWrap.classList.add('hidden');
    this.pause.classList.add('hidden');
    this.combo.classList.add('hidden');
    this.setBoss(0, 1, 1, false);
    this.setWave(0, DIRECTOR.bossAt);
    this.shieldPanel.classList.remove('hurt', 'warn', 'low');
    this.shardEl.textContent = String(loadSave().shards);
    this.lastSlots = '';
    this.runStartBest = loadSave().best;
  }

  openChoices(options: ChoiceOption[]): void {
    this.phase = 'choice';
    this.locked = false;
    document.body.dataset.phase = 'choice';
    this.choices = options;
    const cards = this.q<HTMLElement>(this.choiceWrap, '.cards');
    window.clearTimeout(this.settleTimer);
    cards.classList.remove('settled');
    cards.innerHTML = '';
    options.forEach((o, i) => cards.append(this.buildCard(o, i)));
    // 入场动画兜底：即使动画未执行（限帧/合成异常），也能保证卡片可见
    this.settleTimer = window.setTimeout(() => cards.classList.add('settled'), 620);
    this.choiceWrap.classList.remove('hidden');
    this.hud.classList.remove('hidden');
    window.setTimeout(() => {
      const first = cards.querySelector<HTMLElement>('.card');
      if (first) first.focus({ preventScroll: true });
    }, 60);
  }

  closeChoices(): void {
    this.choiceWrap.classList.add('hidden');
    this.phase = 'battle';
    document.body.dataset.phase = 'battle';
  }

  showResult(victory: boolean, stats: RunStats, shards: number): void {
    this.phase = 'result';
    document.body.dataset.phase = 'result';
    delete document.body.dataset.alert;
    this.hideToast();
    this.hud.classList.add('hidden');
    this.choiceWrap.classList.add('hidden');
    this.pause.classList.add('hidden');
    this.menu.classList.add('hidden');

    const save = loadSave();
    const record = stats.time > 0 && Math.floor(stats.time) > this.runStartBest;
    const rows: string[][] = [
      ['存活', clock(stats.time)],
      ['击毁', String(stats.kills)],
      ['等级', 'LV ' + stats.level],
      ['最高连击', String(stats.maxCombo)],
      ['精英击破', String(stats.elites)],
      ['总伤害', kilo(stats.damageDealt)],
    ];
    let grid = '';
    for (const row of rows) {
      grid += '<div class="res-cell"><span>' + row[0] + '</span><b>' + row[1] + '</b></div>';
    }

    this.result.classList.remove('win', 'lose');
    this.result.classList.add(victory ? 'win' : 'lose');
    this.result.innerHTML = [
      '<div class="res-panel ' + (victory ? 'win' : 'lose') + '">',
      '<div class="res-top"><span class="res-tag">DEBRIEF // 战报</span>',
      '<span class="res-log"><i></i>RUN #' + Math.max(1, save.runs) + '</span></div>',

      '<div class="res-head">',
      '<div class="res-glyph">' + glyph(victory ? 'ship' : 'warn', 54) + '</div>',
      '<div class="res-titles">',
      '<span class="eyebrow">' + (victory ? 'SECTOR CLEARED' : 'SIGNAL LOST') + '</span>',
      '<h2>' + (victory ? '航程完成' : '信号中断') + '</h2>',
      '<p>' + (victory ? '碎星巨岩解体，星区恢复静默' : '舰体解体，黑匣子已回收') + '</p>',
      '</div>',
      '<div class="res-stamp">' + (victory ? 'CLEAR' : 'K.I.A.') + '</div>',
      '</div>',

      '<div class="res-grid">' + grid + '</div>',

      '<div class="res-ledger">',
      '<div class="ledger-main"><span>碎片入账 <em>SHARDS EARNED</em></span>',
      '<div class="ledger-num"><i>+</i><b class="earn">0</b>' +
        (record ? '<span class="res-record">NEW RECORD</span>' : '') +
        '</div>',
      '</div>',
      '<div class="ledger-side">',
      '<div><span>库存</span><b>' + save.shards + '</b></div>',
      '<div><span>最佳</span><b>' + clock(save.best) + '</b></div>',
      '<div><span>通关</span><b>' + save.wins + '</b></div>',
      '</div>',
      '</div>',

      '<div class="res-actions">',
      '<button class="btn primary" data-act="retry" type="button"><span>再来一局</span><kbd>ENTER</kbd></button>',
      '<button class="btn ghost" data-act="menu" type="button">返回主菜单</button>',
      '</div>',
      '<div class="res-foot"><span>SHIP LOG // LOCAL ARCHIVE</span><span>碎片已写入本地存档</span></div>',
      '</div>',
    ].join('');

    this.result.classList.remove('hidden');

    this.q<HTMLElement>(this.result, '[data-act="retry"]').addEventListener('click', () => {
      this.emitter.emit('ui:retry', {});
    });
    this.q<HTMLElement>(this.result, '[data-act="menu"]').addEventListener('click', () => {
      this.emitter.emit('ui:quit', {});
    });

    this.countUp(this.q<HTMLElement>(this.result, '.earn'), shards, 1000);
  }

  setPaused(p: boolean): void {
    this.pause.classList.toggle('hidden', !p);
    this.phase = p ? 'paused' : 'battle';
    document.body.dataset.phase = this.phase;
  }

  showToast(text: string, kind: 'info' | 'good' | 'warn' = 'info'): void {
    this.toast.textContent = text;
    this.toast.className = 'toast show ' + kind;
    window.clearTimeout(this.toastHide);
    this.toastHide = window.setTimeout(() => {
      this.toast.className = 'toast ' + kind;
    }, 2300);
  }

  private hideToast(): void {
    window.clearTimeout(this.toastHide);
    this.toast.textContent = '';
    this.toast.className = 'toast';
  }

  update(dt: number, weapons: WeaponKey[], levels: number[]): void {
    // 光矛充能：向目标值缓动，避免 120Hz 事件把 DOM 写爆
    const k = Math.min(1, Math.max(0, dt * 20));
    this.energyShown += (this.energyTarget - this.energyShown) * k;
    if (Math.abs(this.energyTarget - this.energyShown) < 0.002) this.energyShown = this.energyTarget;

    const pct = Math.round(this.energyShown * 100);
    if (pct !== this.energyPct) {
      this.energyPct = pct;
      this.lanceFill.style.transform = 'scaleY(' + this.energyShown.toFixed(3) + ')';
      this.lancePanel.style.setProperty('--e', this.energyShown.toFixed(3));
      this.lanceRead.textContent = String(pct);
      const full = this.energyShown >= 0.995;
      if (full !== this.lanceFull) {
        this.lanceFull = full;
        this.lancePanel.classList.toggle('full', full);
        if (full) document.body.dataset.lance = 'ready';
        else delete document.body.dataset.lance;
      }
    }

    // 挂载槽只在变化时重建
    const key = weapons.map((w, i) => w + ':' + (levels[i] ?? 1)).join('|');
    if (key !== this.lastSlots) {
      this.lastSlots = key;
      this.lcache = weapons.slice();
      this.levelCache = levels.slice();
      this.renderSlots(this.lcache, this.levelCache);
    }
  }

  // --------------------------------------------------------------- 内部渲染

  private buildCard(o: ChoiceOption, i: number): HTMLButtonElement {
    const r = RARITY[o.rarity];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card ' + o.rarity;
    card.dataset.id = o.id;
    card.style.setProperty('--rc', r.color);
    card.style.setProperty('--rc-soft', hexA(r.color, 0.16));
    card.style.setProperty('--rc-line', hexA(r.color, 0.45));
    card.style.setProperty('--delay', String(i * 70) + 'ms');
    card.title = r.cn + ' · ' + o.name;
    card.innerHTML = [
      '<span class="card-beam" aria-hidden="true"></span>',
      '<span class="card-sweep" aria-hidden="true"></span>',
      '<span class="card-wm" aria-hidden="true">0' + (i + 1) + '</span>',
      '<header class="card-head">',
      '<span class="card-kind">' + KIND[o.kind].en + '</span>',
      '<span class="card-rarity">' + r.label + '</span>',
      '</header>',
      '<div class="card-glyph"><span class="glyph-ring" aria-hidden="true"></span><span class="glyph-slot"></span></div>',
      '<h3 class="card-name"></h3>',
      '<p class="card-desc"></p>',
      '<div class="card-spec"><span>TIER</span><span class="spec-pips">' +
        '<i class="on"></i>' +
        '<i class="' + (o.rarity === 'rare' || o.rarity === 'epic' ? 'on' : '') + '"></i>' +
        '<i class="' + (o.rarity === 'epic' ? 'on' : '') + '"></i>' +
        '</span><em>' + r.cn + '</em></div>',
      '<footer class="card-foot"><span class="card-tag">' + KIND[o.kind].cn + '</span>',
      '<span class="card-key" aria-hidden="true"><kbd>' + (i + 1) + '</kbd></span></footer>',
    ].join('');
    this.q<HTMLElement>(card, '.glyph-slot').innerHTML = glyph(o.icon, 34);
    this.q<HTMLElement>(card, '.card-name').textContent = o.name;
    this.q<HTMLElement>(card, '.card-desc').textContent = o.desc;
    card.addEventListener('click', () => this.pick(o.id));
    card.addEventListener('pointerenter', () => this.emitter.emit('sfx', { name: 'ui_hover' }));
    return card;
  }

  private renderSlots(weapons: WeaponKey[], levels: number[]): void {
    let html = '';
    for (let i = 0; i < 6; i++) {
      const w = weapons[i];
      if (w) {
        const def = WEAPONS[w];
        const lv = Math.max(1, Math.min(5, levels[i] ?? 1));
        let pips = '';
        for (let k = 0; k < 5; k++) pips += '<i class="' + (k < lv ? 'on' : '') + '"></i>';
        html +=
          '<div class="mount filled" title="' + def.name + ' · LV' + lv + '" style="--c:' + def.color +
          ';--c-dim:' + hexA(def.color, 0.2) + ';--c-glow:' + hexA(def.color, 0.42) + '">' +
          '<span class="mount-frame" aria-hidden="true"></span>' +
          '<span class="mount-glyph">' + glyph(w, 20) + '</span>' +
          '<span class="mount-meta"><span class="pips">' + pips + '</span><em>LV' + lv + '</em></span>' +
          '</div>';
      } else {
        html += '<div class="mount empty"><span class="mount-frame" aria-hidden="true"></span><span class="mount-plus" aria-hidden="true"></span></div>';
      }
    }
    this.slots.innerHTML = html;
    this.mountCount.textContent = weapons.length + '/6';
  }

  private setShield(hp: number, max: number): void {
    const m = Math.max(1, max);
    const k = Math.max(0, Math.min(1, hp / m));
    const pct = (k * 100).toFixed(2) + '%';
    this.shieldFill.style.width = pct;
    this.shieldGhost.style.width = pct;
    this.shieldNum.textContent = String(Math.max(0, Math.ceil(hp)));
    this.shieldMax.textContent = '/ ' + Math.round(m);
    const low = k <= 0.3;
    const mid = k <= 0.6;
    this.shieldPanel.classList.toggle('low', low);
    this.shieldPanel.classList.toggle('warn', mid && !low);
    this.shieldStatus.textContent = low ? 'CRITICAL' : mid ? 'DAMAGED' : 'NOMINAL';
    if (low) document.body.dataset.alert = 'shield';
    else delete document.body.dataset.alert;
    if (this.prevHp >= 0 && hp < this.prevHp - 0.4) this.hurtFlash();
    this.prevHp = hp;
  }

  private hurtFlash(): void {
    this.shieldPanel.classList.remove('hurt');
    void this.shieldPanel.offsetWidth;
    this.shieldPanel.classList.add('hurt');
    window.clearTimeout(this.hurtTimer);
    this.hurtTimer = window.setTimeout(() => this.shieldPanel.classList.remove('hurt'), 320);
  }

  private setXp(xp: number, next: number, level: number): void {
    const k = Math.max(0, Math.min(1, xp / Math.max(1, next)));
    this.xpFill.style.width = (k * 100).toFixed(1) + '%';
    this.xpNum.textContent = Math.floor(xp) + '/' + Math.round(next);
    this.lvNum.textContent = String(level);
  }

  private setWave(sector: number, timeLeft: number): void {
    const id = Math.max(0, sector) + 1;
    this.sectorId.textContent = String(id).padStart(2, '0');
    for (let i = 0; i < this.threatPips.length; i++) {
      this.threatPips[i].classList.toggle('on', i <= sector);
    }
    const s = Math.max(0, timeLeft);
    this.timeEl.textContent = clock(s);
    const prog = Math.max(0, Math.min(1, 1 - s / DIRECTOR.bossAt));
    this.timerFill.style.width = (prog * 100).toFixed(1) + '%';
    this.timeEl.classList.toggle('urgent', s <= 10 && s > 0);
    this.timerLabel.textContent = s <= 0 ? 'BOSS ENGAGED' : 'TO BOSS';
  }

  private setBoss(hp: number, max: number, phase: number, visible: boolean): void {
    this.bossBar.classList.toggle('hidden', !visible);
    if (!visible) {
      this.bossPhase = 0;
      return;
    }
    const k = Math.max(0, Math.min(1, hp / Math.max(1, max)));
    const pct = (k * 100).toFixed(2) + '%';
    this.bossFill.style.width = pct;
    this.bossGhost.style.width = pct;
    this.bossHpEl.textContent = Math.ceil(k * 100) + '%';
    const ph = Math.max(1, Math.min(3, Math.round(phase)));
    const label = ['I', 'II', 'III'][ph - 1];
    this.bossPhaseEl.textContent = 'PHASE ' + label;
    for (let i = 0; i < this.bossPips.length; i++) this.bossPips[i].classList.toggle('on', i < ph);
    this.bossBar.classList.toggle('low', k <= BOSS.phase3);
    if (this.bossPhase !== 0 && ph !== this.bossPhase) {
      this.bossBar.classList.remove('shift');
      void this.bossBar.offsetWidth;
      this.bossBar.classList.add('shift');
      window.clearTimeout(this.phaseTimer);
      this.phaseTimer = window.setTimeout(() => this.bossBar.classList.remove('shift'), 520);
    }
    this.bossPhase = ph;
  }

  private setCombo(combo: number, mult: number): void {
    if (combo <= 0) {
      this.combo.classList.add('hidden');
      this.comboNum.textContent = '0';
      return;
    }
    this.combo.classList.remove('hidden');
    const m = Math.max(1, Math.round(mult));
    this.comboMult.textContent = '×' + m;
    for (let i = 0; i < this.comboPips.length; i++) this.comboPips[i].classList.toggle('on', i < m);
    this.countUp(this.comboNum, combo, 260);
    this.combo.classList.remove('bump');
    void this.combo.offsetWidth;
    this.combo.classList.add('bump');
  }

  private countUp(el: HTMLElement, value: number, ms: number): void {
    if (this.countRaf) cancelAnimationFrame(this.countRaf);
    const v = Math.max(0, Math.round(value));
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || ms <= 0) {
      el.textContent = String(v);
      return;
    }
    const start = performance.now();
    const tick = (now: number): void => {
      const t = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(v * e));
      if (t < 1) {
        this.countRaf = requestAnimationFrame(tick);
      } else {
        el.textContent = String(v);
        this.countRaf = 0;
      }
    };
    el.textContent = '0';
    this.countRaf = requestAnimationFrame(tick);
  }

  private updateMenuStats(): void {
    const save = loadSave();
    const put = (id: string, text: string): void => {
      const el = this.menu.querySelector<HTMLElement>('#' + id);
      if (el) el.textContent = text;
    };
    put('menu-shards', String(save.shards));
    put('menu-best', clock(save.best));
    put('menu-runs', String(save.runs));
    put('menu-wins', String(save.wins));
  }

  private resetHud(): void {
    this.energyTarget = 0;
    this.energyShown = 0;
    this.energyPct = -1;
    this.lanceFull = false;
    this.lancePanel.classList.remove('full');
    delete document.body.dataset.lance;
    this.applyEnergy();
    this.setShield(100, 100);
    this.prevHp = 100;
    this.setXp(0, xpForLevel(1), 1);
    this.setWave(0, DIRECTOR.bossAt);
    this.setBoss(0, 1, 1, false);
    this.combo.classList.add('hidden');
    this.comboNum.textContent = '0';
    this.shieldPanel.classList.remove('hurt', 'warn', 'low');
  }

  private applyEnergy(): void {
    const k = this.energyShown;
    this.lanceFill.style.transform = 'scaleY(' + k.toFixed(3) + ')';
    this.lancePanel.style.setProperty('--e', k.toFixed(3));
    this.lanceRead.textContent = String(Math.round(k * 100));
    this.energyPct = Math.round(k * 100);
  }
}
