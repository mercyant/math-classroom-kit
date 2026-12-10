/**
 * 解一元二次方程式・雙人大屏對戰（八上第 4 章；純邏輯，沒有 DOM；src/quad-duel.ts 與單元測試用）。
 *
 * 兩位同學在老師的大觸控螢幕上左右各一半，同時解方程式：先選方法、拖拉計算過程（shared/quad-steps.ts），再把答案卡拖進答案框。
 * 題型（kind）：
 *   factor  因式分解法（4-1）：十字交乘、提公因式（含 ax²＝kx 不可同除 x）、完全平方（重根）、平方差、首項不為 1
 *   sqrt    平方根解法（4-2(1)）：ax²＝b、(x＋p)²＝q、(ax＋b)²＝c，含右邊為負（無解）
 *   formula 配方法／公式解（4-2(2)～(6)）：無理根、首項不為 1、重根、無解
 * 重點（老師選，QUAD_FOCUS）：factor＝因式分解法（4-1）；formula＝配方法／公式解（4-2，含平方根解法）；mix＝兩類都出。
 * 每題另有「可行的方法」與「最佳做法」（quadMethods）。
 * 干擾選項都是常見錯誤：根的正負號、漏掉 ±、漏掉 x＝0、忘了開平方、公式解分母寫 a、判別式 b²＋4ac……
 * 每題保證四個選項的解集合互不相同，而且只有一個是正確的（單元測試逐題代回驗證，防「多重正解」）。
 *
 * 公平：第 i 題左右兩邊同一個重點、同一種題型（shape），但數字不同；整局（兩邊合起來）同一個方程式不重複出現。
 * 可重現：同一個 seed、同一個重點一定得到同一串題目（?seed=）。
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

/* ───────────── 重點與題型 ───────────── */
export type QuadKind = 'factor' | 'sqrt' | 'formula';
export type QuadFocusId = QuadKind | 'mix';
export interface QuadFocus {
  id: QuadFocusId;
  label: string;
  /** 一行例子（LaTeX） */
  example: string;
  /** 課本小節 */
  unit: string;
  note?: string;
}
export const QUAD_FOCUS: QuadFocus[] = [
  { id: 'factor', label: '因式分解法', example: 'x^2-x-6=0', unit: '4-1', note: '提公因式、乘法公式、十字交乘' },
  { id: 'formula', label: '配方法／公式解', example: '2x^2+3x-1=0', unit: '4-2', note: '含開平方、重根、無解' },
  { id: 'mix', label: '混合', example: '', unit: '4-1～4-2', note: '兩類隨機出現' },
];
/** 各重點會出的題型種類（kind） */
const FOCUS_KINDS: Record<QuadFocusId, QuadKind[]> = { factor: ['factor'], sqrt: ['sqrt', 'formula'], formula: ['sqrt', 'formula'], mix: ['factor', 'sqrt', 'formula'] };
export const QUAD_FOCUS_IDS = QUAD_FOCUS.map((f) => f.id);
export const isQuadFocus = (x: unknown): x is QuadFocusId => typeof x === 'string' && (QUAD_FOCUS_IDS as string[]).includes(x);
export const quadFocusById = (id: QuadFocusId) => QUAD_FOCUS.find((f) => f.id === id)!;

/** 各重點的題型（同一個題型＝同樣的步驟與難度；兩邊第 i 題同一個題型）與出現權重 */
const SHAPES: Record<QuadKind, [string, number][]> = {
  factor: [
    ['trinomial', 4],
    ['common0', 2],
    ['commonEq', 2],
    ['square', 2],
    ['diff', 2],
    ['nonmonic', 3],
  ],
  sqrt: [
    ['ax2', 3],
    ['ax2-irr', 2],
    ['shift', 3],
    ['shift-irr', 3],
    ['scaled', 2],
    ['scaled-irr', 1],
    ['sqrt-none', 1],
  ],
  formula: [
    ['irr1', 4],
    ['irrA', 4],
    ['f-double', 1],
    ['f-none', 1],
  ],
};
export const QUAD_SHAPES = SHAPES;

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
        const a = ri(rng, 1, 5),
          b = nz(rng, -12, 12);
        const root = rat(-b, a);
        return { eq: `${polyTex(a, b, 0)}=0`, poly: [a, b, 0], answer: two(rat(0), root), wrong: [one(-b, 0, 0, a), two(rat(0), rat(b, a)), two(rat(0), rat(-a, b))] };
      }
      case 'commonEq': {
        // ax²＝kx：不可兩邊同除 x（會漏掉 x＝0）
        const a = ri(rng, 1, 5),
          k = nz(rng, -12, 12);
        return { eq: `${polyTex(a, 0, 0)}=${polyTex(0, k, 0)}`, poly: [a, -k, 0], form: { t: 'move' }, answer: two(rat(0), rat(k, a)), wrong: [one(k, 0, 0, a), two(rat(0), rat(-k, a)), two(rat(0), rat(a, k))] };
      }
      case 'square': {
        // (px－q)²＝0 展開；p＝1～3
        const p = ri(rng, 1, 3),
          q = nz(rng, -9, 9);
        if (gcd(p, q) !== 1) return null;
        const r = rat(q, p);
        return { eq: `${polyTex(p * p, -2 * p * q, q * q)}=0`, poly: [p * p, -2 * p * q, q * q], answer: double(r), wrong: [double(rat(-q, p)), two(rat(-q, p), r), double(rat(2 * q, p)), double(rat(q))] };
      }
      case 'diff': {
        // kx²－m²＝0，k 是平方數 s²
        const s = ri(rng, 1, 4),
          m = ri(rng, 1, 13);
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
      case 'f-double': {
        // (px＋q)² 展開，p＝1～3
        const p = ri(rng, 1, 3),
          q = nz(rng, -7, 7);
        if (gcd(p, q) !== 1) return null;
        return formulaRaw(`${polyTex(p * p, 2 * p * q, q * q)}=0`, p * p, 2 * p * q, q * q);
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
function makeItem(seed: number, kind: QuadKind, shape: string, side: number, index: number, attempt: number): QuadItem {
  const rng = mulberry32(hash(seed, 0x51ad, index, side, attempt));
  let raw: Raw | null = null;
  for (let i = 0; i < 400 && !raw; i++) raw = rawItem(kind, shape, rng);
  if (!raw) throw new Error(`出不了題：${kind}/${shape}`);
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
  return { key: polyKey(raw.poly), eq: raw.eq, kind, shape, poly: raw.poly, form: raw.form ?? { t: 'std' }, answer: raw.answer, options, correct: options.findIndex((o) => answerKey(o) === key) };
}
/** 移項成 Ax²＋Bx＋C＝0、約去公因數、首項化正：x²＝81 與 6x²＝486 是同一個 key（同一題） */
export function polyKey([A, B, C]: [number, number, number]): string {
  const g = (gcd(gcd(A, B), C) || 1) * (A < 0 ? -1 : 1);
  return `${A / g},${B / g},${C / g}`.replace(/-0\b/g, '0');
}

/** 第 index 題的重點：單一重點固定；混合依 seed 決定（兩邊同一串） */
export function quadKindAt(focus: QuadFocusId, seed: number, index: number): QuadKind {
  const kinds = FOCUS_KINDS[focus];
  if (kinds.length === 1) return kinds[0];
  return kinds[(mulberry32(hash(seed, 0x6d1c, index))() * kinds.length) | 0];
}
/** 第 index 題的題型（兩邊同一個） */
export function quadShapeAt(focus: QuadFocusId, seed: number, index: number): [QuadKind, string] {
  const kind = quadKindAt(focus, seed, index);
  return [kind, weighted(mulberry32(hash(seed, 0x5ea9, index)), SHAPES[kind])];
}

export type QuadSide = 'L' | 'R';
export interface QuadDeck {
  item(side: QuadSide, index: number): QuadItem;
}
/**
 * 一局的題目：依序產生第 0、1、2…對；同一個方程式整局（兩邊合起來）只出一次。
 * 「同一題」用 polyKey 判斷（約分後的係數），所以 x²＝81 與 6x²＝486 算重複。
 * 同一對的左右兩題解也不能相同（避免看對方的答案；兩邊都是「無解」題型時例外），可行的方法與最佳做法要一樣。
 * 指定題型湊不出新題時，兩邊一起改用同一重點的其他題型（仍同題型）；題池用完（約 400 對以後，只有測試掛勾的超長局到得了）才允許和先前的題目重複，但左右仍不同題、不同解。
 */
export function quadDeck(seed: number, focus: QuadFocusId): QuadDeck {
  const pairs: [QuadItem, QuadItem][] = [];
  const used = new Set<string>();
  const next = () => {
    const index = pairs.length;
    const [kind, first] = quadShapeAt(focus, seed, index);
    const shapes = [first, ...SHAPES[kind].map(([s]) => s).filter((s) => s !== first)];
    /** strict：整局不重複＋左右不同解；不 strict：只保證左右不同題、不同解 */
    const pick = (shape: string, side: number, avoid: QuadItem | null, tries: number, strict: boolean) => {
      // 左右：不同題、不同解（無解例外）、而且「可行的方法」與「最佳做法」一樣（公平）
      const bad = (it: QuadItem) =>
        (strict && used.has(it.key)) ||
        (avoid !== null && (it.key === avoid.key || (it.answer.t !== 'none' && answerKey(it.answer) === answerKey(avoid.answer)) || methodsKey(it) !== methodsKey(avoid)));
      for (let attempt = 0; attempt < tries; attempt++) {
        const it = makeItem(seed, kind, shape, side, index, attempt);
        if (!bad(it)) return it;
      }
      return null;
    };
    // 先 60 次（同 seed 可重現、快），不夠再 400 次；都不行才放寬「整局不重複」（只有測試掛勾的超長局到得了，約 400 對以後）
    for (const [tries, strict] of [[60, true], [400, true], [400, false]] as const)
      for (const shape of shapes) {
        const L = pick(shape, 0, null, tries, strict);
        const R = L && pick(shape, 1, L, tries, strict);
        if (L && R) {
          used.add(L.key);
          used.add(R.key);
          pairs.push([L, R]);
          return;
        }
      }
    throw new Error(`出不了題：${kind}`);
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
/** 答對後停多久換下一題（顯示「最佳做法 ★」）；也是每題最少要花的時間：420 秒 ÷ 1.2 秒 ＝ 350 題，在整局不重複驗證過的 400 對以內 */
export const QUAD_ADVANCE_MS = 1200;

export interface QuadDuelSettings {
  focus: QuadFocusId;
  time: number;
  seed: number | null;
  /** 測試用：答錯凍結毫秒（只有 test=1 才有） */
  freeze: number | null;
}
/** 網址參數 → 設定：focus（預設 factor；舊的 sqrt＝formula）、time（180／300／420；test=1 時可 1～420，不超過正式最長局）、seed、freeze（test=1 才有，所有凍結都用它） */
export function quadDuelSettings(params: URLSearchParams): QuadDuelSettings {
  const f = params.get('focus');
  const focus: QuadFocusId = f === 'sqrt' ? 'formula' : isQuadFocus(f) ? f : 'factor';
  const testing = params.get('test') === '1';
  const t = Number(params.get('time'));
  const time = (QUAD_DUEL_TIMES as readonly number[]).includes(t) ? t : testing && Number.isInteger(t) && t >= 1 && t <= 420 ? t : QUAD_DUEL_DEFAULT_TIME;
  const s = params.get('seed');
  const n = Number(s);
  const seed = s !== null && s !== '' && Number.isFinite(n) ? n >>> 0 : null;
  const fz = Number(params.get('freeze'));
  // 凍結最短＝答對換題的間隔（1.2 秒）：420 秒內每邊最多 350 題，在「整局不重複」驗證過的 400 對以內
  const freeze = testing && params.has('freeze') && Number.isInteger(fz) && fz >= 0 && fz <= 10_000 ? Math.max(QUAD_ADVANCE_MS, fz) : null;
  return { focus, time, seed, freeze };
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
 * - (px＋q)²＝r、ax²＝b → 開平方最佳；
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
  const best: QuadMethod[] = sqForm ? ['root'] : C === 0 ? ['gcf'] : perfect ? ['special'] : diff ? ['special', 'cross'] : factorable ? ['cross'] : A === 1 && B % 2 === 0 ? ['complete', 'qf'] : ['qf'];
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
  return `${m.shown.join(',')}|${m.valid.join(',')}|${m.best.join(',')}|${A === 1 ? 1 : 'a'}|${B === 0 ? 0 : 'b'}|${disc}`;
}
