/** Typed action risk policy: permanent/destructive/emergency/remote-PC actions require confirmation. */
import {
  AUTONOMY_LABELS,
  CAPABILITIES,
  defaultGovernanceState,
  evaluateActionPolicy,
  redactSecrets,
  type AutonomyLevel,
  type GovernanceState,
} from './governanceCore';

export {
  AUTONOMY_LABELS,
  CAPABILITIES,
  defaultGovernanceState,
  evaluateActionPolicy,
  redactSecrets,
  type AutonomyLevel,
  type GovernanceState,
};

export type ActionRiskTier = 'read' | 'write_local' | 'write_external' | 'destructive' | 'remote_pc' | 'emergency';

export const PERMANENT_ACTION_RE = /^(Remove |Start meeting recording|Restore Alice backup|Undo |Replace the names|Call 911|Cancel scheduled)/;

const HIGH_RISK_ACTION_TYPES = new Set([
  'calendar_remove', 'undo_last', 'names_save', 'call_911', 'restore_backup',
  'meeting_start', 'cancel_timers', 'pc_do', 'pc_send', 'pc_file', 'computer_task',
]);

export function actionRiskTier(actionType: string): ActionRiskTier {
  if (actionType === 'call_911') return 'emergency';
  if (['calendar_remove', 'undo_last', 'names_save', 'restore_backup', 'cancel_timers'].includes(actionType)) return 'destructive';
  if (['pc_do', 'pc_send', 'pc_file', 'computer_task'].includes(actionType)) return 'remote_pc';
  if (['email', 'text', 'call', 'run_shortcut'].includes(actionType)) return 'write_external';
  if (['event', 'calendar_update', 'reminder', 'place_reminder', 'remember', 'note', 'person_note', 'meeting_start'].includes(actionType)) return 'write_local';
  return 'read';
}

export function requiresConfirmation(title: string, confirmActionsSetting = false, actionType?: string): boolean {
  if (PERMANENT_ACTION_RE.test(title)) return true;
  if (actionType && HIGH_RISK_ACTION_TYPES.has(actionType)) return true;
  if (confirmActionsSetting && actionType && actionRiskTier(actionType) !== 'read') return true;
  return false;
}
