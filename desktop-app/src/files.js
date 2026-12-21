// Scoped Remote File Explorer & Safe Transfer Engine (AL-08 to AL-12).
// Prevents path traversal / filesystem junction escapes and never silently overwrites files.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

// Robert's policy (Dec 2026): his whole user folder plus every other drive, so phone Alice can fetch anything.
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

/** Finds files by name across all roots: best roots first (Desktop, Documents, Downloads…), newest first.
 *  Bounded by time and folder count so a request from the phone answers within seconds. */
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
        if (!ent.isDirectory() && !words.every((w) => name.includes(w))) continue;
        if (ent.isDirectory() && !words.every((w) => name.includes(w))) continue;
        let st; try { st = fs.statSync(full); } catch { continue; }
        hits.push({ name: ent.name, path: full, isDir: ent.isDirectory(), ext: ent.isDirectory() ? '' : path.extname(ent.name).toLowerCase(), size: ent.isDirectory() ? 0 : st.size, modifiedAt: st.mtimeMs, exact: name.replace(/\.[^.]+$/, '') === words.join(' ') });
      }
    }
  }
  const byPath = new Map(); for (const h of hits) if (!byPath.has(h.path.toLowerCase())) byPath.set(h.path.toLowerCase(), h);
  const items = [...byPath.values()].sort((a, b) => (b.exact - a.exact) || (a.isDir - b.isDir) || (b.modifiedAt - a.modifiedAt)).slice(0, limit);
  return { query: String(query), items, partial: Date.now() >= deadline || dirs >= maxDirs };
}

function resolveInsideRoots(targetPath, roots) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) throw Error('Invalid path.');
  const resolved = fs.existsSync(targetPath) ? fs.realpathSync(targetPath) : path.resolve(targetPath);
  const normResolved = resolved.toLowerCase();
  for (const r of roots) {
    const rPath = fs.existsSync(r.path) ? fs.realpathSync(r.path) : path.resolve(r.path);
    const normRoot = rPath.toLowerCase();
    if (normResolved === normRoot || normResolved.startsWith(normRoot + path.sep.toLowerCase())) {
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
      // Ensure symlinks/junctions inside the dir cannot escape roots
      const real = fs.realpathSync(full);
      resolveInsideRoots(real, roots);
      stat = fs.statSync(real);
    } catch { continue; }
    const isDir = ent.isDirectory();
    const ext = isDir ? '' : path.extname(ent.name).toLowerCase();
    if (q && !ent.name.toLowerCase().includes(q)) continue;
    if (extFilter && !isDir && ext !== extFilter) continue;
    items.push({
      name: ent.name,
      path: full,
      isDir,
      ext,
      size: isDir ? 0 : stat.size,
      modifiedAt: stat.mtimeMs,
    });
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

function fileHashSha256(filePath, roots) {
  const safe = resolveInsideRoots(filePath, roots);
  const data = fs.readFileSync(safe);
  return crypto.createHash('sha256').update(data).digest('hex');
}

function safeWriteTransfer(destPath, buffer, roots, conflictPolicy = 'ask') {
  const parent = path.dirname(destPath);
  const safeParent = resolveInsideRoots(parent, roots);
  const base = path.basename(destPath);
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
  const stat = fs.statSync(safe);
  if (stat.size > maxBytes) throw Error(`File is ${Math.round(stat.size / 1048576)} MB; the phone transfer limit is ${Math.round(maxBytes / 1048576)} MB.`);
  const buf = fs.readFileSync(safe);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { name: path.basename(safe), path: safe, bytes: buf.length, sha256, base64: buf.toString('base64') };
}

module.exports = { defaultRoots, searchFiles, resolveInsideRoots, listDirectory, fileHashSha256, fileReadBase64, safeWriteTransfer };
