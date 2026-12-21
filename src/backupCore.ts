/** Pure Backup, Version History & Verified Recovery core (AL-43 / AL-67). */

export type BackupBundle = {
  version: 1;
  createdAt: number;
  checksum: string;
  sections: {
    workspaces?: unknown[];
    rosters?: unknown[];
    personnel?: unknown[];
    pronunciations?: unknown[];
    calendarDefaults?: Record<string, unknown>;
    forms?: unknown[];
    preferences?: Record<string, unknown>;
    memory?: unknown[];
  };
};

function fnv1aHex(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function createBackupBundle(sections: BackupBundle['sections'], now = Date.now()): BackupBundle {
  const payload = JSON.stringify(sections);
  return {
    version: 1,
    createdAt: now,
    checksum: fnv1aHex(payload),
    sections: JSON.parse(payload),
  };
}

export function verifyAndRestoreBackup(bundle: unknown): { ok: boolean; sections?: BackupBundle['sections']; error?: string } {
  if (!bundle || typeof bundle !== 'object') return { ok: false, error: 'Invalid backup bundle.' };
  const b = bundle as BackupBundle;
  if (b.version !== 1 || !b.sections || typeof b.sections !== 'object') {
    return { ok: false, error: 'Unsupported backup version or missing sections.' };
  }
  const actual = fnv1aHex(JSON.stringify(b.sections));
  if (actual !== b.checksum) {
    return { ok: false, error: 'Backup checksum verification failed; existing data preserved.' };
  }
  return { ok: true, sections: b.sections };
}
