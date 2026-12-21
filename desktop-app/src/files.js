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

function searchFiles(query, roots, opts = {}) {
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
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      skippedDirs.push({ path: dir, code: err?.code || 'EACCES' });
      return;
    }
    for (const ent of entries) {
      if (scannedCount >= maxFiles || items.length >= maxResults) { truncated = true; break; }
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      let real;
      let stat;
      try {
        real = fs.realpathSync(full);
        resolveInsideRoots(real, roots);
        stat = fs.statSync(real);
      } catch {
        continue;
      }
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

  for (const base of searchBases) {
    walk(base, 0);
  }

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

module.exports = { defaultRoots, resolveInsideRoots, listDirectory, searchFiles, fileHashSha256, fileReadBase64, safeWriteTransfer };
