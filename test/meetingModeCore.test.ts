import test from 'node:test';
import assert from 'node:assert/strict';
import { MEETING_STARTED, silentMeetingStart, meetingScreenVisible } from '../src/meetingCore';

test('meeting mode starts silently (report RMXZ0U0M1DOS)', () => {
  assert.equal(silentMeetingStart('take_notes', 'start', MEETING_STARTED), true);
  assert.equal(silentMeetingStart('take_notes', undefined, MEETING_STARTED), true);
  // Failures and other meeting actions are still spoken.
  assert.equal(silentMeetingStart('take_notes', 'start', 'Recording not approved.'), false);
  assert.equal(silentMeetingStart('take_notes', 'start', 'A meeting is recording or finishing. Stop it before starting another.'), false);
  assert.equal(silentMeetingStart('take_notes', 'stop', MEETING_STARTED), false);
  assert.equal(silentMeetingStart('weather', undefined, MEETING_STARTED), false);
});

test('the meeting screen never traps the user after ending (report RMXZ0XMFMHIC)', () => {
  const s = { live: false, ending: false, finished: false, minimized: false };
  assert.equal(meetingScreenVisible({ ...s, live: true }), true);
  // While minutes are being written, "Back to Alice" / minimize hides it (it used to stay up until minutes finished).
  assert.equal(meetingScreenVisible({ ...s, ending: true }), true);
  assert.equal(meetingScreenVisible({ ...s, ending: true, minimized: true }), false);
  // Finished minutes show, and closing them returns to the assistant.
  assert.equal(meetingScreenVisible({ ...s, finished: true }), true);
  assert.equal(meetingScreenVisible({ ...s, finished: true, minimized: true }), false);
  assert.equal(meetingScreenVisible(s), false);
});
