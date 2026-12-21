/** Pure iPhone Control Capability Registry & Automation Designer core (AL-48 to AL-52).
 *  Strictly distinguishes directly executable APIs, Shortcut handoffs, and OS-restricted actions. */

export type ExecutionMechanism = 'direct_api' | 'shortcut_handoff' | 'settings_url' | 'unsupported';

export type DeviceCapabilityEntry = {
  id: string;
  label: string;
  mechanism: ExecutionMechanism;
  verifiable: boolean;
  requiresUnlocked: boolean;
  shortcutNameHint?: string;
  alternative?: string;
};

export const IPHONE_CAPABILITY_REGISTRY: DeviceCapabilityEntry[] = [
  { id: 'flashlight', label: 'Flashlight (On/Off/Brightness)', mechanism: 'direct_api', verifiable: true, requiresUnlocked: false },
  { id: 'brightness', label: 'Screen Brightness', mechanism: 'direct_api', verifiable: true, requiresUnlocked: true },
  { id: 'media_playback', label: 'Apple Music / Media Playback', mechanism: 'direct_api', verifiable: true, requiresUnlocked: false },
  { id: 'timers_alarms', label: 'Timers & Alarms (Notifications)', mechanism: 'direct_api', verifiable: true, requiresUnlocked: false },
  { id: 'calendar_reminders', label: 'Calendar & Reminders', mechanism: 'direct_api', verifiable: true, requiresUnlocked: true },
  { id: 'open_app', label: 'Open Supported Apps (URL Schemes)', mechanism: 'direct_api', verifiable: false, requiresUnlocked: true },
  { id: 'appearance_mode', label: 'Light / Dark Appearance', mechanism: 'shortcut_handoff', verifiable: false, requiresUnlocked: true, shortcutNameHint: 'Set Appearance' },
  { id: 'focus_mode', label: 'Focus Modes / Work Focus / DND', mechanism: 'shortcut_handoff', verifiable: false, requiresUnlocked: true, shortcutNameHint: 'Set Focus' },
  { id: 'low_power_mode', label: 'Low Power Mode', mechanism: 'shortcut_handoff', verifiable: false, requiresUnlocked: true, shortcutNameHint: 'Set Low Power Mode' },
  { id: 'volume', label: 'System Volume', mechanism: 'shortcut_handoff', verifiable: false, requiresUnlocked: true, shortcutNameHint: 'Set Volume' },
  { id: 'settings_nav', label: 'Open iPhone Settings', mechanism: 'settings_url', verifiable: false, requiresUnlocked: true },
  {
    id: 'uninstall_apps',
    label: 'Inspect Usage History / Silently Uninstall Unrelated Apps',
    mechanism: 'unsupported',
    verifiable: false,
    requiresUnlocked: true,
    alternative: 'iOS does not let third-party apps inspect other apps’ usage or uninstall them. Open Settings → General → iPhone Storage to review unused apps or enable Offload Unused Apps.',
  },
];

export function lookupIphoneCapability(id: string): DeviceCapabilityEntry | null {
  return IPHONE_CAPABILITY_REGISTRY.find((c) => c.id === id) ?? null;
}

export type RoutineStep = {
  capabilityId: string;
  params: Record<string, string | number | boolean>;
};

export type AutomationRoutine = {
  id: string;
  name: string;
  triggerPhrase: string;
  enabled: boolean;
  steps: RoutineStep[];
  createdAt: number;
  updatedAt: number;
};

export function classifyRoutine(routine: AutomationRoutine): {
  executableDirectly: boolean;
  requiresShortcutSetup: boolean;
  unsupportedSteps: string[];
  summary: string;
} {
  const unsupportedSteps: string[] = [];
  let requiresShortcutSetup = false;

  for (const st of routine.steps) {
    const cap = lookupIphoneCapability(st.capabilityId);
    if (!cap || cap.mechanism === 'unsupported') {
      unsupportedSteps.push(cap?.label ?? st.capabilityId);
    } else if (cap.mechanism === 'shortcut_handoff') {
      requiresShortcutSetup = true;
    }
  }

  const executableDirectly = unsupportedSteps.length === 0 && !requiresShortcutSetup;
  const summary = unsupportedSteps.length
    ? `Contains unsupported iOS steps: ${unsupportedSteps.join(', ')}.`
    : requiresShortcutSetup
      ? 'Uses Apple Shortcuts handoff for system settings; launching a Shortcut does not guarantee completion.'
      : 'All steps execute directly through supported iOS APIs.';
  return { executableDirectly, requiresShortcutSetup, unsupportedSteps, summary };
}

export function formatActionVerification(
  capabilityId: string,
  succeeded: boolean,
  detail?: string,
): { confirmed: boolean; status: 'verified_changed' | 'handed_off_to_ios' | 'unsupported' | 'failed'; message: string } {
  const cap = lookupIphoneCapability(capabilityId);
  if (!cap || cap.mechanism === 'unsupported') {
    return {
      confirmed: false,
      status: 'unsupported',
      message: cap?.alternative ?? 'This operation is not supported by iOS for third-party apps.',
    };
  }
  if (!succeeded) {
    return { confirmed: false, status: 'failed', message: detail || `${cap.label} did not succeed.` };
  }
  if (cap.verifiable) {
    return { confirmed: true, status: 'verified_changed', message: detail || `${cap.label} verified.` };
  }
  return {
    confirmed: false,
    status: 'handed_off_to_ios',
    message: detail || `Handed off "${cap.label}" to iOS/Shortcuts. Verify the result on your phone.`,
  };
}
