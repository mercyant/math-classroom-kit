/**
 * 解一元二次方程式・雙人大屏對戰（八上第 4 章；純邏輯，沒有 DOM；src/quad-duel.ts 與單元測試用）。
 *
 * 兩位同學在老師的大觸控螢幕上左右各一半，同時解方程式：先選方法、拖拉計算過程（shared/quad-steps.ts），再把答案卡拖進答案框。
 * 題型（kind）：
 *   factor  因式分解法（4-1）：十字交乘、提公因式（含 ax²＝kx 不可同除 x）、完全平方（重根）、平方差、首項不為 1
 *   sqrt    平方根解法（4-2(1)）：ax²＝b、(x＋p)²＝q、(ax＋b)²＝c，含右邊為負（無解）
 *   formula 配方法／公式解（4-2(2)～(6)）：無理根、首項不為 1、無解（重根題由「乘法公式」的完全平方出）
 * 題型（老師複選，QUAD_TYPES）：提公因式、乘法公式、十字交乘、配方法、公式解；題型＝這題的最佳做法（quadTypesOf）。
 * 每題另有「可行的方法」與「最佳做法」（quadMethods）。
 * 干擾選項都是常見錯誤：根的正負號、漏掉 ±、漏掉 x＝0、忘了開平方、公式解分母寫 a、判別式 b²＋4ac……
 * 每題保證四個選項的解集合互不相同，而且只有一個是正確的（單元測試逐題代回驗證，防「多重正解」）。
 *
 * 公平：第 i 題左右兩邊同一個題型、同一種式子樣子（shape），但數字不同；整局（兩邊合起來）同一個方程式不重複出現。
 * 可重現：同一個 seed、同一組題型一定得到同一串題目（?seed=）。
 */

/* ───────────── 數 ───────────── */
const gcd = (a: number, b: number): number => {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
};
/** n＝s²·r（r 不含平方因數）→ [s, r]；n ≥ 1 */
export function splitSquare(n: number): [number, number] {
  let s = 1,
    r = n;
  for (let f = 2; f * f <= r; f++)
    while (r % (f * f) === 0) {
      r /= f * f;
      s *= f;
    }
  return [s, r];
}
const isSquare = (n: number) => n >= 0 && Number.isInteger(Math.sqrt(n));

/** 有理數 n/d（d > 0、最簡） */
export interface Rat {
  n: number;
  d: number;
}
export function rat(n: number, d = 1): Rat {
  if (d === 0) throw new Error('分母為 0');
  if (d < 0) (n = -n), (d = -d);
  const g = gcd(n, d) || 1;
  return { n: n / g + 0, d: d / g };
}
export const ratValue = (x: Rat) => x.n / x.d;
const ratKey = (x: Rat) => `${x.n}/${x.d}`;

/**
 * 解的集合（選項）：
 *  none   無解
 *  double 重根 x＝a
 *  one    只有一個值（只會出現在干擾選項：漏掉另一個解）；值是 (p＋q√r)/d
 *  two    兩個有理根 a < b
 *  pm     x＝(p ± q√r)/d，q > 0、r > 1 不含平方因數
 */
export type QuadAnswer =
  | { t: 'none' }
  | { t: 'double'; x: Rat }
  | { t: 'one'; p: number; q: number; r: number; d: number }
  | { t: 'two'; a: Rat; b: Rat }
  | { t: 'pm'; p: number; q: number; r: number; d: number };

export const NONE: QuadAnswer = { t: 'none' };
export const double = (x: Rat): QuadAnswer => ({ t: 'double', x });
export function two(a: Rat, b: Rat): QuadAnswer {
  if (ratKey(a) === ratKey(b)) return double(a);
  return ratValue(a) < ratValue(b) ? { t: 'two', a, b } : { t: 'two', a: b, b: a };
}
/** (P ± Q√R)/D 化成最簡：R < 0 無解、R＝0 或 Q＝0 重根、R 是平方數 → 兩個有理根 */
export function pm(P: number, Q: number, R: number, D: number): QuadAnswer {
  if (R < 0) return NONE;
  if (R === 0 || Q === 0) return double(rat(P, D));
  const [s, r] = splitSquare(R);
  Q = Math.abs(Q) * s;
  if (r === 1) return two(rat(P + Q, D), rat(P - Q, D));
  if (D < 0) (P = -P), (D = -D);
  const g = gcd(gcd(P, Q), D) || 1;
  return { t: 'pm', p: P / g + 0, q: Q / g, r, d: D / g };
}
/** 單一個值 (P＋Q√R)/D（干擾選項「漏掉一個解」） */
export function one(P: number, Q: number, R: number, D: number): QuadAnswer {
  if (R < 0) return NONE;
  let r = 1;
  if (R > 0 && Q !== 0) {
    const [s, rr] = splitSquare(R);
    Q *= s;
    r = rr;
  } else Q = 0;
  if (r === 1) (P += Q), (Q = 0);
  if (D < 0) (P = -P), (Q = -Q), (D = -D);
  const g = gcd(gcd(P, Q), D) || 1;
  return { t: 'one', p: P / g + 0, q: Q / g + 0, r, d: D / g };
}

/** 選項的比較代號（一樣＝同一個解集合） */
export function answerKey(a: QuadAnswer): string {
  switch (a.t) {
    case 'none':
      return 'none';
    case 'double':
      return `D:${ratKey(a.x)}`;
    case 'one':
      return `O:${a.p},${a.q},${a.r},${a.d}`;
    case 'two':
      return `T:${ratKey(a.a)}|${ratKey(a.b)}`;
    case 'pm':
      return `P:${a.p},${a.q},${a.r},${a.d}`;
  }
}
/** 解集合裡的數值（測試用；無解是空陣列） */
export function answerValues(a: QuadAnswer): number[] {
  switch (a.t) {
    case 'none':
      return [];
    case 'double':
      return [ratValue(a.x)];
    case 'one':
      return [(a.p + a.q * Math.sqrt(a.r)) / a.d];
    case 'two':
      return [ratValue(a.a), ratValue(a.b)];
    case 'pm':
      return [(a.p - a.q * Math.sqrt(a.r)) / a.d, (a.p + a.q * Math.sqrt(a.r)) / a.d];
  }
}

/* ───────────── 排版（KaTeX 的 LaTeX；中文字由畫面另外寫） ───────────── */
export function ratTex(x: Rat): string {
  if (x.d === 1) return `${x.n}`;
  return `${x.n < 0 ? '-' : ''}\\frac{${Math.abs(x.n)}}{${x.d}}`;
}
const coefSqrt = (q: number, r: number) => `${q === 1 ? '' : q}\\sqrt{${r}}`;
/** 一個值 (p＋q√r)/d */
function surdTex(p: number, q: number, r: number, d: number): string {
  if (q === 0) return ratTex(rat(p, d));
  const rad = coefSqrt(Math.abs(q), r);
  const num = p === 0 ? `${q < 0 ? '-' : ''}${rad}` : `${p}${q < 0 ? '-' : '+'}${rad}`;
  return d === 1 ? num : `\\frac{${num}}{${d}}`;
}
/**
 * 一個選項的片段：tex 用 KaTeX 排，text 是中文字（「或」「重根」「無解」）。
 */
export type QuadSeg = { tex: string } | { text: string };
export function answerSegs(a: QuadAnswer): QuadSeg[] {
  switch (a.t) {
    case 'none':
      return [{ text: '無解' }];
    case 'double':
      return [{ tex: `x=${ratTex(a.x)}` }, { text: '（重根）' }];
    case 'one':
      return [{ tex: `x=${surdTex(a.p, a.q, a.r, a.d)}` }];
    case 'two':
      return [{ tex: `x=${ratTex(a.a)}` }, { text: ' 或 ' }, { tex: `x=${ratTex(a.b)}` }];
    case 'pm': {
      const rad = coefSqrt(a.q, a.r);
      const num = a.p === 0 ? `\\pm ${rad}` : `${a.p}\\pm ${rad}`;
      return [{ tex: `x=${a.d === 1 ? num : `\\frac{${num}}{${a.d}}`}` }];
    }
  }
}
/** 純文字（無障礙標籤、測試用） */
export function answerText(a: QuadAnswer): string {
  return answerSegs(a)
    .map((s) =>
      'text' in s
        ? s.text
        : s.tex
            .replace(/\\sqrt\{(\d+)\}/g, '√$1')
            .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
            .replace(/\\pm\s?/g, '±')
            .replace(/-/g, '−'),
    )
    .join('');
}

/** 多項式 Ax²＋Bx＋C（係數為 0 的項省略） */
export function polyTex(A: number, B: number, C: number): string {
  const parts: string[] = [];
  const term = (c: number, v: string) => {
    if (c === 0) return;
    const abs = Math.abs(c);
    const body = v && abs === 1 ? v : `${abs}${v}`;
    parts.push(parts.length === 0 ? `${c < 0 ? '-' : ''}${body}` : `${c < 0 ? '-' : '+'}${body}`);
  };
  term(A, 'x^2');
  term(B, 'x');
  term(C, '');
  return parts.join('') || '0';
}
/** px＋q（p ≠ 0） */
function linTex(p: number, q: number): string {
  return polyTex(0, p, q);
}

/* ───────────── 題型（老師複選）與重點（舊網址） ───────────── */
export type QuadKind = 'factor' | 'sqrt' | 'formula';
/**
 * 題型＝這題的最佳做法（老師 2026-12-11：五種解法可以任意複選）。
 * 最佳做法有兩個的題（平方差：乘法公式＋十字交乘；a＝1、b 偶數的不能分解題：配方法＋公式解）兩個題型都會出；
 * 開平方型（(x＋p)²＝q、ax²＝b，最佳做法是「開平方」）歸在配方法底下。
 */
export type QuadType = 'gcf' | 'special' | 'cross' | 'complete' | 'qf';
export const QUAD_TYPES: QuadType[] = ['gcf', 'special', 'cross', 'complete', 'qf'];
export const QUAD_TYPE_LABEL: Record<QuadType, string> = { gcf: '提公因式', special: '乘法公式', cross: '十字交乘', complete: '配方法', qf: '公式解' };
/** 按鈕上的一行例子（LaTeX）與說明 */
export const QUAD_TYPE_INFO: Record<QuadType, { example: string; note: string }> = {
  gcf: { example: '3x^2-12x=0', note: '常數項是 0' },
  special: { example: 'x^2-6x+9=0', note: '完全平方式、平方差' },
  cross: { example: '2x^2+7x+6=0', note: '整係數分解' },
  complete: { example: '(x-3)^2=5', note: '含開平方、無解' },
  qf: { example: '2x^2+3x-1=0', note: '無理根、無解' },
};
export const isQuadType = (x: unknown): x is QuadType => typeof x === 'string' && (QUAD_TYPES as string[]).includes(x);
/** 依 QUAD_TYPES 的順序、去重；空的就回傳空陣列 */
export function normTypes(xs: readonly unknown[]): QuadType[] {
  return QUAD_TYPES.filter((t) => xs.includes(t));
}

/** 舊的「重點」（?focus=，2026-12-11 以前的網址）→ 題型組合 */
export type QuadFocusId = 'factor' | 'formula' | 'mix';
export const QUAD_FOCUS_IDS: QuadFocusId[] = ['factor', 'formula', 'mix'];
export const QUAD_FOCUS_TYPES: Record<QuadFocusId, QuadType[]> = { factor: ['gcf', 'special', 'cross'], formula: ['complete', 'qf'], mix: [...QUAD_TYPES] };
export const isQuadFocus = (x: unknown): x is QuadFocusId => typeof x === 'string' && (QUAD_FOCUS_IDS as string[]).includes(x);

/** 各題型會出的式子樣子（kind/shape）與出現權重；出題時再確認「最佳做法」真的包含這個題型 */
const TYPE_SHAPES: Record<QuadType, [[QuadKind, string], number][]> = {
  gcf: [
    [['factor', 'common0'], 3],
    [['factor', 'commonEq'], 2],
  ],
  special: [
    [['factor', 'square'], 3],
    [['factor', 'diff'], 2],
  ],
  cross: [
    [['factor', 'trinomial'], 4],
    [['factor', 'nonmonic'], 3],
    [['factor', 'diff'], 1],
  ],
  complete: [
    [['sqrt', 'ax2'], 2],
    [['sqrt', 'ax2-irr'], 1],
    [['sqrt', 'shift'], 2],
    [['sqrt', 'shift-irr'], 2],
    [['sqrt', 'scaled'], 1],
    [['sqrt', 'scaled-irr'], 1],
    [['sqrt', 'sqrt-none'], 1],
    [['formula', 'c-irr'], 4],
    [['formula', 'c-none'], 1],
  ],
  qf: [
    [['formula', 'irr1'], 3],
    [['formula', 'irrA'], 5],
    [['formula', 'f-none'], 1],
  ],
};
export const QUAD_TYPE_SHAPES = TYPE_SHAPES;
/** 一題的最佳做法屬於哪些題型（開平方算配方法） */
export function quadTypesOf(item: Pick<QuadItem, 'poly' | 'form'>): QuadType[] {
  return normTypes(quadMethods(item).best.map((m) => (m === 'root' ? 'complete' : m)));
}

/**
 * 題目寫出來的樣子：std＝Ax²＋Bx＋C＝0；move＝ax²＝kx（要先移項）；ax2＝ax²＝b；sq＝(ax＋b)²＝c（可以開平方）
 */
export type QuadForm = { t: 'std' } | { t: 'move' } | { t: 'ax2'; a: number; b: number } | { t: 'sq'; a: number; b: number; c: number };

/** 一題 */
export interface QuadItem {
  /** 方程式（LaTeX），也是整局不重複的依據 */
  key: string;
  eq: string;
  kind: QuadKind;
  shape: string;
  /** 這一對題目出的題型（最佳做法一定包含它） */
  type: QuadType;
  /** 和題目同解的 Ax²＋Bx＋C＝0（A ≠ 0） */
  poly: [number, number, number];
  form: QuadForm;
  answer: QuadAnswer;
  /** 四個選項（已洗牌），options[correct] 是正確答案 */
  options: QuadAnswer[];
  correct: number;
}

/* ───────────── 亂數 ───────────── */
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(...xs: number[]): number {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h ^= x >>> 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 13;
  }
  return h >>> 0;
}
type Rng = () => number;
const ri = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
const nz = (rng: Rng, lo: number, hi: number) => {
  for (;;) {
    const v = ri(rng, lo, hi);
    if (v !== 0) return v;
  }
};
function weighted<T>(rng: Rng, list: [T, number][]): T {
  const total = list.reduce((s, [, w]) => s + w, 0);
  let x = rng() * total;
  for (const [v, w] of list) if ((x -= w) < 0) return v;
  return list[list.length - 1][0];
}

/* ───────────── 出題 ───────────── */
interface Raw {
  eq: string;
  poly: [number, number, number];
  form?: QuadForm;
  answer: QuadAnswer;
  /** 依常見錯誤排好優先順序的干擾選項（可能有重複或等於正確答案，之後再篩） */
  wrong: QuadAnswer[];
}
/** 公式解的標準解與常見錯誤（Ax²＋Bx＋C＝0） */
function formulaRaw(eq: string, A: number, B: number, C: number): Raw {
  const D = B * B - 4 * A * C;
  const answer = pm(-B, 1, D, 2 * A);
  const wrong: QuadAnswer[] = [];
  if (D > 0) {
    wrong.push(pm(B, 1, D, 2 * A), pm(-B, 1, D, A));
    const D2 = B * B + 4 * A * C;
    if (D2 > 0 && D2 !== D) wrong.push(pm(-B, 1, D2, 2 * A));
    wrong.push(NONE, one(-B, 1, D, 2 * A));
  } else if (D === 0) {
    wrong.push(double(rat(B, 2 * A)), two(rat(-B, 2 * A), rat(B, 2 * A)), NONE, double(rat(-B, A)));
  } else {
    wrong.push(pm(-B, 1, -D, 2 * A), pm(B, 1, -D, 2 * A), double(rat(-B, 2 * A)), pm(-B, 1, -D, A));
  }
  return { eq, poly: [A, B, C], answer, wrong };
}

function rawItem(kind: QuadKind, shape: string, rng: Rng): Raw | null {
  if (kind === 'factor') {
    switch (shape) {
      case 'trinomial': {
        const r1 = nz(rng, -9, 9),
          r2 = nz(rng, -9, 9);
        if (r1 === r2 || r1 === -r2) return null;
        const B = -(r1 + r2),
          C = r1 * r2;
        return { eq: `${polyTex(1, B, C)}=0`, poly: [1, B, C], answer: two(rat(r1), rat(r2)), wrong: [two(rat(-r1), rat(-r2)), two(rat(r1), rat(-r2)), two(rat(-r1), rat(r2))] };
      }
      case 'common0': {
        // ax²＋bx＝0 → x(ax＋b)＝0
        const a = ri(rng, 1, 7),
          b = nz(rng, -24, 24);
        const root = rat(-b, a);
        return { eq: `${polyTex(a, b, 0)}=0`, poly: [a, b, 0], answer: two(rat(0), root), wrong: [one(-b, 0, 0, a), two(rat(0), rat(b, a)), two(rat(0), rat(-a, b))] };
      }
      case 'commonEq': {
        // ax²＝kx：不可兩邊同除 x（會漏掉 x＝0）
        const a = ri(rng, 1, 7),
          k = nz(rng, -24, 24);
        return { eq: `${polyTex(a, 0, 0)}=${polyTex(0, k, 0)}`, poly: [a, -k, 0], form: { t: 'move' }, answer: two(rat(0), rat(k, a)), wrong: [one(k, 0, 0, a), two(rat(0), rat(-k, a)), two(rat(0), rat(a, k))] };
      }
      case 'square': {
        // (px－q)²＝0 展開；p＝1～5，q 到 ±15（p ≥ 4 時到 ±12）
        const p = ri(rng, 1, 5),
          q = nz(rng, p >= 4 ? -12 : -15, p >= 4 ? 12 : 15);
        if (gcd(p, q) !== 1) return null;
        const r = rat(q, p);
        return { eq: `${polyTex(p * p, -2 * p * q, q * q)}=0`, poly: [p * p, -2 * p * q, q * q], answer: double(r), wrong: [double(rat(-q, p)), two(rat(-q, p), r), double(rat(2 * q, p)), double(rat(q))] };
      }
      case 'diff': {
        // kx²－m²＝0，k 是平方數 s²
        const s = ri(rng, 1, 6),
          m = ri(rng, 1, 20);
        if (gcd(s, m) !== 1 || (s === 1 && m === 1)) return null;
        const k = s * s;
        return { eq: `${polyTex(k, 0, -m * m)}=0`, poly: [k, 0, -m * m], answer: two(rat(-m, s), rat(m, s)), wrong: [one(m, 0, 0, s), two(rat(-m * m, k), rat(m * m, k)), NONE] };
      }
      case 'nonmonic': {
        // (px－q)(rx－s)＝0 展開；p ≥ 2
        const p = ri(rng, 2, 5),
          r = ri(rng, 1, 3),
          q = nz(rng, -7, 7),
          s = nz(rng, -7, 7);
        if (gcd(p, q) !== 1 || gcd(r, s) !== 1) return null;
        const x1 = rat(q, p),
          x2 = rat(s, r);
        if (ratKey(x1) === ratKey(x2) || ratKey(x1) === ratKey(rat(-s, r))) return null;
        const A = p * r,
          B = -(p * s + q * r),
          C = q * s;
        if (gcd(gcd(A, B), C) !== 1) return null;
        return { eq: `${polyTex(A, B, C)}=0`, poly: [A, B, C], answer: two(x1, x2), wrong: [two(rat(-q, p), rat(-s, r)), two(rat(q), rat(s)), two(rat(-q, p), x2), two(rat(p, q), x2)] };
      }
    }
  }
  if (kind === 'sqrt') {
    switch (shape) {
      case 'ax2':
      case 'ax2-irr': {
        // ax²＝b
        const a = ri(rng, 1, 6);
        let m: number;
        if (shape === 'ax2') m = ri(rng, 2, 9) ** 2;
        else {
          m = ri(rng, 2, 30);
          if (isSquare(m)) return null;
        }
        const b = a * m;
        const ans = pm(0, 1, m, 1);
        const wrong = [one(0, 1, m, 1), pm(0, 1, b, 1), two(rat(-m), rat(m)), NONE];
        return { eq: `${polyTex(a, 0, 0)}=${b}`, poly: [a, 0, -b], form: { t: 'ax2', a, b }, answer: ans, wrong };
      }
      case 'shift':
      case 'shift-irr': {
        // (x＋p)²＝q
        const p = nz(rng, -9, 9);
        let q: number;
        if (shape === 'shift') q = ri(rng, 1, 9) ** 2;
        else {
          q = ri(rng, 2, 20);
          if (isSquare(q)) return null;
        }
        return { eq: `(${linTex(1, p)})^2=${q}`, poly: [1, 2 * p, p * p - q], form: { t: 'sq', a: 1, b: p, c: q }, answer: pm(-p, 1, q, 1), wrong: [pm(p, 1, q, 1), one(-p, 1, q, 1), pm(-p, q, 1, 1), NONE] };
      }
      case 'scaled':
      case 'scaled-irr': {
        // (ax＋b)²＝c
        const a = ri(rng, 2, 5),
          b = nz(rng, -9, 9);
        if (gcd(a, b) !== 1) return null;
        let c: number;
        if (shape === 'scaled') c = ri(rng, 1, 9) ** 2;
        else {
          c = ri(rng, 2, 20);
          if (isSquare(c)) return null;
        }
        return { eq: `(${linTex(a, b)})^2=${c}`, poly: [a * a, 2 * a * b, b * b - c], form: { t: 'sq', a, b, c }, answer: pm(-b, 1, c, a), wrong: [pm(b, 1, c, a), pm(-b, 1, c, 1), one(-b, 1, c, a), pm(-b, c, 1, a)] };
      }
      case 'sqrt-none': {
        // (x＋p)²＝－q：平方不可能是負的
        const p = nz(rng, -9, 9),
          q = ri(rng, 1, 16);
        return { eq: `(${linTex(1, p)})^2=${-q}`, poly: [1, 2 * p, p * p + q], form: { t: 'sq', a: 1, b: p, c: -q }, answer: NONE, wrong: [pm(-p, 1, q, 1), pm(p, 1, q, 1), double(rat(-p))] };
      }
    }
  }
  if (kind === 'formula') {
    switch (shape) {
      case 'irr1': {
        const B = nz(rng, -9, 9),
          C = nz(rng, -12, 12);
        const D = B * B - 4 * C;
        if (D <= 0 || isSquare(D)) return null;
        return formulaRaw(`${polyTex(1, B, C)}=0`, 1, B, C);
      }
      case 'irrA': {
        const A = ri(rng, 2, 5),
          B = nz(rng, -9, 9),
          C = nz(rng, -9, 9);
        const D = B * B - 4 * A * C;
        if (D <= 0 || isSquare(D) || gcd(gcd(A, B), C) !== 1) return null;
        return formulaRaw(`${polyTex(A, B, C)}=0`, A, B, C);
      }
      case 'c-irr': {
        // a＝1、b 是偶數、不能整係數分解：配方法和公式解都是最佳做法
        const k = nz(rng, -7, 7),
          C = nz(rng, -15, 15);
        const D = 4 * (k * k - C);
        if (D <= 0 || isSquare(D)) return null;
        return formulaRaw(`${polyTex(1, 2 * k, C)}=0`, 1, 2 * k, C);
      }
      case 'c-none': {
        // a＝1、b 是偶數、判別式小於 0（配方後右邊是負數）
        const k = ri(rng, -6, 6),
          C = ri(rng, 1, 20);
        if (k * k - C >= 0) return null;
        return formulaRaw(`${polyTex(1, 2 * k, C)}=0`, 1, 2 * k, C);
      }
      case 'f-none': {
        const A = ri(rng, 1, 4),
          B = ri(rng, -7, 7),
          C = nz(rng, 1, 12);
        const D = B * B - 4 * A * C;
        if (D >= 0 || gcd(gcd(A, B), C) !== 1) return null;
        return formulaRaw(`${polyTex(A, B, C)}=0`, A, B, C);
      }
    }
  }
  throw new Error(`未知的題型 ${kind}/${shape}`);
}

/** 干擾選項不夠時的備案：把正確答案的數字挪一點（一定不是正確答案，也不重複） */
function nudged(a: QuadAnswer, step: number): QuadAnswer {
  const k = step % 2 ? Math.ceil(step / 2) : -step / 2;
  switch (a.t) {
    case 'none':
      return pm(k, 1, 2 + step, 1);
    case 'double':
      return double(rat(a.x.n + k * a.x.d, a.x.d));
    case 'one':
      return one(a.p + k * a.d, a.q, a.r, a.d);
    case 'two':
      return two(a.a, rat(a.b.n + k * a.b.d, a.b.d));
    case 'pm':
      return pm(a.p + k * a.d, a.q, a.r, a.d);
  }
}

/** 第 index 題（兩邊同一個題型）；side 0＝左、1＝右；attempt 給「重複了再換一題」用 */
function makeItem(seed: number, type: QuadType, kind: QuadKind, shape: string, side: number, index: number, attempt: number): QuadItem {
  const rng = mulberry32(hash(seed, 0x51ad, index, side, attempt));
  let raw: Raw | null = null;
  // 最佳做法一定要包含這個題型（例：公式解題型的 irr1 可以是 b 偶數；配方法題型不收 b 奇數）
  const fits = (r: Raw | null) => r !== null && quadTypesOf({ poly: r.poly, form: r.form ?? { t: 'std' } }).includes(type);
  for (let i = 0; i < 400 && !raw; i++) {
    const r = rawItem(kind, shape, rng);
    if (fits(r)) raw = r;
  }
  if (!raw) throw new Error(`出不了題：${kind}/${shape}`);
  return finishItem(raw, rng, type, kind, shape);
}
/** Raw → 一題：補足四個選項（常見錯誤優先）、洗牌 */
function finishItem(raw: Raw, rng: Rng, type: QuadType, kind: QuadKind, shape: string): QuadItem {
  const key = answerKey(raw.answer);
  const picked: QuadAnswer[] = [];
  const seen = new Set([key]);
  const add = (w: QuadAnswer) => {
    const k = answerKey(w);
    if (picked.length < 3 && !seen.has(k)) {
      seen.add(k);
      picked.push(w);
    }
  };
  raw.wrong.forEach(add);
  for (let step = 1; picked.length < 3; step++) add(nudged(raw.answer, step));
  const options = [raw.answer, ...picked];
  // 洗牌（Fisher–Yates）
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return { key: polyKey(raw.poly), eq: raw.eq, kind, shape, type, poly: raw.poly, form: raw.form ?? { t: 'std' }, answer: raw.answer, options, correct: options.findIndex((o) => answerKey(o) === key) };
}
/** 移項成 Ax²＋Bx＋C＝0、約去公因數、首項化正：x²＝81 與 6x²＝486 是同一個 key（同一題） */
export function polyKey([A, B, C]: [number, number, number]): string {
  const g = (gcd(gcd(A, B), C) || 1) * (A < 0 ? -1 : 1);
  return `${A / g},${B / g},${C / g}`.replace(/-0\b/g, '0');
}

/** 第 index 題的題型：選到的題型一輪一輪出，每一輪依 seed 洗牌（兩邊同一串；各題型出現次數差不超過 1） */
export function quadTypeAt(types: readonly QuadType[], seed: number, index: number): QuadType {
  const k = types.length;
  const round = Math.floor(index / k);
  const order = [...types];
  const rng = mulberry32(hash(seed, 0x6d1c, round));
  for (let i = k - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order[index % k];
}
/** 第 index 題的題型與式子樣子（兩邊同一個） */
export function quadShapeAt(types: readonly QuadType[], seed: number, index: number): [QuadType, QuadKind, string] {
  const type = quadTypeAt(types, seed, index);
  const [kind, shape] = weighted(mulberry32(hash(seed, 0x5ea9, index)), TYPE_SHAPES[type]);
  return [type, kind, shape];
}

export type QuadSide = 'L' | 'R';
export interface QuadDeck {
  item(side: QuadSide, index: number): QuadItem;
}
/**
 * 一局的題目：依序產生第 0、1、2…對；同一個方程式整局（兩邊合起來）只出一次。
 * 「同一題」用 polyKey 判斷（約分後的係數），所以 x²＝81 與 6x²＝486 算重複。
 * 同一對的左右兩題解也不能相同（避免看對方的答案；兩邊都是「無解」題型時例外），可行的方法與最佳做法要一樣。
 * 指定的式子樣子湊不出新題時，兩邊一起改用同一題型的其他樣子；題池用完（題型越少越早，見 docs/REVIEW-2026-12-11-quad-types.md 的題數統計）
 * 才允許和先前的題目重複，但左右仍不同題、不同解，而且仍是選到的題型。
 * sel：題型（複選）或舊的重點 id。
 */
/** 一個式子樣子的所有不重複題（polyKey 去重、依 key 排序；固定亂數抽 CANDIDATE_DRAWS 次，同一份程式結果固定）。只在題池快用完時才建（lazy、全域快取） */
const CANDIDATE_DRAWS = 60_000;
interface Cand {
  raw: Raw;
  key: string;
  ans: string;
  mk: string;
}
const candCache = new Map<string, Cand[]>();
export function quadCandidates(type: QuadType, kind: QuadKind, shape: string): Cand[] {
  const id = `${type}/${kind}/${shape}`;
  let list = candCache.get(id);
  if (!list) {
    const rng = mulberry32(hash(0xca9d, type.length, kind.length, shape.length, shape.charCodeAt(0), shape.charCodeAt(shape.length - 1)));
    const byKey = new Map<string, Cand>();
    for (let i = 0; i < CANDIDATE_DRAWS; i++) {
      const r = rawItem(kind, shape, rng);
      if (!r) continue;
      const it = { poly: r.poly, form: r.form ?? ({ t: 'std' } as QuadForm) };
      const key = polyKey(r.poly);
      if (byKey.has(key) || !quadTypesOf(it).includes(type)) continue;
      byKey.set(key, { raw: r, key, ans: answerKey(r.answer), mk: methodsKey(it) });
    }
    list = [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    candCache.set(id, list);
  }
  return list;
}

export function quadDeck(seed: number, sel: QuadFocusId | readonly QuadType[]): QuadDeck {
  const types = typeof sel === 'string' ? (QUAD_FOCUS_TYPES[sel] ?? []) : normTypes(sel);
  if (!types.length) throw new Error('至少要選一種題型');
  const pairs: [QuadItem, QuadItem][] = [];
  const used = new Set<string>();
  /** 已確定沒有新配對的題型（已用的題只會變多，所以之後排到它就直接放寬，不再白找） */
  const exhausted = new Set<QuadType>();
  const next = () => {
    const index = pairs.length;
    const [type, kind0, shape0] = quadShapeAt(types, seed, index);
    const shapes: [QuadKind, string][] = [[kind0, shape0], ...TYPE_SHAPES[type].map(([ks]) => ks).filter(([k, s]) => k !== kind0 || s !== shape0)];
    /** strict：整局不重複＋左右不同解；不 strict：只保證左右不同題、不同解 */
    const bad = (it: QuadItem, avoid: QuadItem | null, strict: boolean) =>
      (strict && used.has(it.key)) ||
      // 左右：不同題、不同解（無解例外）、而且「可行的方法」與「最佳做法」一樣（公平）
      (avoid !== null && (it.key === avoid.key || (it.answer.t !== 'none' && answerKey(it.answer) === answerKey(avoid.answer)) || methodsKey(it) !== methodsKey(avoid)));
    /**
     * 找一對：左題依序試 tries 次；每個可用的左題，右題試 rTries 次。
     * 左題找不到搭檔就換下一個左題（Codex：題池快用完時，第一個左題那一組可能已沒有新右題，但別組還有）。
     */
    const pickPair = ([kind, shape]: [QuadKind, string], tries: number, rTries: number, strict: boolean): [QuadItem, QuadItem] | null => {
      const seenL = new Set<string>();
      for (let a = 0; a < tries; a++) {
        const L = makeItem(seed, type, kind, shape, 0, index, a);
        if (bad(L, null, strict) || seenL.has(L.key)) continue;
        seenL.add(L.key);
        for (let b = 0; b < rTries; b++) {
          const R = makeItem(seed, type, kind, shape, 1, index, b);
          if (!bad(R, L, strict)) return [L, R];
        }
      }
      return null;
    };
    /**
     * 窮舉（Codex 複審：隨機試 400 次可能剛好抽不到剩下的題）：在這個式子樣子的候選清單裡，
     * 依 seed 洗牌後找第一組「都沒出過、不同題、不同解、同一組方法」的左右題。
     */
    const exhaustivePair = ([kind, shape]: [QuadKind, string]): [QuadItem, QuadItem] | null => {
      const rng = mulberry32(hash(seed, 0xe7a1, index));
      const free = quadCandidates(type, kind, shape).filter((c) => !used.has(c.key));
      for (let i = free.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [free[i], free[j]] = [free[j], free[i]];
      }
      for (const l of free)
        for (const r of free)
          if (r.key !== l.key && r.mk === l.mk && (l.raw.answer.t === 'none' || r.ans !== l.ans))
            return [finishItem(l.raw, rng, type, kind, shape), finishItem(r.raw, rng, type, kind, shape)];
      return null;
    };
    const take = ([L, R]: [QuadItem, QuadItem]) => {
      used.add(L.key);
      used.add(R.key);
      pairs.push([L, R]);
    };
    if (!exhausted.has(type)) {
      // 先少量（同 seed 可重現、快），不夠再多試，再窮舉候選清單；都沒有才放寬「整局不重複」
      for (const [tries, rTries] of [[60, 60], [400, 400]] as const)
        for (const ks of shapes) {
          const pair = pickPair(ks, tries, rTries, true);
          if (pair) return take(pair);
        }
      for (const ks of shapes) {
        const pair = exhaustivePair(ks);
        if (pair) return take(pair);
      }
      exhausted.add(type);
    }
    for (const ks of shapes) {
      const pair = pickPair(ks, 400, 400, false);
      if (pair) return take(pair);
    }
    throw new Error(`出不了題：${type}`);
  };
  return {
    item(side, index) {
      while (pairs.length <= index) next();
      return pairs[index][side === 'L' ? 0 : 1];
    },
  };
}

/* ───────────── 設定、計時、勝負 ───────────── */
export const QUAD_DUEL_TIMES = [180, 300, 420] as const;
export const QUAD_DUEL_DEFAULT_TIME = 300;
/** 選錯方法、答案拖錯：這一邊凍結幾毫秒 */
export const QUAD_WRONG_FREEZE_MS = 3000;
/** 計算過程填錯：凍結幾毫秒，之後可以修改（不換題） */
export const QUAD_STEP_FREEZE_MS = 2500;
/** 答對後停多久換下一題（顯示「最佳做法 ★」）；整局不重複的題量見 docs/REVIEW-2026-12-11-quad-types.md（依題型而定） */
export const QUAD_ADVANCE_MS = 1200;

export interface QuadDuelSettings {
  /** 選到的題型（至少一種，依 QUAD_TYPES 的順序） */
  types: QuadType[];
  time: number;
  seed: number | null;
  /** 測試用：答錯凍結毫秒（只有 test=1 才有） */
  freeze: number | null;
}
/**
 * 網址參數 → 設定：types＝逗號分隔的題型（gcf,special,cross,complete,qf；預設五種全選；不認得的略過，全都不認得當全選）；
 * 沒有 types 時看舊的 focus（factor＝提公因式＋乘法公式＋十字交乘；formula、sqrt＝配方法＋公式解；mix＝全部）；
 */
/** 其餘：time（180／300／420；test=1 時可 1～420，不超過正式最長局）、seed、freeze（test=1 才有，所有凍結都用它） */
export function quadDuelSettings(params: URLSearchParams): QuadDuelSettings {
  const f = params.get('focus');
  const ty = params.get('types');
  const picked = ty === null ? [] : normTypes(ty.split(','));
  const types = picked.length ? picked : ty === null && f === 'sqrt' ? QUAD_FOCUS_TYPES.formula : ty === null && isQuadFocus(f) ? [...QUAD_FOCUS_TYPES[f]] : [...QUAD_TYPES];
  const testing = params.get('test') === '1';
  const t = Number(params.get('time'));
  const time = (QUAD_DUEL_TIMES as readonly number[]).includes(t) ? t : testing && Number.isInteger(t) && t >= 1 && t <= 420 ? t : QUAD_DUEL_DEFAULT_TIME;
  const s = params.get('seed');
  const n = Number(s);
  const seed = s !== null && s !== '' && Number.isFinite(n) ? n >>> 0 : null;
  const fz = Number(params.get('freeze'));
  // 凍結最短＝答對換題的間隔（1.2 秒）
  const freeze = testing && params.has('freeze') && Number.isInteger(fz) && fz >= 0 && fz <= 10_000 ? Math.max(QUAD_ADVANCE_MS, fz) : null;
  return { types, time, seed, freeze };
}

/* ───────────── 方法：可行與最佳做法 ───────────── */
export type QuadMethod = 'gcf' | 'special' | 'cross' | 'complete' | 'qf' | 'root';
export const QUAD_METHODS: QuadMethod[] = ['gcf', 'special', 'cross', 'complete', 'qf', 'root'];
export const QUAD_METHOD_LABEL: Record<QuadMethod, string> = { gcf: '提公因式', special: '乘法公式', cross: '十字交乘', complete: '配方法', qf: '公式解', root: '開平方' };
/** 移項成 Ax²＋Bx＋C＝0、約去公因數、A > 0（計算過程都在這個式子上做） */
export function workPoly([A, B, C]: [number, number, number]): [number, number, number] {
  const g = (gcd(gcd(A, B), C) || 1) * (A < 0 ? -1 : 1);
  return [A / g + 0, B / g + 0, C / g + 0];
}
export interface QuadMethods {
  /** 畫面上的方法卡（開平方只在 (ax＋b)²＝c、ax²＝b 的題目出現） */
  shown: QuadMethod[];
  valid: QuadMethod[];
  /** 最佳做法（1～2 個；答對後才揭曉） */
  best: QuadMethod[];
  /** 不可行的方法：為什麼做不下去 */
  why: Partial<Record<QuadMethod, string>>;
}
/**
 * 可行／最佳做法（老師 2026-12-10 的規則）：
 * - (px＋q)²＝r、ax²＝b → 開平方、配方法都最佳（兩個都直接從原式開平方，老師 2026-12-11）；
 * - C＝0 → 提公因式最佳；完全平方式 → 乘法公式最佳；平方差 → 乘法公式、十字交乘都最佳；
 * - 判別式是完全平方數（可整係數分解）→ 十字交乘最佳；
 * - 不能整係數分解：a＝1 且 b 是偶數 → 配方法、公式解都最佳；其他 → 公式解最佳（配方法可行）。
 * - 配方法、公式解任何題都可行；提公因式只有 C＝0 可行；乘法公式只有完全平方或平方差可行；
 *   十字交乘要能整係數分解而且 C ≠ 0；開平方只有平方的形式可行。
 */
export function quadMethods(item: Pick<QuadItem, 'poly' | 'form'>): QuadMethods {
  const [A, B, C] = workPoly(item.poly);
  const D = B * B - 4 * A * C;
  const factorable = D >= 0 && isSquare(D);
  const sqForm = item.form.t === 'ax2' || item.form.t === 'sq';
  const perfect = D === 0 && C !== 0 && isSquare(A) && isSquare(C);
  const diff = B === 0 && C < 0 && isSquare(A) && isSquare(-C);
  const why: Partial<Record<QuadMethod, string>> = {};
  if (C !== 0) why.gcf = '常數項不是 0，不是每一項都有 x，提不出 x';
  if (!perfect && !diff) why.special = '不是整數係數的完全平方式，也不是平方差';
  if (C === 0) why.cross = '常數項是 0，這題請先提出 x（提公因式）';
  else if (!factorable) why.cross = D < 0 ? '判別式小於 0，不能因式分解' : '判別式不是完全平方數，不能分解成整係數的因式';
  if (!sqForm) why.root = '題目不是「(　)²＝數」的形式';
  const shown = QUAD_METHODS.filter((m) => m !== 'root' || sqForm);
  const valid = shown.filter((m) => !why[m]);
  const best: QuadMethod[] = sqForm ? ['root', 'complete'] : C === 0 ? ['gcf'] : perfect ? ['special'] : diff ? ['special', 'cross'] : factorable ? ['cross'] : A === 1 && B % 2 === 0 ? ['complete', 'qf'] : ['qf'];
  return { shown, valid, best, why };
}
/** 左右配對用：可行的方法＋最佳做法一樣才算同一種 */
export function methodsKey(item: Pick<QuadItem, 'poly' | 'form'>): string {
  const m = quadMethods(item);
  // 化簡後首項是不是 1：影響十字交乘要不要排 x 係數卡、乘法公式與配方法的格數（兩邊作答量一樣）
  const [A, B, C] = workPoly(item.poly);
  const D = B * B - 4 * A * C;
  // 判別式：負、0、完全平方數、要化簡的根式、已是最簡根式（公式解、配方法、開平方的步數與格數由這個決定）
  const disc = D < 0 ? 'n' : D === 0 ? 'z' : splitSquare(D)[1] === 1 ? 'q' : splitSquare(D)[0] > 1 ? 's' : 'r';
  // ax²＝b：係數是 1 時開平方／配方法少一步「同除」
  const ax1 = item.form.t === 'ax2' ? (item.form.a === 1 ? '|x1' : '|xa') : '';
  return `${m.shown.join(',')}|${m.valid.join(',')}|${m.best.join(',')}|${A === 1 ? 1 : 'a'}|${B === 0 ? 0 : 'b'}|${disc}${ax1}`;
}

/**
 * 題數統計（單元測試與 docs 用）：一個題型的所有不重複題（polyKey 去重）。
 * 每個式子樣子各抽 draws 次（抽樣估計；測試用 20 萬次與 40 萬次比對結果一樣）。
 * 回傳 polyKey → methodsKey（左右配對要同一個 methodsKey）。
 */
export function quadTypePool(type: QuadType, draws = 200_000): Map<string, string> {
  const pool = new Map<string, string>();
  for (const [[kind, shape]] of TYPE_SHAPES[type]) {
    const rng = mulberry32(hash(0x9001, kind.length, shape.length, shape.charCodeAt(0), shape.charCodeAt(shape.length - 1)));
    for (let i = 0; i < draws; i++) {
      const r = rawItem(kind, shape, rng);
      if (!r) continue;
      const it = { poly: r.poly, form: r.form ?? ({ t: 'std' } as QuadForm) };
      if (quadTypesOf(it).includes(type)) pool.set(polyKey(r.poly), methodsKey(it));
    }
  }
  return pool;
}

/**
 * 全班連線版（worker/quad-live.ts）：一位同學自己的第 index 題（不是左右一對）。
 * 題型照選到的題型一輪一輪出（quadTypeAt，seed 每位同學不同）；avoid 是這位同學做過的題（polyKey），
 * 先試指定的式子樣子、再試同一題型的其他樣子；都撞題才允許重複。
 */
export function quadSoloItem(seed: number, types: readonly QuadType[], index: number, avoid: ReadonlySet<string>): QuadItem {
  const list = normTypes(types);
  if (!list.length) throw new Error('至少要選一種題型');
  const [type, kind0, shape0] = quadShapeAt(list, seed, index);
  const shapes: [QuadKind, string][] = [[kind0, shape0], ...TYPE_SHAPES[type].map(([ks]) => ks).filter(([k, s]) => k !== kind0 || s !== shape0)];
  for (const [kind, shape] of shapes)
    for (let a = 0; a < 40; a++) {
      const it = makeItem(seed, type, kind, shape, 0, index, a);
      if (!avoid.has(it.key)) return it;
    }
  return makeItem(seed, type, kind0, shape0, 0, index, 0);
}
