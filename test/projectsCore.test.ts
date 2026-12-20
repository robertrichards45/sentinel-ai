import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultProjects, evaluateReleaseReadiness, summarizeSubscriptions } from '../src/projectsCore';

test('projectsCore evaluates release readiness strictly from evidence', () => {
  const projects = defaultProjects(1000);
  assert.equal(projects.length, 4);
  const beyond = projects.find((p) => p.id === 'beyondrep')!;
  const r1 = evaluateReleaseReadiness(beyond);
  assert.equal(r1.ready, false);
  assert.ok(r1.reasons.includes('CI status not verified'));

  const readyProj = { ...beyond, ciPassing: true, deploymentHealthy: true, openDefects: 0, releaseBlockers: [] };
  assert.equal(evaluateReleaseReadiness(readyProj).ready, true);
});

test('subscriptions summarize monthly/annual cost and upcoming renewals', () => {
  const s = summarizeSubscriptions([
    { id: '1', name: 'OpenAI', category: 'ai', amountUsd: 20, cadence: 'monthly', nextRenewal: '2026-12-24', active: true },
    { id: '2', name: 'Apple Dev', category: 'dev', amountUsd: 120, cadence: 'yearly', nextRenewal: '2027-06-01', active: true },
    { id: '3', name: 'Old Tool', category: 'business', amountUsd: 50, cadence: 'monthly', nextRenewal: '2026-12-21', active: false },
  ], '2026-12-20', 7);

  assert.equal(s.activeCount, 2);
  assert.equal(s.monthlyTotalUsd, 30);
  assert.equal(s.annualTotalUsd, 360);
  assert.equal(s.byCategory.ai, 20);
  assert.equal(s.byCategory.dev, 10);
  assert.equal(s.upcomingRenewals.length, 1);
  assert.equal(s.upcomingRenewals[0].id, '1');
});
