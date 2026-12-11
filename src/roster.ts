import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { rosterEntryText, rosterInput, type RosterEntry, type RosterInput, type RosterKind } from './rosterCore';

let database: Promise<SQLiteDatabase> | undefined;
const getDatabase = () => database ??= (async () => {
  const db = await openDatabaseAsync('alice-roster.db');
  try {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS roster_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK (kind IN ('work', 'event')),
        roster TEXT NOT NULL,
        roster_key TEXT NOT NULL,
        date TEXT NOT NULL,
        person TEXT NOT NULL,
        person_key TEXT NOT NULL,
        role TEXT NOT NULL,
        assignment TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0,
        UNIQUE (kind, roster_key, date, person_key)
      );
      CREATE INDEX IF NOT EXISTS roster_by_date ON roster_entries (date DESC, kind, roster_key, person_key);
    `);
    return db;
  } catch (error) {
    await db.closeAsync().catch(() => {});
    throw error;
  }
})().catch(error => { database = undefined; throw error; });

const key = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
const fields = 'id, kind, roster, date, person, role, assignment, revision';
type Filter = { query?: string; date?: string; kind?: RosterKind; offset?: number };
const listeners = new Set<() => void>();
const publish = () => listeners.forEach(listener => listener());

async function list(filter: Filter = {}, size = 25) {
  const db = await getDatabase();
  const term = key(filter.query ?? '');
  const rows = await db.getAllAsync<RosterEntry>(`
    SELECT ${fields} FROM roster_entries
    WHERE (? IS NULL OR kind = ?) AND (? IS NULL OR date = ?)
      AND (? = '' OR instr(roster_key, ?) > 0 OR instr(person_key, ?) > 0 OR instr(lower(role), ?) > 0)
    ORDER BY date DESC, roster_key, person_key, id LIMIT ? OFFSET ?`,
  filter.kind ?? null, filter.kind ?? null, filter.date ?? null, filter.date ?? null,
  term, term, term, term, size + 1, filter.offset ?? 0);
  return { rows: rows.slice(0, size), more: rows.length > size };
}

export const roster = {
  list,
  onChange(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  async save(input: RosterInput, editing?: RosterEntry, allowed = () => true) {
    const entry = rosterInput(input);
    if (!entry) throw Error('Enter a roster name, valid date, person and role.');
    const db = await getDatabase();
    if (!allowed()) throw Error('The request expired before the roster was changed.');
    const values = [entry.kind, entry.roster, key(entry.roster), entry.date, entry.person, key(entry.person), entry.role, entry.assignment];
    const result = editing ? await db.runAsync(
      'UPDATE OR IGNORE roster_entries SET kind=?, roster=?, roster_key=?, date=?, person=?, person_key=?, role=?, assignment=?, revision=revision+1 WHERE id=? AND revision=?',
      ...values, editing.id, editing.revision,
    ) : await db.runAsync(
      'INSERT OR IGNORE INTO roster_entries (kind, roster, roster_key, date, person, person_key, role, assignment) VALUES (?,?,?,?,?,?,?,?)', ...values,
    );
    if (!result.changes) throw Error(editing
      ? 'The entry changed or the person is already on that roster for this date. Refresh and try again.'
      : 'That person is already on this roster for this date. Edit their existing entry.');
    publish();
  },
  async remove(entry: RosterEntry) {
    const db = await getDatabase();
    const result = await db.runAsync('DELETE FROM roster_entries WHERE id=? AND revision=?', entry.id, entry.revision);
    if (!result.changes) throw Error('The entry changed. Refresh the roster and select it again.');
    publish();
  },
  async describe(filter: Filter) {
    const { rows, more } = await list(filter, 12);
    if (!rows.length) return 'No matching entries in Alice’s roster.';
    return ['Roster entries from this device:', ...rows.map(rosterEntryText),
      more ? `More entries are available. Ask for a specific name or date, or use offset ${(filter.offset ?? 0) + rows.length}.` : ''].filter(Boolean).join('\n\n');
  },
};
