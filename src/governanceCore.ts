/** Pure governance, autonomy, permission matrix, approval center, privacy modes, and audit history core. */

export type AutonomyLevel = 1 | 2 | 3 | 4 | 5;
export const AUTONOMY_LABELS: Record<AutonomyLevel, { name: string; summary: string }> = {
  1: { name: 'Advisory', summary: 'Provides information and recommendations only.' },
  2: { name: 'Assisted', summary: 'Performs actions only after explicit confirmation.' },
  3: { name: 'Trusted', summary: 'Independently performs approved routine low-impact actions.' },
  4: { name: 'Autonomous', summary: 'Completes authorized multi-step assignments within limits.' },
  5: { name: 'Executive', summary: 'Proactively manages authorized workflows and escalates exceptions.' },
};

export const CAPABILITIES = [
  'mic', 'camera', 'screen', 'control', 'files', 'email', 'calendar', 'contacts',
  'location', 'health', 'browser', 'devtools', 'remote', 'finance', 'smarthome', 'background',
] as const;
export type Capability = typeof CAPABILITIES[number];
export type ImpactLevel = 'low' | 'medium' | 'high' | 'critical';

export type PrivacyModes = {
  fullPrivacy: boolean;
  localOnly: boolean;
  dnd: boolean;
  meeting: boolean;
  gaming: boolean;
  presentation: boolean;
  micDisabled: boolean;
  screenDisabled: boolean;
  cameraDisabled: boolean;
};

export type ApprovalItem = {
  id: string;
  action: string;
  reason: string;
  app: string;
  expectedResult: string;
  consequences: string;
  estimatedCostUsd: number | null;
  taskId: string | null;
  capability: Capability;
  impact: ImpactLevel;
  alternatives: string[];
  createdAt: number;
  expiresAt: number;
  status: 'pending' | 'approved_once' | 'approved_policy' | 'denied' | 'expired';
  resolvedAt?: number;
};

export type AuditEntry = {
  id: string;
  timestamp: number;
  category: 'action' | 'task' | 'approval' | 'denial' | 'computer' | 'service' | 'remote' | 'dev' | 'spending' | 'repair' | 'config';
  action: string;
  reason: string;
  outcome: 'success' | 'denied' | 'failed' | 'blocked';
  device: string;
  costUsd?: number | null;
};

export type GovernanceState = {
  autonomy: AutonomyLevel;
  proactivity: 1 | 2 | 3 | 4 | 5;
  permissions: Record<Capability, boolean>;
  excludedApps: string[];
  recurringPolicies: string[]; // "capability:app" keys approved for recurring execution
  privacy: PrivacyModes;
  approvals: ApprovalItem[];
  audit: AuditEntry[];
};

export function defaultGovernanceState(): GovernanceState {
  const permissions = {} as Record<Capability, boolean>;
  for (const c of CAPABILITIES) {
    permissions[c] = !['finance', 'smarthome'].includes(c);
  }
  return {
    autonomy: 3,
    proactivity: 3,
    permissions,
    excludedApps: ['1password', 'bitwarden', 'keepass', 'lastpass', 'keychain'],
    recurringPolicies: [],
    privacy: {
      fullPrivacy: false,
      localOnly: false,
      dnd: false,
      meeting: false,
      gaming: false,
      presentation: false,
      micDisabled: false,
      screenDisabled: false,
      cameraDisabled: false,
    },
    approvals: [],
    audit: [],
  };
}

export function redactSecrets(text: string): string {
  return String(text ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|dsk\.[A-Za-z0-9._-]{16,}|ghp_[A-Za-z0-9]{20,})/g, '[REDACTED]')
    .slice(0, 600);
}

export function isAppExcluded(excludedApps: string[], appName?: string): boolean {
  if (!appName) return false;
  const target = appName.toLowerCase();
  return excludedApps.some((ex) => ex.trim() && target.includes(ex.trim().toLowerCase()));
}

export function evaluateActionPolicy(
  state: GovernanceState,
  req: { capability: Capability; impact: ImpactLevel; app?: string; isReadOnly?: boolean },
): { decision: 'allow' | 'require_approval' | 'block'; reason: string } {
  if (state.privacy.fullPrivacy) {
    return { decision: 'block', reason: 'Full privacy mode is active.' };
  }
  if (req.capability === 'mic' && state.privacy.micDisabled) {
    return { decision: 'block', reason: 'Microphone is disabled in privacy settings.' };
  }
  if (req.capability === 'screen' && state.privacy.screenDisabled) {
    return { decision: 'block', reason: 'Screen awareness is disabled in privacy settings.' };
  }
  if (req.capability === 'camera' && state.privacy.cameraDisabled) {
    return { decision: 'block', reason: 'Camera is disabled in privacy settings.' };
  }
  if (isAppExcluded(state.excludedApps, req.app)) {
    return { decision: 'block', reason: `Application "${req.app}" is in sensitive exclusions.` };
  }
  if (!state.permissions[req.capability]) {
    return { decision: 'block', reason: `Permission "${req.capability}" is disabled.` };
  }
  // Mandatory safeguard: critical actions NEVER bypass explicit approval regardless of autonomy level.
  if (req.impact === 'critical') {
    return { decision: 'require_approval', reason: 'High-impact critical action always requires explicit approval.' };
  }
  if (state.autonomy === 1) {
    return req.isReadOnly
      ? { decision: 'allow', reason: 'Advisory mode allows read-only inspection.' }
      : { decision: 'block', reason: 'Autonomy Level 1 (Advisory) does not execute actions.' };
  }
  const policyKey = `${req.capability}:${(req.app || '*').toLowerCase()}`;
  if (state.recurringPolicies.includes(policyKey) && req.impact !== 'high') {
    return { decision: 'allow', reason: 'Approved by recurring policy.' };
  }
  if (state.autonomy === 2) {
    return req.isReadOnly
      ? { decision: 'allow', reason: 'Read-only inspection allowed.' }
      : { decision: 'require_approval', reason: 'Autonomy Level 2 (Assisted) requires confirmation.' };
  }
  if (state.autonomy === 3) {
    return req.impact === 'low'
      ? { decision: 'allow', reason: 'Trusted mode auto-approves low-impact actions.' }
      : { decision: 'require_approval', reason: 'Trusted mode requires approval for medium/high impact.' };
  }
  // Level 4 (Autonomous) & Level 5 (Executive)
  return req.impact === 'high'
    ? { decision: 'require_approval', reason: 'High-impact action requires explicit approval.' }
    : { decision: 'allow', reason: 'Authorized under autonomous policy.' };
}

export function enqueueApproval(
  state: GovernanceState,
  input: Omit<ApprovalItem, 'id' | 'createdAt' | 'expiresAt' | 'status'> & { ttlMs?: number },
  now = Date.now(),
): { state: GovernanceState; item: ApprovalItem } {
  const item: ApprovalItem = {
    ...input,
    id: `apr-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
    expiresAt: now + Math.max(15_000, Math.min(3_600_000, input.ttlMs ?? 120_000)),
    status: 'pending',
  };
  const approvals = [item, ...expireApprovalsList(state.approvals, now)].slice(0, 100);
  return { state: { ...state, approvals }, item };
}

function expireApprovalsList(list: ApprovalItem[], now: number): ApprovalItem[] {
  return list.map((a) => (a.status === 'pending' && a.expiresAt <= now ? { ...a, status: 'expired' as const } : a));
}

export function resolveApproval(
  state: GovernanceState,
  id: string,
  decision: 'approved_once' | 'approved_policy' | 'denied',
  now = Date.now(),
): { state: GovernanceState; item: ApprovalItem | null } {
  const list = expireApprovalsList(state.approvals, now);
  const target = list.find((a) => a.id === id);
  if (!target || target.status !== 'pending') {
    return { state: { ...state, approvals: list }, item: null };
  }
  const updated: ApprovalItem = { ...target, status: decision, resolvedAt: now };
  const approvals = list.map((a) => (a.id === id ? updated : a));
  let recurringPolicies = state.recurringPolicies;
  if (decision === 'approved_policy' && target.impact !== 'critical') {
    const key = `${target.capability}:${(target.app || '*').toLowerCase()}`;
    if (!recurringPolicies.includes(key)) recurringPolicies = [...recurringPolicies, key].slice(-100);
  }
  const next = recordAudit(
    { ...state, approvals, recurringPolicies },
    {
      category: decision === 'denied' ? 'denial' : 'approval',
      action: updated.action,
      reason: updated.reason,
      outcome: decision === 'denied' ? 'denied' : 'success',
      device: 'local',
      costUsd: updated.estimatedCostUsd,
    },
    now,
  );
  return { state: next, item: updated };
}

export function recordAudit(
  state: GovernanceState,
  entry: Omit<AuditEntry, 'id' | 'timestamp'>,
  now = Date.now(),
): GovernanceState {
  const item: AuditEntry = {
    ...entry,
    id: `aud-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    action: redactSecrets(entry.action),
    reason: redactSecrets(entry.reason),
  };
  return { ...state, audit: [item, ...state.audit].slice(0, 500) };
}
