/**
 * Conversational PC File Search with 9-step automatic diagnostic & safe retry workflow.
 */
import { desktopDevices, desktopFilesRequest, desktopFilesResult } from './ai';
import { checkNet } from './netState';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';
import { backoffDelayMs, isSafeIdempotentTask } from './reliabilityCore';
import { pushConversationalCard } from './conversationalCardsCore';
import {
  diagnoseDeviceAvailability,
  formatPcFileSearchResult,
  type SearchResponsePayload,
} from './pcFileSearchCore';

async function pollResult(reqId: string, timeoutMs = 20000): Promise<SearchResponsePayload> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await desktopFilesResult(reqId);
    if (r.ready) return (r.result || { ok: false, error: 'Empty response from PC companion.' }) as SearchResponsePayload;
    await new Promise((res) => setTimeout(res, 450));
  }
  throw new Error('TIMEOUT');
}

export async function searchPcFiles(query: string, folderPath?: string): Promise<string> {
  const s = getSettings();
  if (s.privacyMode || isolated(s)) {
    return 'Privacy mode is on, so I will not access files on your computer.';
  }
  const q = String(query || '').trim();
  if (!q) return 'What filename or text should I search for on your computer?';

  // Step 1: Verify backend availability
  const backendOk = await checkNet();
  if (!backendOk) {
    return diagnoseDeviceAvailability([], false).reason + ' ' + diagnoseDeviceAvailability([], false).guidance;
  }

  // Step 2 & 3: Verify device registration & companion heartbeat
  let devices = await desktopDevices().catch(() => []);
  let diag = diagnoseDeviceAvailability(devices, true);

  // Step 4 & 5: If reconnecting/temporarily unavailable, wait with bounded backoff and re-verify before failing
  if (!diag.canSearch && (diag.state === 'reconnecting' || diag.state === 'no_device')) {
    await new Promise((res) => setTimeout(res, backoffDelayMs(1, 1500, 5000)));
    devices = await desktopDevices().catch(() => []);
    diag = diagnoseDeviceAvailability(devices, true);
  }

  if (!diag.canSearch) {
    return `${diag.reason} ${diag.guidance}`.trim();
  }

  // Step 6, 7 & 8: Dispatch search + safe bounded single retry on timeout
  const payload: Record<string, unknown> = { query: q, includeContents: true };
  if (folderPath && folderPath.trim()) payload.path = folderPath.trim();

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const req = await desktopFilesRequest('search', payload);
      if (!req.reqId) return 'Backend did not issue a file-search request ID.';
      const result = await pollResult(req.reqId, 20000);
      if (result?.ok && Array.isArray(result.items) && result.items.length > 0) {
        pushConversationalCard({
          id: `pcsearch-${Date.now()}`,
          kind: 'search_results',
          title: `PC files matching "${q}"`,
          subtitle: `${result.items.length} file${result.items.length === 1 ? '' : 's'} on ${diag.deviceName}`,
          badge: 'PC Files',
          columns: ['File', 'Match', 'Location'],
          rows: result.items.slice(0, 12).map((it, idx) => ({
            id: `pcf-${idx}`,
            cells: [it.name, it.matchType || 'name', it.path],
          })),
        });
      }
      return formatPcFileSearchResult(q, result);
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (/401|unpaired|revoked/i.test(msg)) {
        return 'Authentication failed for your paired PC. Re-pair it in Settings → Desktop Alice.';
      }
      if (attempt === 1 && msg === 'TIMEOUT' && isSafeIdempotentTask({
        id: 'pc-file-search',
        actionType: 'pc_file_search',
        kind: 'background',
        permission: 'read',
        mutating: false,
        irreversible: false,
        goal: q,
      })) {
        // Re-check device state and apply bounded backoff before retrying once
        await new Promise((res) => setTimeout(res, backoffDelayMs(attempt, 1000, 4000)));
        const latest = await desktopDevices().catch(() => []);
        const recheck = diagnoseDeviceAvailability(latest, true);
        if (!recheck.canSearch) return `${recheck.reason} ${recheck.guidance}`.trim();
        continue;
      }
      if (msg === 'TIMEOUT') {
        return `Your PC companion (${diag.deviceName}) is connected, but the search for "${q}" timed out. Try narrowing the search or opening Files.`;
      }
      return `Could not complete PC file search: ${msg.slice(0, 160)}`;
    }
  }
  return 'PC file search did not complete.';
}
