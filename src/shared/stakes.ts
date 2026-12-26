export interface Stakes {
  di: number;
  tai: number;
}

export const STAKE_PRESETS: Stakes[] = [
  { di: 30, tai: 10 },
  { di: 50, tai: 20 },
  { di: 100, tai: 20 },
  { di: 300, tai: 100 },
];

export const DEFAULT_STAKES: Stakes = { di: 30, tai: 10 };

export function clampStake(n: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(10000, Math.round(n)));
}

export function normalizeStakes(di: unknown, tai: unknown): Stakes {
  return {
    di: clampStake(Number(di), DEFAULT_STAKES.di),
    tai: clampStake(Number(tai), DEFAULT_STAKES.tai),
  };
}

/** Taiwan settlement unit: 底 + 台數 × 每台 */
export function settlePoints(stakes: Stakes, taiCount: number): number {
  return stakes.di + Math.max(0, taiCount) * stakes.tai;
}

export function formatStakes(stakes: Stakes): string {
  return `${stakes.di} / ${stakes.tai}`;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
