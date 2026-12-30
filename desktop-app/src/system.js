// Bigger PC jobs Alice can do by voice: find and install programs (winget), health checks, cleanup, and dev tools.
// Destructive / system-level operations enforce confirmation, symlink-safe home confinement, and blocked executable checks.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const activeChildren = new Set();

const run = (file, args, timeout = 60000, opts = {}) => new Promise((resolve) => {
  const child = execFile(file, args, { windowsHide: true, timeout, maxBuffer: opts.maxBuffer || 4 * 1024 * 1024, encoding: 'utf8', ...(opts.cwd ? { cwd: opts.cwd } : {}) }, (err, stdout, stderr) => {
    activeChildren.delete(child);
    resolve({ code: err ? (err.code ?? 1) : 0, out: String(stdout || ''), err: String(stderr || ''), timedOut: !!err?.killed });
  });
  activeChildren.add(child);
});

function killActiveChildren() {
  for (const child of [...activeChildren]) {
    try { child.kill('SIGTERM'); } catch {}
    activeChildren.delete(child);
  }
}

const ps = (script, timeout) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], timeout);

/** Package ids look like Publisher.App (letters, digits, dots, dashes, plus). Exported for tests. */
const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9.+_-]{1,99}$/.test(id);
/** A search phrase safe to pass as one argument. Exported for tests. */
const cleanQuery = (q) => String(q ?? '').replace(/[^\p{L}\p{N} .+_-]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^[-.+_ ]+/, '').slice(0, 60);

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
  return { ok: true, results: hits, text: 'Found in Microsoft’s package catalog (winget):\n' + hits.map((h) => `${h.name} — id ${h.id}${h.version ? ', version ' + h.version : ''}`).join('\n') + '\nConfirm with the user before calling install_program.' };
}

async function installProgram(id, confirmed) {
  if (!validId(id)) return { ok: false, text: 'Use the exact id from find_program.' };
  if (confirmed !== true) return { ok: false, text: `Not installed yet. Ask the user to confirm installing ${id}, then call install_program again with confirmed true.` };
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

async function pcCleanup(what, confirmed) {
  if (!['temp_files', 'recycle_bin'].includes(what)) return { ok: false, text: 'I can clean temp_files or empty the recycle_bin.' };
  if (confirmed !== true) return { ok: false, text: `Not done. Ask the user out loud first (${what === 'recycle_bin' ? 'emptying the Recycle Bin deletes those files for good' : 'old temporary files will be deleted'}), then call pc_cleanup again with confirmed true.` };
  if (what === 'temp_files') {
    const dir = os.tmpdir(), cutoff = Date.now() - 24 * 3600 * 1000;
    let freed = 0, n = 0;
    const walk = async (d, depth) => {
      let entries = []; try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(d, e.name);
        try {
          if (e.isSymbolicLink()) continue;
          if (e.isDirectory()) { if (depth < 6) await walk(p, depth + 1); try { await fs.promises.rmdir(p); } catch {} continue; }
          const st = await fs.promises.stat(p);
          if (st.mtimeMs < cutoff) { await fs.promises.unlink(p); freed += st.size; n++; }
        } catch {}
      }
    };
    await walk(dir, 0);
    return { ok: true, text: `Cleaned ${n} old temporary files, freeing ${(freed / 1048576).toFixed(0)} MB. Files in use were left alone.` };
  }
  const r = await ps('Clear-RecycleBin -Force -ErrorAction SilentlyContinue; "done"', 120000);
  return r.out.includes('done') ? { ok: true, text: 'The Recycle Bin is empty.' } : { ok: false, text: 'I couldn’t empty the Recycle Bin.' };
}

const DETAILS = {
  startup: `Get-CimInstance Win32_StartupCommand | Select-Object -First 40 Name,Command,Location | ForEach-Object { '{0} | {1}' -f $_.Name, $_.Location }`,
  large_files: `$sw=[Diagnostics.Stopwatch]::StartNew(); $top=New-Object System.Collections.Generic.List[object]; $stack=New-Object System.Collections.Stack; $stack.Push([IO.DirectoryInfo]$env:USERPROFILE); $n=0; while($stack.Count -gt 0 -and $sw.Elapsed.TotalSeconds -lt 30){ $d=$stack.Pop(); try { foreach($f in $d.GetFiles()){ $n++; if($f.Length -gt 200MB){ $top.Add($f) } }; foreach($s in $d.GetDirectories()){ if($s.Name -notmatch '^(node_modules|\\.git|AppData|\\.venv|\\$Recycle\\.Bin)$' -and -not ($s.Attributes -band [IO.FileAttributes]::ReparsePoint)){ $stack.Push($s) } } } catch {} }; $top | Sort-Object Length -Descending | Select-Object -First 20 | ForEach-Object { '{0:N0} MB | {1} | last changed {2:yyyy-MM-dd}' -f ($_.Length/1MB), $_.FullName, $_.LastWriteTime }; "(scanned $n files in $([int]$sw.Elapsed.TotalSeconds) s$(if($stack.Count){'; stopped at the 30 s limit'}))"`,
  gpu: `try { $c=(Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -ErrorAction Stop).CounterSamples | Where-Object { $_.InstanceName -match 'engtype_3d' } | Group-Object { ($_.InstanceName -split '_')[1] } | ForEach-Object { [pscustomobject]@{pid=$_.Name; pct=[math]::Round(($_.Group|Measure-Object CookedValue -Sum).Sum,1)} } | Sort-Object pct -Descending | Select-Object -First 5; $c | ForEach-Object { $n=(Get-Process -Id $_.pid -ErrorAction SilentlyContinue).ProcessName; '{0}% GPU | {1}' -f $_.pct, $n } } catch { 'GPU counters unavailable' }; Get-CimInstance Win32_VideoController | ForEach-Object { 'GPU: {0}, driver {1} ({2:yyyy-MM-dd})' -f $_.Name, $_.DriverVersion, $_.DriverDate }`,
  crashes: `Get-WinEvent -FilterHashtable @{LogName='Application'; ProviderName='Application Error','Application Hang'; StartTime=(Get-Date).AddDays(-7)} -ErrorAction SilentlyContinue | Select-Object -First 15 | ForEach-Object { '{0:MM-dd HH:mm} | {1}' -f $_.TimeCreated, (($_.Message -split [Environment]::NewLine)[0]).Substring(0, [Math]::Min(140, (($_.Message -split [Environment]::NewLine)[0]).Length)) }`,
  updates: `try { $s=New-Object -ComObject Microsoft.Update.Session; $r=$s.CreateUpdateSearcher().Search('IsInstalled=0 and IsHidden=0'); 'Pending Windows updates: ' + $r.Updates.Count; foreach($u in $r.Updates){ '- ' + $u.Title } } catch { 'Could not check Windows Update: ' + $_.Exception.Message }; 'Restart pending: ' + (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired')`,
  drives: `Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { '{0} {1:N0} GB free of {2:N0} GB ({3:N0}% free)' -f $_.DeviceID, ($_.FreeSpace/1GB), ($_.Size/1GB), (100*$_.FreeSpace/$_.Size) }; $f=@{}; foreach($d in 'Downloads','Documents','Desktop','Videos','Pictures','OneDrive'){ $p=Join-Path $env:USERPROFILE $d; if(Test-Path $p){ $f[$d]=(Get-ChildItem $p -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum } }; $f.GetEnumerator() | Sort-Object Value -Descending | ForEach-Object { '{0}: {1:N1} GB' -f $_.Key, ($_.Value/1GB) }`,
  battery: `$b=Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue; if($b){ $b | ForEach-Object { 'Battery {0}%: status {1}' -f $_.EstimatedChargeRemaining, $_.BatteryStatus } } else { 'No battery (desktop PC).' }`,
  network: `Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up' | ForEach-Object { '{0}: {1}' -f $_.Name, $_.LinkSpeed }; $t=Test-Connection 1.1.1.1 -Count 4 -ErrorAction SilentlyContinue; if($t){ 'Ping to internet: avg {0:N0} ms, {1} of 4 replies' -f ($t | Measure-Object ResponseTime -Average).Average, @($t).Count } else { 'Internet did not answer a ping.' }`,
  apps: `Get-ItemProperty HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*,HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*,HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -and -not $_.SystemComponent } | Sort-Object { [int]($_.EstimatedSize) } -Descending | Select-Object -First 40 | ForEach-Object { '{0} | {1:N0} MB | installed {2}' -f $_.DisplayName, ($_.EstimatedSize/1024), $_.InstallDate }`,
};
async function pcDetails(topic) {
  const t = String(topic || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (!DETAILS[t]) return { ok: false, text: 'Topics: ' + Object.keys(DETAILS).join(', ') };
  const r = await ps(DETAILS[t], 120000);
  const out = (r.out || '').trim().slice(0, 6000);
  return { ok: true, text: `${t.replace('_', ' ')} (read only, nothing changed):\n${out || '(nothing found)'}` };
}

/** Resolve real path walking up to nearest existing parent so symlinks/junctions cannot escape home. */
function realResolve(targetPath) {
  const abs = path.resolve(String(targetPath || ''));
  let cur = abs;
  const tail = [];
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  const baseReal = fs.existsSync(cur) ? fs.realpathSync(cur) : cur;
  return tail.length ? path.join(baseReal, ...tail) : baseReal;
}

const PRIVATE = /([\\/]|^)(AppData|\.ssh|\.aws|\.gnupg|\.env($|\.)|credentials|secrets?\.|icloud-caldav\.cred|governance\.json|id_rsa|id_ed25519)|(\.pem|\.key|\.pfx|\.p12|\.p8)$/i;
const BLOCKED_EXT = /\.(exe|bat|cmd|com|ps1|psm1|psd1|vbs|vbe|jse|wsf|wsh|msi|msp|scr|lnk|reg|hta|cpl|dll|sys|pif)$/i;

function inHome(p) {
  if (typeof p !== 'string' || !p.trim()) return null;
  let r;
  try { r = realResolve(p); } catch { return null; }
  const home = realResolve(os.homedir()).toLowerCase();
  const prefix = home.endsWith(path.sep.toLowerCase()) ? home : home + path.sep.toLowerCase();
  return r.toLowerCase().startsWith(prefix) && !PRIVATE.test(r) ? r : null;
}

async function uninstallProgram(id, confirmed) {
  if (!validId(id) && !/^[\w .+()-]{2,80}$/.test(String(id || ''))) return { ok: false, text: 'Use the program’s exact name or winget id.' };
  if (confirmed !== true) return { ok: false, text: `Not removed. Ask the user out loud first ("Uninstall ${id}?"), then call again with confirmed true.` };
  const r = await run('winget', ['uninstall', validId(id) ? '--id' : '--name', String(id), '--exact', '--silent', '--accept-source-agreements', '--disable-interactivity'], 10 * 60 * 1000);
  if (r.code === 0 || /Successfully uninstalled/i.test(r.out)) return { ok: true, text: `${id} was uninstalled.` };
  return { ok: false, text: `Couldn’t uninstall ${id}: ${(r.out + r.err).replace(/\r/g, '').split('\n').filter((l) => l.trim() && !/█|▒/.test(l)).slice(-2).join(' ').slice(0, 300) || 'no details'}` };
}

async function moveToDrive(paths, drive, confirmed) {
  if (confirmed !== true) return { ok: false, text: 'Not moved yet. Read the files to the user, get confirmation, and call move_to_drive with confirmed true.' };
  const home = realResolve(os.homedir());
  const list = (Array.isArray(paths) ? paths : [paths]).map(String).filter(Boolean).slice(0, 20);
  const d = String(drive || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1);
  if (!d || d === 'C') return { ok: false, text: 'Move to which drive (for example D)?' };
  if (!fs.existsSync(d + ':\\')) return { ok: false, text: `Drive ${d}: isn’t connected.` };
  const verified = [];
  for (const p of list) {
    const r = inHome(p);
    if (!r) return { ok: false, text: `I only move things from your own folders (not AppData or private files): ${p}` };
    if (!fs.existsSync(r)) return { ok: false, text: `Not found: ${p}` };
    verified.push(r);
  }
  const done = [];
  const sizeAsync = async (q) => {
    const st = await fs.promises.lstat(q);
    if (st.isSymbolicLink()) return 0;
    if (!st.isDirectory()) return st.size;
    const ents = await fs.promises.readdir(q);
    let total = 0;
    for (const x of ents) total += await sizeAsync(path.join(q, x));
    return total;
  };
  for (const src of verified) {
    const rel = path.relative(home, src), dest = path.join(d + ':\\', 'Moved from C', rel);
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    await fs.promises.cp(src, dest, { recursive: true, errorOnExist: false, force: false, preserveTimestamps: true });
    if ((await sizeAsync(dest)) < (await sizeAsync(src))) {
      return { ok: false, text: `Copy of ${rel} looks incomplete, so I left the original in place. Moved so far: ${done.join(', ') || 'nothing'}` };
    }
    await fs.promises.rm(src, { recursive: true, force: true });
    done.push(`${rel} → ${dest}`);
  }
  return { ok: true, text: 'Moved:\n' + done.join('\n') };
}

async function pcSetting(setting, value) {
  const v = String(value ?? '').toLowerCase().trim();
  if (setting === 'theme') {
    const light = /light/.test(v) ? 1 : /dark/.test(v) ? 0 : null;
    if (light === null) return { ok: false, text: 'Light or dark?' };
    const key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
    const r = await ps(`Set-ItemProperty -Path '${key}' -Name AppsUseLightTheme -Value ${light} -Type DWord; Set-ItemProperty -Path '${key}' -Name SystemUsesLightTheme -Value ${light} -Type DWord`, 20000);
    return r.code === 0 ? { ok: true, text: `Windows is in ${light ? 'light' : 'dark'} mode.` } : { ok: false, text: 'Windows didn’t accept the theme change.' };
  }
  if (setting === 'volume' || setting === 'mute') {
    const vk = setting === 'mute' ? '0xAD' : null;
    const target = setting === 'volume' ? Math.max(0, Math.min(100, Math.round(Number(v.replace('%', ''))))) : null;
    if (setting === 'volume' && !Number.isFinite(target)) return { ok: false, text: 'Volume from 0 to 100?' };
    const script = vk ? `$w=New-Object -ComObject WScript.Shell;$w.SendKeys([char]173)` : `$w=New-Object -ComObject WScript.Shell;1..50|%{$w.SendKeys([char]174)};1..${Math.round(target / 2)}|%{$w.SendKeys([char]175)}`;
    const r = await ps(script, 20000);
    return r.code === 0 ? { ok: true, text: setting === 'mute' ? 'Toggled mute.' : `Volume set to about ${target}%.` } : { ok: false, text: 'Couldn’t change the volume.' };
  }
  return { ok: false, text: 'I can set theme, volume or mute here; for other settings I use a command.' };
}

const SAFE = [/^git (status|log|diff|branch|remote -v|show)( |$)/i, /^gh (run list|run view|pr list|pr view|pr diff|pr checks|issue list|repo view|workflow list)( |$)/i,
  /^(dir|ls|get-childitem|gci)( |$)/i, /^(get-process|get-service|get-date|systeminfo|ipconfig|where(\.exe)?|node -v|npm -v|python --version|winget list)( |$)/i, /^(type|cat|get-content) /i];
const DANGER = /(\b(format|diskpart|bcdedit|reg\s+(add|delete)|set-mppreference|netsh\s+advfirewall|vssadmin\s+delete|cipher\s+\/w|takeown|icacls\s+.*\/grant|shutdown|remove-item\s+.*-recurse.*(c:\\\\?$|c:\\\\windows)|rm\s+-rf\s+\/|invoke-expression|iex|start-process\s+.*-verb\s+runas)\b|(?:\s|^)-enc(?:odedcommand)?\b|\[(?:system\.)?io\.(?:file|directory)\]::delete)/i;
const PERMANENT = /\b(remove-item|\bri\b|\brm\b|rmdir|\brd\b|\bdel\b|erase|clear-recyclebin|format-volume|clear-disk|git\s+(reset\s+--hard|clean|push\s+(-f|--force))|drop\s+(table|database))/i;

function isDestructiveCommand(cmd) {
  const c = String(cmd || '').replace(/`/g, ''); // strip PowerShell backtick obfuscation before checking
  return DANGER.test(c) || PERMANENT.test(c);
}

async function runCommand(command, cwd, confirmed) {
  const c = String(command || '').trim().slice(0, 1000);
  if (!c) return { ok: false, text: 'Run what?' };
  if (isDestructiveCommand(c) && confirmed !== true) {
    return { ok: false, text: `Not run yet: this permanently deletes or changes system settings. Read it to the user, get a yes, then call again with confirmed true: ${c}` };
  }
  const dir = cwd && fs.existsSync(String(cwd)) ? realResolve(String(cwd)) : os.homedir();
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', c], 10 * 60 * 1000, { cwd: dir, maxBuffer: 8 * 1024 * 1024 });
  const text = (r.out + (r.err ? '\n' + r.err : '')).trim();
  return { ok: r.code === 0, text: `${r.timedOut ? '(stopped after 10 minutes) ' : ''}exit ${r.code} in ${dir}\n${text.length > 6000 ? '…' + text.slice(-6000) : text || '(no output)'}` };
}

function readFileSafe(p, start = 1, lines = 200) {
  const r = inHome(p);
  if (!r) return { ok: false, text: 'I only read files in your own folders, and never keys, passwords or .env files.' };
  if (!fs.existsSync(r) || fs.statSync(r).isDirectory()) return { ok: false, text: 'No such file.' };
  if (fs.statSync(r).size > 5 * 1024 * 1024) return { ok: false, text: 'That file is too big to read here.' };
  const all = fs.readFileSync(r, 'utf8').split(/\r?\n/), s = Math.max(1, Number(start) || 1), n = Math.min(400, Math.max(1, Number(lines) || 200));
  return { ok: true, text: `${r} (lines ${s}-${Math.min(all.length, s + n - 1)} of ${all.length}):\n` + all.slice(s - 1, s - 1 + n).map((l, i) => `${s + i}: ${l}`).join('\n') };
}

// Pure-Node async text search (zero PowerShell injection, works cross-platform, symlink-safe).
const SEARCH_EXTS = new Set(['.js', '.ts', '.tsx', '.mjs', '.py', '.cs', '.json', '.md', '.html', '.css', '.yml', '.yaml', '.ps1', '.txt']);
const SKIP_SEARCH_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.venv', 'appdata']);

async function searchText(query, folder) {
  const q = String(query || '').slice(0, 100);
  if (!q) return { ok: false, text: 'Search for what?' };
  const homeReal = realResolve(os.homedir());
  const homeLower = homeReal.toLowerCase();
  const homePrefix = homeLower.endsWith(path.sep.toLowerCase()) ? homeLower : homeLower + path.sep.toLowerCase();
  const dir = folder ? realResolve(String(folder)) : homeReal;
  const dirLower = dir.toLowerCase();
  if (dirLower !== homeLower && !dirLower.startsWith(homePrefix)) {
    return { ok: false, text: 'Only inside your own folders.' };
  }
  const qLower = q.toLowerCase();
  const hits = [];
  const deadline = Date.now() + 20_000;
  const seen = new Set();
  const walk = async (cur, depth) => {
    if (depth > 10 || hits.length >= 40 || Date.now() > deadline) return;
    let real;
    try { real = await fs.promises.realpath(cur); } catch { return; }
    const rl = real.toLowerCase();
    if ((rl !== homeLower && !rl.startsWith(homePrefix)) || seen.has(rl)) return;
    seen.add(rl);
    let ents;
    try { ents = await fs.promises.readdir(real, { withFileTypes: true }); } catch { return; }
    for (const ent of ents) {
      if (hits.length >= 40 || Date.now() > deadline) break;
      const full = path.join(real, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP_SEARCH_DIRS.has(ent.name.toLowerCase()) && !ent.name.startsWith('.')) await walk(full, depth + 1);
        continue;
      }
      if (!SEARCH_EXTS.has(path.extname(ent.name).toLowerCase()) || PRIVATE.test(full)) continue;
      try {
        const st = await fs.promises.stat(full);
        if (st.size > 2 * 1024 * 1024) continue;
        const lines = (await fs.promises.readFile(full, 'utf8')).split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(qLower)) {
            hits.push(`${full}:${i + 1}: ${lines[i].trim().slice(0, 160)}`);
            break;
          }
        }
      } catch {}
    }
  };
  await walk(dir, 0);
  return { ok: true, text: hits.join('\n').slice(0, 6000) || `No matches for "${q}" in ${dir}.` };
}

function editFile(p, find, replace) {
  const r = inHome(p);
  if (!r) return { ok: false, text: 'I only change files in your own folders, and never keys, passwords or .env files.' };
  if (BLOCKED_EXT.test(r)) return { ok: false, text: 'Refused: I do not modify executable or system script files directly.' };
  if (!fs.existsSync(r) || fs.statSync(r).isDirectory()) return { ok: false, text: 'No such file.' };
  if (fs.statSync(r).size > 2 * 1024 * 1024) return { ok: false, text: 'That file is too big to edit here.' };
  const text = fs.readFileSync(r, 'utf8'), f = String(find ?? '');
  if (!f) return { ok: false, text: 'What text should change?' };
  const n = text.split(f).length - 1;
  if (n === 0) return { ok: false, text: 'That text isn’t in the file (read it again; it may have changed).' };
  if (n > 1) return { ok: false, text: `That text appears ${n} times; include more around it so it appears once.` };
  fs.copyFileSync(r, r + '.alice-backup');
  fs.writeFileSync(r, text.replace(f, String(replace ?? '')));
  return { ok: true, text: `Changed ${path.basename(r)} (backup: ${path.basename(r)}.alice-backup).` };
}

function writeNewFile(p, content) {
  const r = inHome(p);
  if (!r) return { ok: false, text: 'I only write files in your own folders, and never keys, passwords or .env files.' };
  if (BLOCKED_EXT.test(r)) return { ok: false, text: 'Refused: I do not write executable or system script files directly.' };
  const c = String(content ?? '');
  if (c.length > 1024 * 1024) return { ok: false, text: 'That is too much to write at once.' };
  if (fs.existsSync(r)) fs.copyFileSync(r, r + '.alice-backup');
  fs.mkdirSync(path.dirname(r), { recursive: true });
  fs.writeFileSync(r, c);
  return { ok: true, text: `Saved ${r}.` };
}

module.exports = { pcSetting, editFile, writeNewFile, findProgram, installProgram, pcHealth, pcCleanup, parseWingetTable, validId, cleanQuery, pcDetails, uninstallProgram, moveToDrive, runCommand, readFileSafe, searchText, killActiveChildren, isDestructiveCommand, BLOCKED_EXT, SAFE, DANGER };
