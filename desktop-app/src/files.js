// Scoped Remote File Explorer & Safe Transfer Engine.
// Fixes drive root handling (D:\..Z:\), symlink/junction escapes on nested new paths,
// sensitive-file / executable-write blocks, streaming SHA-256 (no OOM on multi-GB files),
// and safe PowerShell -EncodedCommand invocation for Windows Search index.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const PRIVATE_RE = /([\\/]|^)(AppData[\\/]Roaming[\\/]Microsoft[\\/]Windows[\\/]Start Menu[\\/]Programs[\\/]Startup|\.ssh|\.aws|\.gnupg|\.env($|\.)|icloud-caldav\.cred|governance\.json|id_rsa|id_ed25519)|(\.pem|\.key|\.pfx|\.p12|\.p8)$/i;
const BLOCKED_WRITE_EXT = /\.(exe|bat|cmd|com|ps1|psm1|psd1|vbs|vbe|jse|wsf|wsh|msi|msp|scr|lnk|reg|hta|cpl|dll|sys|pif)$/i;

function defaultRoots(home = os.homedir()) {
  const candidates = ['Desktop', 'OneDrive/Desktop', 'Documents', 'OneDrive/Documents', 'Downloads', 'Pictures', 'Videos', 'OneDrive'];
  const roots = candidates
    .map((name) => ({ name: name.replace('OneDrive/', 'OneDrive '), path: path.join(home, name) }))
    .filter((r) => fs.existsSync(r.path));
  roots.push({ name: 'Home', path: home });
  if (process.platform === 'win32') {
    for (const l of 'DEFGHIJKLMNOPQRSTUVWXYZ') { const d = l + ':\\'; try { if (fs.existsSync(d)) roots.push({ name: l + ': drive', path: d }); } catch {} }
  }
  return roots;
}

const SKIP_DIR = /^(node_modules|\.git|AppData|\$Recycle\.Bin|System Volume Information|Windows|Program Files( \(x86\))?|ProgramData|\.cache|\.npm-cache|\.nuget|dist|build|\.venv|__pycache__)$/i;
const MAX_TRANSFER = 50 * 1024 * 1024;
const MAX_HASH_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB cap for synchronous streaming hash

function rootPrefixOf(normRoot) {
  const sep = path.sep.toLowerCase();
  return normRoot.endsWith(sep) || normRoot.endsWith('\\') || normRoot.endsWith('/') ? normRoot : normRoot + sep;
}

/** Resolve targetPath through nearest existing ancestor via realpathSync so symlinks cannot escape roots. */
function realResolveTarget(targetPath) {
  const abs = path.resolve(targetPath);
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

function searchFiles(query, roots, opts = {}) {
  const words = String(query || '').toLowerCase().replace(/[^a-z0-9. _-]/g, ' ').split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) throw Error('Search for what?');
  const deadline = Date.now() + (opts.timeMs || 12000), maxDirs = opts.maxDirs || 40000, limit = opts.limit || 25;
  const seen = new Set(), hits = [];
  let dirs = 0;
  for (const r of roots) {
    const queue = [[r.path, 0]];
    while (queue.length && Date.now() < deadline && dirs < maxDirs) {
      const [dir, depth] = queue.shift();
      let real; try { real = fs.realpathSync(dir).toLowerCase(); } catch { continue; }
      if (seen.has(real)) continue; seen.add(real); dirs++;
      let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const ent of ents) {
        if (ent.name.startsWith('.')) continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) { if (!SKIP_DIR.test(ent.name) && depth < 12) queue.push([full, depth + 1]); }
        const name = ent.name.toLowerCase();
        if (!words.every((w) => name.includes(w))) continue;
        if (PRIVATE_RE.test(full)) continue;
        let st; try { st = fs.statSync(full); } catch { continue; }
        hits.push({ name: ent.name, path: full, isDir: ent.isDirectory(), ext: ent.isDirectory() ? '' : path.extname(ent.name).toLowerCase(), size: ent.isDirectory() ? 0 : st.size, modifiedAt: st.mtimeMs, exact: name.replace(/\.[^.]+$/, '') === words.join(' ') });
      }
    }
  }
  const byPath = new Map(); for (const h of hits) if (!byPath.has(h.path.toLowerCase())) byPath.set(h.path.toLowerCase(), h);
  const items = [...byPath.values()].sort((a, b) => (b.exact - a.exact) || (a.isDir - b.isDir) || (b.modifiedAt - a.modifiedAt)).slice(0, limit);
  return { query: String(query), items, partial: Date.now() >= deadline || dirs >= maxDirs };
}

const STOP = new Set('a an the my me i i\'m im that this those these which what where file files document doc docs one ones wrote write written made make did do from for of on in at to about with and or some thing stuff it its find get grab send need want please can you could old new last recent copy version'.split(' '));
const SYN = { report: ['paper', 'essay'], essay: ['paper', 'report'], paper: ['essay', 'report'], resume: ['cv'], cv: ['resume'], picture: ['photo', 'image', 'img'], photo: ['picture', 'image', 'img'], pic: ['photo', 'picture'], spreadsheet: ['xlsx', 'xls', 'csv'], presentation: ['pptx', 'slides', 'deck'], slides: ['pptx', 'presentation'], budget: ['finances', 'expenses'], schedule: ['roster', 'calendar'], roster: ['schedule'], taxes: ['tax', 'w2', '1040'], receipt: ['invoice'], invoice: ['receipt', 'bill'] };
const stem = (w) => w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('es') && /(s|x|ch|sh)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;

function keywords(query) {
  const base = String(query || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
  const uniq = [...new Set(base)];
  return { words: uniq, groups: uniq.map((w) => [w, ...(SYN[w] || [])]) };
}

function nameScore(name, kw) {
  const n = name.toLowerCase().replace(/[_\-.]+/g, ' ');
  const hit = kw.groups.filter((g) => g.some((w) => n.includes(w))).length;
  return kw.groups.length ? hit / kw.groups.length + (n.includes(kw.words.join(' ')) ? 0.5 : 0) : 0;
}

/** Windows Search index via -EncodedCommand (zero CLI arg concatenation / zero PowerShell injection). */
function windowsIndexSearch(text, roots, timeoutMs = 9000) {
  if (process.platform !== 'win32' || !text.trim()) return Promise.resolve([]);
  const cleanText = String(text).replace(/[^a-z0-9 _.-]/gi, ' ').trim().slice(0, 120);
  if (!cleanText) return Promise.resolve([]);
  const scopes = roots.map((r) => r.path).filter((p) => !/^[A-Z]:\\$/i.test(p)).slice(0, 12);
  if (!scopes.length) return Promise.resolve([]);
  const psQuote = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const scopeArray = scopes.map(psQuote).join(',');
  const script = [
    `$q = (${psQuote(cleanText)}).Replace("'", "''")`,
    `$sc = @(${scopeArray}) | ForEach-Object { "SCOPE='file:" + $_.Replace("'", "''") + "'" }`,
    `$where = ($sc -join ' OR ')`,
    `$c = New-Object -ComObject ADODB.Connection`,
    `$c.Open("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';")`,
    `$rs = $c.Execute("SELECT TOP 30 System.ItemPathDisplay FROM SystemIndex WHERE ($where) AND System.ItemType <> 'Directory' AND FREETEXT('$q') ORDER BY System.Search.Rank DESC")`,
    `while (-not $rs.EOF) { $rs.Fields.Item(0).Value; $rs.MoveNext() }`,
    `$c.Close()`,
  ].join('\n');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, timeout: timeoutMs, maxBuffer: 1024 * 1024, encoding: 'utf8' },
    (err, out) => resolve(err ? [] : String(out || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean))));
}

async function searchSmart(query, roots, opts = {}) {
  const kw = keywords(query);
  if (!kw.words.length) throw Error('Describe the file: a word or two from its name or what it is about.');
  const indexed = await windowsIndexSearch(kw.groups.map((g) => g[0]).join(' '), roots).catch(() => []);
  const fromIndex = [];
  for (const p of indexed) {
    try {
      const real = resolveInsideRoots(p, roots);
      if (PRIVATE_RE.test(real)) continue;
      const st = fs.statSync(real);
      if (st.isDirectory()) continue;
      fromIndex.push({ name: path.basename(real), path: real, isDir: false, ext: path.extname(real).toLowerCase(), size: st.size, modifiedAt: st.mtimeMs, match: 'contents' });
    } catch {}
  }
  const deadline = Date.now() + (opts.timeMs || 10000), seen = new Set(), named = [];
  let dirs = 0;
  for (const r of roots) {
    const queue = [[r.path, 0]];
    while (queue.length && Date.now() < deadline && dirs < 40000) {
      const [dir, depth] = queue.shift();
      let real; try { real = fs.realpathSync(dir).toLowerCase(); } catch { continue; }
      if (seen.has(real)) continue; seen.add(real); dirs++;
      let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const ent of ents) {
        if (ent.name.startsWith('.')) continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) { if (!SKIP_DIR.test(ent.name) && depth < 12) queue.push([full, depth + 1]); continue; }
        if (PRIVATE_RE.test(full)) continue;
        const sc = nameScore(ent.name, kw);
        if (sc < 0.5) continue;
        let st; try { st = fs.statSync(full); } catch { continue; }
        named.push({ name: ent.name, path: full, isDir: false, ext: path.extname(ent.name).toLowerCase(), size: st.size, modifiedAt: st.mtimeMs, score: sc, match: 'name' });
      }
    }
  }
  named.sort((a, b) => b.score - a.score || b.modifiedAt - a.modifiedAt);
  const out = new Map();
  for (const h of named.filter((x) => x.score >= 1)) out.set(h.path.toLowerCase(), h);
  for (const h of fromIndex) if (!out.has(h.path.toLowerCase())) out.set(h.path.toLowerCase(), h);
  for (const h of named) if (!out.has(h.path.toLowerCase())) out.set(h.path.toLowerCase(), h);
  return { query: String(query), keywords: kw.words, items: [...out.values()].slice(0, opts.limit || 20), partial: Date.now() >= deadline };
}

function resolveInsideRoots(targetPath, roots) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) throw Error('Invalid path.');
  const resolved = realResolveTarget(targetPath);
  const normResolved = resolved.toLowerCase();
  for (const r of roots) {
    const rPath = fs.existsSync(r.path) ? fs.realpathSync(r.path) : path.resolve(r.path);
    const normRoot = rPath.toLowerCase();
    // Handles both folder roots (C:\Users\me\Documents) AND drive roots (D:\ -> never double-appends \).
    if (normResolved === normRoot || normResolved.startsWith(rootPrefixOf(normRoot))) {
      return resolved;
    }
  }
  throw Error('Access denied: path is outside authorized folders.');
}

function listDirectory(dirPath, roots, opts = {}) {
  const safeDir = resolveInsideRoots(dirPath, roots);
  const entries = fs.readdirSync(safeDir, { withFileTypes: true });
  const q = String(opts.query || '').trim().toLowerCase();
  const extFilter = String(opts.filterExt || '').trim().toLowerCase();
  const items = [];

  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue;
    const full = path.join(safeDir, ent.name);
    let stat;
    try {
      const real = fs.realpathSync(full);
      resolveInsideRoots(real, roots);
      if (PRIVATE_RE.test(real)) continue;
      stat = fs.statSync(real);
    } catch { continue; }
    const isDir = ent.isDirectory();
    const ext = isDir ? '' : path.extname(ent.name).toLowerCase();
    if (q && !ent.name.toLowerCase().includes(q)) continue;
    if (extFilter && !isDir && ext !== extFilter) continue;
    items.push({ name: ent.name, path: full, isDir, ext, size: isDir ? 0 : stat.size, modifiedAt: stat.mtimeMs });
  }

  const sortBy = opts.sortBy || 'name';
  items.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    if (sortBy === 'modified') return b.modifiedAt - a.modifiedAt;
    if (sortBy === 'size') return b.size - a.size;
    return a.name.localeCompare(b.name);
  });

  return { path: safeDir, items };
}

/** Chunked SHA-256 hashing so large files never OOM the Electron main process. */
function fileHashSha256(filePath, roots) {
  const safe = resolveInsideRoots(filePath, roots);
  if (PRIVATE_RE.test(safe)) throw Error('Access denied: sensitive file.');
  const st = fs.statSync(safe);
  if (st.size > MAX_HASH_BYTES) throw Error('File exceeds maximum hashable size.');
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(safe, 'r');
  try {
    const buf = Buffer.allocUnsafe(65536);
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function safeWriteTransfer(destPath, buffer, roots, conflictPolicy = 'ask') {
  const safeTarget = resolveInsideRoots(destPath, roots);
  if (PRIVATE_RE.test(safeTarget)) throw Error('Access denied: cannot write to sensitive or startup location.');
  if (BLOCKED_WRITE_EXT.test(safeTarget)) throw Error('Access denied: executable and script file transfers are blocked.');
  const safeParent = path.dirname(safeTarget);
  if (!fs.existsSync(safeParent)) fs.mkdirSync(safeParent, { recursive: true });
  const base = path.basename(safeTarget);
  let finalPath = path.join(safeParent, base);
  let backupPath = null;

  if (fs.existsSync(finalPath)) {
    if (conflictPolicy === 'ask') {
      return { ok: false, conflict: true, path: finalPath, text: 'File already exists. Choose rename, keep_both, or replace.' };
    }
    if (conflictPolicy === 'rename' || conflictPolicy === 'keep_both') {
      const ext = path.extname(base);
      const stem = ext ? base.slice(0, -ext.length) : base;
      let idx = 1;
      while (fs.existsSync(path.join(safeParent, `${stem} (${idx})${ext}`))) idx++;
      finalPath = path.join(safeParent, `${stem} (${idx})${ext}`);
    } else if (conflictPolicy === 'overwrite') {
      // One file kept up to date in place
    } else if (conflictPolicy === 'replace') {
      backupPath = `${finalPath}.bak.${Date.now()}`;
      fs.copyFileSync(finalPath, backupPath);
    } else {
      throw Error('Invalid conflict policy.');
    }
  }

  const tmp = `${finalPath}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, buffer);
  fs.renameSync(tmp, finalPath);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { ok: true, conflict: false, path: finalPath, backupPath, sha256, bytes: buffer.length };
}

function fileReadBase64(filePath, roots, maxBytes = MAX_TRANSFER) {
  const safe = resolveInsideRoots(filePath, roots);
  if (PRIVATE_RE.test(safe)) throw Error('Access denied: sensitive file.');
  const stat = fs.statSync(safe);
  if (stat.size > maxBytes) throw Error(`File is ${Math.round(stat.size / 1048576)} MB; the phone transfer limit is ${Math.round(maxBytes / 1048576)} MB.`);
  const buf = fs.readFileSync(safe);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { name: path.basename(safe), path: safe, bytes: buf.length, sha256, base64: buf.toString('base64') };
}

const TEXT_SEARCH_EXTS = new Set([
  '.txt', '.md', '.csv', '.tsv', '.json', '.log', '.xml', '.html', '.htm',
  '.js', '.ts', '.tsx', '.jsx', '.py', '.ps1', '.bat', '.cmd', '.ini', '.cfg', '.yaml', '.yml', '.rtf',
]);
const SKIP_DIR_NAMES = new Set(['node_modules', '.git', '.venv', 'venv', '$recycle.bin', 'system volume information', 'appdata']);

function extractContentSnippet(filePath, ext, queryLower) {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 2 * 1024 * 1024) return null;
    if (TEXT_SEARCH_EXTS.has(ext)) {
      const text = fs.readFileSync(filePath, 'utf8');
      const idx = text.toLowerCase().indexOf(queryLower);
      if (idx === -1) return null;
      const start = Math.max(0, idx - 40);
      const end = Math.min(text.length, idx + queryLower.length + 60);
      return text.slice(start, end).replace(/\s+/g, ' ').trim();
    }
    if (ext === '.docx' || ext === '.pdf') {
      const buf = fs.readFileSync(filePath);
      const ascii = buf.toString('latin1');
      const idx = ascii.toLowerCase().indexOf(queryLower);
      if (idx !== -1) {
        const start = Math.max(0, idx - 30);
        const end = Math.min(ascii.length, idx + queryLower.length + 50);
        return ascii.slice(start, end).replace(/[^\x20-\x7e]+/g, ' ').replace(/\s+/g, ' ').trim();
      }
    }
  } catch {
    return null;
  }
  return null;
}

function searchFilesDetailedImpl(query, roots, opts = {}) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) throw Error('Search query is required.');
  const includeContents = opts.includeContents !== false;
  const maxDepth = Number.isFinite(opts.maxDepth) ? Math.max(0, Math.min(10, opts.maxDepth)) : 6;
  const maxFiles = Number.isFinite(opts.maxFiles) ? Math.max(50, Math.min(10000, opts.maxFiles)) : 4000;
  const maxResults = Number.isFinite(opts.maxResults) ? Math.max(1, Math.min(100, opts.maxResults)) : 40;
  const extFilter = String(opts.filterExt || '').trim().toLowerCase();

  let searchBases;
  if (opts.path && String(opts.path).trim()) {
    const safeBase = resolveInsideRoots(String(opts.path).trim(), roots);
    searchBases = [safeBase];
  } else {
    searchBases = roots.map((r) => r.path).filter((p) => fs.existsSync(p));
  }

  const items = [];
  const seen = new Set();
  const skippedDirs = [];
  let scannedCount = 0;
  let truncated = false;

  const walk = (dir, depth) => {
    if (depth > maxDepth || scannedCount >= maxFiles || items.length >= maxResults) {
      if (scannedCount >= maxFiles || items.length >= maxResults) truncated = true;
      return;
    }
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch (err) { skippedDirs.push({ path: dir, code: err?.code || 'EACCES' }); return; }
    for (const ent of entries) {
      if (scannedCount >= maxFiles || items.length >= maxResults) { truncated = true; break; }
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      let real;
      let stat;
      try {
        real = fs.realpathSync(full);
        resolveInsideRoots(real, roots);
        if (PRIVATE_RE.test(real)) continue;
        stat = fs.statSync(real);
      } catch { continue; }
      if (ent.isDirectory()) {
        if (!SKIP_DIR_NAMES.has(ent.name.toLowerCase())) walk(real, depth + 1);
        continue;
      }
      if (seen.has(real.toLowerCase())) continue;
      seen.add(real.toLowerCase());
      scannedCount++;
      const ext = path.extname(ent.name).toLowerCase();
      if (extFilter && ext !== extFilter) continue;
      const nameMatch = ent.name.toLowerCase().includes(q);
      const snippet = includeContents ? extractContentSnippet(real, ext, q) : null;
      if (nameMatch || snippet !== null) {
        items.push({
          name: ent.name,
          path: full,
          isDir: false,
          ext,
          size: stat.size,
          modifiedAt: stat.mtimeMs,
          matchType: nameMatch && snippet !== null ? 'both' : nameMatch ? 'name' : 'content',
          ...(snippet ? { snippet } : {}),
        });
      }
    }
  };

  for (const base of searchBases) walk(base, 0);

  items.sort((a, b) => b.modifiedAt - a.modifiedAt);
  return {
    ok: true,
    path: searchBases[0] || '',
    searchedRoots: searchBases,
    query: String(query).trim(),
    scannedCount,
    truncated,
    skippedDirs,
    items,
  };
}

module.exports = { defaultRoots, searchFiles, searchFilesDetailed: searchFilesDetailedImpl, searchSmart, keywords, nameScore, resolveInsideRoots, listDirectory, fileHashSha256, fileReadBase64, safeWriteTransfer, PRIVATE_RE, BLOCKED_WRITE_EXT };
