// AI Spending & Budget Management per install (daily/weekly/monthly USD + token tracking, hard cutoffs, emergency stop).
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { dirname } from 'node:path';
import { openSqlite } from './db.mjs';

const DAY_MS = 86_400_000;

function emptyInstall() {
  return {
    limits: { dailyUsd: null, weeklyUsd: null, monthlyUsd: null, emergencyStop: false, projectDailyUsd: {} },
    entries: [], // { ts, day, week, month, provider, model, device, agent, project, inTokens, outTokens, costUsd }
  };
}

function isoWeek(d) {
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt - yearStart) / DAY_MS) + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function createBudgetStore(file = '', nowFn = () => Date.now()) {
  const useSqlite = !!file && /\.(db|sqlite|sqlite3)$/i.test(file);
  let db = null;
  const data = new Map(); // installId -> installRecord
  let loaded = false;

  function load() {
    if (loaded || !file) { loaded = true; return; }
    loaded = true;
    if (useSqlite) {
      try {
        db = openSqlite(file);
        for (const [id, rec] of db?.all('budget') ?? []) {
          if (typeof id === 'string' && rec && typeof rec === 'object') data.set(id, rec);
        }
      } catch { /* keep empty in memory if sqlite unavailable */ }
      return;
    }
    if (!existsSync(file)) return;
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      if (raw && typeof raw === 'object' && Array.isArray(raw.installs)) {
        for (const [id, rec] of raw.installs) {
          if (typeof id === 'string' && rec && typeof rec === 'object') data.set(id, rec);
        }
      }
    } catch {
      // Quarantine corrupt JSON file instead of silently overwriting it on the next write.
      try { renameSync(file, `${file}.corrupt.${Date.now()}`); } catch { /* ignore */ }
    }
  }

  function save(installId) {
    if (!file) return;
    if (useSqlite) {
      try {
        db ??= openSqlite(file);
        if (installId && data.has(installId)) db.set('budget', installId, data.get(installId));
      } catch { /* ignore */ }
      return;
    }
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    const fd = openSync(tmp, 'w', 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ version: 1, installs: [...data] }));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
  }

  function getRec(installId) {
    load();
    let rec = data.get(installId);
    if (!rec) { rec = emptyInstall(); data.set(installId, rec); }
    return rec;
  }

  function periods(ts) {
    const d = new Date(ts);
    const iso = d.toISOString();
    return { day: iso.slice(0, 10), week: isoWeek(d), month: iso.slice(0, 7) };
  }

  function summarize(installId, ts = nowFn()) {
    const rec = getRec(installId);
    const p = periods(ts);
    const sum = (filterFn) => rec.entries.filter(filterFn).reduce((acc, e) => {
      acc.usd += e.costUsd ?? 0;
      acc.calls += 1;
      acc.inTokens += e.inTokens ?? 0;
      acc.outTokens += e.outTokens ?? 0;
      if (e.costUsd === null || e.costUsd === undefined) acc.unknown += 1;
      return acc;
    }, { usd: 0, calls: 0, inTokens: 0, outTokens: 0, unknown: 0 });

    const byKey = (key, filterFn) => {
      const out = {};
      for (const e of rec.entries.filter(filterFn)) {
        const k = e[key] || 'unknown';
        if (!out[k]) out[k] = { usd: 0, calls: 0 };
        out[k].usd = +(out[k].usd + (e.costUsd ?? 0)).toFixed(6);
        out[k].calls += 1;
      }
      return out;
    };

    const daily = sum((e) => e.day === p.day);
    const weekly = sum((e) => e.week === p.week);
    const monthly = sum((e) => e.month === p.month);
    const round = (s) => ({ ...s, usd: +s.usd.toFixed(6) });

    return {
      limits: { ...rec.limits, projectDailyUsd: { ...rec.limits.projectDailyUsd } },
      daily: round(daily),
      weekly: round(weekly),
      monthly: round(monthly),
      byProvider: byKey('provider', (e) => e.month === p.month),
      byModel: byKey('model', (e) => e.month === p.month),
      byDevice: byKey('device', (e) => e.month === p.month),
      byAgent: byKey('agent', (e) => e.month === p.month),
      byProject: byKey('project', (e) => e.month === p.month),
    };
  }

  function checkAllowed(installId, project = 'general', ts = nowFn(), reserveUsd = 0) {
    const s = summarize(installId, ts);
    const { limits } = s;
    const add = typeof reserveUsd === 'number' && Number.isFinite(reserveUsd) && reserveUsd > 0 ? reserveUsd : 0;
    if (limits.emergencyStop) return { ok: false, reason: 'Emergency spending stop is active.' };
    if (typeof limits.dailyUsd === 'number' && (s.daily.usd >= limits.dailyUsd || (add > 0 && s.daily.usd + add > limits.dailyUsd && s.daily.usd > 0))) {
      return { ok: false, reason: `Daily AI budget ($${limits.dailyUsd.toFixed(2)}) reached.` };
    }
    if (typeof limits.weeklyUsd === 'number' && (s.weekly.usd >= limits.weeklyUsd || (add > 0 && s.weekly.usd + add > limits.weeklyUsd && s.weekly.usd > 0))) {
      return { ok: false, reason: `Weekly AI budget ($${limits.weeklyUsd.toFixed(2)}) reached.` };
    }
    if (typeof limits.monthlyUsd === 'number' && (s.monthly.usd >= limits.monthlyUsd || (add > 0 && s.monthly.usd + add > limits.monthlyUsd && s.monthly.usd > 0))) {
      return { ok: false, reason: `Monthly AI budget ($${limits.monthlyUsd.toFixed(2)}) reached.` };
    }
    const pCap = limits.projectDailyUsd?.[project];
    if (typeof pCap === 'number') {
      const pDay = getRec(installId).entries
        .filter((e) => e.day === periods(ts).day && e.project === project)
        .reduce((a, e) => a + (e.costUsd ?? 0), 0);
      if (pDay >= pCap) return { ok: false, reason: `Daily budget for project "${project}" ($${pCap.toFixed(2)}) reached.` };
    }
    return { ok: true, summary: s };
  }

  function record(installId, entry, ts = nowFn()) {
    const rec = getRec(installId);
    const p = periods(ts);
    rec.entries.push({
      ts,
      ...p,
      provider: String(entry.provider || 'unknown').slice(0, 40),
      model: String(entry.model || 'unknown').slice(0, 80),
      device: String(entry.device || 'unknown').slice(0, 40),
      agent: String(entry.agent || 'alice').slice(0, 40),
      project: String(entry.project || 'general').slice(0, 60),
      inTokens: Math.max(0, Number(entry.inTokens) || 0),
      outTokens: Math.max(0, Number(entry.outTokens) || 0),
      costUsd: typeof entry.costUsd === 'number' && Number.isFinite(entry.costUsd) && entry.costUsd >= 0 ? entry.costUsd : null,
    });
    const cutoff = ts - 45 * DAY_MS;
    if (rec.entries.length > 5000) rec.entries = rec.entries.filter((e) => e.ts >= cutoff).slice(-5000);
    save(installId);
  }

  function setLimits(installId, patch) {
    const rec = getRec(installId);
    const numOrNull = (v) => (v === null ? null : typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10000 ? +v.toFixed(4) : undefined);
    for (const k of ['dailyUsd', 'weeklyUsd', 'monthlyUsd']) {
      if (k in patch) {
        const val = numOrNull(patch[k]);
        if (val !== undefined) rec.limits[k] = val;
      }
    }
    if (typeof patch.emergencyStop === 'boolean') rec.limits.emergencyStop = patch.emergencyStop;
    if (patch.projectDailyUsd && typeof patch.projectDailyUsd === 'object' && !Array.isArray(patch.projectDailyUsd)) {
      for (const [proj, v] of Object.entries(patch.projectDailyUsd).slice(0, 20)) {
        const key = String(proj).trim().slice(0, 60);
        if (!key) continue;
        const val = numOrNull(v);
        if (val === null) delete rec.limits.projectDailyUsd[key];
        else if (val !== undefined) rec.limits.projectDailyUsd[key] = val;
      }
    }
    save(installId);
    return summarize(installId);
  }

  return { summarize, checkAllowed, record, setLimits };
}
