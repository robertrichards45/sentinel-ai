/** Pure HealthKit sleep calculation: merges overlapping intervals across devices/stages so sleep is never double-counted. */
export type SleepSample = { startDate: string | number | Date; endDate: string | number | Date; value: number };

/**
 * HealthKit HKCategoryValueSleepAnalysis values:
 *   0 = inBed, 2 = awake (excluded from asleep time)
 *   1 = asleepUnspecified, 3 = asleepCore, 4 = asleepDeep, 5 = asleepREM (included & interval-merged)
 */
export function mergeSleepIntervalsMs(samples: readonly SleepSample[]): number {
  const intervals: [number, number][] = [];
  for (const x of samples) {
    if (!x || x.value === 0 || x.value === 2) continue;
    const s = new Date(x.startDate).getTime();
    const e = new Date(x.endDate).getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    intervals.push([s, e]);
  }
  if (!intervals.length) return 0;
  intervals.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [curS, curE] = intervals[0];
  for (let i = 1; i < intervals.length; i++) {
    const [ns, ne] = intervals[i];
    if (ns <= curE) {
      if (ne > curE) curE = ne;
    } else {
      total += curE - curS;
      curS = ns;
      curE = ne;
    }
  }
  total += curE - curS;
  return total;
}
