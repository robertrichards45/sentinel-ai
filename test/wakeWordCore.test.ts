import { cannotInterruptOthers } from '../src/wakeWordCore';

const check = (name: string, ok: boolean) => {
  if (!ok) throw new Error(`FAIL: ${name}`);
  console.log(`ok: ${name}`);
};

check('recognizes iOS cannot-interrupt OSStatus', cannotInterruptOthers({ error: 'audio-capture', message: 'The operation couldn\u2019t be completed. (OSStatus error 560557684.)' }));
check('requires audio-capture error', !cannotInterruptOthers({ error: 'network', message: 'OSStatus error 560557684' }));
check('does not hide ordinary capture errors', !cannotInterruptOthers({ error: 'audio-capture', message: 'The audio input is busy' }));

import {VoiceGeneration,canWake,canFollowUp} from '../src/voiceLifecycleCore';
const g=new VoiceGeneration(),first=g.begin();check('active token',g.current(first));g.invalidate();check('stopped work invalidated',!g.current(first));const next=g.begin();check('new turn does not revive prior work',g.current(next)&&!g.current(first));
const ready={enabled:true,running:true,busy:false,pending:false,deep:false,elapsed:4000};
check('eligible wake',canWake(ready));check('wake rejects disabled, stopped, busy, pending, deep and debounce',!canWake({...ready,enabled:false})&&!canWake({...ready,running:false})&&!canWake({...ready,busy:true})&&!canWake({...ready,pending:true})&&!canWake({...ready,deep:true})&&!canWake({...ready,elapsed:3999}));
check('follow-up only while current and idle',canFollowUp(true,false,1000)&&!canFollowUp(false,false,1000)&&!canFollowUp(true,true,1000)&&!canFollowUp(true,false,30000));
