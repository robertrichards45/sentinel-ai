#!/usr/bin/env node
// Build the over-the-air update files from `npx expo export` output and sign the manifest.
//   node scripts/publish-ota.mjs <platform> <exportDir> <outDir>
// Env: OTA_PRIVATE_KEY (PEM; from the ALICE_UPDATE_PRIVATE_KEY GitHub secret), OTA_RUNTIME (runtime version),
//      OTA_REPO (owner/repo).
// Writes into <outDir>: every asset as <sha256hex>.<ext>, and manifest-<runtime>.json = { id, manifest, signature }.
// CI then uploads <outDir> to the GitHub release "ota-<platform>", where Alice's server reads it.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { createHash, createSign, randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import { join, extname } from 'node:path';

const [platform = 'ios', exportDir = 'dist', outDir = 'ota-out'] = process.argv.slice(2);
const runtime = process.env.OTA_RUNTIME;
const repo = process.env.OTA_REPO || 'robertrichards45/sentinel-ai';
const key = process.env.OTA_PRIVATE_KEY || '';
if (!runtime) { console.error('OTA_RUNTIME is required'); process.exit(1); }
if (!key.includes('PRIVATE KEY')) { console.log('::warning::ALICE_UPDATE_PRIVATE_KEY secret is not set: no over-the-air update published (Alice only installs signed updates).'); process.exit(0); }

const meta = JSON.parse(readFileSync(join(exportDir, 'metadata.json'), 'utf8')).fileMetadata[platform];
const base = `https://github.com/${repo}/releases/download/ota-${platform}/`;
mkdirSync(outDir, { recursive: true });
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ttf: 'font/ttf', otf: 'font/otf', json: 'application/json', mp3: 'audio/mpeg', wav: 'audio/wav' };
function entry(path, ext, contentType) {
  const data = readFileSync(join(exportDir, path));
  const hex = createHash('sha256').update(data).digest('hex');
  const file = `${hex}.${ext}`;
  copyFileSync(join(exportDir, path), join(outDir, file));
  return { hash: b64url(createHash('sha256').update(data).digest()), key: hex, contentType, fileExtension: `.${ext}`, url: base + file };
}
const launchAsset = entry(meta.bundle, 'bundle', 'application/javascript');
const assets = meta.assets.map((a) => entry(a.path, a.ext || extname(a.path).slice(1), TYPES[a.ext] || 'application/octet-stream'));
let expoClient = {};
try { expoClient = JSON.parse(execSync('npx expo config --json --type public', { stdio: ['ignore', 'pipe', 'ignore'] }).toString()); } catch {}
const id = randomUUID();
const manifest = JSON.stringify({ id, createdAt: new Date().toISOString(), runtimeVersion: runtime, launchAsset, assets, metadata: {}, extra: { expoClient } });
const signer = createSign('RSA-SHA256'); signer.update(manifest, 'utf8');
const signature = signer.sign(key, 'base64');
writeFileSync(join(outDir, `manifest-${runtime}.json`), JSON.stringify({ id, manifest, signature }));
console.log(`OTA update ${id} for ${platform} runtime ${runtime}: ${assets.length} assets, bundle ${launchAsset.key.slice(0, 12)}`);
