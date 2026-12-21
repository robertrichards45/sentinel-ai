/**
 * Pure validated structured-response card model for Alice's conversation feed.
 * Zero React Native imports and zero arbitrary HTML/JS execution.
 */

export type ConversationalCardKind =
  | 'roster'
  | 'calendar'
  | 'meeting_minutes'
  | 'assignments'
  | 'search_results'
  | 'command_center'
  | 'device_status'
  | 'document_preview';

export type CardActionType =
  | 'call'
  | 'text'
  | 'open_roster'
  | 'track_items'
  | 'export_meeting'
  | 'open_files';

export interface CardAction {
  label: string;
  actionType: CardActionType;
  payload?: Record<string, string>;
}

export interface CardRow {
  id: string;
  cells: string[];
  badge?: string;
  actions?: CardAction[];
}

export interface CardSection {
  heading: string;
  items: string[];
}

export interface ConversationalCard {
  id: string;
  kind: ConversationalCardKind;
  title: string;
  subtitle?: string;
  badge?: string;
  createdAt: number;
  columns?: string[];
  rows?: CardRow[];
  sections?: CardSection[];
  actions?: CardAction[];
}

const VALID_KINDS = new Set<ConversationalCardKind>([
  'roster',
  'calendar',
  'meeting_minutes',
  'assignments',
  'search_results',
  'command_center',
  'device_status',
  'document_preview',
]);

const VALID_ACTIONS = new Set<CardActionType>([
  'call',
  'text',
  'open_roster',
  'track_items',
  'export_meeting',
  'open_files',
]);

function sanitizeCardAction(a: unknown): CardAction | null {
  if (!a || typeof a !== 'object') return null;
  const raw = a as Record<string, unknown>;
  if (typeof raw.label !== 'string' || !raw.label.trim()) return null;
  if (!VALID_ACTIONS.has(raw.actionType as CardActionType)) return null;
  const payload: Record<string, string> = {};
  if (raw.payload && typeof raw.payload === 'object') {
    for (const [k, v] of Object.entries(raw.payload as Record<string, unknown>)) {
      if (typeof v === 'string' && v.length <= 300) payload[k.slice(0, 40)] = v;
    }
  }
  return {
    label: raw.label.trim().slice(0, 40),
    actionType: raw.actionType as CardActionType,
    ...(Object.keys(payload).length ? { payload } : {}),
  };
}

export function validateConversationalCard(raw: unknown): ConversationalCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!VALID_KINDS.has(r.kind as ConversationalCardKind)) return null;
  if (typeof r.title !== 'string' || !r.title.trim()) return null;

  const columns = Array.isArray(r.columns)
    ? r.columns.filter((c): c is string => typeof c === 'string').map((c) => c.slice(0, 60)).slice(0, 8)
    : undefined;

  const rows: CardRow[] | undefined = Array.isArray(r.rows)
    ? r.rows
        .slice(0, 40)
        .map((row, idx): CardRow | null => {
          if (!row || typeof row !== 'object') return null;
          const rw = row as Record<string, unknown>;
          const cells = Array.isArray(rw.cells)
            ? rw.cells.map((c) => String(c ?? '').slice(0, 160)).slice(0, 8)
            : [];
          const actions = Array.isArray(rw.actions)
            ? rw.actions.map(sanitizeCardAction).filter((x): x is CardAction => x !== null).slice(0, 3)
            : undefined;
          return {
            id: typeof rw.id === 'string' && rw.id ? rw.id.slice(0, 60) : `row-${idx}`,
            cells,
            ...(typeof rw.badge === 'string' && rw.badge ? { badge: rw.badge.slice(0, 30) } : {}),
            ...(actions?.length ? { actions } : {}),
          };
        })
        .filter((x): x is CardRow => x !== null)
    : undefined;

  const sections: CardSection[] | undefined = Array.isArray(r.sections)
    ? r.sections
        .slice(0, 10)
        .map((sec): CardSection | null => {
          if (!sec || typeof sec !== 'object') return null;
          const s = sec as Record<string, unknown>;
          if (typeof s.heading !== 'string' || !s.heading.trim()) return null;
          const items = Array.isArray(s.items)
            ? s.items.map((it) => String(it ?? '').slice(0, 240)).filter(Boolean).slice(0, 20)
            : [];
          return { heading: s.heading.trim().slice(0, 80), items };
        })
        .filter((x): x is CardSection => x !== null)
    : undefined;

  const actions = Array.isArray(r.actions)
    ? r.actions.map(sanitizeCardAction).filter((x): x is CardAction => x !== null).slice(0, 4)
    : undefined;

  return {
    id: typeof r.id === 'string' && r.id ? r.id.slice(0, 60) : `card-${Date.now()}`,
    kind: r.kind as ConversationalCardKind,
    title: r.title.trim().slice(0, 120),
    ...(typeof r.subtitle === 'string' && r.subtitle.trim() ? { subtitle: r.subtitle.trim().slice(0, 160) } : {}),
    ...(typeof r.badge === 'string' && r.badge.trim() ? { badge: r.badge.trim().slice(0, 40) } : {}),
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
    ...(columns?.length ? { columns } : {}),
    ...(rows?.length ? { rows } : {}),
    ...(sections?.length ? { sections } : {}),
    ...(actions?.length ? { actions } : {}),
  };
}

const cardBuffer: ConversationalCard[] = [];
const cardListeners = new Set<(card: ConversationalCard) => void>();

export function pushConversationalCard(raw: unknown): ConversationalCard | null {
  const valid = validateConversationalCard(raw);
  if (!valid) return null;
  cardBuffer.push(valid);
  if (cardBuffer.length > 20) cardBuffer.shift();
  for (const fn of cardListeners) {
    try { fn(valid); } catch {}
  }
  return valid;
}

export function recentConversationalCards(): ConversationalCard[] {
  return [...cardBuffer];
}

export function onConversationalCard(fn: (card: ConversationalCard) => void): () => void {
  cardListeners.add(fn);
  return () => { cardListeners.delete(fn); };
}

export function filterCardRows(rows: CardRow[], query: string): CardRow[] {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return rows;
  return rows.filter(
    (r) =>
      r.cells.some((c) => c.toLowerCase().includes(q)) ||
      (r.badge ? r.badge.toLowerCase().includes(q) : false),
  );
}
