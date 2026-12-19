import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { rosterEntryText, rosterInput, rosterKey as key, shiftNames, REGULAR_SHIFT, type RosterEntry, type RosterInput, type RosterKind } from './rosterCore';
import { calendarDate } from './calendarRange';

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
      CREATE TABLE IF NOT EXISTS name_lists (
        list_key TEXT NOT NULL,
        label TEXT NOT NULL,
        date_key TEXT NOT NULL,
        names_json TEXT NOT NULL,
        PRIMARY KEY (list_key, date_key)
      );
    `);
    return db;
  } catch (error) {
    await db.closeAsync().catch(() => {});
    throw error;
  }
})().catch(error => { database = undefined; throw error; });

const fields = 'id, kind, roster, date, person, role, assignment, revision';
type Filter = { query?: string; date?: string; kind?: RosterKind; offset?: number };
const listeners = new Set<() => void>();
const publish = () => listeners.forEach(listener => listener());

const shiftKey = (date?: string) => {
  if (date !== undefined && !calendarDate(date)) throw Error('Choose a valid date in YYYY-MM-DD format.');
  return date ?? '';
};

type NameRow = { label: string; names_json: string };
const decodeNames = (row: NameRow) => {
  const names = shiftNames(JSON.parse(row.names_json));
  if (!names) throw Error('The saved names could not be read.');
  return names;
};
async function loadNames(label: string, date?: string) {
  const db = await getDatabase();
  const row = await db.getFirstAsync<NameRow>('SELECT label,names_json FROM name_lists WHERE list_key = ? AND date_key = ?', key(label), shiftKey(date));
  return row ? { names: decodeNames(row), stamp: row.names_json } : null;
}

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
  loadNames,
  async saveNames(label: string, names: string[], date?: string, expected?: string | null, allowed = () => true) {
    const lineup = shiftNames(names);
    if (!lineup) throw Error('Enter one to 50 names.');
    if (!label.trim() || label.length > 120) throw Error('Choose a list name of up to 120 characters.');
    const dateKey = shiftKey(date);
    const db = await getDatabase();
    if (!allowed()) throw Error('The request expired before the shift was saved.');
    const encoded = JSON.stringify(lineup), listKey = key(label);
    const result = typeof expected === 'string' ? await db.runAsync(
      'UPDATE name_lists SET label=?,names_json=? WHERE list_key=? AND date_key=? AND names_json=?',
      label.trim(), encoded, listKey, dateKey, expected,
    ) : await db.runAsync('INSERT OR IGNORE INTO name_lists (list_key,label,date_key,names_json) VALUES (?,?,?,?)',
      listKey, label.trim(), dateKey, encoded);
    if (!result.changes) throw Error('The names changed while you were reviewing them. Show the list and try again.');
    publish();
  },
  async describeShift(date: string) {
    const dateKey = shiftKey(date);
    const lineup = await loadNames(REGULAR_SHIFT, dateKey);
    if (lineup) return `Your saved shift for ${date}: ${lineup.names.join(', ')}.`;
    const scheduled = await list({ date: dateKey, kind:'work' }, 50);
    if (scheduled.rows.length) {
      const names = [...new Map(scheduled.rows.map(row => [key(row.person), row.person])).values()];
      return `Scheduled on your work roster for ${date}: ${names.join(', ')}.${scheduled.more ? ' More entries are in the work roster.' : ''}`;
    }
    const regular = await loadNames(REGULAR_SHIFT);
    return regular ? `Your regular shift crew is ${regular.names.join(', ')}. There’s no separate lineup saved for ${date}.`
      : 'No shift crew is saved yet. Give me the names on your shift and I’ll show them for approval.';
  },
  /** Every roster-side source for one day, so "who's working" can be answered from all of them at once. */
  async shiftSources(date: string) {
    const dateKey = shiftKey(date);
    const lineup = await loadNames(REGULAR_SHIFT, dateKey);
    const scheduled = await list({ date: dateKey, kind:'work' }, 50);
    const regular = await loadNames(REGULAR_SHIFT);
    return {
      lineup: lineup?.names ?? null,
      scheduled: scheduled.rows.map(rosterEntryText), scheduledMore: scheduled.more,
      regular: regular?.names ?? null,
    };
  },
  async describeNames(label: string, date?: string) {
    const db = await getDatabase();
    const term = key(label), dateKey = shiftKey(date);
    const rows = await db.getAllAsync<NameRow & {date_key:string}>(
      'SELECT label,names_json,date_key FROM name_lists WHERE instr(list_key, ?) > 0 AND (? = \'\' OR date_key = ?) ORDER BY (list_key = ?) DESC, date_key DESC LIMIT 4',
      term, dateKey, dateKey, term);
    if (!rows.length) return 'No saved names list matches.';
    const exact = rows.filter(row => key(row.label) === term);
    const candidates = exact.length ? exact : rows;
    if (candidates.length > 1) return 'Which list do you mean? ' + candidates.map(row => [row.label, row.date_key].filter(Boolean).join(' on ')).join(', ') + '.';
    const [row] = candidates;
    return `${row.label}${row.date_key ? ' on ' + row.date_key : ''}: ${decodeNames(row).join(', ')}.`;
  },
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
