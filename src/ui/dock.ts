// 船坞：用碎片购买永久强化（自注入样式，不碰 index.css）
import { META_UPGRADES } from '../data/balance';
import { loadSave, writeSave } from '../meta/save';
import type { Emitter } from '../core/events';

const STYLE_ID = 'dock-style';

export class Dock {
  private root: HTMLDivElement;
  private btn: HTMLButtonElement;
  private open = false;

  constructor(private emitter: Emitter, private onChange: () => void) {
    this.injectStyle();

    this.btn = document.createElement('button');
    this.btn.className = 'dock-btn';
    this.btn.innerHTML = '<span class="dock-btn-ico">◈</span><span>船坞</span><span class="dock-btn-sub">DOCK</span>';
    this.btn.addEventListener('click', () => this.toggle());
    document.getElementById('ui-root')!.appendChild(this.btn);

    this.root = document.createElement('div');
    this.root.className = 'dock hidden';
    this.root.innerHTML = '<div class="dock-panel"><div class="dock-head"><div><div class="dock-eyebrow">PERMANENT UPGRADES</div><h2>船坞</h2></div><div class="dock-shards">碎片 <b>0</b></div></div><div class="dock-list"></div><div class="dock-foot"><span>局外强化永久生效，每局开始自动装配</span><button class="dock-close">关闭 · ESC</button></div></div>';
    document.getElementById('ui-root')!.appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.toggle();
    });
    this.root.querySelector('.dock-close')!.addEventListener('click', () => this.toggle());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.open) this.toggle();
    });
  }

  setVisibleMenu(visible: boolean): void {
    this.btn.classList.toggle('hidden', !visible);
    if (!visible && this.open) this.toggle();
  }

  private toggle(): void {
    this.open = !this.open;
    this.root.classList.toggle('hidden', !this.open);
    if (this.open) this.render();
    this.emitter.emit('sfx', { name: 'ui_click' });
  }

  private render(): void {
    const save = loadSave();
    (this.root.querySelector('.dock-shards b') as HTMLElement).textContent = String(save.shards);
    const list = this.root.querySelector('.dock-list') as HTMLElement;
    list.innerHTML = '';
    for (const up of META_UPGRADES) {
      const lvl = save.upgrades[up.id] ?? 0;
      const maxed = lvl >= up.max;
      const cost = maxed ? 0 : up.cost[Math.min(lvl, up.cost.length - 1)];
      const row = document.createElement('div');
      row.className = 'dock-row' + (maxed ? ' maxed' : '');
      const pips = Array.from({ length: up.max }, (_, i) => '<i class="' + (i < lvl ? 'on' : '') + '"></i>').join('');
      row.innerHTML = `<div class="dock-info"><div class="dock-name">${up.name}<span class="dock-pips">${pips}</span></div><div class="dock-desc">${up.desc}</div></div><button class="dock-buy" ${maxed || save.shards < cost ? 'disabled' : ''}>${maxed ? '已满级' : '◈ ' + cost}</button>`;
      if (!maxed) {
        row.querySelector('.dock-buy')!.addEventListener('click', () => this.buy(up.id, cost));
      }
      list.appendChild(row);
    }
  }

  private buy(id: string, cost: number): void {
    const save = loadSave();
    if (save.shards < cost) return;
    save.shards -= cost;
    save.upgrades[id] = (save.upgrades[id] ?? 0) + 1;
    writeSave(save);
    this.emitter.emit('sfx', { name: 'pick_card' });
    this.render();
    this.onChange();
  }

  private injectStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
.dock-btn {
  position: fixed; right: 26px; bottom: 26px; z-index: 30; display: flex; align-items: center; gap: 8px;
  background: rgba(10,18,26,.78); border: 1px solid rgba(255,194,75,.35); color: #ffe6b0;
  padding: 10px 16px; font-family: ui-monospace, monospace; font-size: 12px; letter-spacing: .18em; cursor: pointer;
  transition: border-color .15s, box-shadow .2s, background .15s;
}
.dock-btn:hover { border-color: #ffc24b; box-shadow: 0 0 26px rgba(255,194,75,.22); background: rgba(30,22,8,.85); }
.dock-btn-ico { color: #ffc24b; }
.dock-btn-sub { color: rgba(255,194,75,.5); font-size: 9px; letter-spacing: .28em; }
.dock { position: fixed; inset: 0; z-index: 40; background: rgba(3,6,10,.82); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; }
.dock-panel { width: min(680px, 92vw); background: rgba(8,15,22,.96); border: 1px solid rgba(127,227,255,.25); padding: 26px 28px 20px; }
.dock-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid rgba(127,227,255,.15); padding-bottom: 16px; margin-bottom: 8px; }
.dock-eyebrow { font-family: ui-monospace, monospace; font-size: 9px; letter-spacing: .3em; color: rgba(127,227,255,.55); }
.dock-head h2 { margin: 6px 0 0; font-size: 26px; letter-spacing: .3em; font-weight: 500; color: #eaf7ff; }
.dock-shards { font-family: ui-monospace, monospace; font-size: 12px; color: #6d8598; letter-spacing: .12em; }
.dock-shards b { color: #ffc24b; font-size: 18px; margin-left: 6px; }
.dock-list { display: flex; flex-direction: column; }
.dock-row { display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 13px 4px; border-bottom: 1px solid rgba(127,227,255,.08); }
.dock-row.maxed { opacity: .5; }
.dock-name { font-size: 14px; color: #d8e6f0; display: flex; align-items: center; gap: 12px; }
.dock-pips { display: inline-flex; gap: 4px; }
.dock-pips i { width: 14px; height: 4px; background: rgba(127,227,255,.15); display: inline-block; }
.dock-pips i.on { background: #7fe3ff; box-shadow: 0 0 8px rgba(127,227,255,.6); }
.dock-desc { font-size: 12px; color: #6d8598; margin-top: 5px; }
.dock-buy { min-width: 92px; padding: 8px 12px; background: rgba(255,194,75,.08); border: 1px solid rgba(255,194,75,.4); color: #ffc24b; font-family: ui-monospace, monospace; font-size: 12px; letter-spacing: .1em; cursor: pointer; transition: background .15s, box-shadow .2s; }
.dock-buy:hover:not(:disabled) { background: rgba(255,194,75,.18); box-shadow: 0 0 20px rgba(255,194,75,.2); }
.dock-buy:disabled { opacity: .35; cursor: default; border-color: rgba(127,227,255,.15); color: #6d8598; background: transparent; }
.dock-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 16px; font-size: 11px; color: #4c6376; }
.dock-close { background: transparent; border: 1px solid rgba(127,227,255,.2); color: #8fa9bb; padding: 7px 14px; font-family: ui-monospace, monospace; font-size: 11px; letter-spacing: .14em; cursor: pointer; }
.dock-close:hover { border-color: rgba(127,227,255,.45); color: #d8e6f0; }
`;
    document.head.appendChild(style);
  }
}
