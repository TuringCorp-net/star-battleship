// 色板：深海声呐 / 蓝图。全场唯一暖色是主炮金 #FFC24B。
// 规则：所有发光只有冷色（青/骨白/紫/酸绿）；岩石是暖灰但**不自发光**。
export const C = {
  void: '#05070C',
  nebulaDark: '#0B1A2A',
  nebulaMid: '#12303F',
  cyan: '#7FE3FF',
  cyanDim: '#2E6F8E',
  bone: '#D8E6F0',
  steel: '#5C7688',
  ink: '#0A1016',
  gold: '#FFC24B',
  goldDeep: '#FF8A1E',
  pirate: '#FF3B6B',
  pirateDeep: '#8C1030',
  swarm: '#8CFF5A',
  swarmDeep: '#7A4BFF',
  rock: '#6B5A4E',
  rockDeep: '#2B2320',
  danger: '#FF2D55',
  white: '#FFFFFF',
  violet: '#B98CFF',
  pink: '#FF9BD2',
  green: '#8CFFB0',

  // ---- 舰体分层（暗填充 + 亮边）----
  hullDeep: '#101E28',
  hullFill: '#2A4252',
  hullPlate: '#34505F',
  hullLit: '#3E5E6E',
  rim: '#6E93A6',
  rimDim: '#4F7386',

  // ---- 敌人家族填充 ----
  rockFill: '#3A2D24',
  rockPlate: '#4B3B2E',
  rockEdge: '#B39A85',
  pirateFill: '#4A1A2A',
  piratePlate: '#6A2038',
  pirateLit: '#FF8AA2',
  swarmFill: '#2C4A30',
  swarmPlate: '#3A5A38',
  swarmCore: '#B6FF7A',

  // ---- Boss ----
  bossFill: '#2A1D17',
  bossPlate: '#38261D',
  bossEdge: '#B08E77',
  bossCrack: '#BFF4FF',

  // ---- 背景 ----
  spaceTop: '#212B35',
  spaceBottom: '#151D27',
  starDim: '#8FB6CC',
  starCool: '#B9E6FF',
  starWarm: '#E8F4FF',
} as const;

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

export function rgbToCss(r: number, g: number, b: number, a = 1): string {
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
}

/** 颜色乘亮度（用于受击闪白、暗部） */
export function shade(hex: string, k: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToCss(Math.min(1, r * k), Math.min(1, g * k), Math.min(1, b * k));
}
