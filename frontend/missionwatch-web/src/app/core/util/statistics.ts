export interface Interval {
  low: number;
  high: number;
}

/**
 * 95% Wilson score interval for a proportion. Unlike the simple ± formula it stays inside
 * 0–1 and does not claim certainty when every launch in a small sample succeeded.
 */
export function wilson(successes: number, n: number): Interval {
  if (!n) return { low: 0, high: 1 };
  const z = 1.96;
  const p = successes / n;
  const z2 = (z * z) / n;
  const centre = p + z2 / 2;
  const spread = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n));
  return {
    low: Math.max(0, (centre - spread) / (1 + z2)),
    high: Math.min(1, (centre + spread) / (1 + z2)),
  };
}
