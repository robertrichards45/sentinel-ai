/** Pure Personal Communication Directory & Routing core (AL-45 to AL-47).
 *  Zero hardcoded personal/work emails: all addresses live in private user storage. */

export type EmailClassification = 'personal' | 'official' | 'operational';

export type ContactAlias = {
  id: string;
  label: string; // e.g., "work", "personal", "supervisor"
  name: string;
  email?: string;
  phone?: string;
  preferredMethod: 'email' | 'sms' | 'share';
  allowOfficial: boolean;
  aliases: string[];
};

export type CommunicationDirectory = {
  personalEmail: string | null;
  workEmail: string | null;
  defaultDestination: 'work' | 'personal' | 'ask';
  preferredDeliveryMethod: 'email' | 'sms' | 'share';
  contacts: ContactAlias[];
};

export function emptyDirectory(): CommunicationDirectory {
  return {
    personalEmail: null,
    workEmail: null,
    defaultDestination: 'ask',
    preferredDeliveryMethod: 'email',
    contacts: [],
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function validEmail(email: string): string | null {
  const e = String(email ?? '').trim().toLowerCase();
  return EMAIL_RE.test(e) && e.length <= 254 ? e : null;
}

export function setDirectoryAddress(
  dir: CommunicationDirectory,
  kind: 'personal' | 'work',
  email: string,
): CommunicationDirectory {
  const clean = validEmail(email);
  if (!clean) throw Error('Enter a valid email address.');
  return kind === 'work' ? { ...dir, workEmail: clean } : { ...dir, personalEmail: clean };
}

export function resolveDestination(
  dir: CommunicationDirectory,
  request: string,
  classification: EmailClassification = 'personal',
): {
  status: 'resolved' | 'needs_address' | 'blocked_classification' | 'ambiguous';
  address: string | null;
  destinationKind: 'work' | 'personal' | 'contact' | 'unknown';
  method: 'email' | 'sms' | 'share';
  reason: string;
} {
  const q = String(request ?? '').toLowerCase();
  const method: 'email' | 'sms' | 'share' = /\btext\b|\bsms\b|\bmessage\b/.test(q) ? 'sms' : 'email';

  if (/\b(work|official|gov|military|usmc)\b/.test(q)) {
    if (!dir.workEmail) {
      return { status: 'needs_address', address: null, destinationKind: 'work', method, reason: 'Work email is not configured yet.' };
    }
    return { status: 'resolved', address: dir.workEmail, destinationKind: 'work', method, reason: 'Matched configured work email.' };
  }

  if (/\b(personal|home|private|gmail)\b/.test(q)) {
    if (classification === 'official' || classification === 'operational') {
      return {
        status: 'blocked_classification',
        address: null,
        destinationKind: 'personal',
        method,
        reason: 'Official or operational documents cannot be routed to a personal email automatically.',
      };
    }
    if (!dir.personalEmail) {
      return { status: 'needs_address', address: null, destinationKind: 'personal', method, reason: 'Personal email is not configured yet.' };
    }
    return { status: 'resolved', address: dir.personalEmail, destinationKind: 'personal', method, reason: 'Matched configured personal email.' };
  }

  // Named contact match
  for (const c of dir.contacts) {
    const names = [c.label, c.name, ...c.aliases].map((s) => s.toLowerCase()).filter(Boolean);
    if (names.some((n) => q.includes(n))) {
      if ((classification === 'official' || classification === 'operational') && !c.allowOfficial) {
        return {
          status: 'blocked_classification',
          address: null,
          destinationKind: 'contact',
          method: c.preferredMethod,
          reason: `Contact "${c.name}" is not authorized for official/operational documents.`,
        };
      }
      const target = method === 'sms' ? (c.phone ?? c.email ?? null) : (c.email ?? c.phone ?? null);
      if (!target) {
        return { status: 'needs_address', address: null, destinationKind: 'contact', method, reason: `No ${method} address saved for ${c.name}.` };
      }
      return { status: 'resolved', address: target, destinationKind: 'contact', method, reason: `Matched contact ${c.name}.` };
    }
  }

  // Default destination ("email me", "send me the completed form")
  if (dir.defaultDestination === 'work') {
    return dir.workEmail
      ? { status: 'resolved', address: dir.workEmail, destinationKind: 'work', method, reason: 'Using default work email.' }
      : { status: 'needs_address', address: null, destinationKind: 'work', method, reason: 'Default work email is not set.' };
  }
  if (dir.defaultDestination === 'personal') {
    if (classification === 'official' || classification === 'operational') {
      return {
        status: 'blocked_classification',
        address: null,
        destinationKind: 'personal',
        method,
        reason: 'Default personal email blocked for official/operational document; confirm work email instead.',
      };
    }
    return dir.personalEmail
      ? { status: 'resolved', address: dir.personalEmail, destinationKind: 'personal', method, reason: 'Using default personal email.' }
      : { status: 'needs_address', address: null, destinationKind: 'personal', method, reason: 'Default personal email is not set.' };
  }

  return { status: 'ambiguous', address: null, destinationKind: 'unknown', method, reason: 'Specify work email, personal email, or a recipient.' };
}
