/** Pure multi-project management and business/financial organization core. */

export type ProjectRecord = {
  id: string;
  name: string;
  status: 'active' | 'paused' | 'maintenance' | 'archived';
  totalRequirements: number;
  verifiedRequirements: number;
  openDefects: number;
  ciPassing: boolean | null; // null = not checked / unknown (never fabricated)
  deploymentHealthy: boolean | null;
  releaseReady: boolean;
  releaseBlockers: string[];
  monthlyCostUsd: number | null;
  nextMilestone: string;
  deadline: string | null; // YYYY-MM-DD
  dependencies: string[];
  updatedAt: number;
};

export type SubscriptionRecord = {
  id: string;
  name: string;
  category: 'ai' | 'infra' | 'dev' | 'business' | 'personal';
  amountUsd: number;
  cadence: 'weekly' | 'monthly' | 'yearly';
  nextRenewal: string | null; // YYYY-MM-DD
  active: boolean;
};

export function defaultProjects(now = Date.now()): ProjectRecord[] {
  return [
    {
      id: 'alice-sentinel-ai',
      name: 'Alice Sentinel AI',
      status: 'active',
      totalRequirements: 78,
      verifiedRequirements: 0,
      openDefects: 0,
      ciPassing: null,
      deploymentHealthy: null,
      releaseReady: false,
      releaseBlockers: ['Physical iPhone & Windows acceptance pending'],
      monthlyCostUsd: null,
      nextMilestone: 'Master Integration & Release',
      deadline: null,
      dependencies: [],
      updatedAt: now,
    },
    {
      id: 'beyondrep',
      name: 'BeyondRep',
      status: 'active',
      totalRequirements: 0,
      verifiedRequirements: 0,
      openDefects: 0,
      ciPassing: null,
      deploymentHealthy: null,
      releaseReady: false,
      releaseBlockers: ['Live App Store Connect & Railway check required'],
      monthlyCostUsd: null,
      nextMilestone: 'Release readiness check',
      deadline: null,
      dependencies: [],
      updatedAt: now,
    },
    {
      id: 'patrolassist-ai',
      name: 'PatrolAssist AI',
      status: 'active',
      totalRequirements: 0,
      verifiedRequirements: 0,
      openDefects: 0,
      ciPassing: null,
      deploymentHealthy: null,
      releaseReady: false,
      releaseBlockers: ['Repository & CI check required'],
      monthlyCostUsd: null,
      nextMilestone: 'Field assistant release',
      deadline: null,
      dependencies: [],
      updatedAt: now,
    },
    {
      id: 'dev-command-center',
      name: 'Dev Command Center',
      status: 'active',
      totalRequirements: 0,
      verifiedRequirements: 0,
      openDefects: 0,
      ciPassing: null,
      deploymentHealthy: null,
      releaseReady: false,
      releaseBlockers: ['Worker integration verification'],
      monthlyCostUsd: null,
      nextMilestone: 'Multi-agent coordination',
      deadline: null,
      dependencies: [],
      updatedAt: now,
    },
  ];
}

/** Evidence-based release readiness: never invents a percentage or marks ready if checks are unknown/failing. */
export function evaluateReleaseReadiness(p: ProjectRecord): { ready: boolean; reasons: string[] } {
  const reasons: string[] = [...p.releaseBlockers];
  if (p.ciPassing === false) reasons.push('CI checks are failing');
  if (p.ciPassing === null) reasons.push('CI status not verified');
  if (p.deploymentHealthy === false) reasons.push('Backend deployment unhealthy');
  if (p.openDefects > 0) reasons.push(`${p.openDefects} open defect(s)`);
  const unique = [...new Set(reasons)];
  return { ready: unique.length === 0 && p.ciPassing === true && p.openDefects === 0, reasons: unique };
}

export function monthlyEquivalentUsd(sub: SubscriptionRecord): number {
  if (!sub.active || !Number.isFinite(sub.amountUsd) || sub.amountUsd < 0) return 0;
  if (sub.cadence === 'weekly') return +(sub.amountUsd * (52 / 12)).toFixed(2);
  if (sub.cadence === 'yearly') return +(sub.amountUsd / 12).toFixed(2);
  return +sub.amountUsd.toFixed(2);
}

export function summarizeSubscriptions(subs: SubscriptionRecord[], todayIso: string, withinDays = 7) {
  const active = subs.filter((s) => s.active);
  const monthlyTotalUsd = +active.reduce((sum, s) => sum + monthlyEquivalentUsd(s), 0).toFixed(2);
  const byCategory: Record<string, number> = {};
  for (const s of active) {
    byCategory[s.category] = +((byCategory[s.category] ?? 0) + monthlyEquivalentUsd(s)).toFixed(2);
  }
  const todayMs = Date.parse(todayIso + 'T00:00:00Z');
  const upcomingRenewals = active.filter((s) => {
    if (!s.nextRenewal) return false;
    const diffDays = (Date.parse(s.nextRenewal + 'T00:00:00Z') - todayMs) / 86_400_000;
    return Number.isFinite(diffDays) && diffDays >= 0 && diffDays <= withinDays;
  });
  return { activeCount: active.length, monthlyTotalUsd, annualTotalUsd: +(monthlyTotalUsd * 12).toFixed(2), byCategory, upcomingRenewals };
}
