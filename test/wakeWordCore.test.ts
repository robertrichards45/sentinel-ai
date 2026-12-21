import { cannotInterruptOthers, activationBlocked, wakeRecoveryDelay } from '../src/wakeWordCore';

const check = (name: string, ok: boolean) => {
  if (!ok) throw new Error(`FAIL: ${name}`);
  console.log(`ok: ${name}`);
};

check('recognizes iOS cannot-interrupt OSStatus', cannotInterruptOthers({ error: 'audio-capture', message: 'The operation couldn\u2019t be completed. (OSStatus error 560557684.)' }));
check('requires audio-capture error', !cannotInterruptOthers({ error: 'network', message: 'OSStatus error 560557684' }));
check('does not hide ordinary capture errors', !cannotInterruptOthers({ error: 'audio-capture', message: 'The audio input is busy' }));

import {VoiceGeneration,canWake,canFollowUp,voiceStopMode} from '../src/voiceLifecycleCore';
import {goToSleep,isAsleep,isDeepAsleep,wakeUp} from '../src/quiet';
import { RealtimeReplies, isPlaybackEcho, usableVoiceTranscript } from '../src/liveCore';
import { calendarWindow, monthWindow } from '../src/calendarRange';
import { requestListen, onListenRequest, wake } from '../src/triggers';
import { explicitMemoryFact } from '../src/actionApprovalCore';
import { actionReview } from '../src/actionReview';
import { explicitNamesList, rosterInput, shiftNames } from '../src/rosterCore';
import { recall } from '../src/recallCore';
import { calendarMatches, calendarSearchScore, calendarTimes, checkedCalendarChange } from '../src/calendarEventCore';

check('explicit memory requests preserve the proposed fact', explicitMemoryFact('Hey Alice, please remember that the gate opens at 8.') === 'the gate opens at 8.');
check('memory review does not intercept recall or parking requests', ["Remember what we discussed", "Remember where I parked", "Remember this location as work"].every(t => explicitMemoryFact(t) === null));

const crew = { kind: 'event', roster: 'Open house', date: '2026-12-13', person: ' Alex ', role: 'Host' };
check('roster requires a valid local date, person and role', rosterInput(crew)?.person === 'Alex' && !rosterInput({ ...crew, date: '2026-02-30' }) && !rosterInput({ ...crew, role: '' }));
check('a shift crew only needs names and duplicates are collapsed',
  explicitNamesList('Remember who’s on my shift: Alex, Sam and alex.')?.names.join(',') === 'Alex,Sam' &&
  explicitMemoryFact('Remember who’s on my shift: Alex, Sam') === null);
check('RSVP names use the named list without a date or role',
  explicitNamesList('Save the fundraiser RSVPs: García, Green')?.label === 'the fundraiser RSVPs' &&
  !explicitNamesList('Who RSVP’d to the fundraiser?') && shiftNames(['  ', 'Sam']) === null);
const older = { role: 'user' as const, text: 'Pick up the blue truck', t: new Date(2025, 9, 31, 10).getTime() };
const newer = { ...older, t: new Date(2026, 9, 31, 12).getTime() };
check('conversation archive searches the exact local day and topic', recall([older, newer], 'truck 2025-10-31')[0] === older && recall([older, newer], '2025-02-30').length === 0);
check('typed and spoken archive views keep older unclassified records in All', (() => {
  const typed = { ...older, source:'typed' as const }, voice = { ...newer, source:'voice' as const };
  return recall([older, typed, voice], 'truck', { source: 'typed' })[0] === typed &&
    recall([older, typed, voice], 'truck', { source: 'voice' })[0] === voice && recall([older, typed, voice], 'truck').length === 3;
})());
check('calendar accepts any meaningful name, even without ranks or exact title',
  calendarSearchScore('When is Green starting leave?', 'LCpl Green') > 0 &&
  calendarSearchScore('When does Garcia go on leave?', 'Sgt García Annual Leave') > 0 &&
  calendarSearchScore('Smith shift', 'Supervisor Smith · swing') > 0 &&
  calendarSearchScore('Green leave', 'Sgt Smith Annual Leave') === 0);
const example = { id:'event', calendarId:'work', title:'LCpl Green', allDay:false,
  startDate:new Date(2026,11,20,9), endDate:new Date(2026,11,20,10) };
check('calendar writes target exact title, local day and optional start time', (() => {
  const names = new Map([['work','Work']]);
  return calendarMatches([example], { title:'Green', date:'2026-12-20' }, names).length === 0 &&
    calendarMatches([example], { title:'lcpl green', date:'2026-12-20', calendar:'Work', time:'09:00' }, names)[0] === example &&
    calendarMatches([example], { title:'LCpl Green', date:'2026-12-20', time:'09:30' }, names).length === 0;
})());
check('calendar move requires a timezone and preserves the duration', (() => {
  const change = checkedCalendarChange({ start:'2026-12-20T14:00:00-05:00' });
  const times = change && calendarTimes(example,change);
  return !!times && times.end.getTime() - times.start.getTime() === 3600000 &&
    !checkedCalendarChange({ start:'2026-12-20T14:00:00' }) && !checkedCalendarChange({ start:'2026-02-30T14:00:00Z' });
})());

void (async () => {
  let valid = true;
  const review = actionReview.request('Save fact?', 'Gate opens at 8', () => valid);
  const shown = actionReview.get();
  check('approval exposes the pending fact for review', shown?.body === 'Gate opens at 8');
  check('approval does not replace a pending request', !await actionReview.request('Other?', 'Other', () => valid));
  valid = false;
  shown?.finish(true);
  check('approval rejects a tap after the original request expired', !await review && actionReview.get() === null);
  const nextReview = actionReview.request('Save fact?', 'Gate opens at 8', () => true);
  actionReview.get()?.finish(true);
  check('approval grants a current request with one explicit tap', await nextReview);
})().catch(error => { console.error(error); process.exitCode = 1; });

check('noise-only transcripts do not start a live reply', ['[Music]', '(applause)', '...', 'Thank you for watching.', 'Um.'].every(t => !usableVoiceTranscript(t)));
check('short replies and other languages count as speech', ['No.', 'Sí.', 'はい', 'Stop listening'].every(usableVoiceTranscript));
check('only a verbatim multiword playback fragment is ignored as echo',
  isPlaybackEcho('calendar starts tomorrow morning', 'Your calendar starts tomorrow morning at nine.') &&
  !isPlaybackEcho('Stop listening', 'You can say stop listening now') &&
  !isPlaybackEcho('when does the calendar start', 'Your calendar starts tomorrow morning.'));
const replies = new RealtimeReplies();
check('only one response starts while reply requests overlap', replies.request() && !replies.request() && !replies.request());
replies.started('first');
check('stale output does not finish the active reply', !replies.accepts('old') && replies.finished('old') === null);
check('completion releases one pending reply', replies.finished('first') === true && replies.request());
replies.started('next');
check('a completed reply without pending work does not start another', replies.finished('next') === false && !replies.active);

const cues: boolean[] = [];
const unsubscribe = onListenRequest(cue => cues.push(cue));
requestListen();
wake();
unsubscribe();
check('only a hotword listen request asks for the spoken cue', cues.join(',') === 'false,true');

const dst = calendarWindow('2026-03-08');
check('exact calendar dates include the whole local day', dst?.start.getDate() === 8 && dst.start.getHours() === 0 && dst.end.getDate() === 9 && dst.end.getHours() === 0);
check('calendar dates reject overflow, reverse ranges and ranges over one year', !calendarWindow('2026-02-30') && !calendarWindow('2026-06-01', '2026-05-31') && !calendarWindow('2026-01-01', '2027-01-01'));
const previous = monthWindow(new Date(2026, 0, 31), -1);
check('month navigation crosses a year at the month boundary', previous.start.getFullYear() === 2025 && previous.start.getMonth() === 11 && previous.end.getMonth() === 0);
const g=new VoiceGeneration(),first=g.begin();check('active token',g.current(first));g.invalidate();check('stopped work invalidated',!g.current(first));const next=g.begin();check('new turn does not revive prior work',g.current(next)&&!g.current(first));
const ready={enabled:true,running:true,busy:false,pending:false,deep:false,elapsed:4000};
check('eligible wake',canWake(ready));check('wake rejects disabled, stopped, busy, pending, deep and debounce',!canWake({...ready,enabled:false})&&!canWake({...ready,running:false})&&!canWake({...ready,busy:true})&&!canWake({...ready,pending:true})&&!canWake({...ready,deep:true})&&!canWake({...ready,elapsed:3999}));
check('follow-up only while current and idle',canFollowUp(true,false,1000)&&!canFollowUp(false,false,1000)&&!canFollowUp(true,true,1000)&&!canFollowUp(true,false,30000));
check('stop listening leaves the opted-in wake word eligible', (() => {
  const mode = voiceStopMode('Hey Alice, please stop listening to me.');
  goToSleep(mode === 'microphone');
  const result = mode === 'conversation' && isAsleep() && canWake({ ...ready, deep: isDeepAsleep() });
  wakeUp();
  return result;
})());
check('explicit full sleep pauses wake recognition until manual wake', (() => {
  const mode = voiceStopMode('Go to sleep.');
  goToSleep(mode === 'microphone');
  const paused = isDeepAsleep() && !canWake({ ...ready, deep: isDeepAsleep() });
  wakeUp();
  return mode === 'microphone' && paused && !isAsleep() && !isDeepAsleep();
})());
check('incidental or negated phrases are not stop commands', !voiceStopMode("Don't stop listening") && !voiceStopMode('Why did you stop listening?') && !voiceStopMode('Stop listening to this song'));

import {parsePhotoReview} from '../src/photoReviewCore';
const answer = (...actions: unknown[]) => JSON.stringify({ reply: 'Review this suggestion', actions });
check('photo review can offer a note for confirmation', parsePhotoReview(answer({ type: 'note', text: 'Receipt total: $25' })).proposal?.type === 'note');
check('photo review prevents unrelated actions and competing proposals', !parsePhotoReview(answer({ type: 'call', who: 'Sam' })).proposal
  && !parsePhotoReview(answer({ type: 'note', text: 'One' }, { type: 'note', text: 'Two' })).proposal);
check('photo events require an explicit timezone', !parsePhotoReview(answer({ type: 'event', title: 'Visit', start: '2027-01-05T14:00' })).proposal
  && parsePhotoReview(answer({ type: 'event', title: 'Visit', start: '2027-01-05T14:00:00-05:00' })).proposal?.type === 'event');

import {reconcileReview,validReview} from '../src/watchScheduleCore';
const schedule={enabled:true,hour:8,minute:30};
const requests=[{identifier:'alarm',data:{aliceTimer:true}},{identifier:'same',data:{aliceWatchReview:true,reviewKey:'8:30'}},{identifier:'dup',data:{aliceWatchReview:true,reviewKey:'8:30'}},{identifier:'old',data:{aliceWatchReview:true,reviewKey:'9:0'}}];
const plan=reconcileReview(schedule,requests,true);
check('daily review reconciliation retains unrelated alarms and one matching request',plan.scheduled&&!plan.create&&plan.cancel.join(',')==='dup,old');
check('daily review denial cancels only owned notifications',!reconcileReview(schedule,requests,false).create&&reconcileReview(schedule,requests,false).cancel.length===3);
check('daily review change schedules replacement',reconcileReview({...schedule,hour:10},requests,true).create);
check('daily review invalid hour rejected',!validReview({...schedule,hour:24}));

check('all logged audio activation errors defer recovery', ['Session activation failed','OSStatus error 560557684','com.apple.coreaudio.avfaudio error 2003329396','[InsufficientPriority] Failed to activate audio session, code: 561017449'].every(message=>activationBlocked({error:'audio-capture',message})));
check('ordinary recognition and network errors do not trigger activation restriction', !activationBlocked({error:'network',message:'Session activation failed'})&&!activationBlocked({error:'no-speech'}));
check('wake recovery delay increases and is bounded', wakeRecoveryDelay(1)===5000&&wakeRecoveryDelay(2)===10000&&wakeRecoveryDelay(100)===300000);
import { backgroundRetryDelay } from '../src/wakeWordCore';
check('background mic retries back off from 5 s to at most a minute', backgroundRetryDelay(1)===5000&&backgroundRetryDelay(2)===10000&&backgroundRetryDelay(5)===60000&&backgroundRetryDelay(20)===60000);
