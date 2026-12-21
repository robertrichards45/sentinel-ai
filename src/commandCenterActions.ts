/**
 * Life Command Center & Roster Visual Card helpers.
 * Connects existing commandCenter, desktopDevices, meetings, and roster data
 * into validated ConversationalCards without duplicating storage.
 */
import { readCommandCenter, localReviewText } from './commandCenter';
import { pushConversationalCard } from './conversationalCardsCore';
import { desktopDevices } from './ai';
import { listMeetings } from './meetingNotes';
import { evaluatePersonnelScheduleAddition } from './personnelScheduleCore';

export async function openCommandCenterBrief(): Promise<string> {
  const [summary, devices, meetings, text] = await Promise.all([
    readCommandCenter().catch(() => null),
    desktopDevices().catch(() => []),
    listMeetings().catch(() => []),
    localReviewText().catch(() => 'Command center unavailable.'),
  ]);

  const devLine = devices.length
    ? devices.map((d) => `${d.name}: ${d.online ? 'Online' : 'Offline'}`).join(', ')
    : 'No paired PC connected';

  const recentMtg = meetings.slice(-3).reverse().map((m) => m.title);
  const dueSoon = (summary?.priorities ?? []).slice(0, 5);
  const overdueCount = summary?.overdue ?? 0;

  pushConversationalCard({
    id: `cc-${Date.now()}`,
    kind: 'command_center',
    title: 'Life Command Center',
    subtitle: `Devices: ${devLine}`,
    badge: overdueCount > 0 ? `${overdueCount} overdue` : 'Active',
    sections: [
      {
        heading: 'Assignments & Deadlines',
        items: dueSoon.length
          ? dueSoon.map((a) => `${a.title}${a.due ? ` (due ${a.due})` : ''}`)
          : ['No immediate assignment deadlines.'],
      },
      {
        heading: 'Connected Devices',
        items: [devLine],
      },
      ...(recentMtg.length ? [{ heading: 'Recent Meetings', items: recentMtg }] : []),
    ],
    actions: [
      { label: 'Open Shift Roster', actionType: 'open_roster' },
    ],
  });

  return `${text}\nDevices: ${devLine}.`;
}

export function emitRosterCard(date: string, names: string[], label = 'Shift Roster') {
  const uniqueNames = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
  if (!uniqueNames.length) return;

  // Evaluate baseline staffing check via personnelScheduleCore
  const now = Date.now();
  const sampleCheck = evaluatePersonnelScheduleAddition(
    [],
    {
      employeeId: uniqueNames[0],
      employeeName: uniqueNames[0],
      kind: 'watch_shift',
      startMs: now,
      endMs: now + 8 * 3600_000,
    },
    { totalShiftRosterCount: uniqueNames.length, minStaffing: 2 },
  );

  pushConversationalCard({
    id: `roster-${date}-${Date.now()}`,
    kind: 'roster',
    title: `${label} (${date})`,
    subtitle: `${uniqueNames.length} assigned${sampleCheck.warnings.length ? ' · ' + sampleCheck.warnings[0] : ''}`,
    badge: `${uniqueNames.length} personnel`,
    columns: ['Personnel', 'Status'],
    rows: uniqueNames.slice(0, 20).map((person, idx) => ({
      id: `p-${idx}-${person}`,
      cells: [person, 'Scheduled'],
      actions: [
        { label: 'Call', actionType: 'call', payload: { who: person } },
        { label: 'Text', actionType: 'text', payload: { who: person, body: '' } },
      ],
    })),
    actions: [{ label: 'Open Full Roster', actionType: 'open_roster', payload: { date } }],
  });
}
