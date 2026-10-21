// ============================================================
// ui/shop.ts — 补给站（订阅 'shop:open' {balance, choices}，与三选一共用 #overlay）
// 3 张购买卡 + 星尘余额 + 价格；购买 → emit 'ui:choiceSelected' {optionId} + 标记已售；
// 余额不足禁购（.sold）；全部售罄或点"离开" → emit 'choice:closed' 关闭。
// ============================================================
import type { ChoiceOption, EventBus } from '../core/contracts';
import { createEl } from './common';

export function createShop(overlay: HTMLElement, events: EventBus): void {
  let bal = 0;
  let opts: ChoiceOption[] = [];
  const sold = new Set<string>();
  const hide = (): void => { overlay.style.display = 'none'; };

  const buildCard = (o: ChoiceOption, b: number): HTMLElement => {
    const isSold = sold.has(o.id);
    const affordable = o.price === undefined || o.price <= b;
    const card = createEl('div', `card shop${isSold || !affordable ? ' sold' : ''}`);
    const icon = createEl('div', 'icon', o.kind === 'repair' ? '修' : '购');
    const name = createEl('div', 'name', o.name);
    const desc = createEl('div', 'desc', o.desc);
    const price = createEl('div', 'price', `✦ ${o.price ?? 0}`);
    if (!affordable) price.classList.add('insufficient');
    card.append(icon, name, desc, price);
    if (!isSold && affordable) {
      card.addEventListener('click', () => {
        sold.add(o.id);
        if (o.price !== undefined) bal = Math.max(0, bal - o.price);
        render();
        if (sold.size >= opts.length) { events.emit('choice:closed', {}); hide(); }
      });
    }
    return card;
  };

  const render = (): void => {
    const title = createEl('div', 'ov-title', '补给站');
    const balanceEl = createEl('div', 'balance', `星尘 ×${bal}`);
    const row = createEl('div');
    row.id = 'choices';
    row.append(...opts.map((o) => buildCard(o, bal)));
    const leave = createEl('button', 'btn secondary', '离 开');
    leave.addEventListener('click', () => { events.emit('choice:closed', {}); hide(); });
    const bottom = createEl('div', 'bottom');
    bottom.appendChild(leave);
    overlay.replaceChildren(title, balanceEl, row, bottom);
  };

  events.on('shop:open', (e) => {
    bal = e.balance;
    opts = e.choices;
    sold.clear();
    overlay.style.display = 'flex';
    render();
  });
  events.on('choice:closed', hide);
}
