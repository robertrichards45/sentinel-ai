export const REPWRIGHT_LINK = 'repwright://today';
export const ALICE_TRAINING_LINK = 'alice://repwright';

export const TRAINING_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const invalid = 'Choose a RepWright training export or a version 1 RepWright backup.';
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const label = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 160) : '';
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
const timestamp = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(new Date(value).getTime()) && value > 0 ? value : null;

export function parseRepwright(text: string) {
  const data = record(JSON.parse(text));
  if ((data.app !== 'Repwright' && data.app !== 'Repwright Training') || data.version !== 1 ||
      typeof data.exported !== 'string' || !Number.isFinite(Date.parse(data.exported)) ||
      !Array.isArray(data.programs) || !Array.isArray(data.sessions)) throw new Error(invalid);

  const state = record(data.state);
  const active = data.programs.map(record).find((p) => p.id && p.id === state.activeProgramId);
  const program = active ? {
    id: 'active-program',
    name: label(active.name) || 'Training program',
    weeksTotal: count(active.weeksTotal),
    blocks: list(active.blocks).slice(0, 60).map((entry) => {
      const block = record(entry);
      return {
        name: label(block.name),
        weeks: list(block.weeks).filter((n): n is number => count(n) !== null).slice(0, 60),
        days: list(block.days).map(record).filter((d) => count(d.dow) !== null && Number(d.dow) < 7 && label(d.name))
          .slice(0, 14).map((d) => ({ dow: Number(d.dow), name: label(d.name) })),
      };
    }),
  } : null;
  const sessions = data.sessions.map(record).flatMap((s) => {
    const start = timestamp(s.start);
    return start === null ? [] : [{ start, name: label(s.name) || 'Workout', setCount: count(s.setCount) }];
  });
  const latest = sessions.reduce<(typeof sessions)[number] | null>(
    (newest, s) => !newest || s.start > newest.start ? s : newest, null,
  );
  const exported = new Date(data.exported).toISOString();
  const startDate = typeof state.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(state.startDate) ? state.startDate : null;
  const training = {
    app: 'Repwright Training', version: 1, exported,
    state: { activeProgramId: program?.id, startDate },
    programs: program ? [program] : [], sessions,
  };
  return { training, summary: { exported, startDate, program, sessionCount: sessions.length, latest } };
}

export type RepwrightSummary = ReturnType<typeof parseRepwright>['summary'];
