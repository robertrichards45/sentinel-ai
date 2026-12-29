import {styleConfirmation} from './responseStyleCore';
import { healthSummary } from './health';
import { musicControl } from './music';
import { checkEmail, readEmail, sendEmail, replyEmail, archiveEmail, emailDigest } from './gmail';
import { briefingHooks } from './briefingHooks';
import { runForesight } from './foresight';
import { whatsNewText, markNewsTold, checkReleaseStatus } from './whatsNew';
import { homeControl, iftttTrigger, runWebhook } from './connections';
import { CAPABILITIES_SPOKEN } from './capabilities';
import { coach, logSet, workoutHistory } from './coach';
import { foresightText } from './foresight';
import { shop } from './shop';
import { selfCheck, repairStatus } from './selfRepair';
import { recallText, logTurn, recentActions } from './convoLog';
import { dateRange } from './recallCore';
import { openApp } from './apps';
import { makeFile } from './makeFile';
import { learnWord } from './vocab';
import { AppState } from 'react-native';
import { scanDocument } from './docScan';
import { photoToPlanner } from './photoFile';
import { catchUpText } from './catchUp';
import { personNote, personInfo } from './people';
import { readThis } from './readAloud';
import { recapText } from './recap';
import { runShortcut } from './shortcutsRun';
import { addToList, readList, checkOff } from './lists';
import { emergencyText, call911 } from './emergency';
import { startNotes, stopNotes, pauseNotes, resumeNotes } from './meetingNotes';
import { startDirections, stopDirections } from './navigation';
import { resolvePlace, driveMinutes } from './places';
import { setLook } from './triggers';
import { callContact, textContact, setTimer, setAlarm, cancelTimers, playMusic } from './comms';
import { restartLiveSoon } from './liveRestart';
import { respond } from './ai';
import { readJson, writeJson } from './storage';
import { agendaText, calendarAnswer } from './agenda';
import { changeCalendarEvent } from './calendarEvents';
import {calendarWrite} from './calendarWriteQueue';
import { planEventSlots, evaluateSlots, conflictReport, type EventSlot } from './eventPlanCore';
import { buildRule, describeRule } from './recurrenceCore';
import { assignments } from './assignments';
import { roster } from './roster';
import { whoIsWorkingBrief } from './whoIsWorkingCore';
import { REGULAR_SHIFT, rosterEntryText, rosterKey, shiftNames } from './rosterCore';
import { localDate } from './assignmentCore';
import { watchtower } from './watchtower';
import { importedRepwrightStatus } from './repwrightBridge';
import { goToSleep } from './quiet';
import { note, flushDiary } from './diary';
import { Alert, Linking } from 'react-native';
import * as Calendar from 'expo-calendar';
import * as Location from 'expo-location';
import * as MailComposer from 'expo-mail-composer';
import {isolated} from './contextScopeCore';
import { Action, validateAction } from './intents';
import {ActionContext,approvalLifetime,memoryApproval,nativeApprovalCurrent} from './actionApprovalCore';
import { actionReview } from './actionReview';
import { memory } from './memory';
import { getSettings, updateSettings, onSettings, type Settings } from './settings';
import { glassesStatusText } from './glassesState';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import { documentHtml, fileNameFor } from './docCore';
import { describeWeather } from './weatherCore';
import { clockTime, clockDateTime, clockParts } from './timeFormat';
import { voiceSettingChange } from './settingsVoiceCore';

/** Alice's documents live in the app's Documents folder ("On My iPhone > Alice" in Files). */
async function saveDocument(title: string, format: 'pdf' | 'text', content: string): Promise<File> {
  const dir = new Directory(Paths.document, 'Alice Documents');
  if (!dir.exists) dir.create();
  let name = fileNameFor(title, format === 'pdf' ? 'pdf' : 'md');
  if (new File(dir, name).exists) name = name.replace(/(\.\w+)$/, ` ${new Date().toISOString().slice(0, 16).replace(':', '.')}$1`);
  const dest = new File(dir, name);
  if (format === 'pdf') {
    const { uri } = await Print.printToFileAsync({ html: documentHtml(title, content) });
    new File(uri).move(dest);
  } else {
    dest.create();
    await dest.write(content);
  }
  return dest;
}

/** Legacy local command preference remains separate from model-proposed writes. */
let voiceDepth=0,approvalBusy=false,approvalRevision=0;
let approvalPolicy=JSON.stringify([getSettings().privacyMode,isolated(getSettings())]);
onSettings(s=>{const next=JSON.stringify([s.privacyMode,isolated(s)]);if(next!==approvalPolicy){approvalRevision++;approvalPolicy=next;}});
AppState.addEventListener('change',st=>{if(st!=='active')approvalRevision++;});
export async function byVoice<T>(fn:()=>Promise<T>):Promise<T>{voiceDepth++;try{return await fn();}finally{voiceDepth--;}}
function current(ctx?:ActionContext){return !isolated(getSettings())&&(!ctx||(ctx.isCurrent()&&!getSettings().privacyMode));}
/** Robert's policy (Dec 2026): Alice acts without asking, except for permanent removals and recording other people.
 *  Texts and calls still go through Apple's own Send/Call screen, which iOS always requires. */
import { requiresConfirmation } from './actionPolicyCore';
async function confirm(title:string,msg:string,ctx?:ActionContext,inApp=false,actionType?:string):Promise<(()=>boolean)|null>{
 if(!requiresConfirmation(title,getSettings().confirmActions,actionType)){if(!current(ctx))return null;const rev=approvalRevision;return ()=>current(ctx)&&rev===approvalRevision;}
 if(!ctx&&!requiresConfirmation(title,false,actionType)&&(!getSettings().confirmActions||voiceDepth>0||AppState.currentState!=='active')){const rev=approvalRevision;return ()=>current(ctx)&&rev===approvalRevision;}
 if(approvalBusy||!current(ctx)||AppState.currentState!=='active')return null;
 approvalBusy=true;const began=Date.now(),rev=approvalRevision;
 try{
  const valid=(yes:boolean)=>nativeApprovalCurrent(yes,current(ctx),AppState.currentState==='active',!!ctx&&getSettings().privacyMode,Date.now()-began,rev,approvalRevision);
  const yes=inApp?await actionReview.request(title,msg,()=>valid(true)):await new Promise<boolean>(res=>{
   let done=false;const finish=(ok:boolean)=>{if(done)return;done=true;clearTimeout(timer);res(ok);};
   const timer=setTimeout(()=>finish(false),approvalLifetime);
   Alert.alert(title,msg,[{text:'Cancel',style:'cancel',onPress:()=>finish(false)},{text:'Confirm',onPress:()=>finish(true)}],{cancelable:true,onDismiss:()=>finish(false)});
  });
  const guard=()=>valid(yes);
  return guard()?guard:null;
 }finally{approvalBusy=false;}
}

let lastMade: { what: string; remove: () => Promise<unknown> } | null = null;
let lastReportId: string | null = null;
const UNDO = ' Say "undo" if that\'s wrong.';

/** Calendar to write to: the iPhone's default, or the first one that accepts new events. */
async function writableCalendar(): Promise<any> {
  try { const d: any = Calendar.getDefaultCalendarSync(); if (d && d.allowsModifications === true) return d; } catch {}
  const cals: any[] = await Calendar.getCalendars('event' as any);
  const c = cals.find((x) => x.allowsModifications && /icloud|calendar/i.test(`${x.source?.name ?? ''} ${x.title ?? ''}`)) ?? cals.find((x) => x.allowsModifications);
  if (!c) throw new Error('There is no calendar on this iPhone that I can add to. Open the Calendar app once, then try again.');
  return c;
}

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString() : 'no time set');

/** Runs one action. Returns a short sentence to speak about the outcome (truthful). */
/** Every action Alice takes is logged (with what came of it), so "why did you do that?" has an answer. */
function executeAction(a: Action,ctx?:ActionContext): Promise<string> {
  return a.type==='event'||a.type==='calendar_update'||a.type==='calendar_remove'
    ? calendarWrite(()=>runActionInner(a,ctx)):runActionInner(a,ctx);
}
export async function runAction(a: Action,ctx?:ActionContext): Promise<string> {
  if(isolated(getSettings()))return 'Actions are disabled in isolated conversation. Switch to personal conversation to use assistant tools.';
  if(!current(ctx))return 'Request cancelled; no action started.';
  let out: string;
  try { out = await executeAction(a,ctx); }
  catch (e: any) { out = `Failed: ${e?.message ?? e}`; logAction(a, out); void import('./activity').then((m) => m.recordActivity(a.type, out)).catch(() => {}); throw e; }
  if (!['recall', 'explain', 'agenda', 'catch_up', 'assignment_list', 'repwright_status', 'watch_review'].includes(a.type)) logAction(a, out);
  if (a.type !== 'activity_log') void import('./activity').then((m) => m.recordActivity(a.type, out)).catch(() => {});
  return out;
}
function logAction(a: Action, result: string) {
  if (a.type === 'calendar_update' || a.type === 'calendar_remove') return;
  if (a.type === 'roster_add' || a.type === 'roster_list' || a.type === 'names_save' || a.type === 'names_list') return;
  if (isolated(getSettings())||!getSettings().memoryEnabled||getSettings().privacyMode||memoryApproval(a)) return;
  const { type, ...rest } = a as any;
  const args = Object.entries(rest).filter(([k]) => k !== 'content').map(([k, v]) => `${k}: ${String(v).slice(0, 60)}`).join(', ');
  logTurn('assistant', `[action] ${type}${args ? ` (${args})` : ''} -> ${result.slice(0, 200)}`).catch(() => {});
}

async function runActionInner(a: Action,ctx?:ActionContext): Promise<string> {
  if(isolated(getSettings()))return 'Actions are disabled in isolated conversation.';
  if(!current(ctx))return 'Request cancelled; no action started.';
  const proposal=ctx?memoryApproval(a):null;
  const undoTarget=a.type==='undo_last'?lastMade:null;
  if(a.type==='undo_last'&&!undoTarget)return "There's nothing for me to undo.";
  if (a.type === 'remember' && !getSettings().memoryEnabled) return 'Turn on Personal memory in the Memory tab before saving a fact.';
  const approved=proposal?await confirm(proposal.title,a.type==='undo_last'&&undoTarget?undoTarget.what:proposal.body,ctx,true):()=>current(ctx);
  if(!approved||!approved())return 'Memory or undo action not approved. Nothing was changed.';
  switch (a.type) {
    case 'assignment_create': {
      const r=await assignments.create(a);
      return r.created ? `Tracking ${r.assignment.title}${r.assignment.due?', due '+r.assignment.due:''}. I have not performed the assignment.` : `Already tracking ${r.assignment.title}.`;
    }
    case 'watch_draft': {const r=await watchtower.draft(a);return r.created?'Drafted '+r.rule.title+'. Review and enable it on the Home screen. It is not active.':'A rule with that name already exists; review it on Home.';}
    case 'watch_review': return watchtower.describe();
    case 'assignment_list': return assignments.describe();
    case 'command_center': return (await import('./commandCenterActions')).openCommandCenterBrief();
    case 'universal_search': return (await import('./universalSearch')).searchEverything(a.query, a.scopes as any);
    case 'computer_task': return (await import('./computerJobs')).sendJobToComputer(a.goal);
    case 'computer_status': return (await import('./computerJobs')).computerStatus();
    case 'pc_file_search': return (await import('./pcFileSearch')).searchPcFiles(a.query, a.path);
    case 'calendar_series': return (await import('./calendarSeries')).changeCalendarSeries(a, (title, body) => confirm(title, body, ctx ?? { isCurrent: () => current(ctx) }, true));
    case 'activity_log': { (await import('./screens/Activity')).openActivity(); return (await import('./activity')).activityText(a.days ?? 1); }
    case 'hours': return (await import('./hours')).hours(a);
    case 'shift_report': return (await import('./shiftReport')).shiftReport(a);
    case 'backup': {
      const wb = await import('./weeklyBackup');
      if (a.restore) return wb.restoreFromPc(async (msg) => !!(await confirm('Restore Alice backup', msg, ctx))).catch((e: any) => `Restore didn't finish: ${String(e?.message ?? e).slice(0, 160)}`);
      return wb.backupNow().catch((e: any) => `Backup didn't finish: ${String(e?.message ?? e).slice(0, 160)}`);
    }
    case 'library': return (await import('./library')).library(a);
    case 'phone_control': return (await import('./phoneControl')).phoneControl(a);
    case 'show_roster': {
      const { openShiftRoster } = await import('./screens/ShiftRoster'); const { validProposals, shiftRows } = await import('./shiftViewCore'); const { localDate } = await import('./assignmentCore');
      const date = a.date ?? localDate(new Date());
      const list = await roster.list({ date, kind: 'work', query: a.roster }, 60);
      const lineup = (await roster.loadNames('My shift', date))?.names ?? null, regular = (await roster.loadNames('My shift'))?.names ?? null;
      const rows = shiftRows(list.rows, lineup, regular);
      const proposals = validProposals(a.proposals, rows);
      openShiftRoster({ date, roster: a.roster, proposals });
      return `Showing the roster for ${date}: ${rows.length} ${rows.length === 1 ? 'person' : 'people'}.${proposals.length ? ` ${proposals.length} suggested change${proposals.length > 1 ? 's are' : ' is'} waiting for your approval in the window.` : ''}`;
    }
    case 'fill_form': return (await import('./formFill')).fillForm(a);
    case 'develop': {
      try { const r = await (await import('./ai')).sendProblemReport(a.request, 'feature', String((await import('./buildIdentity')).BUILD_IDENTITY?.sha ?? '').slice(0, 12), 'feature', a.provider ?? 'auto'); lastReportId = r.id; return `Got it. I queued that with the ${a.provider && a.provider !== 'auto' ? a.provider : 'preferred'} repair provider (request ${r.id}). I’ll report the retained status and verified result.`; }
      catch { return "I couldn't reach the server to file that request. Try again in a moment."; }
    }
    case 'report_status': {
      const id = a.id ?? lastReportId;
      if (!id) return "I don't have a recent report from this session. Tell me the report number.";
      try { const r = await (await import('./ai')).reportStatus(id); const st = r.status === 'fixed' ? `fixed${r.by ? ' by ' + r.by : ''}` : r.status === 'needs_robert' ? 'waiting on you' : r.status === 'in_progress' ? 'being worked on' : 'still open'; return `Report ${r.id} is ${st}${r.provider ? ` via ${r.provider}` : ''}.${r.note ? ' ' + r.note : ''}`; }
      catch { return `I couldn't find report ${id}.`; }
    }
    case 'repair_provider': {
      try { const r = await (await import('./ai')).repairIntegrationAction('select', a.provider); return `Preferred repair provider is now ${r.selectedProvider ?? a.provider}. I will keep the connection status visible before submitting work.`; }
      catch { return `I couldn't select ${a.provider} because that repair connection is not available.`; }
    }
    case 'pc_do': return (await import('./pcFiles')).doOnPc(a.goal);
    case 'pc_send': return (await import('./pcFiles')).sendToPc(a.source, a.folder);
    case 'pc_file': return (await import('./pcFiles')).fetchFromPc(a.query, a.path, a.choice);
    case 'change_setting': {
      const r = voiceSettingChange(a.setting, a.value);
      if ('error' in r) return r.error;
      await updateSettings(r.patch as Partial<Settings>);
      return r.said;
    }
    case 'roster_list': return roster.describe(a);
    case 'names_list':
      if (!a.label || rosterKey(a.label) === rosterKey(REGULAR_SHIFT)) {
        // Work questions: the lineup, roster, regular crew AND that day's calendar, all at once.
        const date = a.date ?? localDate(new Date());
        const sources = await roster.shiftSources(date);
        const { emitRosterCard } = await import('./commandCenterActions');
        const combined = [...(sources.lineup ?? []), ...(sources.scheduled ?? []), ...(sources.regular ?? [])];
        if (combined.length) emitRosterCard(date, combined, 'My Shift');
        let calendar: string | null = null, calendarProblem: string | undefined;
        try {
          calendar = await calendarAnswer(date, date, undefined, 0, true);
          if (/^Calendar access is needed|^No calendars are visible/.test(calendar)) { calendarProblem = calendar; calendar = null; }
        } catch (e) { calendarProblem = String((e as Error)?.message ?? e).slice(0, 120); }
        return whoIsWorkingBrief({ date, ...sources, calendar, calendarProblem });
      }
      return roster.describeNames(a.label, a.date);
    case 'names_save': {
      const label = a.label ?? REGULAR_SHIFT;
      const existing = await roster.loadNames(label, a.date);
      const names = shiftNames(a.append && existing ? [...existing.names, ...a.names] : a.names);
      if (!names) return 'A names list can hold up to 50 people.';
      const heading = existing && !a.append ? 'Replace the names on this list?' : 'Save these names?';
      const detail = [label, a.date, '', ...names].filter(line => line !== undefined).join('\n');
      const guard = await confirm(heading, detail, ctx ?? { isCurrent: () => current(ctx) }, true);
      if (!guard) return 'Names list not approved.';
      await roster.saveNames(label, names, a.date, existing?.stamp ?? null, guard);
      return `Saved ${names.length} names in ${label}${a.date ? ' for ' + a.date : ''}.`;
    }
    case 'roster_add': {
      const guard = await confirm('Add this person to the roster?', rosterEntryText(a), ctx, true);
      if (!guard) return 'Roster entry not approved. Nothing was saved.';
      await roster.save(a, undefined, guard);
      return `${a.person} was added to ${a.roster} on ${a.date} as ${a.role}.`;
    }
    case 'repwright_status': return importedRepwrightStatus();
    case 'assignment_update': {
      const r=await assignments.update(a.ref,a);
      return `Updated ${r.title}: ${r.status}${r.nextStep?', next: '+r.nextStep:''}.`;
    }
    case 'remember':
      if (!getSettings().memoryEnabled) return 'Memory is turned off in Settings, so I did not save that.';
      return await memory.remember(a.fact,undefined,approved)?'Saved to memory.':getSettings().memoryEnabled?'No new fact was saved (already present or empty).':'Memory is turned off; nothing was saved.';
    case 'place_reminder': {
      const guard=await confirm('Create location reminder?', `${a.title}\nWhen you ${a.when === 'leave' ? 'leave' : 'get to'} ${a.place}`,ctx);if(!guard) return 'Reminder not approved.';
      if(!guard())return 'Reminder cancelled.';
      const where = await resolvePlace(a.place);
      if (!where) return `I couldn't find "${a.place}". Say "remember this place as ${a.place}" when you're there, then try again.`;
      if(!guard())return 'Reminder cancelled.';
      const p = await Calendar.requestRemindersPermissions();
      if (p.status !== 'granted') return 'I need Reminders permission to do that.';
      const lists = await Calendar.getCalendars('reminder' as any);
      const list = lists.find((c: any) => c.allowsModifications===true);
      if (!list) return 'No writable reminders list found on this iPhone.';
      if(!guard())return 'Reminder cancelled before the write.';
      const pr: any = await list.createReminder({ title: a.title, alarms: [{ structuredLocation: { title: a.place, proximity: a.when === 'leave' ? 'leave' : 'enter', radius: 150, coords: { latitude: where.lat, longitude: where.lon } } }] } as any);
      lastMade = { what: `the reminder to ${a.title}`, remove: () => pr.delete() };
      return `Done. I'll remind you to ${a.title.charAt(0).toLowerCase() + a.title.slice(1)} when you ${a.when === 'leave' ? 'leave' : 'get to'} ${a.place}. iPhone handles it, even when I'm closed.`;
    }
    case 'what_you_know': {
      if(!getSettings().memoryEnabled)return 'Personal memory is turned off.';
      const m = memory.get();
      if (!m.facts.length) return "I don't know much about you yet. Tell me things, like what you drive or who's in your family, and I'll keep them.";
      return `Here's what I know: ${m.facts.slice(-15).map((f) => f.text.replace(/\.$/, '')).join('; ')}.${m.facts.length > 15 ? ` And ${m.facts.length - 15} more on the Memory tab.` : ''}`;
    }
    case 'forget': {
      const n = await memory.forget(a.match,approved);
      return n ? `Removed ${n} item${n > 1 ? 's' : ''} from memory.` : 'Nothing in memory matched that.';
    }
    case 'note':
      await memory.note(a.text,undefined,approved);
      return 'Note saved.';
    case 'reminder': {
      let rrule: ReturnType<typeof buildRule> | null = null;
      if (a.repeatSpec && a.due) { try { rrule = buildRule(a.repeatSpec, new Date(a.due)); } catch (e: any) { return String(e?.message); } }
      const guard=await confirm('Create reminder?', `${a.title}\n${fmt(a.due)}${rrule?'\nRepeats '+describeRule(rrule):''}`,ctx);if(!guard) return 'Reminder cancelled.';
      const p = await Calendar.requestRemindersPermissions();
      if (p.status !== 'granted') return 'I need Reminders permission to do that.';
      const lists = await Calendar.getCalendars('reminder' as any);
      const list = lists.find((c: any) => c.allowsModifications===true);
      if (!list) return 'No writable reminders list found on this iPhone.';
      if(!guard())return 'Reminder cancelled before the write.';
      const rm: any = await list.createReminder({ title: a.title, ...(a.due ? { startDate: new Date(a.due), dueDate: new Date(a.due), alarms: [{ relativeOffset: 0 }] } : {}), ...(rrule ? { recurrenceRule: rrule } : {}) } as any);
      lastMade = { what: `the reminder to ${a.title}`, remove: () => rm.delete() };
      if (getSettings().memoryEnabled && a.due) memory.note(`Reminder: "${a.title}" at ${fmt(a.due)}`).catch(() => {});
      return `Reminder set${a.due ? ' for ' + fmt(a.due) + ". Your phone will alert you then" : ''}.${rrule ? ' It repeats ' + describeRule(rrule) + '.' : ''}`;
    }
    case 'event': {
      // Plans 1..N entries: a normal event, one continuous multi-day entry (up to 14 days), or one entry per day.
      let slots: EventSlot[];
      try { slots = planEventSlots({ start: a.start, end: a.end, durationMin: a.durationMin, daily: a.daily }); }
      catch (e: any) { return String(e?.message || "I didn't catch a valid date and duration for that."); }
      let rule: ReturnType<typeof buildRule> | null = null;
      if (a.repeatSpec) { if (a.daily) return 'Use either daily entries or a repeating event, not both.'; try { rule = buildRule(a.repeatSpec, slots[0].start); } catch (e: any) { return String(e?.message); } }
      const start = slots[0].start, end = slots[slots.length - 1].end, multi = slots.length > 1;
      const p = await Calendar.requestCalendarPermissions();
      if (p.status !== 'granted') return 'I need Calendar permission to do that.';
      // True conflicts (exact duplicates, same-person duplicate leave) block only the day they hit; permitted overlaps
      // (other people's leave, shifts, all-day items, training) are allowed and mentioned once.
      let overlapNote = '';
      let clear: EventSlot[] = slots;
      const conflictNotice=async():Promise<string|null>=>{
        let evs: any[];
        try {
          const cals = await Calendar.getCalendars('event' as any);
          if (!cals.length) return 'No calendar is accessible. I did not add the event.';
          evs = await Calendar.listEvents(cals, start, end) as any;
        } catch { return 'I could not read your calendar to check for conflicts, so I did not add the event. Try again.'; }
        let evals;
        try { evals = evaluateSlots(evs, slots, a.title); }
        catch (e: any) { note('event-conflict-check-failed', { n: Array.isArray(evs) ? evs.length : -1, err: String(e?.message ?? e).slice(0, 80) }); return 'Your calendar returned an entry I could not read, so I did not add the event. Try again in a moment.'; }
        const report = conflictReport(evals, a.title);
        const warn = evals.flatMap((e) => e.result.warnings);
        overlapNote = warn.length ? ' Note: ' + warn[0] + (warn.length > 1 ? ` (+${warn.length - 1} more overlap${warn.length > 2 ? 's' : ''}, all allowed).` : '') : '';
        if (!report) { clear = slots; return null; }
        if (multi && report.clearSlots.length && a.daily) { clear = report.clearSlots; overlapNote = ` Skipped ${report.blocked.map((b) => b.day).join(', ')} (already scheduled).` + overlapNote; return null; }
        note('event-conflict', { days: report.blocked.length, of: slots.length });
        return report.message;
      };
      const initialConflict=await conflictNotice();if(initialConflict)return initialConflict;
      const span = multi
        ? `${clear.length} daily entries, ${clockDateTime(clear[0].start, { weekday: 'short', month: 'short', day: 'numeric' })} – ${clockDateTime(clear[clear.length - 1].start, { weekday: 'short', month: 'short', day: 'numeric' })}, ${clear[0].start.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}–${clear[0].end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} each day`
        : `${start.toLocaleString()} – ${end.toLocaleString()}`;
      const guard=await confirm(multi ? 'Add calendar entries?' : 'Add calendar event?', `${a.title}\n${span}${rule?'\nRepeats '+describeRule(rule):''}${a.place?'\nLocation: '+a.place:''}${overlapNote?'\n'+overlapNote.trim():''}`,ctx);if(!guard) return 'Event cancelled.';
      if(!guard())return 'Event cancelled.';
      const cal = await writableCalendar();
      // With a place: estimate the drive and add a "time to leave" alert (10 minutes of slack, no live traffic).
      let leaveNote = '';
      const alarms: any[] = multi ? [{ relativeOffset: -60 }] : [{ relativeOffset: -1440 }, { relativeOffset: -60 }, { relativeOffset: -15 }];
      if (a.place&&guard()) {
        const where = await resolvePlace(a.place).catch(() => null);
        const mins = where ? await driveMinutes(where) : null;
        if (mins !== null && mins > 3) {
          alarms.push({ relativeOffset: -(mins + 10) });
          leaveNote = ` It's about a ${mins}-minute drive from here, so I'll tell you to leave ${mins + 10} minutes before.`;
        }
      }
      const lateConflict=await conflictNotice();if(lateConflict)return lateConflict;
      if(!guard())return 'Event cancelled before the write.';
      const made: any[] = [];
      try {
        for (const sl of clear) made.push(await cal.createEvent({ title: a.title, startDate: sl.start, endDate: sl.end, alarms, ...(a.place ? { location: a.place } : {}), ...(rule ? { recurrenceRule: rule } : {}) } as any));
      } catch {
        // All or nothing: never leave half a range week on the calendar.
        await Promise.all(made.map((ev) => ev?.delete?.().catch(() => {})));
        return `I couldn't save ${a.title} to ${cal.title ?? 'your calendar'}, so nothing was added. Try again.`;
      }
      // Verify saved events by reading back from calendar provider
      const verifyList = await Calendar.listEvents([cal], start, end).catch(() => []);
      const ids = new Set((Array.isArray(verifyList) ? verifyList : []).map((x: any) => x.id).filter(Boolean));
      const verified = made.every((ev) => ev?.id && ids.has(ev.id)) || (Array.isArray(verifyList) && verifyList.filter((x: any) => String(x.title ?? '').trim() === a.title.trim()).length >= made.length);
      if (!verified) return `I attempted to add ${a.title}, but could not verify it in ${cal.title ?? 'your calendar'}. Check your calendar and try again.`;
      lastMade = { what: `${a.title} on your calendar`, remove: () => Promise.all(made.map((ev) => ev.delete())) };
      note('event-added', { cal: String(cal.title ?? '').slice(0, 30), n: made.length });
      const when = clockDateTime(start, { weekday: 'long', month: 'short', day: 'numeric' });
      if (getSettings().memoryEnabled) memory.note(`Has "${a.title}" ${multi ? `${made.length} days from` : 'on'} ${when}`).catch(() => {});
      if (multi) return `Added ${a.title} on ${made.length} days starting ${when}, ${clear[0].start.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} to ${clear[0].end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} each day. I'll remind you an hour before each.${leaveNote}${overlapNote}${UNDO}`;
      const long = end.getTime() - start.getTime() > 24 * 3600000;
      const rep = rule ? ` Repeats ${describeRule(rule)}.` : '';
      return `Added ${a.title} ${long ? `from ${when} to ${clockDateTime(end, { weekday: 'long', month: 'short', day: 'numeric' })}` : `on ${when}`}. I'll remind you the day before, an hour before and 15 minutes before.${rep}${leaveNote}${overlapNote}${UNDO}`;
    }
    case 'email': {
      if (!(await MailComposer.isAvailableAsync())) return 'Mail is not set up on this iPhone.';
      const r = await MailComposer.composeAsync({ recipients: a.to ? [a.to] : [], subject: a.subject, body: a.body });
      return r.status === 'sent' ? 'Email sent.' : r.status === 'saved' ? 'Draft saved.' : 'Email not sent.';
    }
    case 'where_am_i': {
      const p = await Location.requestForegroundPermissionsAsync();
      if (p.status !== 'granted') return 'I need location permission to do that.';
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const [addr] = await Location.reverseGeocodeAsync(pos.coords);
      if (!addr) return `You are at latitude ${pos.coords.latitude.toFixed(4)}, longitude ${pos.coords.longitude.toFixed(4)}.`;
      return `You're near ${[addr.name, addr.street, addr.city].filter(Boolean).join(', ')}.`;
    }
    case 'save_spot': {
      const p = await Location.requestForegroundPermissionsAsync();
      if (p.status !== 'granted') return 'I need location permission to do that.';
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const [addr] = await Location.reverseGeocodeAsync(pos.coords).catch(() => [] as any[]);
      const label = a.label || 'car';
      const spots = await readJson<Record<string, any>>('spots.json', {});
      spots[label.toLowerCase()] = { lat: pos.coords.latitude, lon: pos.coords.longitude, at: Date.now(), near: addr ? [addr.name, addr.street].filter(Boolean).join(', ') : '' };
      await writeJson('spots.json', spots);
      return `Saved where your ${label} is${addr?.street ? ', near ' + addr.street : ''}.`;
    }
    case 'find_spot': {
      const spots = await readJson<Record<string, any>>('spots.json', {});
      const label = (a.label || 'car').toLowerCase();
      const s = spots[label] ?? Object.values(spots).sort((x: any, y: any) => y.at - x.at)[0];
      if (!s) return 'I don\'t have a saved spot yet. Say "remember where I parked" next time.';
      await Linking.openURL(`maps://?daddr=${s.lat},${s.lon}&dirflg=w`);
      const ago = Math.round((Date.now() - s.at) / 60000);
      return `Your ${a.label || 'car'} is ${s.near ? 'near ' + s.near : 'where you saved it'}, saved ${ago < 60 ? ago + ' minutes' : Math.round(ago / 60) + ' hours'} ago. Walking directions are in Apple Maps.`;
    }
    case 'call': return callContact(a.who,(title,body)=>confirm(title,body,ctx));
    case 'text': return textContact(a.who,a.body,(title,body)=>confirm(title,body,ctx));
    case 'timer': return setTimer(a.seconds,a.label,(title,body)=>confirm(title,body,ctx));
    case 'alarm': return setAlarm(a.at,a.label,(title,body)=>confirm(title,body,ctx));
    case 'cancel_timers': return cancelTimers(a.kind??'all',a.all??false,(title,body)=>confirm(title,body,ctx));
    case 'show_camera':
      setLook(a.on);
      return a.on ? 'Camera is on. Point your phone at it and I will tell you what I see.' : 'Camera off.';
    case 'play_music': return playMusic(a.query, a.app);
    case 'translator': {
      if (a.on) {
        await updateSettings({ activeMode: 'translator', ...(a.language ? { translateTo: a.language } : {}) });
        restartLiveSoon();
        return `Interpreter on: English and ${a.language || getSettings().translateTo}. Say "stop translating" when you're done.`;
      }
      await updateSettings({ activeMode: 'general' });
      restartLiveSoon();
      return 'Translator off.';
    }
    case 'briefing': {
      // "Good morning": schedule, weather, things coming up that aren't on the calendar, the drive to work,
      // running timers, extras (sleep from Apple Health in the Health edition) and the top headlines.
      const morning = new Date().getHours() < 11;
      const spots = await readJson<Record<string, any>>('spots.json', {}).catch(() => ({} as Record<string, any>));
      const work = spots.work ? { title: 'work', lat: spots.work.lat, lon: spots.work.lon } : null;
      const [agenda, weather, coming, drive, extras, news] = await Promise.all([
        agendaText(1).catch(() => ''),
        runAction({ type: 'weather' } as Action).catch(() => ''),
        runForesight().then((l) => l.filter((i) => new Date(i.date + 'T12:00:00').getTime() - Date.now() < 7 * 86400000)).then((l) => (l.length ? `Coming up this week: ${l.slice(0, 3).map((i) => `${i.title} on ${new Date(i.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' })}`).join(', ')}.` : '')).catch(() => ''),
        morning && work ? driveMinutes(work).then((m) => (m ? `It's about ${m} minutes to work, without live traffic.` : '')).catch(() => '') : Promise.resolve(''),
        Promise.all([...briefingHooks.map((h) => h().catch(() => '')), assignments.describe().catch(() => 'Assignments could not be loaded.'), importedRepwrightStatus(true), watchtower.list().then(s=>s.rules.some(r=>r.state==='active')?watchtower.describe():'').catch(()=> 'Local Watchtower unavailable.')]).then((l) => l.filter(Boolean).join(' ')),
        runAction({ type: 'look_up', query: 'top 3 news headlines today, one line each' } as Action).catch(() => ''),
      ]);
      return [morning ? 'Good morning.' : '', extras, agenda, weather, drive, coming, news].filter(Boolean).join(' ');
    }
    case 'look_up': {
      // Live facts from the web through Alice's server (Google Search, verified working).
      const r = await respond('general', `Today is ${new Date().toDateString()}. Search the web and answer the question with current facts in 2-4 short spoken sentences. Include dates and numbers. No URLs.`, [], a.query);
      return r.text || 'I could not find anything on that.';
    }
    case 'take_notes': {
      if(a.action==='stop')return stopNotes();
      if(a.action==='pause')return pauseNotes();
      if(a.action==='resume')return resumeNotes();
      if(a.action==='mark')return (await import('./meetingNotes')).markMoment();
      if(ctx){const guard=await confirm('Start meeting recording?',(a.title||'Meeting')+'\nAudio is sent for online transcription. Confirm everyone consents.',ctx);if(!guard||!guard())return 'Recording not approved.';}
      return startNotes(a.title);
    }
    case 'meeting_history': return (await import('./meetingHistory')).meetingHistory(a);
    case 'directions': return startDirections(a.to, a.mode, a.choice);
    case 'stop_directions': return stopDirections();
    case 'run_shortcut': return runShortcut(a.name,(title,body)=>confirm(title,body,ctx));
    case 'list_add': return addToList(a.list, a.items,(title,body)=>confirm(title,body,ctx));
    case 'list_read': return readList(a.list);
    case 'list_check': return checkOff(a.list, a.item,(title,body)=>confirm(title,body,ctx));
    case 'emergency': return emergencyText();
    case 'call_911': return call911();
    case 'catch_up': return catchUpText(() => runAction({ type: 'weather' } as Action));
    case 'person_note': return personNote(a.name, a.note,approved);
    case 'person_info': return personInfo(a.name);
    case 'read_this': return readThis({ url: a.url, summarize: a.summarize });
    case 'daily_recap': return recapText();
    case 'learn_word': return learnWord(a.word);
    case 'open_app': return openApp(a.name);
    case 'self_check': return selfCheck();
    case 'repair_status': return repairStatus();
    case 'shop': return shop(a.item, a.store, a.fulfillment, a.brand);
    case 'recall': {
      if(!getSettings().memoryEnabled)return 'Personal memory is turned off.';
      const transcript=await recallText(a.query,a.last,a.who);
      if(a.last || a.who === 'assistant' || dateRange(a.query)) return transcript;
      const saved=memory.search(a.query);
      return saved?saved+'\n\nConversation search:\n'+transcript:transcript;
    }
    case 'explain': return recentActions(8);
    case 'coach': return coach(a.on, a.exercise);
    case 'log_set': return logSet(a.exercise, a.reps, a.weight);
    case 'workout_history': return workoutHistory(a.days ?? 7);
    case 'foresight': return foresightText();
    case 'health_summary': return healthSummary();
    case 'home_control': return homeControl(a.command,()=>current(ctx));
    case 'ifttt': return iftttTrigger(a.event, a.value,()=>current(ctx));
    case 'webhook': return runWebhook(a.name, a.value,()=>current(ctx));
    case 'capabilities': return CAPABILITIES_SPOKEN;
    case 'response_style': {if(!current(ctx))return 'The preference change was cancelled.';const patch={...(a.style?{responseStyle:a.style}:{}),...(a.length?{responseLength:a.length}:{})};await updateSettings(patch);return styleConfirmation(a);}
    case 'music_control': return musicControl(a.command);
    case 'email_digest': return emailDigest();
    case 'email_check': return checkEmail(a.query, a.count);
    case 'email_read': return readEmail(a.which);
    case 'email_send': return sendEmail(a.to, a.subject, a.body,()=>current(ctx));
    case 'email_reply': return replyEmail(a.body, a.which,()=>current(ctx));
    case 'email_archive': return archiveEmail(a.which,()=>current(ctx));
    case 'whats_new': { const t = await checkReleaseStatus(); await markNewsTold().catch(()=>{}); return t+' '+whatsNewText(); }
    case 'make_file': return makeFile(a.kind, a.request, a.title, a.pages, a.deliver);
    case 'undo_last': {
      if(!undoTarget||lastMade!==undoTarget||!approved())return 'Undo target changed or approval expired. Nothing was removed.';
      const m=undoTarget;lastMade=null;
      await m.remove();
      return `Removed ${m.what}.`;
    }
    case 'scan_doc': return scanDocument();
    case 'photo_file': return photoToPlanner(a.target, !!a.fromLibrary, (x) => { const v = validateAction(x, []); return v ? runAction(v as Action,ctx) : Promise.resolve('That did not work.'); });
    case 'stop_listening': {
      goToSleep();
      return getSettings().heyAlice ? 'Conversation ended. Say “Hey Alice” to talk again.' : 'Conversation ended. Tap Talk to start again.';
    }
    case 'report_problem': {
      note('user-report', { text: a.text });
      flushDiary();
      // Also sent to Claude's fix queue (docs/ALICE_FIX_LOOP.md); the fix ships as an update and "what's new" says so.
      try {
        const r = await (await import('./ai')).sendProblemReport(a.text, /calendar|event/i.test(a.text) ? 'calendar' : /pc|computer|desktop/i.test(a.text) ? 'desktop' : 'general', String((await import('./buildIdentity')).BUILD_IDENTITY?.sha ?? '').slice(0, 12), 'problem', a.provider ?? 'auto');
        lastReportId = r.id;
        return `Got it. I sent that to the ${a.provider && a.provider !== 'auto' ? a.provider : 'preferred'} repair provider (report ${r.id}). I’ll tell you when a result is verified.`;
      } catch { return "Got it, I've added that to my problem log. I couldn't reach the fix queue right now; I'll keep it in my diary."; }
    }
    case 'weather': {
      let lat: number, lon: number, label: string;
      if (a.place) {
        const g = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(a.place)}`)).json();
        const r = g?.results?.[0];
        if (!r) return `I couldn't find a place called ${a.place}.`;
        lat = r.latitude; lon = r.longitude; label = [r.name, r.admin1].filter(Boolean).join(', ');
      } else {
        const p = await Location.requestForegroundPermissionsAsync();
        if (p.status !== 'granted') return 'I need location permission for local weather, or tell me a city.';
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
        lat = pos.coords.latitude; lon = pos.coords.longitude; label = 'your area';
      }
      const units = /^en-US/i.test(getSettings().voiceLanguage) ? 'fahrenheit' : 'celsius';
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=${a.days ?? 2}&temperature_unit=${units}&wind_speed_unit=${units === 'fahrenheit' ? 'mph' : 'kmh'}`;
      const w = await (await fetch(url)).json();
      return describeWeather(w, label, units);
    }
    case 'navigate': {
      const flag = a.mode === 'driving' ? 'd' : a.mode === 'transit' ? 'r' : 'w';
      const guard=await confirm('Start navigation?', `${a.destination} (${a.mode})`,ctx);if(!guard) return 'Navigation cancelled.';
      if(!guard())return 'Navigation cancelled.';
      await Linking.openURL(`maps://?daddr=${encodeURIComponent(a.destination)}&dirflg=${flag}`);
      return `Starting ${a.mode} directions to ${a.destination} in Apple Maps. Spoken directions will play through your glasses.`;
    }
    case 'glasses_status':
      return glassesStatusText();
    case 'agenda':
      return a.from || a.query ? calendarAnswer(a.from, a.through, a.query, a.offset, a.details, a.attendees) : agendaText(a.days ?? 7);
    case 'calendar_update':
    case 'calendar_remove':
      return changeCalendarEvent(a, a.type === 'calendar_update' ? a : null,
        (title, description) => confirm(title, description, ctx ?? { isCurrent: () => current(ctx) }, true));
    case 'set_mode':
      await updateSettings({ activeMode: a.mode });
      return `Switched to ${a.mode} mode.`;
    case 'document': {
      const f = await saveDocument(a.title, a.format, a.content);
      if (await Sharing.isAvailableAsync()) {
        Sharing.shareAsync(f.uri, { mimeType: a.format === 'pdf' ? 'application/pdf' : 'text/markdown', dialogTitle: a.title, UTI: a.format === 'pdf' ? 'com.adobe.pdf' : 'net.daringfireball.markdown' }).catch(() => {});
      }
      return `I made "${a.title}" as a ${a.format === 'pdf' ? 'PDF' : 'text file'}. It's saved in Files under Alice, and you can share, email or print it now.`;
    }
  }
}
