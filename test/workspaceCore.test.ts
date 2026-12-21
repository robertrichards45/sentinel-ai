import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorkspaceRecord,
  updateWorkspaceRecord,
  undoWorkspaceRecord,
  softDeleteWorkspaceRecord,
  restoreWorkspaceRecord,
} from '../src/workspaceCore';

test('workspaceCore supports revisions, undo, and soft-delete recovery', () => {
  let ws = createWorkspaceRecord('checklist', 'Pre-Shift Check', ['Radio', 'Keys'], 1000);
  assert.equal(ws.revision, 1);

  ws = updateWorkspaceRecord(ws, { data: ['Radio', 'Keys', 'Body Cam'] }, 'phone', 2000);
  assert.equal(ws.revision, 2);
  assert.equal(ws.history.length, 1);

  // Undo restores previous items
  ws = undoWorkspaceRecord(ws, 3000);
  assert.deepEqual(ws.data, ['Radio', 'Keys']);
  assert.equal(ws.revision, 3);

  // Soft delete and restore
  ws = softDeleteWorkspaceRecord(ws, 4000);
  assert.equal(ws.deletedAt, 4000);
  ws = restoreWorkspaceRecord(ws, 5000);
  assert.equal(ws.deletedAt, null);
});
