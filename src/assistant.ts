import {parseStyleChange,responsePolicy,splitStyleRequest,temporaryStyle,effectiveStyle} from './responseStyleCore';
import { respond, transcribe, transcribeAudio, audioOf, Source, Attachment,connectionRevision,isProviderUnavailable } from './ai';
import { parseAssistantTurn, ACTION_SCHEMA_PROMPT } from './intents';
import { runAction, byVoice } from './actions';
import { silentMeetingStart } from './meetingCore';
import { vocabHint } from './vocab';
import { selfKnowledge } from './whatsNew';
import { memory } from './memory';
import { getSettings,contextRevision } from './settings';
import {isolated,scopePrompt,scopedReply} from './contextScopeCore';
import { allModes } from './modeStore';
import { speak, localeFor } from './voice';
import { glassesStatusText } from './glassesState';
import { localCommand } from './localCommandCore';
import {isUpdateRequest} from './updateStatusCore';
import {isCommandCenterRequest} from './commandCenterCore';
import {localReviewText} from './commandCenter';
import {advisoryRequest,isAdvisoryMode,ADVISORY_GUARD,advisoryLabel} from './agentCore';
import { goToSleep } from './quiet';
import { voiceStopMode } from './voiceLifecycleCore';
import { explicitMemoryFact } from './actionApprovalCore';
import { explicitNamesList } from './rosterCore';
import { clockTime, clockDateTime, clockParts } from './timeFormat';

export type Exchange = { you: string; alice: string; outcomes: string[]; mode: string; t: number; via?: string; ms?: number; sources?: Source[] };

function stopExchange(text: string, mode: string): Exchange | null {
  const stopMode = voiceStopMode(text);
  if (!stopMode) return null;
  const deep = stopMode === 'microphone';
  goToSleep(deep);
  const alice = deep ? 'Microphone paused. Tap Talk to wake Alice.' : getSettings().heyAlice
    ? 'Conversation ended. Say “Hey Alice” to talk again.' : 'Conversation ended. Tap Talk to start again.';
  return { you: text, alice, outcomes: [], mode, t: Date.now() };
}

/** Offline commands: answered on the phone with no network and no AI. */
export function offlineAnswer(text: string): string | null {
  const t = text.toLowerCase();
  if (/\b(what time|the time)\b/.test(t)) return `It's ${clockTime(new Date())}.`;
  if (/\b(what('s| is) the date|today'?s date|what day)\b/.test(t)) return `Today is ${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}.`;
  if (/\b(glasses|battery|status)\b/.test(t) && t.split(' ').length < 8) return glassesStatusText();
  if (/\bwhat do you (know|remember) about me\b/.test(t)) {
    if(!getSettings().memoryEnabled)return 'Personal memory is turned off in Settings.';
    const f = memory.get().facts;
    return f.length ? 'Recently saved facts: ' + f.slice(-12).map(x => x.text).join('; ') +
      (f.length > 12 ? `. There are ${f.length - 12} more in Memory.` : '.') : 'You have not asked me to remember anything yet.';
  }
  return null;
}

/** One full turn: optional speech file → text → AI (+image) → actions → spoken reply. */
export async function ask(opts: { text?: string; audioUri?: string; audioData?: { mime: string; base64: string }; imageBase64?: string; file?: Attachment; modeId?: string; isCurrent?:()=>boolean }): Promise<Exchange> {
  const scope=contextRevision();
  const ensureCurrent=()=>{if(scope!==contextRevision()||(opts.isCurrent&&!opts.isCurrent()))throw Error('Conversation cancelled.');};
  ensureCurrent();
  const s = getSettings();
  const stopping = opts.text && !opts.audioUri && !opts.audioData ? stopExchange(opts.text, s.activeMode) : null;
  if (stopping) return stopping;
  const startedPrivate=s.privacyMode,requestRevision=connectionRevision();
  if(isolated(s)){
    if(s.privacyMode)throw Error('Isolated conversation needs an online AI request. Privacy mode is on.');
    if(opts.file||opts.imageBase64)throw Error('Attachments and camera input are disabled in isolated conversation.');
    const audio=opts.audioData??(opts.audioUri?await audioOf(opts.audioUri):undefined);ensureCurrent();
    const question=opts.text?.trim()??'';
    if(!question&&!audio)return {you:'',alice:'Enter a question or speak.',outcomes:[],mode:'isolated',t:Date.now()};
    const ans=await respond('isolated',scopePrompt,[],question,undefined,undefined,audio);ensureCurrent();
    if(connectionRevision()!==requestRevision||getSettings().privacyMode)throw Error('Connection settings changed.');
    const reply=scopedReply(ans.text);await speak(reply.slice(0,3000),undefined,undefined,true);ensureCurrent();
    return {you:question||ans.heard||'(spoken question)',alice:reply,outcomes:[],mode:'isolated',t:Date.now(),via:ans.provider+' · '+ans.model,ms:ans.ms,sources:ans.sources};
  }
  const context={isCurrent:()=>scope===contextRevision()&&connectionRevision()===requestRevision&&!getSettings().privacyMode&&(!opts.isCurrent||opts.isCurrent())};
  const ensureRemote=()=>{ensureCurrent();if(connectionRevision()!==requestRevision||getSettings().privacyMode)throw Error('Connection settings changed. Pending AI actions were cancelled.');};
  const memoryRevision=memory.revision();
  const request=advisoryRequest(opts.text?.trim()??'',opts.modeId??s.activeMode,!!(opts.audioUri||opts.audioData||opts.imageBase64||opts.file));
  const mode=allModes().find(m=>m.id===request.mode)??allModes()[0];
  const advisory=isAdvisoryMode(mode.id);
  let you=request.text;
  // Translator needs the words first; every other mode sends the recording straight to the AI (faster).
  const raw = opts.audioData ?? (opts.audioUri ? await audioOf(opts.audioUri) : undefined);
  const audio = raw && mode.id !== 'translator' ? raw : undefined;
  if (raw && !audio) you = opts.audioData ? await transcribeAudio(raw) : await transcribe(opts.audioUri!);
  ensureCurrent();
  if (!you && !audio && !opts.imageBase64 && !opts.file) return { you: '', alice: "I didn't catch that.", outcomes: [], mode: mode.id, t: Date.now() };

  if(!raw&&!opts.imageBase64&&!opts.file&&mode.id==='general'&&isCommandCenterRequest(you)){
    const result=await localReviewText();ensureCurrent();await speak(result,undefined,mode.id,true);return {you,alice:result,outcomes:[],mode:mode.id,t:Date.now(),via:'On-device review'};
  }
  const temporary=!raw&&!opts.imageBase64&&!opts.file&&mode.id!=='translator'?temporaryStyle(you):null;
  const styleChange=!temporary&&!raw&&!opts.imageBase64&&!opts.file&&mode.id!=='translator'?parseStyleChange(you):null;
  if(styleChange){const result=await runAction({type:'response_style',...styleChange});ensureCurrent();await speak(result,undefined,mode.id,true);return {you,alice:result,outcomes:[],mode:mode.id,t:Date.now(),via:'On-device preference'};}
  const compound=!temporary&&!raw&&!opts.imageBase64&&!opts.file&&mode.id!=='translator'?splitStyleRequest(you):null;
  if(compound){
    await runAction({type:'response_style',...compound.change});ensureCurrent();
    you=compound.request;
  }
  const local = !raw && !opts.imageBase64 && !opts.file && mode.id === 'general' ? localCommand(you) : null;
  const fact = !raw && !opts.imageBase64 && !opts.file && mode.id === 'general' ? explicitMemoryFact(you) : null;
  const names = !raw && !opts.imageBase64 && !opts.file && mode.id === 'general' ? explicitNamesList(you) : null;
  const memoryAction = names ? { type:'names_save' as const, ...names } : fact ? { type:'remember' as const, fact } : null;
  if (memoryAction && !s.privacyMode) {
    const result = await runAction(memoryAction,context).catch(e => String(e?.message ?? e));
    ensureCurrent();
    await speak(result,undefined,mode.id,true);
    return {you,alice:result,outcomes:[result],mode:mode.id,t:Date.now(),via:'On-device action'};
  }
  if(local){
    const result=await runAction(local).catch(e=>'Could not complete that local request: '+String(e?.message??e));
    ensureCurrent();await speak(result,undefined,mode.id,true);
    return {you,alice:result,outcomes:[],mode:mode.id,t:Date.now(),via:'On-device action'};
  }
  const offline = !opts.imageBase64 && !opts.file && mode.id !== 'translator' && !advisory ? offlineAnswer(you) : null;
  if (offline) {
    await speak(offline, undefined, mode.id,true);
    return { you, alice: offline, outcomes: [], mode: mode.id, t: Date.now() };
  }

  if (mode.id === 'translator') {
    ensureCurrent();
    const out = await respond(mode.id, `${mode.prompt}\nTarget language: ${s.translateTo}. Return only the translated text.`, [], you);
    ensureRemote();await speak(out.text, localeFor(s.translateTo), mode.id);
    return { you, alice: out.text, outcomes: [], mode: mode.id, t: Date.now(), via: `${out.provider} · ${out.model}`, ms: out.ms };
  }

  const effective=effectiveStyle(getSettings(),temporary);
  const instructions = [mode.prompt,responsePolicy(effective.style,effective.length),temporary?'This is a one-answer style override. Answer the actual request, including expanding the preceding answer when asked; do not save a preference or merely acknowledge the instruction.':'',advisory?ADVISORY_GUARD:'', selfKnowledge(), advisory?'Return one JSON object with reply text and an empty actions array.':ACTION_SCHEMA_PROMPT, !advisory && s.memoryEnabled && vocabHint(200) ? `Names and words this user often says; if what you hear sounds close to one, it is that one: ${vocabHint(200)}.` : '', `Available modes: ${allModes().map((m) => m.id).join(', ')}`, s.memoryEnabled && !advisory ? memory.prompt(you) : `Current local time: ${new Date().toString()}`].join('\n\n');
  const history = s.memoryEnabled && !advisory ? memory.history().map((h) => ({ role: h.role, text: h.text })) : [];
  const question = you || (audio ? '' : opts.file ? `Read "${opts.file.name}" to me and tell me what it is.` : mode.wantsImage ? 'What do you see?' : '');
  ensureCurrent();
  let ans:Awaited<ReturnType<typeof respond>>;
  try{ans=await respond(mode.id,instructions,history,question,opts.imageBase64,opts.file,audio);}
  catch(e){
    ensureCurrent();
    if(!isProviderUnavailable(e))throw e;
    const reply='My cloud AI is temporarily unavailable because of a payment, quota or service limit. Local functions are still available. I have not performed the requested cloud action.';
    await speak(reply,undefined,mode.id,true).catch(()=>{});
    return {you:question||'(spoken question)',alice:reply,outcomes:[],mode:mode.id,t:Date.now(),via:'On-device fallback'};
  }
  ensureRemote();
  if(getSettings().privacyMode && !startedPrivate)throw Error('Privacy mode was enabled. The pending AI answer was discarded.');
  const turn = parseAssistantTurn(ans.text, allModes().map((m) => m.id));
  const asked = question || turn.heard || ans.heard || '(spoken question)';
  const stopped = stopExchange(question || ans.heard || '', mode.id);
  if (stopped) return stopped;

  const outcomes: string[] = [];
  const spokenTemporary=audio&&!opts.file&&!opts.imageBase64?temporaryStyle(asked):null;
  const spokenStyle=!spokenTemporary&&audio&&!opts.file&&!opts.imageBase64?parseStyleChange(asked):null;
  const spokenCompound=!spokenTemporary&&audio&&!opts.file&&!opts.imageBase64?splitStyleRequest(asked):null;
  if(spokenCompound){await runAction({type:'response_style',...spokenCompound.change},context);ensureRemote();}
  const spokenFact=audio&&mode.id==='general'&&!opts.file&&!opts.imageBase64&&ans.heard?explicitMemoryFact(ans.heard):null;
  const spokenNames=audio&&mode.id==='general'&&!opts.file&&!opts.imageBase64&&ans.heard?explicitNamesList(ans.heard):null;
  const proposed = spokenStyle ? [{type:'response_style' as const,...spokenStyle}]
    : advisory ? []
    : spokenNames ? [{type:'names_save' as const,...spokenNames}]
    : spokenFact ? [{type:'remember' as const,fact:spokenFact}]
    : mode.id==='general'&&!opts.file&&!opts.imageBase64&&isUpdateRequest(asked) ? [{type:'whats_new' as const}]
    : spokenCompound || spokenTemporary || temporary ? turn.actions.filter(a=>a.type!=='response_style') : turn.actions;
  if(!proposed.length&&turn.reply)await speak(mode.speakFull||opts.file?turn.reply:turn.reply.slice(0,1200),undefined,mode.id);
  for (const a of proposed) {
    ensureRemote();
    if(getSettings().privacyMode){outcomes.push('Remaining AI actions cancelled because Privacy mode is on.');break;}
    try { outcomes.push(await (audio ? byVoice(() => runAction(a,context)) : runAction(a,context))); } catch (e: any) { outcomes.push(`Could not ${a.type}: ${e?.message ?? e}`); }
  }
  ensureRemote();
  const reply=proposed.length?outcomes.join(' '):turn.reply;
  // Meeting mode starts silently: the meeting screen is the answer.
  const silent=proposed.some((a,i)=>silentMeetingStart(a.type,(a as any).action,outcomes[i]??''));
  if(outcomes.length&&!silent)await speak(reply,undefined,mode.id);
  ensureRemote();
  const source = raw ? 'voice' : opts.text?.trim() ? 'typed' : undefined;
  if (!advisory && s.memoryEnabled && getSettings().memoryEnabled && !getSettings().privacyMode && memoryRevision===memory.revision()) { try{await memory.turn('user', asked, source); if(memoryRevision===memory.revision()&&getSettings().memoryEnabled&&!getSettings().privacyMode)await memory.turn('assistant',reply,source);}catch{outcomes.push('Conversation could not be saved to memory.');} }
  return { you: asked, alice: reply, outcomes, mode: mode.id, t: Date.now(), via: `${advisory?advisoryLabel(mode.id)+' · ':''}${ans.provider} · ${ans.model}`, ms: ans.ms, sources: ans.sources };
}
