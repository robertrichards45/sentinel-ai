// Bigger PC jobs Alice can do by voice: find and install programs (Windows Package Manager, "winget"),
// a health check, and cleanup. Anything that installs or permanently deletes needs confirmed:true, which Alice only
// sends after the user says yes out loud. Nothing here bypasses Windows' own admin (UAC) prompts.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const run = (file, args, timeout = 60000) => new Promise((resolve) => {
  execFile(file, args, { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, out: String(stdout || ''), err: String(stderr || ''), timedOut: !!err?.killed }));
});
const ps = (script, timeout) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], timeout);

/** Package ids look like Publisher.App (letters, digits, dots, dashes, plus). Exported for tests. */
const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9.+_-]{1,99}$/.test(id);
/** A search phrase safe to pass as one argument. Exported for tests. */
const cleanQuery = (q) => String(q ?? '').replace(/[^\p{L}\p{N} .+_-]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^[-.+_ ]+/, '').slice(0, 60); // never starts like a flag

/** winget's table output -> [{ name, id, version, source }]. Exported for tests. */
function parseWingetTable(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').map((l) => l.replace(/^.*\u0008/, ''));
  const h = lines.findIndex((l) => /\bName\b/.test(l) && /\bId\b/.test(l) && /\bVersion\b/.test(l));
  if (h < 0) return [];
  const head = lines[h];
  const cols = ['Name', 'Id', 'Version', 'Match', 'Available', 'Source'].map((c) => ({ c, at: head.search(new RegExp('\\b' + c + '\\b')) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at);
  const out = [];
  for (const l of lines.slice(h + 1)) {
    if (!l.trim() || /^-+$/.test(l.trim())) continue;
    const row = {};
    cols.forEach((col, i) => { row[col.c.toLowerCase()] = l.slice(col.at, i + 1 < cols.length ? cols[i + 1].at : undefined).trim(); });
    if (row.id && validId(row.id)) out.push({ name: row.name, id: row.id, version: row.version || '', source: row.source || '' });
  }
  return out;
}

async function findProgram(query) {
  const q = cleanQuery(query);
  if (!q) return { ok: false, text: 'Find which program?' };
  const r = await run('winget', ['search', q, '--source', 'winget', '--accept-source-agreements', '--disable-interactivity'], 45000);
  if (r.code === 'ENOENT') return { ok: false, text: 'Windows Package Manager (winget) is not on this PC, so I can’t install programs this way. I can open the program’s website instead.' };
  const hits = parseWingetTable(r.out).slice(0, 6);
  if (!hits.length) return { ok: true, text: `Nothing called "${q}" in Microsoft’s package catalog. I can search the web for its official download page instead.`, results: [] };
  return { ok: true, results: hits, text: 'Found in Microsoft’s package catalog (winget):\n' + hits.map((h) => `${h.name} — id ${h.id}${h.version ? ', version ' + h.version : ''}`).join('\n') + '\nAsk the user out loud which one to install (and confirm), then call install_program with its id and confirmed true.' };
}

async function installProgram(id, confirmed) {
  if (!validId(id)) return { ok: false, text: 'Use the exact id from find_program.' };
  if (confirmed !== true) return { ok: false, text: 'Not installed. Ask the user out loud first ("Install X?"), and only after they say yes call install_program again with confirmed true.' };
  const r = await run('winget', ['install', '--id', id, '--exact', '--source', 'winget', '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'], 15 * 60 * 1000);
  const tail = (r.out + '\n' + r.err).replace(/\r/g, '').split('\n').map((l) => l.trim()).filter((l) => l && !/^[-\\|/ ]+$/.test(l) && !/█|▒/.test(l)).slice(-4).join(' ');
  if (r.code === 'ENOENT') return { ok: false, text: 'winget isn’t available on this PC.' };
  if (r.timedOut) return { ok: false, text: 'The install took more than 15 minutes, so I stopped waiting. It may still be finishing.' };
  if (r.code === 0 || /Successfully installed|already installed/i.test(r.out)) return { ok: true, text: `${id} is installed. ${/already installed/i.test(r.out) ? '(It was already installed.)' : ''}`.trim() };
  if (/cancel|denied|0x800704c7/i.test(tail)) return { ok: false, text: `The install of ${id} was cancelled, probably at Windows’ admin prompt. ${tail}`.trim() };
  return { ok: false, text: `The install of ${id} didn’t finish: ${tail.slice(0, 300) || 'no details'}` };
}

const HEALTH = `
$o=[ordered]@{}
$os=Get-CimInstance Win32_OperatingSystem
$o.uptime_hours=[math]::Round(((Get-Date)-$os.LastBootUpTime).TotalHours,1)
$o.memory='{0:N1} of {1:N1} GB in use' -f (($os.TotalVisibleMemorySize-$os.FreePhysicalMemory)/1MB),($os.TotalVisibleMemorySize/1MB)
$o.drives=(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { '{0} {1:N0} GB free of {2:N0} GB' -f $_.DeviceID,($_.FreeSpace/1GB),($_.Size/1GB) }) -join '; '
$o.top_memory=(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 6 | ForEach-Object { '{0} {1:N0} MB' -f $_.ProcessName,($_.WorkingSet64/1MB) }) -join '; '
$o.top_cpu=(Get-Process | Where-Object CPU | Sort-Object CPU -Descending | Select-Object -First 5 | ForEach-Object { '{0} {1:N0}s' -f $_.ProcessName,$_.CPU }) -join '; '
$o.startup_apps=@(Get-CimInstance Win32_StartupCommand).Count
$t=(Get-ChildItem $env:TEMP -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
$o.temp_files='{0:N0} MB' -f ($t/1MB)
try { $rb=(New-Object -ComObject Shell.Application).Namespace(10); $s=0; foreach($i in $rb.Items()){ $s+=$i.Size }; $o.recycle_bin='{0:N0} MB in {1} items' -f ($s/1MB),$rb.Items().Count } catch {}
$o.restart_pending=(Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired')
$o | ConvertTo-Json -Compress`;

async function pcHealth() {
  const r = await ps(HEALTH, 60000);
  let j = null; try { j = JSON.parse(r.out.trim().split('\n').pop()); } catch {}
  if (!j) return { ok: false, text: 'I couldn’t read the PC’s health just now.' };
  const lines = Object.entries(j).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`);
  return { ok: true, health: j, text: 'PC health check (read only, nothing changed):\n' + lines.join('\n') + '\nSuggest specific fixes; cleanup needs the user’s spoken yes (pc_cleanup with confirmed true).' };
}

// Only these, and only with a spoken yes: temp files older than a day (in use ones are skipped), and the Recycle Bin.
async function pcCleanup(what, confirmed) {
  if (!['temp_files', 'recycle_bin'].includes(what)) return { ok: false, text: 'I can clean temp_files or empty the recycle_bin.' };
  if (confirmed !== true) return { ok: false, text: `Not done. Ask the user out loud first (${what === 'recycle_bin' ? 'emptying the Recycle Bin deletes those files for good' : 'old temporary files will be deleted'}), then call pc_cleanup again with confirmed true.` };
  if (what === 'temp_files') {
    const dir = os.tmpdir(), cutoff = Date.now() - 24 * 3600 * 1000;
    let freed = 0, n = 0;
    const walk = (d, depth) => {
      let entries = []; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(d, e.name);
        try {
          if (e.isSymbolicLink()) continue;
          if (e.isDirectory()) { if (depth < 6) walk(p, depth + 1); try { fs.rmdirSync(p); } catch {} continue; }
          const st = fs.statSync(p);
          if (st.mtimeMs < cutoff) { fs.unlinkSync(p); freed += st.size; n++; }
        } catch {} // in use or protected: leave it
      }
    };
    walk(dir, 0);
    return { ok: true, text: `Cleaned ${n} old temporary files, freeing ${(freed / 1048576).toFixed(0)} MB. Files in use were left alone.` };
  }
  const r = await ps('Clear-RecycleBin -Force -ErrorAction SilentlyContinue; "done"', 120000);
  return r.out.includes('done') ? { ok: true, text: 'The Recycle Bin is empty.' } : { ok: false, text: 'I couldn’t empty the Recycle Bin.' };
}

module.exports = { findProgram, installProgram, pcHealth, pcCleanup, parseWingetTable, validId, cleanQuery };
