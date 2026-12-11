import type { CrossFocusId } from './game-focus';
import type { QuadType } from './quad-duel';
import type { DuelStudentBase } from './duel-roster';

export type DuelClass = '909' | '806' | '815';
export type DuelTier = 'S' | 'A' | 'B' | 'C';

export const DUEL_CLASSES: readonly DuelClass[] = ['806', '815', '909'];
export const DUEL_TIERS: readonly DuelTier[] = ['S', 'A', 'B', 'C'];

export const DUEL_TIER_META: Record<DuelTier, { label: string; full: string; min: number; hint: string }> = {
  S: { label: 'S 精熟', full: 'S 精熟衝刺（≥82）', min: 82, hint: '挑戰全部混合題型與進階計算' },
  A: { label: 'A 進階', full: 'A 進階穩定（70–81）', min: 70, hint: '適合係數不為 1 與配方法／公式解' },
  B: { label: 'B 中段', full: 'B 中段突破（52–69）', min: 52, hint: '建議加強首項負號、乘法公式與十字交乘' },
  C: { label: 'C 基礎', full: 'C 基礎培力（<52）', min: 0, hint: '先穩固 a=1 十字交乘與提公因式基本步' },
};

export function normalizeDuelClass(raw: string): DuelClass | null {
  const s = String(raw || '').trim();
  if (/909|9年0?9|九年九/.test(s)) return '909';
  if (/806|8年0?6|八年[六6]/.test(s)) return '806';
  if (/815|8年15|八年(十五|15)/.test(s)) return '815';
  return null;
}

export function duelTierOfScore(score: number): DuelTier {
  if (score >= 82) return 'S';
  if (score >= 70) return 'A';
  if (score >= 52) return 'B';
  return 'C';
}

export function mergeDuelRoster(
  base: readonly DuelStudentBase[],
  digitalBySeat: Record<number, number | null | undefined>,
): DuelStudentBase[] {
  return base.map((stu) => {
    const dig = digitalBySeat[stu.seat];
    if (dig === null || dig === undefined || !Number.isFinite(dig)) return stu;
    const clampedDig = Math.max(0, Math.min(100, Math.round(dig * 10) / 10));
    const mergedScore = Math.round((0.85 * stu.score + 0.15 * clampedDig) * 10) / 10;
    return {
      ...stu,
      digitalScore: clampedDig,
      score: mergedScore,
      tier: duelTierOfScore(mergedScore),
    };
  });
}

/**
 * 依選定同學找出同一群中最相近的對手（優先未剛上場過、優先同分級、再取分數差最小）。
 */
export function pickSimilarOpponent(
  students: readonly DuelStudentBase[],
  targetSeat: number,
  usedSeats?: ReadonlySet<number>,
): DuelStudentBase | null {
  const target = students.find((s) => s.seat === targetSeat);
  const cands = students.filter((s) => s.seat !== targetSeat);
  if (!cands.length) return null;
  if (!target) return cands[0];

  const sorted = [...cands].sort((a, b) => {
    const aUsed = usedSeats?.has(a.seat) ? 1 : 0;
    const bUsed = usedSeats?.has(b.seat) ? 1 : 0;
    if (aUsed !== bUsed) return aUsed - bUsed;
    const aSame = a.tier === target.tier ? 0 : 1;
    const bSame = b.tier === target.tier ? 0 : 1;
    if (aSame !== bSame) return aSame - bSame;
    const diff = Math.abs(a.score - target.score) - Math.abs(b.score - target.score);
    if (Math.abs(diff) > 1e-6) return diff;
    return a.seat - b.seat;
  });
  return sorted[0];
}

/**
 * 隨機抽一組程度相近的對戰對手（可指定分級與避開已上場座號）。
 */
export function pickMatchedPair(
  students: readonly DuelStudentBase[],
  tierFilter: DuelTier | 'all' = 'all',
  usedSeats?: ReadonlySet<number>,
  rng: () => number = Math.random,
): [DuelStudentBase, DuelStudentBase] | null {
  let pool = tierFilter === 'all' ? [...students] : students.filter((s) => s.tier === tierFilter);
  if (pool.length < 2) pool = [...students];
  if (pool.length < 2) return null;

  const fresh = pool.filter((s) => !usedSeats?.has(s.seat));
  const pickFrom = fresh.length >= 1 ? fresh : pool;
  const idx = Math.min(pickFrom.length - 1, Math.max(0, Math.floor(rng() * pickFrom.length)));
  const left = pickFrom[idx];

  const opp = pickSimilarOpponent(pool, left.seat, usedSeats);
  if (!opp) return null;
  return [left, opp];
}

export function recommendedCrossFocus(avgScore: number): CrossFocusId {
  if (avgScore < 52) return 'a1';
  if (avgScore < 70) return 'a-not-1';
  if (avgScore < 82) return 'gcf';
  return 'mix';
}

export function recommendedQuadTypes(avgScore: number): QuadType[] {
  if (avgScore < 52) return ['gcf', 'special'];
  if (avgScore < 70) return ['gcf', 'special', 'cross'];
  if (avgScore < 82) return ['cross', 'complete', 'qf'];
  return ['gcf', 'special', 'cross', 'complete', 'qf'];
}
