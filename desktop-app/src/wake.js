// "Hey Alice" on the PC, without a click.
// Hardened: helper script lives in private userData directory (not shared os.tmpdir),
// cleanPhrase rejects empty/punctuation-only strings, and mic disconnects use exponential backoff
// with automatic hot-plug recovery instead of permanently giving up after 5 retries.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = `
param([string]$phrase)
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Speech
  $e = $null
  try { $e = New-Object System.Speech.Recognition.SpeechRecognitionEngine([System.Globalization.CultureInfo]'en-US') } catch { $e = New-Object System.Speech.Recognition.SpeechRecognitionEngine }
  $wake = New-Object System.Speech.Recognition.Choices
  foreach ($p in $phrase.Split(';')) { if ($p.Trim()) { $wake.Add($p.Trim()) } }
  $g = New-Object System.Speech.Recognition.Grammar((New-Object System.Speech.Recognition.GrammarBuilder($wake))); $g.Name = 'wake'
  $noise = New-Object System.Speech.Recognition.Choices
  foreach ($w in 'hello','hey','okay','alright','yes','no','what','the','and','a','so','well','hi','yeah','um','like','is','it','alex','alan','alison','hey there','hey guys','I see','thank you','right') { $noise.Add($w) }
  $n = New-Object System.Speech.Recognition.Grammar((New-Object System.Speech.Recognition.GrammarBuilder($noise))); $n.Name = 'noise'
  $e.LoadGrammar($g); $e.LoadGrammar($n)
  $e.SetInputToDefaultAudioDevice()
} catch { [Console]::Out.WriteLine('ERR|' + $_.Exception.Message); exit 1 }
[Console]::Out.WriteLine('READY')
$paused = $false; $read = [Console]::In.ReadLineAsync()
while ($true) {
  if ($read.IsCompleted) {
    $cmd = $read.Result
    if ($cmd -eq $null -or $cmd -eq 'quit') { break }
    if ($cmd -eq 'pause') { $paused = $true } elseif ($cmd -eq 'resume') { $paused = $false }
    $read = [Console]::In.ReadLineAsync()
  }
  if ($paused) { Start-Sleep -Milliseconds 250; continue }
  try { $r = $e.Recognize([TimeSpan]::FromMilliseconds(1500)) }
  catch { [Console]::Out.WriteLine('ERR|' + $_.Exception.Message); Start-Sleep -Seconds 5; try { $e.SetInputToDefaultAudioDevice() } catch {}; continue }
  if ($r -ne $null -and $r.Grammar.Name -eq 'wake') { [Console]::Out.WriteLine('WAKE|' + $r.Confidence.ToString([System.Globalization.CultureInfo]::InvariantCulture)) }
}
`;

/** Only letters, spaces and ; between non-empty alternatives. Exported for tests. */
function cleanPhrase(p) {
  const s = String(p ?? '').toLowerCase().replace(/[^a-z ;]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const parts = s.split(';').map((x) => x.trim()).filter(Boolean);
  return parts.length > 0 ? parts.join(';') : 'hey alice';
}

function startWake({ phrase = 'hey alice', onWake, onStatus, helperDir }) {
  let proc = null, stopped = false, restarts = 0, paused = false, restartTimer = null;
  const baseDir = helperDir || path.join(os.homedir(), '.alice-desktop-helpers');
  const file = path.join(baseDir, 'alice-wake-v2.ps1');
  const launch = () => {
    if (stopped) return;
    try {
      fs.mkdirSync(baseDir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, SCRIPT, { mode: 0o600 });
    } catch (err) {
      onStatus?.('error', String(err?.message || err));
      return;
    }
    proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, '-phrase', cleanPhrase(phrase) + ';ok alice;okay alice'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    proc.on('error', () => { proc = null; onStatus?.('unavailable'); });
    proc.stdin.on('error', () => {});
    let buf = '';
    proc.stdout.on('data', (d) => {
      buf += String(d);
      const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) {
        if (l === 'READY') { restarts = 0; onStatus?.('ready'); if (paused) proc.stdin.write('pause\n'); }
        else if (l.startsWith('WAKE|')) onWake?.(Number(l.slice(5)) || 0);
        else if (l.startsWith('ERR|')) onStatus?.('error', l.slice(4));
      }
    });
    proc.on('exit', () => {
      proc = null;
      if (stopped) return;
      restarts++;
      if (restarts >= 5) onStatus?.('unavailable');
      // Capped exponential backoff (3s -> 60s) so hot-plugged USB/Bluetooth mics automatically recover.
      const delay = Math.min(60_000, 3000 * Math.pow(2, Math.min(restarts - 1, 5)));
      restartTimer = setTimeout(launch, delay);
    });
  };
  launch();
  return {
    pause: () => { paused = true; try { proc?.stdin.write('pause\n'); } catch {} },
    resume: () => { paused = false; try { proc?.stdin.write('resume\n'); } catch {} },
    stop: () => { stopped = true; clearTimeout(restartTimer); try { proc?.stdin.write('quit\n'); proc?.kill(); } catch {} },
  };
}

module.exports = { startWake, cleanPhrase };
