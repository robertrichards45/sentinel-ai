const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { resolveInsideRoots, safeWriteTransfer, fileReadBase64 } = require('../src/files');
const { writeNewFile, editFile, moveToDrive, installProgram, isDestructiveCommand, searchText } = require('../src/system');
const { run } = require('../src/actions');
const { cleanPhrase } = require('../src/wake');
const { createDesktopCalendar, serializeVEvent, parseCaldavReport } = require('../src/calendar');

test('files.js fixes trailing-separator drive roots and blocks executable writes & private files', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-drv-'));
  try {
    const sub = path.join(tmp, 'projects');
    fs.mkdirSync(sub, { recursive: true });
    // Root with trailing separator (mirrors Windows D:\)
    const rootWithSep = tmp.endsWith(path.sep) ? tmp : tmp + path.sep;
    const roots = [{ name: 'Drive', path: rootWithSep }];
    assert.equal(resolveInsideRoots(path.join(sub, 'note.txt'), roots), path.join(fs.realpathSync(sub), 'note.txt'));

    // Executable transfer blocked
    assert.throws(() => safeWriteTransfer(path.join(sub, 'evil.ps1'), Buffer.from('x'), roots, 'overwrite'), /executable/i);
    assert.throws(() => safeWriteTransfer(path.join(sub, 'evil.exe'), Buffer.from('x'), roots, 'overwrite'), /executable/i);

    // Private file read blocked
    const envFile = path.join(sub, '.env.local');
    fs.writeFileSync(envFile, 'SECRET=1');
    assert.throws(() => fileReadBase64(envFile, roots), /sensitive/i);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('system.js enforces confirmation on moveToDrive/installProgram, blocks script writes, and searches safely without PowerShell injection', async () => {
  const dir = fs.mkdtempSync(path.join(os.homedir(), 'alice-sys-test-'));
  try {
    const ps1 = path.join(dir, 'run.ps1');
    assert.equal(writeNewFile(ps1, 'Write-Host 1').ok, false);
    assert.equal(editFile(ps1, 'a', 'b').ok, false);
    assert.equal((await installProgram('Git.Git', false)).ok, false);
    assert.equal((await moveToDrive([dir], 'D', false)).ok, false);
    assert.equal(isDestructiveCommand('R`emove-Item foo'), true);
    assert.equal(isDestructiveCommand('powershell -EncodedCommand AAA'), true);
    assert.equal(isDestructiveCommand('git status'), false);

    // Pure-Node searchText handles shell metacharacters as literal data
    const sample = path.join(dir, 'hello.txt');
    fs.writeFileSync(sample, 'token $(whoami); evil\n');
    const found = await searchText('$(whoami);', dir);
    assert.equal(found.ok, true);
    assert.match(found.text, /hello\.txt:1:/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('actions.js media_key calls host.input.keys (plural)', async () => {
  const sent = [];
  const r = await run({ type: 'media_key', op: 'play_pause' }, { input: { keys: async (v) => sent.push(v) } });
  assert.equal(r.ok, true);
  assert.deepEqual(sent, [[0xB3]]);
});

test('wake.js cleanPhrase rejects punctuation-only phrases', () => {
  assert.equal(cleanPhrase(';;;'), 'hey alice');
  assert.equal(cleanPhrase('   '), 'hey alice');
  assert.equal(cleanPhrase('Hey Alice; Ok Alice'), 'hey alice;ok alice');
});

test('calendar.js sanitizes ICS CRLF injection, surfaces HTTP errors, and parses CalDAV REPORT', async () => {
  const ics = serializeVEvent({ uid: 'u1\r\nSUMMARY:FAKE', title: 'Meeting\r\nX-BAD:1', startIso: '2026-12-29T12:00:00Z' });
  assert.match(ics, /DTSTAMP:\d{8}T\d{6}Z/);
  assert.doesNotMatch(ics, /\r\nSUMMARY:FAKE/);
  assert.doesNotMatch(ics, /\r\nX-BAD:1/);

  const parsed = parseCaldavReport('<D:multistatus><C:calendar-data>BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:rem-1\r\nSUMMARY:Dentist\r\nDTSTART:20261230T150000Z\r\nDTEND:20261230T160000Z\r\nEND:VEVENT\r\nEND:VCALENDAR</C:calendar-data></D:multistatus>');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].uid, 'rem-1');
  assert.equal(parsed[0].title, 'Dentist');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-cal-err-'));
  try {
    const cal = createDesktopCalendar({
      filePath: path.join(dir, 'cal.json'),
      credPath: path.join(dir, 'cred.bin'),
      fetchImpl: async () => ({ ok: false, status: 401 }),
    });
    cal.saveIcloudCredentials({ caldavUrl: 'https://caldav.icloud.com/123/calendars/home/', appleIdEmail: 'user@icloud.com', appSpecificPassword: 'app-password' });
    cal.upsertEvent({ title: 'Test' });
    const res = await cal.syncNow();
    assert.equal(res.ok, false, 'HTTP 401 must not report ok: true');
    assert.match(res.error, /401/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('taskCheckpoints persists multi-step jobs across restarts and buildDryRunPreview classifies risk accurately', () => {
  const { createCheckpointStore, buildDryRunPreview } = require('../src/taskCheckpoints');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-chk-'));
  try {
    const file = path.join(dir, 'checkpoints.json');
    const s1 = createCheckpointStore(file);
    s1.upsert({
      id: 'job-1',
      goal: 'Organize Q4 PDFs and archive receipts',
      status: 'running',
      steps: [
        { id: 's1', label: 'Scan Downloads', status: 'done' },
        { id: 's2', label: 'Move PDFs', status: 'running' },
        { id: 's3', label: 'Verify checksums', status: 'pending' },
      ],
    });
    // Simulate PC restart / sleep recovery
    const s2 = createCheckpointStore(file);
    const recovered = s2.recoverOnBoot();
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].status, 'interrupted');
    assert.equal(recovered[0].steps[1].status, 'pending');
    const afterStep2 = s2.markStep('job-1', 's2', 'done', 'Moved 4 files');
    assert.equal(afterStep2.cursor, 2);
    const afterStep3 = s2.markStep('job-1', 's3', 'done');
    assert.equal(afterStep3.status, 'done');

    // Dry-run preview flags destructive & sensitive targets for approval
    const safePreview = buildDryRunPreview([
      { op: 'search', target: 'Documents' },
      { op: 'read', target: 'Documents/notes.md' },
    ]);
    assert.equal(safePreview.requiresApproval, false);
    assert.equal(safePreview.counts.read, 2);

    const riskyPreview = buildDryRunPreview([
      { op: 'read', target: 'Documents/report.pdf' },
      { op: 'delete', target: 'Documents/old-archive.zip' },
      { op: 'send_email', target: 'team@example.com' },
    ]);
    assert.equal(riskyPreview.requiresApproval, true);
    assert.equal(riskyPreview.counts.destructive, 1);
    assert.equal(riskyPreview.counts.external, 1);
    assert.match(riskyPreview.summary, /Approval required/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
