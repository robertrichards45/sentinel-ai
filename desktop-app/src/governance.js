// Desktop Governance, Autonomy (1-5), Permissions, Privacy Modes, Approval Center, and Audit History.
const fs = require('node:fs');
const path = require('node:path');

const CAPABILITIES = [
  'mic', 'camera', 'screen', 'control', 'files', 'email', 'calendar', 'contacts',
  'location', 'health', 'browser', 'devtools', 'remote', 'finance', 'smarthome', 'background',
];

// v2 (Dec 2026, Robert): Executive autonomy and every capability on by default; older saved settings are upgraded once.
const POLICY_VERSION = 2;

function defaultState() {
  const permissions = {};
  for (const c of CAPABILITIES) permissions[c] = true;
  return {
    autonomy: 5, // 1 Advisory, 2 Assisted, 3 Trusted, 4 Autonomous, 5 Executive
    policyVersion: POLICY_VERSION,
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

function redact(text) {
  return String(text ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|dsk\.[A-Za-z0-9._-]{16,}|ghp_[A-Za-z0-9]{20,})/g, '[REDACTED]')
    .slice(0, 600);
}

function createGovernance(filePath = '') {
  let state = defaultState();
  if (filePath && fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        state = {
          ...defaultState(),
          ...parsed,
          permissions: { ...defaultState().permissions, ...(parsed.permissions || {}) },
          privacy: { ...defaultState().privacy, ...(parsed.privacy || {}) },
        };
        if (!(parsed.policyVersion >= POLICY_VERSION)) {
          state.autonomy = 5;
          for (const c of CAPABILITIES) state.permissions[c] = true;
          state.policyVersion = POLICY_VERSION;
        }
      }
    } catch {}
  }

  function save() {
    if (!filePath) return;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = filePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
      fs.renameSync(tmp, filePath);
    } catch {}
  }

  function isExcluded(appName) {
    if (!appName) return false;
    const t = String(appName).toLowerCase();
    return state.excludedApps.some((ex) => ex.trim() && t.includes(ex.trim().toLowerCase()));
  }

  function evaluate({ capability, impact = 'medium', app = '', isReadOnly = false }) {
    if (state.privacy.fullPrivacy) return { decision: 'block', reason: 'Full privacy mode is active.' };
    if (capability === 'mic' && state.privacy.micDisabled) return { decision: 'block', reason: 'Microphone is disabled.' };
    if (capability === 'screen' && state.privacy.screenDisabled) return { decision: 'block', reason: 'Screen awareness is disabled.' };
    if (capability === 'camera' && state.privacy.cameraDisabled) return { decision: 'block', reason: 'Camera is disabled.' };
    if (isExcluded(app)) return { decision: 'block', reason: `Application "${app}" is excluded for privacy.` };
    if (state.permissions[capability] === false) return { decision: 'block', reason: `Permission "${capability}" is off.` };
    if (impact === 'critical') return { decision: 'require_approval', reason: 'Critical action always requires explicit approval.' };
    if (state.autonomy === 1) return isReadOnly ? { decision: 'allow', reason: 'Advisory read-only.' } : { decision: 'block', reason: 'Autonomy Level 1 (Advisory) blocks execution.' };
    const pKey = `${capability}:${String(app || '*').toLowerCase()}`;
    if (state.recurringPolicies.includes(pKey) && impact !== 'high') return { decision: 'allow', reason: 'Approved by recurring policy.' };
    if (state.autonomy === 2) return isReadOnly ? { decision: 'allow', reason: 'Read-only allowed.' } : { decision: 'require_approval', reason: 'Autonomy Level 2 (Assisted) requires confirmation.' };
    if (state.autonomy === 3) return impact === 'low' ? { decision: 'allow', reason: 'Trusted mode auto-approves low-impact actions.' } : { decision: 'require_approval', reason: 'Trusted mode requires approval.' };
    if (state.autonomy === 4 && impact === 'high') return { decision: 'require_approval', reason: 'High-impact action requires approval.' };
    return { decision: 'allow', reason: state.autonomy === 5 ? 'Authorized under executive policy.' : 'Authorized under autonomous policy.' };
  }

  function recordAudit(entry) {
    state.audit.unshift({
      id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      category: entry.category || 'action',
      action: redact(entry.action || ''),
      reason: redact(entry.reason || ''),
      outcome: entry.outcome || 'success',
      device: 'desktop',
      costUsd: typeof entry.costUsd === 'number' ? entry.costUsd : null,
    });
    state.audit = state.audit.slice(0, 500);
    save();
    return state.audit[0];
  }

  function enqueueApproval(input, now = Date.now()) {
    const item = {
      id: `apr-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      action: redact(input.action || ''),
      reason: redact(input.reason || ''),
      app: String(input.app || ''),
      expectedResult: redact(input.expectedResult || ''),
      consequences: redact(input.consequences || ''),
      estimatedCostUsd: typeof input.estimatedCostUsd === 'number' ? input.estimatedCostUsd : null,
      taskId: input.taskId || null,
      capability: input.capability || 'control',
      impact: input.impact || 'medium',
      alternatives: Array.isArray(input.alternatives) ? input.alternatives.slice(0, 4) : [],
      createdAt: now,
      expiresAt: now + Math.max(15_000, Math.min(3_600_000, input.ttlMs || 120_000)),
      status: 'pending',
    };
    state.approvals = [item, ...state.approvals.map((a) => (a.status === 'pending' && a.expiresAt <= now ? { ...a, status: 'expired' } : a))].slice(0, 100);
    save();
    return item;
  }

  function resolveApproval(id, decision, now = Date.now()) {
    state.approvals = state.approvals.map((a) => (a.status === 'pending' && a.expiresAt <= now ? { ...a, status: 'expired' } : a));
    const idx = state.approvals.findIndex((a) => a.id === id);
    if (idx === -1 || state.approvals[idx].status !== 'pending') return null;
    const item = { ...state.approvals[idx], status: decision, resolvedAt: now };
    state.approvals[idx] = item;
    if (decision === 'approved_policy' && item.impact !== 'critical') {
      const k = `${item.capability}:${String(item.app || '*').toLowerCase()}`;
      if (!state.recurringPolicies.includes(k)) state.recurringPolicies.push(k);
    }
    recordAudit({ category: decision === 'denied' ? 'denial' : 'approval', action: item.action, reason: item.reason, outcome: decision === 'denied' ? 'denied' : 'success', costUsd: item.estimatedCostUsd });
    return item;
  }

  function update(patch = {}) {
    if ([1, 2, 3, 4, 5].includes(patch.autonomy)) state.autonomy = patch.autonomy;
    if ([1, 2, 3, 4, 5].includes(patch.proactivity)) state.proactivity = patch.proactivity;
    if (patch.permissions && typeof patch.permissions === 'object') {
      for (const c of CAPABILITIES) if (typeof patch.permissions[c] === 'boolean') state.permissions[c] = patch.permissions[c];
    }
    if (patch.privacy && typeof patch.privacy === 'object') {
      for (const k of Object.keys(state.privacy)) if (typeof patch.privacy[k] === 'boolean') state.privacy[k] = patch.privacy[k];
    }
    if (Array.isArray(patch.excludedApps)) {
      state.excludedApps = patch.excludedApps.map((s) => String(s).trim()).filter(Boolean).slice(0, 50);
    }
    save();
    return snapshot();
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(state));
  }

  return { CAPABILITIES, isExcluded, evaluate, recordAudit, enqueueApproval, resolveApproval, update, snapshot };
}

module.exports = { createGovernance, CAPABILITIES, redact };
