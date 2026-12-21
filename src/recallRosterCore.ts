/** Pure Private Recall Roster, Independent Contact Directory & Strict Data Minimization core (Sections 71–80).
 *  Strict allowlist: ONLY name and telephone numbers are retained. Never stores SSN, DOB, address, email, or raw rows. */

export type RecallContact = {
  id: string;
  name: string;
  phones: string[];
  source: 'recall_roster';
  updatedAt: number;
};

export type RecallExtractionResult = {
  preview: Omit<RecallContact, 'id' | 'updatedAt'>[];
  droppedSensitiveFields: number;
  disposedTempInput: true;
};

const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/;
const EMAIL_RE = /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/;
const PHONE_CANDIDATE_RE = /(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g;

export function normalizePhone(raw: string): string | null {
  if (SSN_RE.test(raw)) return null; // Never mistake SSN for phone
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return null;
}

/** Deterministic local extractor: parses CSV/text lines and retains ONLY name + normalized phone(s).
 *  Explicitly discards SSN, DOB, address, email, clearance, and raw text. */
export function extractRecallRosterLocal(rawText: string): RecallExtractionResult {
  const lines = String(rawText ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const preview: Omit<RecallContact, 'id' | 'updatedAt'>[] = [];
  let droppedSensitiveFields = 0;

  for (const line of lines) {
    // Skip header rows
    if (/^(name|officer|rank)\b/i.test(line) && /\b(phone|tel|number)\b/i.test(line)) continue;
    if (SSN_RE.test(line)) droppedSensitiveFields++;
    if (EMAIL_RE.test(line)) droppedSensitiveFields++;

    const phones: string[] = [];
    for (const m of line.match(PHONE_CANDIDATE_RE) ?? []) {
      const p = normalizePhone(m);
      if (p && !phones.includes(p)) phones.push(p);
    }
    if (!phones.length) continue;

    // Extract name from first non-numeric/non-sensitive segment
    const cells = line.split(/[,\t|]/).map((c) => c.trim()).filter(Boolean);
    let name = '';
    for (const cell of cells) {
      if (SSN_RE.test(cell) || EMAIL_RE.test(cell) || normalizePhone(cell)) {
        if (!normalizePhone(cell)) droppedSensitiveFields++;
        continue;
      }
      if (/^[A-Za-z][A-Za-z .'-]{1,60}$/.test(cell)) {
        name = cell;
        break;
      }
      droppedSensitiveFields++;
    }
    if (!name) {
      const beforePhone = line.split(PHONE_CANDIDATE_RE)[0]?.replace(/[,\t|]+$/, '').trim() ?? '';
      if (/^[A-Za-z][A-Za-z .'-]{1,60}$/.test(beforePhone)) name = beforePhone;
    }
    if (!name) continue;

    preview.push({ name, phones, source: 'recall_roster' });
  }

  return { preview, droppedSensitiveFields, disposedTempInput: true };
}

export function reconcileRecallRoster(
  existing: RecallContact[],
  incoming: Omit<RecallContact, 'id' | 'updatedAt'>[],
  now = Date.now(),
) {
  const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const byName = new Map<string, RecallContact>();
  for (const c of existing) byName.set(normName(c.name), c);

  const added: RecallContact[] = [];
  const updated: RecallContact[] = [];
  const unchanged: RecallContact[] = [];
  const duplicates: string[] = [];
  const seenIncoming = new Set<string>();

  for (const inc of incoming) {
    const k = normName(inc.name);
    if (seenIncoming.has(k)) { duplicates.push(inc.name); continue; }
    seenIncoming.add(k);
    const prev = byName.get(k);
    if (!prev) {
      added.push({
        id: `rc-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: inc.name.trim(),
        phones: [...inc.phones],
        source: 'recall_roster',
        updatedAt: now,
      });
    } else if (JSON.stringify(prev.phones) !== JSON.stringify(inc.phones)) {
      updated.push({ ...prev, phones: [...inc.phones], updatedAt: now });
    } else {
      unchanged.push(prev);
    }
  }

  const removed = existing.filter((c) => !seenIncoming.has(normName(c.name)));
  return { added, updated, unchanged, removed, duplicates };
}

export function applyRecallReconciliation(
  existing: RecallContact[],
  rec: ReturnType<typeof reconcileRecallRoster>,
  mode: 'merge' | 'replace',
): RecallContact[] {
  if (mode === 'replace') return [...rec.unchanged, ...rec.updated, ...rec.added];
  const updatedMap = new Map(rec.updated.map((u) => [u.id, u]));
  return [...existing.map((c) => updatedMap.get(c.id) ?? c), ...rec.added];
}

export type ContactResolution =
  | { status: 'resolved'; contact: RecallContact; phone: string }
  | { status: 'ambiguous_person'; matches: { id: string; name: string; last4: string }[]; prompt: string }
  | { status: 'ambiguous_number'; contact: RecallContact; options: string[]; prompt: string }
  | { status: 'not_found'; prompt: string };

export function resolveRecallContact(
  directory: RecallContact[],
  query: string,
  aliases: Record<string, string> = {},
): ContactResolution {
  let q = String(query ?? '').trim().toLowerCase();
  if (!q) return { status: 'not_found', prompt: 'Who would you like to contact?' };
  for (const [wrong, right] of Object.entries(aliases)) {
    if (q.includes(wrong.toLowerCase())) q = q.replace(wrong.toLowerCase(), right.toLowerCase());
  }

  const matches = directory.filter((c) => c.name.toLowerCase().includes(q));
  if (!matches.length) return { status: 'not_found', prompt: `No contact matching "${query}" was found in your directory.` };

  if (matches.length > 1) {
    const info = matches.map((m) => ({
      id: m.id,
      name: m.name,
      last4: (m.phones[0] ?? '').replace(/\D/g, '').slice(-4) || 'unknown',
    }));
    const prompt = `I found ${matches.length} people matching "${query}": ${info.map((i) => `${i.name} ending in ${i.last4}`).join(' and ')}. Which one?`;
    return { status: 'ambiguous_person', matches: info, prompt };
  }

  const contact = matches[0];
  if (contact.phones.length > 1) {
    const last4s = contact.phones.map((p) => p.replace(/\D/g, '').slice(-4));
    return {
      status: 'ambiguous_number',
      contact,
      options: last4s,
      prompt: `${contact.name} has ${contact.phones.length} numbers (ending in ${last4s.join(', ')}). Which one should I use?`,
    };
  }

  return { status: 'resolved', contact, phone: contact.phones[0] };
}

/** Metadata-only audit helper: never logs phone numbers or personal details. */
export function redactContactForLog(action: string, count: number) {
  return { action, contactCount: count, redacted: true };
}
