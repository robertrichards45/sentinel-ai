/** Pure Personalized Pronunciation Intelligence core (Section 8 & 21).
 *  Maintains authoritative written spelling separately from spoken TTS form. */

export type PronunciationCategory = 'personnel' | 'contact' | 'org' | 'location' | 'abbr' | 'tech';

export type PronunciationEntry = {
  id: string;
  written: string; // authoritative displayed spelling, e.g. "Fultz"
  spokenForm: string; // TTS-friendly form, e.g. "Fults"
  phonetic?: string;
  aliases: string[]; // ASR misrecognitions, e.g. ["False", "Foltz"]
  category: PronunciationCategory;
  updatedAt: number;
};

export function upsertPronunciation(
  dict: PronunciationEntry[],
  input: Omit<PronunciationEntry, 'id' | 'updatedAt'> & { id?: string },
  now = Date.now(),
): PronunciationEntry[] {
  const written = input.written.trim();
  const spokenForm = input.spokenForm.trim() || written;
  if (!written) throw Error('Written spelling is required.');

  const existing = dict.find(
    (e) => (input.id && e.id === input.id) || e.written.toLowerCase() === written.toLowerCase(),
  );
  const cleanAliases = [...new Set(input.aliases.map((a) => a.trim()).filter(Boolean))];

  if (existing) {
    const mergedAliases = [...new Set([...existing.aliases, ...cleanAliases])];
    return dict.map((e) =>
      e.id === existing.id
        ? {
            ...e,
            written,
            spokenForm,
            phonetic: input.phonetic ?? e.phonetic,
            aliases: mergedAliases,
            category: input.category ?? e.category,
            updatedAt: now,
          }
        : e,
    );
  }

  return [
    ...dict,
    {
      id: input.id ?? `prn-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      written,
      spokenForm,
      phonetic: input.phonetic,
      aliases: cleanAliases,
      category: input.category,
      updatedAt: now,
    },
  ];
}

/** Transforms text ONLY for speech output (TTS) without altering displayed written spelling. */
export function applyPronunciationForSpeech(text: string, dict: PronunciationEntry[]): string {
  let out = String(text ?? '');
  for (const entry of dict) {
    if (!entry.written || !entry.spokenForm || entry.written === entry.spokenForm) continue;
    const escaped = entry.written.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}\\b`, 'g'), entry.spokenForm);
  }
  return out;
}

/** Normalizes ASR transcript misrecognitions (e.g. "False" -> "Fultz") using known aliases. */
export function normalizeTranscriptNames(transcript: string, dict: PronunciationEntry[]): string {
  let out = String(transcript ?? '');
  for (const entry of dict) {
    for (const alias of entry.aliases) {
      if (!alias || alias.toLowerCase() === entry.written.toLowerCase()) continue;
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), entry.written);
    }
  }
  return out;
}

/** Parses spoken spelling like "F-U-L-T-Z" or "his name is Fultz, not False". */
export function parseSpellingCorrection(utterance: string): { written: string; wrongAlias?: string } | null {
  const s = String(utterance ?? '').trim();
  const notMatch = /\b(?:name is|it'?s|spelled)\s+([A-Za-z][A-Za-z'-]{1,40})\s*,?\s*not\s+([A-Za-z][A-Za-z'-]{1,40})\b/i.exec(s);
  if (notMatch) {
    return { written: notMatch[1], wrongAlias: notMatch[2] };
  }
  const lettersMatch = /\b(?:spell(?:ed| his name| her name)?(?:\s+is)?)\s+((?:[A-Za-z]\s*[-.\s]\s*){1,24}[A-Za-z])\b/i.exec(s);
  if (lettersMatch) {
    const letters = lettersMatch[1].replace(/[^A-Za-z]/g, '');
    if (letters.length >= 2) {
      return { written: letters[0].toUpperCase() + letters.slice(1).toLowerCase() };
    }
  }
  return null;
}
