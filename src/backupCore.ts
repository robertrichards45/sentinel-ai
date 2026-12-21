/** Pure Backup, Version History & Verified Recovery core (AL-43 / AL-67).
 *  Supports cryptographic SHA-256 + pure-TS RFC-2104 HMAC-SHA256 (works in Hermes/iOS/Android and Node)
 *  and safe migration of legacy v1 backups without silently erasing data. */

export type BackupBundleV1 = {
  version: 1;
  createdAt: number;
  checksum: string;
  sections: BackupBundle['sections'];
};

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
    meetings?: unknown[];
    hours?: unknown[];
    activity?: unknown[];
    library?: unknown[];
  };
};

export type Sha256Fn = (data: Uint8Array) => Promise<Uint8Array>;

async function defaultSha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  if (!globalThis.crypto?.subtle) {
    throw Error('SHA-256 provider unavailable in this runtime; pass sha256 implementation.');
  }
  const buf = new Uint8Array(data).buffer;
  const d = await globalThis.crypto.subtle.digest('SHA-256', buf);
  return new Uint8Array(d);
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Pure RFC-2104 HMAC-SHA256 over any SHA-256 byte function (no Node crypto dependency). */
export async function hmacSha256Hex(keyBytes: Uint8Array, message: string, sha256: Sha256Fn = defaultSha256Bytes): Promise<string> {
  const blockSize = 64;
  const k = keyBytes.length > blockSize ? await sha256(keyBytes) : keyBytes;
  const padded = new Uint8Array(blockSize);
  padded.set(k);
  const oPad = new Uint8Array(blockSize);
  const iPad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i++) {
    oPad[i] = padded[i] ^ 0x5c;
    iPad[i] = padded[i] ^ 0x36;
  }
  const msgBytes = new TextEncoder().encode(message);
  const innerInput = new Uint8Array(blockSize + msgBytes.length);
  innerInput.set(iPad);
  innerInput.set(msgBytes, blockSize);
  const innerHash = await sha256(innerInput);

  const outerInput = new Uint8Array(blockSize + innerHash.length);
  outerInput.set(oPad);
  outerInput.set(innerHash, blockSize);
  return toHex(await sha256(outerInput));
}

function legacyFnv1aHex(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export async function createBackupBundle(
  sections: BackupBundle['sections'],
  opts: { now?: number; hmacKey?: Uint8Array; sha256?: Sha256Fn } = {},
): Promise<BackupBundle> {
  const sha = opts.sha256 ?? defaultSha256Bytes;
  const payload = JSON.stringify(sections);
  const sha256 = toHex(await sha(new TextEncoder().encode(payload)));
  const hmacSha256 = opts.hmacKey ? await hmacSha256Hex(opts.hmacKey, payload, sha) : undefined;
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
  opts: { hmacKey?: Uint8Array; sha256?: Sha256Fn } = {},
): Promise<{ ok: boolean; migratedFromV1?: boolean; sections?: BackupBundle['sections']; authenticated: boolean; error?: string }> {
  if (!bundle || typeof bundle !== 'object') return { ok: false, authenticated: false, error: 'Invalid backup bundle.' };
  const raw = bundle as Record<string, any>;
  if (!raw.sections || typeof raw.sections !== 'object') {
    return { ok: false, authenticated: false, error: 'Missing backup sections.' };
  }

  // Legacy v1 migration path
  if (raw.version === 1) {
    if (opts.hmacKey) {
      return { ok: false, authenticated: false, error: 'Legacy v1 backup is unauthenticated; explicit unauthenticated restore required.' };
    }
    const payload = JSON.stringify(raw.sections);
    if (legacyFnv1aHex(payload) !== raw.checksum) {
      return { ok: false, authenticated: false, error: 'Legacy v1 backup checksum failed; existing data preserved.' };
    }
    return { ok: true, migratedFromV1: true, authenticated: false, sections: raw.sections };
  }

  if (raw.version !== 2 || raw.integrityAlgorithm !== 'SHA-256' || typeof raw.sha256 !== 'string') {
    return { ok: false, authenticated: false, error: 'Unsupported backup version or integrity metadata.' };
  }

  const sha = opts.sha256 ?? defaultSha256Bytes;
  const payload = JSON.stringify(raw.sections);
  const actual = toHex(await sha(new TextEncoder().encode(payload)));
  if (!constantTimeEqualHex(actual, raw.sha256)) {
    return { ok: false, authenticated: false, error: 'Backup SHA-256 integrity check failed; existing data preserved.' };
  }

  let authenticated = false;
  if (opts.hmacKey) {
    if (!raw.hmacSha256) {
      return { ok: false, authenticated: false, error: 'Backup missing cryptographic HMAC signature; existing data preserved.' };
    }
    const expected = await hmacSha256Hex(opts.hmacKey, payload, sha);
    if (!constantTimeEqualHex(expected, raw.hmacSha256)) {
      return { ok: false, authenticated: false, error: 'Backup HMAC-SHA256 signature verification failed; existing data preserved.' };
    }
    authenticated = true;
  }

  return { ok: true, authenticated, sections: raw.sections };
}
