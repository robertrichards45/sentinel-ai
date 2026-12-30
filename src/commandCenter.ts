import { assignments } from './assignments';
import { watchtower } from './watchtower';
import { pageWatch } from './pageWatch';
import { getSettings } from './settings';
import { commandCenter, commandCenterText, effectiveFocus } from './commandCenterCore';
import { defaultProjects, evaluateReleaseReadiness, summarizeSubscriptions, type ProjectRecord, type SubscriptionRecord } from './projectsCore';
import { detectStalledAgents, findAssignmentConflict, routeTaskToAgent, type DevAgent, type DevTaskAssignment } from './devCoordCore';
import { createWorkspaceRecord, updateWorkspaceRecord, undoWorkspaceRecord, type WorkspaceKind, type WorkspaceRecord } from './workspaceCore';

export async function readCommandCenter() {
  const [a, w, p] = await Promise.all([
    assignments.list().catch(() => null),
    watchtower.list().catch(() => null),
    pageWatch.list().catch(() => null),
  ]);
  const now = new Date();
  return commandCenter({ assignments: a, watch: w, pages: p }, now, effectiveFocus(getSettings().dashboardFocus, now.getTime()));
}

export async function localReviewText() {
  return commandCenterText(await readCommandCenter());
}

export function evaluateProjectPortfolio(projects: ProjectRecord[] = defaultProjects()) {
  return projects.map((p) => ({ project: p, readiness: evaluateReleaseReadiness(p) }));
}

export function summarizeTrackedSubscriptions(subs: SubscriptionRecord[], todayIso = new Date().toISOString().slice(0, 10)) {
  return summarizeSubscriptions(subs, todayIso);
}

export function checkDevAgentCoordination(agents: DevAgent[], proposed?: DevTaskAssignment, now = Date.now()) {
  const stalled = detectStalledAgents(agents, now);
  const conflict = proposed ? findAssignmentConflict(agents, proposed) : null;
  const routed = proposed ? routeTaskToAgent(agents, proposed) : null;
  return { stalled, conflict, routed };
}

export function createTrackedWorkspace(kind: WorkspaceKind, title: string, content: unknown) {
  return createWorkspaceRecord(kind, title, content);
}

export { updateWorkspaceRecord, undoWorkspaceRecord, type WorkspaceRecord };
