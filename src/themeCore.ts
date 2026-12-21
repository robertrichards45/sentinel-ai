/** App color themes and the Home quick-action order (pure, unit-tested). The orb keeps its own colors. */
export type Palette = { id: string; name: string; primary: string; secondary: string; soft: string; text: string; focus: string };
export const PALETTES: Palette[] = [
  { id: 'violet', name: 'Violet (default)', primary: '#8C6BFF', secondary: '#59D8FF', soft: 'rgba(140,107,255,0.18)', text: '#DFD5FF', focus: '#8073AA' },
  { id: 'cyan', name: 'Arc blue', primary: '#3FB8FF', secondary: '#7CF3FF', soft: 'rgba(63,184,255,0.18)', text: '#CDEFFF', focus: '#4C86A8' },
  { id: 'emerald', name: 'Emerald', primary: '#2FD39A', secondary: '#9BF5C9', soft: 'rgba(47,211,154,0.18)', text: '#CFF8E6', focus: '#3E8F72' },
  { id: 'crimson', name: 'Crimson', primary: '#FF4D6D', secondary: '#FF9FB0', soft: 'rgba(255,77,109,0.18)', text: '#FFD6DE', focus: '#A0505E' },
  { id: 'gold', name: 'Gold', primary: '#F5B83D', secondary: '#FFE29A', soft: 'rgba(245,184,61,0.18)', text: '#FFEFC9', focus: '#A08043' },
  { id: 'steel', name: 'Steel', primary: '#8FA3BF', secondary: '#C9D6E8', soft: 'rgba(143,163,191,0.18)', text: '#E3EAF4', focus: '#6E7F96' },
];
export const paletteFor = (id?: string) => PALETTES.find((p) => p.id === id) ?? PALETTES[0];
const HEX = /^#[0-9a-f]{6}$/i;
/** A custom primary color ("#RRGGBB") builds a palette around it. */
export function customPalette(primary: string): Palette | null {
  if (!HEX.test(primary)) return null;
  const n = parseInt(primary.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const mix = (t: number) => '#' + [r, g, b].map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0')).join('');
  return { id: 'custom', name: 'Custom', primary, secondary: mix(0.45), soft: `rgba(${r},${g},${b},0.18)`, text: mix(0.8), focus: mix(0.2) };
}

export const HOME_ACTIONS = ['roster', 'library', 'forms', 'briefing', 'shiftreport', 'hours', 'activity', 'pcfiles', 'plan', 'memory', 'media', 'contacts', 'comms', 'phone'] as const;
export type HomeAction = (typeof HOME_ACTIONS)[number];
/** Saved order, with unknown ids dropped, hidden ones removed and any new actions appended at the end. */
export function actionOrder(saved?: string[], hidden: string[] = []): HomeAction[] {
  const known = new Set<string>(HOME_ACTIONS);
  const order = (saved ?? []).filter((x, i, a) => known.has(x) && a.indexOf(x) === i) as HomeAction[];
  for (const a of HOME_ACTIONS) if (!order.includes(a)) order.push(a);
  return order.filter((a) => !hidden.includes(a));
}
export function moveAction(order: string[], id: string, delta: -1 | 1): string[] {
  const i = order.indexOf(id), j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order]; [next[i], next[j]] = [next[j], next[i]]; return next;
}
