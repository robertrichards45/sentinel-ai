// Durable Checkpointed Desktop Tasks & Structured Dry-Run Preview Core.
// Persists multi-step task progress atomically so interrupted jobs survive PC sleep, restarts, or disconnects,
// and generates pre-flight dry-run previews for batch file/calendar/system actions before executing.
const fs = require('node:fs');
const path = require('node:path');

const DESTRUCTIVE_OP = /\b(delete|remove|unlink|rm|rmdir|wipe|purge|uninstall|format|overwrite|replace|reset|force)\b/i;
const EXTERNAL_OP = /\b(send|email|mail|post|publish|upload|submit|purchase|pay|transfer|wire|text|call)\b/i;
const READ_OP = /\b(read|list|search|find|scan|check|inspect|hash|view|get|status|screenshot)\b/i;
const SENSITIVE_TARGET = /(\.env|\.ssh|id_rsa|\.pem|\.key|\.p12|\.pfx|credentials|password|wallet|system32|\\windows\\)/i;

function classifyDryRunStep(step) {
  const op = String(step?.op || step?.type || '').trim();
  const target = String(step?.target || step?.path || step?.goal || '').trim();
  const normalizedOp = op.replace(/[_-]+/g, ' ');
  const combined = `${normalizedOp} ${target.replace(/[_-]+/g, ' ')}`;
  const touchesSensitive = SENSITIVE_TARGET.test(target);
  if (touchesSensitive || DESTRUCTIVE_OP.test(combined)) {
    return { risk: 'destructive', requiresApproval: true, reason: touchesSensitive ? 'Targets a sensitive/protected path' : 'Permanent or destructive operation' };
  }
  if (EXTERNAL_OP.test(combined)) {
    return { risk: 'external', requiresApproval: true, reason: 'External communication or irreversible side effect' };
  }
  if (READ_OP.test(normalizedOp) && !DESTRUCTIVE_OP.test(combined)) {
    return { risk: 'read', requiresApproval: false, reason: 'Read-only inspection' };
  }
  return { risk: 'modify', requiresApproval: false, reason: 'Reversible local modification' };
}

/** Builds a structured dry-run preview for a batch of planned operations before any side effects occur. */
function buildDryRunPreview(steps) {
  const list = Array.isArray(steps) ? steps.slice(0, 100) : [];
  const counts = { read: 0, modify: 0, external: 0, destructive: 0 };
  const analyzed = list.map((s, idx) => {
    const c = classifyDryRunStep(s);
    counts[c.risk]++;
    return {
      index: idx + 1,
      op: String(s?.op || s?.type || 'step').slice(0, 60),
      target: String(s?.target || s?.path || s?.goal || '').slice(0, 200),
      risk: c.risk,
      requiresApproval: c.requiresApproval,
      reason: c.reason,
    };
  });
  const requiresApproval = counts.destructive > 0 || counts.external > 0 || counts.modify >= 5;
  const parts = [];
  if (counts.read) parts.push(`${counts.read} read${counts.read === 1 ? '' : 's'}`);
  if (counts.modify) parts.push(`${counts.modify} edit${counts.modify === 1 ? '' : 's'}`);
  if (counts.external) parts.push(`${counts.external} external`);
  if (counts.destructive) parts.push(`${counts.destructive} destructive`);
  const summary = `Dry-run: ${analyzed.length} step${analyzed.length === 1 ? '' : 's'}${parts.length ? ` (${parts.join(', ')})` : ''}.${requiresApproval ? ' Approval required before executing.' : ' Safe to proceed.'}`;
  return { total: analyzed.length, counts, requiresApproval, summary, steps: analyzed };
}

function createCheckpointStore(filePath = '') {
  let tasks = [];
  if (filePath && fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (Array.isArray(parsed)) tasks = parsed.slice(-50);
    } catch {}
  }

  function save() {
    if (!filePath) return;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(tasks, null, 2));
      fs.renameSync(tmp, filePath);
    } catch {}
  }

  function upsert(task, now = Date.now()) {
    const id = String(task?.id ?? '').trim();
    const goal = String(task?.goal ?? '').trim().slice(0, 300);
    if (!id || !goal) throw new Error('Task checkpoint requires id and goal.');
    const steps = Array.isArray(task.steps)
      ? task.steps.slice(0, 50).map((s, i) => ({
          id: String(s?.id ?? `step-${i + 1}`),
          label: String(s?.label ?? '').slice(0, 200),
          status: ['pending', 'running', 'done', 'failed', 'skipped'].includes(s?.status) ? s.status : 'pending',
          note: s?.note ? String(s.note).slice(0, 300) : undefined,
          updatedAt: Number(s?.updatedAt) || now,
        }))
      : [];
    const status = ['queued', 'running', 'paused', 'interrupted', 'done', 'failed', 'stopped'].includes(task?.status)
      ? task.status : 'queued';
    const idx = tasks.findIndex((t) => t.id === id);
    const rec = {
      id,
      goal,
      status,
      kind: task?.kind === 'screen' ? 'screen' : 'background',
      steps,
      cursor: Number.isInteger(task?.cursor) ? task.cursor : 0,
      createdAt: idx >= 0 ? tasks[idx].createdAt : now,
      updatedAt: now,
    };
    if (idx >= 0) tasks[idx] = rec;
    else tasks.push(rec);
    if (tasks.length > 50) tasks = tasks.slice(-50);
    save();
    return rec;
  }

  function markStep(taskId, stepId, status, note = '', now = Date.now()) {
    const t = tasks.find((x) => x.id === String(taskId));
    if (!t) return null;
    const step = t.steps.find((s) => s.id === String(stepId));
    if (!step) return null;
    if (['pending', 'running', 'done', 'failed', 'skipped'].includes(status)) step.status = status;
    if (note) step.note = String(note).slice(0, 300);
    step.updatedAt = now;
    t.updatedAt = now;
    const nextPending = t.steps.findIndex((s) => s.status === 'pending' || s.status === 'running');
    t.cursor = nextPending >= 0 ? nextPending : t.steps.length;
    if (t.steps.length && t.steps.every((s) => s.status === 'done' || s.status === 'skipped')) t.status = 'done';
    save();
    return t;
  }

  /** Marks any in-flight tasks as interrupted on restart/sleep so they can resume cleanly from their last done step. */
  function recoverOnBoot(now = Date.now()) {
    let changed = false;
    for (const t of tasks) {
      if (t.status === 'running') {
        t.status = 'interrupted';
        t.updatedAt = now;
        for (const s of t.steps) if (s.status === 'running') { s.status = 'pending'; s.updatedAt = now; }
        changed = true;
      }
    }
    if (changed) save();
    return tasks.filter((t) => t.status === 'interrupted' || t.status === 'paused');
  }

  function list() { return tasks.map((t) => ({ ...t, steps: t.steps.map((s) => ({ ...s })) })); }
  function resumable() { return list().filter((t) => ['interrupted', 'paused', 'queued'].includes(t.status)); }

  return { upsert, markStep, recoverOnBoot, list, resumable };
}

module.exports = { classifyDryRunStep, buildDryRunPreview, createCheckpointStore };
