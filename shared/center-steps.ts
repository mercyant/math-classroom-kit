/**
 * 三角形的三心・引導式解題（純邏輯；src/center-steps-duel.ts 用、單元測試用）。
 *
 * 每一題（shared/center-duel.ts 的 CenterItem）分三段：
 *   1. 選性質：「要用哪個性質？」四個（定義題三個）按鈕。
 *   2. 拖數字做計算：每一步一行算式，格子要拖入數字磚；可以有多組正解（例如兩股對調）。
 *   3. 拖答案卡：題目原本的四個選項當答案卡，拖進答案框。
 * 計畫（plan）完全由題目的鍵（key）決定：鍵裡已經有這一題所有的參數。
 */
import { centerRng, type CenterItem } from './center-duel';

export type Seg = string | { slot: string };
export interface CenterStep {
  title: string;
  segs: Seg[];
  /** 可接受的答案（任一組都算對）：格子 → 數字磚的文字 */
  answers: Record<string, string>[];
  /** 數字磚（可重複，例如兩個 2） */
  tiles: string[];
}
export interface CenterPlan {
  ask: string;
  props: string[];
  /** 正確性質在 props 的索引 */
  prop: number;
  steps: CenterStep[];
}

export const PROP = {
  median: '重心分中線 2 : 1',
  area: '重心把三角形面積分成 3 等份、6 等份',
  rightO: '直角三角形的外心在斜邊中點',
  inR: '內切圓半徑 r = 2 × 面積 ÷ 周長',
  bic: '內心：∠BIC = 90° + ∠A ÷ 2',
  bisect: '內心在三個內角的角平分線上',
  boc: '外心：∠BOC = 2∠A（銳角三角形）',
  equil: '正三角形三心重合，重心分高 2 : 1',
  posO: '外心位置看最大角（銳角在內、直角在斜邊中點、鈍角在外）',
  posIn: '內心、重心一定在三角形內部',
  perp: '三邊的中垂線（交點是外心）',
  angle: '三個內角的角平分線（交點是內心）',
  medians: '三條中線（交點是重心）',
} as const;
const CALC_PROPS = [
  PROP.median,
  PROP.area,
  PROP.rightO,
  PROP.inR,
  PROP.bic,
  PROP.bisect,
  PROP.boc,
  PROP.equil,
];

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function shuffle<T>(r: () => number, xs: T[]): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 一步：segs 裡的 {slot} 依序對應 answers；alt 是另一組也算對的答案（同樣順序） */
function step(
  r: () => number,
  title: string,
  segs: Seg[],
  values: (number | string)[],
  alts: (number | string)[][] = [],
  extra: (number | string)[] = [],
): CenterStep {
  const slots = segs.filter((s): s is { slot: string } => typeof s !== 'string').map((s) => s.slot);
  const toMap = (vals: (number | string)[]) =>
    Object.fromEntries(
      slots.map((s, i) => [
        s,
        typeof vals[i] === 'number' ? fmt(vals[i] as number) : String(vals[i]),
      ]),
    );
  const answers = [toMap(values), ...alts.map(toMap)];
  const need = Object.values(answers[0]);
  // 干擾磚：答案附近的數字、兩倍、一半；不和答案重複（同值的答案磚已經在 need 裡）
  const pool = new Set<string>();
  const add = (x: number | string) => {
    const s = typeof x === 'number' ? fmt(x) : x;
    if (typeof x === 'number' && !(x > 0)) return;
    if (!need.includes(s)) pool.add(s);
  };
  for (const e of extra) add(e);
  for (const v of values)
    if (typeof v === 'number') {
      add(v + 1);
      add(v * 2);
      if (v > 2) add(v - 1);
      if (v % 2 === 0) add(v / 2);
    }
  const distract = shuffle(r, [...pool]).slice(0, Math.max(3, 7 - need.length));
  return { title, segs, answers, tiles: shuffle(r, [...need, ...distract]) };
}
const S = (slot: string) => ({ slot });

/** 依題目的鍵產生引導式解題計畫 */
export function centerPlan(item: CenterItem): CenterPlan {
  const r = centerRng(hash(item.key));
  const [head, ...rest] = item.key.slice(item.type.length + 1).split('|');
  const nums = (rest.join('|') || '').split(/[,|]/).map(Number);
  const propsWith = (correct: string, pool: readonly string[] = CALC_PROPS) => {
    // 也說得通的性質不能當干擾選項（例如內心題的「角平分線」、正三角形題的「重心分中線」）
    const alsoTrue: Record<string, string[]> = {
      [PROP.bic]: [PROP.bisect],
      [PROP.bisect]: [PROP.bic],
      [PROP.median]: [PROP.equil],
      [PROP.equil]: [PROP.median],
      [PROP.area]: [PROP.median],
    };
    const others = shuffle(
      r,
      pool.filter((p) => p !== correct && !(alsoTrue[correct] ?? []).includes(p)),
    ).slice(0, 3);
    const props = shuffle(r, [correct, ...others]);
    return { props, prop: props.indexOf(correct) };
  };
  const ask = '要用哪個性質？';
  const plan = (
    correct: string,
    steps: CenterStep[],
    pool?: readonly string[],
    q = ask,
  ): CenterPlan => ({ ask: q, ...propsWith(correct, pool), steps });

  switch (item.type) {
    case 'def': {
      const ans = item.choices[item.answer];
      const correct = ans === '外心' ? PROP.perp : ans === '內心' ? PROP.angle : PROP.medians;
      return plan(correct, [], [PROP.perp, PROP.angle, PROP.medians], '這個點和哪一種線有關？');
    }
    case 'pos': {
      // 鍵：pos|中心|A,B,C
      const center = rest[0];
      const [A, B, C] = rest[1].split(',').map(Number);
      if (center !== '外心')
        return plan(PROP.posIn, [], [PROP.posO, PROP.posIn, PROP.inR, PROP.boc]);
      const big = Math.max(A, B, C);
      const kind = big < 90 ? '銳角' : big === 90 ? '直角' : '鈍角';
      return plan(
        PROP.posO,
        [
          step(
            r,
            '找出最大角，判斷三角形的種類',
            ['最大角 = ', S('a'), '°，是', S('k'), '三角形'],
            [big, kind],
            [],
            [
              ...new Set([A, B, C].filter((x) => x !== big)),
              ...['銳角', '直角', '鈍角'].filter((k) => k !== kind),
            ],
          ),
        ],
        [PROP.posO, PROP.posIn, PROP.inR, PROP.boc],
      );
    }
    case 'area': {
      const v = Number(head.slice(4));
      const k = nums[0];
      const Sz = 6 * k;
      const t = '用重心分成的等份算面積';
      const st =
        v === 0
          ? step(r, t, ['△GAB = △ABC ÷ ', S('n'), ' = ', S('x')], [3, Sz / 3], [], [6, 2])
          : v === 1
            ? step(r, t, ['△GBD = △ABC ÷ ', S('n'), ' = ', S('x')], [6, Sz / 6], [], [3, 2])
            : v === 2
              ? step(r, t, ['△ABC = △GBC × ', S('n'), ' = ', S('x')], [3, 6 * k], [], [6, 2])
              : v === 3
                ? step(r, t, ['△ABC = △GCE × ', S('n'), ' = ', S('x')], [6, 6 * k], [], [3, 2])
                : step(
                    r,
                    t,
                    ['四邊形 BDGF = △GBD + △GBF = (△ABC ÷ 6) × ', S('n'), ' = ', S('x')],
                    [2, Sz / 3],
                    [],
                    [3, 6],
                  );
      return plan(PROP.area, [st]);
    }
    case 'median':
    case 'equil': {
      const v = Number(head.slice(item.type === 'median' ? 3 : 2));
      const k = nums[0];
      // 中線：[已知, 所求]；正三角形：高 3 份、外接圓半徑 2 份、內切圓半徑 1 份
      const med: [string, string][] = [
        ['AD', 'AG'],
        ['AD', 'GD'],
        ['AG', 'GD'],
        ['AG', 'AD'],
        ['GD', 'AG'],
        ['GD', 'AD'],
      ];
      const eq: [string, string][] = [
        ['高', '外接圓半徑'],
        ['高', '內切圓半徑'],
        ['外接圓半徑', '內切圓半徑'],
        ['內切圓半徑', '外接圓半徑'],
        ['內切圓半徑', '高'],
      ];
      const parts: Record<string, number> = {
        AD: 3,
        AG: 2,
        GD: 1,
        高: 3,
        外接圓半徑: 2,
        內切圓半徑: 1,
      };
      const [given, want] = item.type === 'median' ? med[v] : eq[v];
      const steps: CenterStep[] = [];
      const g = parts[given],
        w = parts[want];
      steps.push(
        g === 1
          ? step(r, `${given} 是 1 份`, [`每一份 = ${given} = `, S('u')], [k], [], [2 * k, 3 * k])
          : step(
              r,
              `${given} 是 ${g} 份`,
              [`每一份 = ${given} ÷ `, S('n'), ' = ', S('u')],
              [g, k],
              [],
              [1, 2, 3].filter((x) => x !== g),
            ),
      );
      steps.push(
        w === 1
          ? step(r, `${want} 是 1 份`, [`${want} = 每一份 = `, S('x')], [k], [], [2 * k, 3 * k])
          : step(
              r,
              `${want} 是 ${w} 份`,
              [`${want} = 每一份 × `, S('n'), ' = ', S('x')],
              [w, w * k],
              [],
              [1, 2, 3].filter((x) => x !== w),
            ),
      );
      return plan(item.type === 'median' ? PROP.median : PROP.equil, steps);
    }
    case 'rightR': {
      const v = Number(head.slice(2));
      if (v === 2) {
        const c = nums[0];
        return plan(PROP.rightO, [
          step(
            r,
            '外心在斜邊中點：OA = OB = OC = 斜邊的一半',
            ['OC = AB ÷ ', S('n'), ' = ', S('x')],
            [2, c / 2],
            [],
            [3, c],
          ),
        ]);
      }
      const [a, b] = nums;
      const c = Math.hypot(a, b);
      return plan(PROP.rightO, [
        step(
          r,
          '用畢氏定理算斜邊 AB',
          ['AB² = ', S('p'), '² + ', S('q'), '²，AB = ', S('c')],
          [a, b, c],
          [[b, a, c]],
          [a + b],
        ),
        step(
          r,
          '外心在斜邊中點，半徑是斜邊的一半',
          [v === 0 ? '外接圓半徑 = AB ÷ ' : 'OC = OA = OB = AB ÷ ', S('n'), ' = ', S('x')],
          [2, c / 2],
          [],
          [3, c],
        ),
      ]);
    }
    case 'rightr': {
      const [a, b] = nums;
      const c = Math.hypot(a, b);
      const A = (a * b) / 2,
        p = a + b + c;
      return plan(PROP.inR, [
        step(
          r,
          '先算面積',
          ['面積 = ', S('p'), ' × ', S('q'), ' ÷ 2 = ', S('A')],
          [a, b, A],
          [[b, a, A]],
          [c],
        ),
        step(
          r,
          '周長 = AB + BC + CA，再代入 r = 2 × 面積 ÷ 周長',
          ['r = 2 × ', S('A'), ' ÷ ', S('P'), ' = ', S('x')],
          [A, p, (2 * A) / p],
          [],
          [a + b],
        ),
      ]);
    }
    case 'rp': {
      const [ri, p] = nums;
      const A = (ri * p) / 2;
      if (head === 'rp0')
        return plan(PROP.inR, [
          step(
            r,
            '代入 r = 2 × 面積 ÷ 周長',
            ['r = 2 × ', S('A'), ' ÷ ', S('P'), ' = ', S('x')],
            [A, p, ri],
          ),
        ]);
      return plan(PROP.inR, [
        step(
          r,
          '由 r = 2 × 面積 ÷ 周長，得 面積 = r × 周長 ÷ 2',
          ['面積 = ', S('r'), ' × ', S('P'), ' ÷ 2 = ', S('x')],
          [ri, p, A],
          [[p, ri, A]],
        ),
      ]);
    }
    case 'inAngle': {
      if (head === 'ia2') {
        const [x, y] = nums;
        return plan(PROP.bisect, [
          step(
            r,
            'BI、CI 是角平分線：∠ABC = 2∠IBC，∠ACB = 2∠ICB',
            ['∠B = 2 × ', S('x'), '° = ', S('B'), '°，∠C = 2 × ', S('y'), '° = ', S('C'), '°'],
            [x, 2 * x, y, 2 * y],
          ),
          step(
            r,
            '三角形內角和 180°',
            ['∠A = 180° − ', S('B'), '° − ', S('C'), '° = ', S('A'), '°'],
            [2 * x, 2 * y, 180 - 2 * x - 2 * y],
            [[2 * y, 2 * x, 180 - 2 * x - 2 * y]],
          ),
        ]);
      }
      const A = nums[0],
        t = A / 2;
      if (head === 'ia0')
        return plan(PROP.bic, [
          step(
            r,
            '代入 ∠BIC = 90° + ∠A ÷ 2',
            ['∠BIC = 90° + ', S('A'), '° ÷ 2 = ', S('x'), '°'],
            [A, 90 + t],
            [],
            [180 - t],
          ),
        ]);
      return plan(PROP.bic, [
        step(
          r,
          '由 ∠BIC = 90° + ∠A ÷ 2，先算 ∠A 的一半',
          ['∠A ÷ 2 = ', S('b'), '° − 90° = ', S('h'), '°'],
          [90 + t, t],
        ),
        step(r, '再乘以 2', ['∠A = ', S('h'), '° × 2 = ', S('x'), '°'], [t, A]),
      ]);
    }
    case 'outAngle': {
      const a = nums[0];
      if (head === 'oa0')
        return plan(PROP.boc, [
          step(
            r,
            '同弧所對的圓心角是圓周角的 2 倍',
            ['∠BOC = 2 × ', S('a'), '° = ', S('x'), '°'],
            [a, 2 * a],
            [],
            [90 + a / 2],
          ),
        ]);
      if (head === 'oa1')
        return plan(PROP.boc, [
          step(r, '∠A 是 ∠BOC 的一半', ['∠A = ', S('b'), '° ÷ 2 = ', S('x'), '°'], [2 * a, a]),
        ]);
      return plan(PROP.boc, [
        step(
          r,
          '同弧所對的圓心角是圓周角的 2 倍',
          ['∠BOC = 2 × ', S('a'), '° = ', S('b'), '°'],
          [a, 2 * a],
        ),
        step(
          r,
          'OB = OC，△OBC 是等腰三角形，兩底角相等',
          ['∠OBC = (180° − ', S('b'), '°) ÷ 2 = ', S('x'), '°'],
          [2 * a, 90 - a],
        ),
      ]);
    }
  }
  return plan(PROP.median, []);
}

/** 判定一步：全部填滿才判；回傳 null（沒填滿）、或錯的格子（空集合＝全對）。比對最接近的一組正解。 */
export function judgeCenterStep(
  st: CenterStep,
  placed: Record<string, string | undefined>,
): Set<string> | null {
  const slots = Object.keys(st.answers[0]);
  if (slots.some((s) => placed[s] === undefined)) return null;
  let best: Set<string> | null = null;
  for (const ans of st.answers) {
    const wrong = new Set(slots.filter((s) => placed[s] !== ans[s]));
    if (!best || wrong.size < best.size) best = wrong;
  }
  return best!;
}
/** 一步做完後顯示的算式（把格子換成答案） */
export function stepLine(st: CenterStep, placed: Record<string, string | undefined>): string {
  return st.segs.map((s) => (typeof s === 'string' ? s : (placed[s.slot] ?? '?'))).join('');
}
