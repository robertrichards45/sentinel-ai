import { cannotInterruptOthers } from '../src/wakeWordCore';

const check = (name: string, ok: boolean) => {
  if (!ok) throw new Error(`FAIL: ${name}`);
  console.log(`ok: ${name}`);
};

check('recognizes iOS cannot-interrupt OSStatus', cannotInterruptOthers({ error: 'audio-capture', message: 'The operation couldn\u2019t be completed. (OSStatus error 560557684.)' }));
check('requires audio-capture error', !cannotInterruptOthers({ error: 'network', message: 'OSStatus error 560557684' }));
check('does not hide ordinary capture errors', !cannotInterruptOthers({ error: 'audio-capture', message: 'The audio input is busy' }));
