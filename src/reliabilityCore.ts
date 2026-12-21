/**
 * Pure reliability, recovery, and AI-cost optimization helpers for Alice.
 * Zero React Native / Expo imports so all invariants run directly under Node test runners.
 */

export type ConnectionHealthState = 'connected' | 'reconnecting' | 'offline';

export interface TaskCandidate {
  id: string | number;
  goal: string;
  kind?: 'background' | 'screen' | string;
  status?: string;
}

export interface HistoryTurn {
  role: 'user' | 'assistant' | 'system' | string;
  text: string;
}

/**
 * Compute bounded exponential backoff with optional deterministic jitter factor [0..1].
 */
export function backoffDelayMs(
  attempt: number,
  baseMs = 1500,
  maxMs = 30000,
  jitterSample = 0.5,
): number {
  const safeAttempt = Math.max(1, Math.floor(Number.isFinite(attempt) ? attempt : 1));
  const safeBase = Math.max(100, Number.isFinite(baseMs) ? baseMs : 1500);
  const safeMax = Math.max(safeBase, Number.isFinite(maxMs) ? maxMs : 30000);
  const clampedJitter = Math.max(0, Math.min(1, Number.isFinite(jitterSample) ? jitterSample : 0.5));
  const raw = safeBase * Math.pow(1.4, Math.min(safeAttempt - 1, 10));
  const multiplier = 0.85 + clampedJitter * 0.3;
  return Math.min(safeMax, Math.round(raw * multiplier));
}

/**
 * Truthfully classify connection state; never report 'connected' while failures > 0 or offline.
 */
export function classifyReconnectState(fails: number, online: boolean): ConnectionHealthState {
  if (!online) return 'offline';
  if (fails > 0) return 'reconnecting';
  return 'connected';
}

const NON_IDEMPOTENT_PATTERN =
  /\b(buy|purchase|pay|checkout|order|send\s+email|send\s+message|text\s+|call\s+|delete|remove|erase|transfer|wire|submit|post|publish|install|uninstall)\b/i;

/**
 * Determine whether an interrupted task is safe for automatic idempotent recovery.
 * Irreversible, external-communication, destructive, or financial goals require explicit user resume.
 */
export function isSafeIdempotentTask(task: TaskCandidate): boolean {
  if (!task || typeof task.goal !== 'string' || !task.goal.trim()) return false;
  if (task.kind === 'screen') return false;
  return !NON_IDEMPOTENT_PATTERN.test(task.goal);
}

/**
 * Trim conversation history to bounded turns and characters while removing consecutive duplicates
 * to avoid wasted AI tokens.
 */
export function coalesceHistory(
  history: HistoryTurn[],
  maxTurns = 10,
  maxCharsPerTurn = 1500,
): HistoryTurn[] {
  if (!Array.isArray(history) || maxTurns <= 0) return [];
  const deduped: HistoryTurn[] = [];
  for (const item of history) {
    if (!item || typeof item.text !== 'string') continue;
    const text = item.text.trim().slice(0, Math.max(1, maxCharsPerTurn));
    if (!text) continue;
    const role = item.role || 'user';
    const prev = deduped[deduped.length - 1];
    if (prev && prev.role === role && prev.text === text) continue;
    deduped.push({ role, text });
  }
  return deduped.slice(-maxTurns);
}
