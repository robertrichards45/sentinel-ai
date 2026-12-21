/** Pure Backup, Version History & Verified Recovery core (AL-43 / AL-67).
 *  Uses cryptographic SHA-256 for corruption/integrity detection and optional HMAC-SHA256 for tamper protection. */

export type BackupBundle = {
  version: 2;
  createdAt: number;
  integrityAlgorithm: 'SHA-256';
  sha256: string;
  hmacSha256?: string;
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

async function sha256Hex(payload: string): Promise<string> {
  const bytes = new TextEncoder().encode(payload);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createBackupBundle(
  sections: BackupBundle['sections'],
  opts: { now?: number; signer?: (payload: string) => Promise<string> | string } = {},
): Promise<BackupBundle> {
  const payload = JSON.stringify(sections);
  const sha256 = await sha256Hex(payload);
  const hmacSha256 = opts.signer ? await opts.signer(payload) : undefined;
  return {
    version: 2,
    createdAt: opts.now ?? Date.now(),
    integrityAlgorithm: 'SHA-256',
    sha256,
    ...(hmacSha256 ? { hmacSha256 } : {}),
    sections: JSON.parse(payload),
  };
}

export async function verifyAndRestoreBackup(
  bundle: unknown,
  opts: { verifier?: (payload: string, sig: string) => Promise<boolean> | boolean } = {},
): Promise<{ ok: boolean; sections?: BackupBundle['sections']; authenticated: boolean; error?: string }> {
  if (!bundle || typeof bundle !== 'object') return { ok: false, authenticated: false, error: 'Invalid backup bundle.' };
  const b = bundle as BackupBundle;
  if (b.version !== 2 || b.integrityAlgorithm !== 'SHA-256' || !b.sections || typeof b.sections !== 'object') {
    return { ok: false, authenticated: false, error: 'Unsupported backup version or missing sections.' };
  }
  const payload = JSON.stringify(b.sections);
  const actual = await sha256Hex(payload);
  if (actual !== b.sha256) {
    return { ok: false, authenticated: false, error: 'Backup SHA-256 integrity check failed; existing data preserved.' };
  }
  let authenticated = false;
  if (opts.verifier) {
    if (!b.hmacSha256 || !(await opts.verifier(payload, b.hmacSha256))) {
      return { ok: false, authenticated: false, error: 'Backup cryptographic signature verification failed; existing data preserved.' };
    }
    authenticated = true;
  }
  return { ok: true, authenticated, sections: b.sections };
}
