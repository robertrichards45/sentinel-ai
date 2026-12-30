import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { selectUpgrades } from './ownerDevelopment.mjs';

const clean = (v, max) => (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max ? v.trim() : null);
export function validateProposal(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const title = clean(raw.title, 120), goal = clean(raw.goal, 2000);
  if (!title || !goal || !['repair', 'upgrade', 'new-capability'].includes(raw.kind)) return null;
  if (!Array.isArray(raw.acceptance) || raw.acceptance.length < 1 || raw.acceptance.length > 12) return null;
  const acceptance = raw.acceptance.map((x) => clean(x, 400));
  if (acceptance.some((x) => !x)) return null;
  return { title, goal, kind: raw.kind, acceptance };
}
export function developmentQueue(file) {
  if (!file) return null; // no volatile fallback in production
  const read = () => {
    try {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      if (!Array.isArray(d.catalog) || !Array.isArray(d.jobs)) throw Error('Invalid development queue');
      return d;
    } catch (e) {
      if (e.code === 'ENOENT') return { revision: null, catalog: [], jobs: [] };
      throw e;
    }
  };
  const write = (d) => {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const temp = file + '.' + randomUUID() + '.tmp';
    writeFileSync(temp, JSON.stringify(d), { mode: 0o600, flag: 'wx' });
    renameSync(temp, file);
  };
  return {
    snapshot: read,
    propose(raw) {
      if (!Array.isArray(raw) || raw.length < 1 || raw.length > 20) return null;
      const validated = raw.map(validateProposal);
      if (validated.some((x) => !x)) return null;
      const d = read();
      d.revision = randomUUID();
      d.catalog = validated.map((x) => ({ ...x, id: randomUUID() }));
      write(d);
      return { revision: d.revision, catalog: d.catalog };
    },
    approve(revision, selection) {
      const d = read();
      if (!d.revision || revision !== d.revision) return null;
      const ids = selectUpgrades(d.catalog, selection);
      if (!ids) return null;
      const existing = new Set(d.jobs.map((x) => x.proposalId));
      const fresh = d.catalog.filter((x) => ids.includes(x.id) && !existing.has(x.id));
      if (d.jobs.length + fresh.length > 500) throw Object.assign(Error('Development queue capacity reached'), { status: 409 });
      const now = new Date().toISOString();
      d.jobs.push(...fresh.map((p) => ({ id: randomUUID(), proposalId: p.id, kind: p.kind, title: p.title, goal: p.goal, acceptance: p.acceptance, status: 'queued', createdAt: now })));
      if (fresh.length) write(d);
      return { jobs: d.jobs.filter((x) => ids.includes(x.proposalId)), dispatchEnabled: false };
    },
  };
}
