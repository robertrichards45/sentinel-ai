/** Pure Development Agent Coordination & Conflict Prevention core (AL-34, AL-35). */

export type AgentKind = 'antigravity' | 'claude_code' | 'codex' | 'copilot';
export type AgentStatus = 'idle' | 'working' | 'stalled' | 'blocked' | 'offline';

export type DevAgent = {
  id: string;
  kind: AgentKind;
  name: string;
  status: AgentStatus;
  project: string | null;
  branch: string | null;
  taskTitle: string | null;
  ownedPaths: string[];
  costUsd: number;
  lastHeartbeatAt: number;
};

export type DevTaskAssignment = {
  id: string;
  project: string;
  branch: string;
  title: string;
  ownedPaths: string[];
  assignedAgentId: string | null;
  status: 'queued' | 'in_progress' | 'review' | 'done' | 'blocked';
};

export function detectStalledAgents(agents: DevAgent[], now: number, stallThresholdMs = 15 * 60_000): DevAgent[] {
  return agents.map((a) =>
    a.status === 'working' && now - a.lastHeartbeatAt > stallThresholdMs ? { ...a, status: 'stalled' as const } : a,
  );
}

/** Prevents two active agents from working on the same branch or overlapping owned paths. */
export function findAssignmentConflict(
  agents: DevAgent[],
  candidate: { project: string; branch: string; ownedPaths: string[] },
): { conflict: boolean; reason: string | null; conflictingAgentId: string | null } {
  const active = agents.filter((a) => a.status === 'working' || a.status === 'stalled');
  for (const a of active) {
    if (a.project === candidate.project && a.branch && a.branch === candidate.branch) {
      return {
        conflict: true,
        reason: `${a.name} is already active on branch "${candidate.branch}" in ${candidate.project}.`,
        conflictingAgentId: a.id,
      };
    }
    const overlap = candidate.ownedPaths.find((p) =>
      a.ownedPaths.some((op) => p.startsWith(op) || op.startsWith(p)),
    );
    if (overlap && a.project === candidate.project) {
      return {
        conflict: true,
        reason: `${a.name} already owns path "${overlap}" in ${candidate.project}.`,
        conflictingAgentId: a.id,
      };
    }
  }
  return { conflict: false, reason: null, conflictingAgentId: null };
}

export function routeTaskToAgent(
  agents: DevAgent[],
  task: { project: string; branch: string; ownedPaths: string[]; preferredKind?: AgentKind },
): { agent: DevAgent | null; reason: string } {
  const conflict = findAssignmentConflict(agents, task);
  if (conflict.conflict) {
    return { agent: null, reason: conflict.reason ?? 'Branch or path conflict.' };
  }
  const idle = agents.filter((a) => a.status === 'idle');
  if (!idle.length) return { agent: null, reason: 'No idle development agents available.' };
  if (task.preferredKind) {
    const match = idle.find((a) => a.kind === task.preferredKind);
    if (match) return { agent: match, reason: `Matched preferred ${match.name}.` };
  }
  // Pick lowest-cost idle agent
  const best = [...idle].sort((a, b) => a.costUsd - b.costUsd)[0];
  return { agent: best, reason: `Assigned to available agent ${best.name}.` };
}
