// ============================================================
// ui/choices.ts — 三选一卡片（订阅 'choice:open'，与补给站共用 #overlay）
// 卡片稀有度边框：白 common / 紫 phase / 青 turret / 绿 ship（index.css .card.*）
// 点击卡片 → emit 'ui:choiceSelected' {optionId} + 关闭；'choice:closed' 同步关闭。
// ============================================================
import type { ChoiceOption, EventBus } from '../core/contracts';
import { createEl, TURRET_UI } from './common';

const GLYPHS: Record<string, string> = { turret: '炮', skill: '技', ship: '强', shop: '购', repair: '修' };

export function createChoices(overlay: HTMLElement, events: EventBus): void {
  const hide = (): void => { overlay.style.display = 'none'; };

  const iconText = (o: ChoiceOption): string => {
    if (o.kind === 'turret' && o.turretType) return TURRET_UI[o.turretType].glyph;
    if (o.kind === 'skill') return o.rarity === 'phase' ? '阶' : '技';
    return GLYPHS[o.kind] ?? '?';
  };

  const buildCard = (o: ChoiceOption): HTMLElement => {
    const card = createEl('div', `card ${o.rarity}`);
    const icon = createEl('div', 'icon', iconText(o));
    const name = createEl('div', 'name', o.name);
    const desc = createEl('div', 'desc', o.desc);
    card.append(icon, name, desc);
    if (o.rarity === 'phase') card.appendChild(createEl('span', 'badge', '阶段'));
    card.addEventListener('click', () => {
      events.emit('ui:choiceSelected', { optionId: o.id });
      hide();
    });
    return card;
  };

  events.on('choice:open', ({ choices, reason }) => {
    const title = createEl('div', 'ov-title',
      reason === 'guarantee' ? '新炮塔保底 · 三选一'
        : reason.startsWith('level:') ? `升级 · 第 ${reason.slice(6)} 级` : '三选一');
    const row = createEl('div');
    row.id = 'choices';
    row.append(...choices.map(buildCard));
    overlay.replaceChildren(title, row);
    overlay.style.display = 'flex';
  });
  events.on('choice:closed', hide);
}
