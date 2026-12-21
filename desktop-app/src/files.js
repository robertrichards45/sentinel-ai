// Scoped Remote File Explorer & Safe Transfer Engine (AL-08 to AL-12).
// Prevents path traversal / filesystem junction escapes and never silently overwrites files.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

function defaultRoots(home = os.homedir()) {
  const candidates = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Videos', 'OneDrive'];
  return candidates
    .map((name) => ({ name, path: path.join(home, name) }))
    .filter((r) => fs.existsSync(r.path));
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

function fileReadBase64(filePath, roots, maxBytes = 15 * 1024 * 1024) {
  const safe = resolveInsideRoots(filePath, roots);
  const stat = fs.statSync(safe);
  if (stat.size > maxBytes) throw Error('File exceeds 15 MB transfer limit.');
  const buf = fs.readFileSync(safe);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { name: path.basename(safe), path: safe, bytes: buf.length, sha256, base64: buf.toString('base64') };
}

module.exports = { defaultRoots, resolveInsideRoots, listDirectory, fileHashSha256, fileReadBase64, safeWriteTransfer };
