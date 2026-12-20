import test from 'node:test';
import assert from 'node:assert/strict';
import { detectStalledAgents, findAssignmentConflict, routeTaskToAgent, type DevAgent } from '../src/devCoordCore';

test('devCoordCore detects stalled agents and prevents branch/path conflicts', () => {
  const now = 2_000_000;
  const agents: DevAgent[] = [
    {
      id: 'ag-1', kind: 'antigravity', name: 'Antigravity', status: 'working',
      project: 'BeyondRep', branch: 'feat/watch', taskTitle: 'Fix Watch',
      ownedPaths: ['ios/WatchApp/'], costUsd: 0.4, lastHeartbeatAt: now - 20 * 60_000,
    },
    {
      id: 'cx-1', kind: 'codex', name: 'Codex', status: 'idle',
      project: null, branch: null, taskTitle: null,
      ownedPaths: [], costUsd: 0.2, lastHeartbeatAt: now,
    },
  ];

  const checked = detectStalledAgents(agents, now);
  assert.equal(checked[0].status, 'stalled');
  assert.equal(checked[1].status, 'idle');

  // Same branch conflict
  const c1 = findAssignmentConflict(agents, { project: 'BeyondRep', branch: 'feat/watch', ownedPaths: ['src/'] });
  assert.equal(c1.conflict, true);

  // Overlapping path conflict on different branch
  const c2 = findAssignmentConflict(agents, { project: 'BeyondRep', branch: 'feat/other', ownedPaths: ['ios/WatchApp/View.swift'] });
  assert.equal(c2.conflict, true);

  // Safe independent task routes to Codex
  const routed = routeTaskToAgent(agents, { project: 'BeyondRep', branch: 'review/pr-42', ownedPaths: ['docs/'], preferredKind: 'codex' });
  assert.equal(routed.agent?.id, 'cx-1');
});
