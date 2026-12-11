/**
 * 解一元二次方程式・雙人大屏對戰的「計算過程」（純邏輯，沒有 DOM；src/quad-duel.ts 與單元測試用）。
 *
 * 選了一個可行的方法之後，每個方法是一串「步驟」：每一步是一個式子模板（格子＋文字），
 * 加上一盒數字磚（正確值＋常見錯誤的干擾值）。磚是「複製」的：同一張磚可以拖進好幾格（例如公式解的 b 出現兩次）。
 * 每一步的判定：格子填滿後和 answers 裡的某一組完全一樣才算對（answers 列出所有數學上等價的填法，例如 4·a·c 與 4·c·a）。
 * 同一步裡兩張磚不會有相同的值（相同的值合成一張），所以「填對」只看值，不會有兩張不同的磚都算對。
 *
 * 十字交乘直接用十字交乘對戰的作答區（src/cross-pad.ts），這裡只做出 CrossItem。
 * 最後一步一律是「把答案卡拖進答案框」（四個解集合，沿用 shared/quad-duel.ts 的選項）。
 */
import { crossItemFor, type CrossItem } from './cross';
import { answerSegs, polyTex, rat, ratTex, splitSquare, workPoly, type QuadItem, type QuadMethod, type Rat } from './quad-duel';

/* ───────────── 型別 ───────────── */
export interface QuadTile {
  id: string;
  /** 比較用的值（一樣＝同一張磚） */
  key: string;
  /** 磚上的字：tex 用 KaTeX 排；text 是中文字 */
  tex?: string;
  text?: string;
  /** 答案卡（解集合）：畫面用 answerSegs 排 */
  answer?: number;
  /** 是負數（放進「＋□」的格子時畫面自動加括號） */
  neg?: boolean;
  /** 數值（根號磚是近似值；判定「等價寫法」用） */
  v?: number;
}
/** 式子模板的一段 */
export type StepSeg = { tex: string } | { text: string } | { slot: string; paren?: boolean } | { frac: [StepSeg[], StepSeg[]] } | { sqrt: StepSeg[] };
export interface QuadStep {
  id: string;
  /** 這一步在做什麼（中文） */
  title: string;
  segs: StepSeg[];
  slots: string[];
  tiles: QuadTile[];
  /** 可以接受的填法（格子 → 磚的 key） */
  answers: Record<string, string>[];
  /** 做對之後留在畫面上的這一行（LaTeX） */
  done: string;
  /** 最後一步（拖答案卡） */
  final?: boolean;
}
export interface QuadPlan {
  method: QuadMethod;
  /** 開始前自動寫出的整理（移項、同除） */
  prelude: string[];
  steps: QuadStep[];
  /** 十字交乘：先在十字圖上做出因式，再接 steps（只有答案那一步） */
  cross?: CrossItem;
  /** 十字交乘做完後寫出的那一行 */
  crossDone?: string;
}

/* ───────────── 小工具 ───────────── */
const gcd = (a: number, b: number): number => {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
};
const isSquare = (n: number) => n >= 0 && Number.isInteger(Math.sqrt(n));
const rk = (x: Rat) => `n:${x.n}/${x.d}`;
const sub = (x: Rat, y: Rat) => rat(x.n * y.d - y.n * x.d, x.d * y.d);
const mul = (x: Rat, y: Rat) => rat(x.n * y.n, x.d * y.d);
const neg = (x: Rat) => rat(-x.n, x.d);
const add = (x: Rat, y: Rat) => rat(x.n * y.d + y.n * x.d, x.d * y.d);
const isZero = (x: Rat) => x.n === 0;
/** 兩個值（可能相同）和 Ax²＋Bx＋C＝0 的實數根一樣（數值比較） */
function sameRoots(xs: number[], A: number, B: number, C: number): boolean {
  const D = B * B - 4 * A * C;
  if (D < 0) return false;
  const rs = D === 0 ? [-B / (2 * A)] : [(-B - Math.sqrt(D)) / (2 * A), (-B + Math.sqrt(D)) / (2 * A)];
  const got = [...new Set(xs.map((x) => Math.round(x * 1e9)))].sort((a, b) => a - b);
  const want = rs.map((x) => Math.round(x * 1e9)).sort((a, b) => a - b);
  return got.length === want.length && got.every((x, i) => Math.abs(x - want[i]) <= 1);
}
/** 數字磚 */
const numTile = (x: Rat): Omit<QuadTile, 'id'> => ({ key: rk(x), tex: ratTex(x), neg: x.n < 0, v: x.n / x.d });
const n = (v: number) => numTile(rat(v));
/** 根號磚 s√r（r＝1 是整數） */
function surd(s: number, r: number): Omit<QuadTile, 'id'> {
  if (r === 1) return n(s);
  return { key: `s:${s},${r}`, tex: `${s === 1 ? '' : s}\\sqrt{${r}}`, v: s * Math.sqrt(r) };
}
/** √m 化成最簡（m ≥ 0 整數） */
function sqrtTile(m: number): Omit<QuadTile, 'id'> {
  if (m === 0) return n(0);
  const [s, r] = splitSquare(m);
  return surd(s, r);
}
const word = (text: string): Omit<QuadTile, 'id'> => ({ key: `w:${text}`, text });

/** 可重現的洗牌（每一步自己的種子） */
function mulberry(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function strHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
/**
 * 做出一步：正確的磚放前面，干擾磚接在後面；同值合併、最多 max 張，洗牌後編號 t0、t1…
 */
function step(
  salt: string,
  id: string,
  title: string,
  segs: StepSeg[],
  right: Record<string, Omit<QuadTile, 'id'>>,
  wrong: Omit<QuadTile, 'id'>[],
  done: string,
  opts: { alt?: Record<string, Omit<QuadTile, 'id'>>[]; max?: number; equiv?: (v: Record<string, number>) => boolean } = {},
): QuadStep {
  const max = opts.max ?? 6;
  const tiles: Omit<QuadTile, 'id'>[] = [];
  const seen = new Set<string>();
  const add = (t: Omit<QuadTile, 'id'>) => {
    if (!seen.has(t.key)) {
      seen.add(t.key);
      tiles.push(t);
    }
  };
  Object.values(right).forEach(add);
  for (const a of opts.alt || []) Object.values(a).forEach(add);
  for (const w of wrong) if (tiles.length < Math.max(max, seen.size)) add(w);
  // 干擾磚不夠（數值重複合併了）：補小整數，至少 5 張
  if (Object.values(right).every((t) => t.key.startsWith('n:'))) for (let k = 1; tiles.length < Math.min(5, max) && k <= 30; k++) (add(n(k)), tiles.length < 5 && add(n(-k)));
  const rnd = mulberry(strHash(`${salt}|${id}`));
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  const slots = Object.keys(right);
  const answers = [right, ...(opts.alt || [])].map((a) => Object.fromEntries(Object.entries(a).map(([k, t]) => [k, t.key])));
  // 等價寫法（例如 x＝(2±2)/2 和約分後的 (1±1)/1）：把盒子裡的磚全部試一遍，數值上成立的也接受
  if (opts.equiv) {
    const num = tiles.filter((t) => t.v !== undefined);
    const idx = slots.map(() => 0);
    while (num.length) {
      const vals = Object.fromEntries(slots.map((sl, i) => [sl, num[idx[i]].v!]));
      if (opts.equiv(vals)) answers.push(Object.fromEntries(slots.map((sl, i) => [sl, num[idx[i]].key])));
      let i = 0;
      while (i < idx.length && ++idx[i] === num.length) idx[i++] = 0;
      if (i === idx.length) break;
    }
  }
  // 去掉重複的接受組合（例如 a＝c 時，對調後一樣）
  const uniq = [...new Map(answers.map((a) => [JSON.stringify(a), a])).values()];
  return { id, title, segs, slots, tiles: tiles.map((t, i) => ({ id: `t${i}`, ...t })), answers: uniq, done };
}
const T = (tex: string): StepSeg => ({ tex });
const S = (slot: string, paren = false): StepSeg => ({ slot, paren });
/** 係數格：係數是 1 時直接寫 x（不用拖） */
const coefSegs = (slot: string, c: number): StepSeg[] => (c === 1 ? [T('x')] : [S(slot), T('x')]);
const signedTex = (x: Rat) => (x.n < 0 ? ratTex(x) : `+${ratTex(x)}`);
/** ＋bx（b＝±1 只寫 ±x） */
const xTerm = (b: Rat) => (b.n === b.d ? '+x' : b.n === -b.d ? '-x' : `${signedTex(b)}x`);
/** x＋h（h 是有理數；0 就只有 x） */
const xPlus = (h: Rat) => (isZero(h) ? 'x' : `x${signedTex(h)}`);
/** 一次式 ax＋b 的 LaTeX */
const lin = (a: number, b: number) => polyTex(0, a, b);

/* ───────────── 每個方法的步驟 ───────────── */
/** 開始前的整理：題目不是 Ax²＋Bx＋C＝0（約分後）的樣子，就先寫出整理後的式子 */
function prelude(item: QuadItem, needStd: boolean): string[] {
  const [A, B, C] = workPoly(item.poly);
  const std = `${polyTex(A, B, C)}=0`;
  if (!needStd) return [];
  const [a0, b0, c0] = item.poly;
  const g = Math.abs(gcd(gcd(a0, b0), c0));
  if (item.form.t === 'std' && g === 1) return [];
  if (item.form.t === 'std') return [`\\text{兩邊同除以 }${g}\\text{：}${std}`];
  if (item.form.t === 'move') return [`\\text{移項：}${polyTex(a0, b0, c0)}=0`, ...(g === 1 ? [] : [`\\text{兩邊同除以 }${g}\\text{：}${std}`])];
  return [`\\text{${item.form.t === 'sq' ? '展開、' : ''}移項整理：}${std}`];
}

function gcfPlan(item: QuadItem, salt: string): QuadStep[] {
  const [A, B] = workPoly(item.poly);
  const segs: StepSeg[] = [T('x('), ...coefSegs('p', A), T('+'), S('q', true), T(')=0')];
  const right: Record<string, Omit<QuadTile, 'id'>> = A === 1 ? { q: n(B) } : { p: n(A), q: n(B) };
  return [step(salt, 'gcf1', '提出 x', segs, right, [n(-B), n(B + A), n(1), n(-A), n(A * B), n(2 * B)], `x(${lin(A, B)})=0`)];
}

function specialPlan(item: QuadItem, salt: string): QuadStep[] {
  const [A, B, C] = workPoly(item.poly);
  const p = Math.sqrt(A);
  const F_PLUS = { key: 'f:plus', tex: '(a+b)^2=a^2+2ab+b^2' };
  const F_MINUS = { key: 'f:minus', tex: '(a-b)^2=a^2-2ab+b^2' };
  const F_DIFF = { key: 'f:diff', tex: '(a+b)(a-b)=a^2-b^2' };
  const kind = B === 0 ? F_DIFF : B > 0 ? F_PLUS : F_MINUS;
  const steps = [step(salt, 'sp1', '選出要用的乘法公式', [T('\\text{用 }'), S('f'), T('\\text{ 分解}')], { f: kind }, [F_PLUS, F_MINUS, F_DIFF], `\\text{用 }${kind.tex}`)];
  if (B === 0) {
    const m = Math.sqrt(-C);
    const segs: StepSeg[] = [T('('), ...coefSegs('p1', p), T('+'), S('m1', true), T(')('), ...coefSegs('p2', p), T('-'), S('m2', true), T(')=0')];
    const right: Record<string, Omit<QuadTile, 'id'>> = p === 1 ? { m1: n(m), m2: n(m) } : { p1: n(p), m1: n(m), p2: n(p), m2: n(m) };
    // b 填 －m 也對：(px＋(－m))(px－(－m))＝(px－m)(px＋m)
    const swapped: Record<string, Omit<QuadTile, 'id'>> = p === 1 ? { m1: n(-m), m2: n(-m) } : { p1: n(p), m1: n(-m), p2: n(p), m2: n(-m) };
    steps.push(step(salt, 'sp2', '寫成 (a＋b)(a－b)', segs, right, [n(-C), n(A), n(2 * m), n(m + 1), n(p + 1), n(m * p)], `(${lin(p, m)})(${lin(p, -m)})=0`, { alt: [swapped] }));
  } else {
    const q = B / (2 * p); // 有號
    const segs: StepSeg[] = [T('('), ...coefSegs('p', p), T(q > 0 ? '+' : '-'), S('q'), T(')^2=0')];
    const right: Record<string, Omit<QuadTile, 'id'>> = p === 1 ? { q: n(Math.abs(q)) } : { p: n(p), q: n(Math.abs(q)) };
    steps.push(step(salt, 'sp2', `寫成 (a${q > 0 ? '＋' : '－'}b)²`, segs, right, [n(C), n(Math.abs(B)), n(A), n(2 * Math.abs(q)), n(Math.abs(q) + 1), n(p + 1)], `(${lin(p, q)})^2=0`));
  }
  return steps;
}

/** 整數分解 A x²＋Bx＋C＝(px＋q)(rx＋s)，p、r > 0 */
export function integerFactors(A: number, B: number, C: number): [number, number, number, number] | null {
  for (let p = 1; p <= A; p++) {
    if (A % p) continue;
    const r = A / p;
    for (let q = -Math.abs(C) - 1; q <= Math.abs(C) + 1; q++) {
      if (C === 0 ? q !== 0 : q === 0 || C % q) continue;
      const s = C === 0 ? B / p : C / q;
      if (!Number.isInteger(s)) continue;
      if (p * s + q * r === B && q * s === C) return [p, q, r, s];
    }
  }
  return null;
}

function completePlan(item: QuadItem, salt: string): { pre: string[]; steps: QuadStep[] } {
  const [A, B, C] = workPoly(item.poly);
  const b = rat(B, A),
    c = rat(C, A);
  const pre = A === 1 ? [] : [`\\text{兩邊同除以 }${A}\\text{：}x^2${isZero(b) ? '' : xTerm(b)}${isZero(c) ? '' : signedTex(c)}=0`];
  const NO = word('無解'),
    TWO = word('有兩個解'),
    DBL = word('只有一個解（重根）');
  const rhs0 = neg(c);
  if (isZero(b)) {
    // x²＝−c
    const steps = [step(salt, 'cs0', '把常數項移到右邊', [T('x^2='), S('k')], { k: numTile(rhs0) }, [numTile(c), numTile(mul(rhs0, rat(2))), n(0), numTile(mul(rhs0, rhs0))], `x^2=${ratTex(rhs0)}`)];
    if (rhs0.n < 0) steps.push(step(salt, 'cs4', '平方不會是負數', [T(`x^2=${ratTex(rhs0)}\\text{，所以方程式 }`), S('w')], { w: NO }, [TWO, DBL], `\\text{平方不會是負數，無解}`));
    return { pre, steps };
  }
  const h = rat(b.n, b.d * 2);
  const h2 = mul(h, h);
  const k = sub(h2, c);
  const lhs = `x^2${xTerm(b)}`;
  const rhsTex = isZero(rhs0) ? '' : `${ratTex(rhs0)}+`;
  const steps: QuadStep[] = [
    step(
      salt,
      'cs1',
      '兩邊同加（一次項係數的一半）²',
      [T(`${lhs}+`), S('s1'), T(`=${rhsTex}`), S('s2')],
      { s1: numTile(h2), s2: numTile(h2) },
      [numTile(h), numTile(b), numTile(mul(b, b)), numTile(neg(h2)), numTile(mul(h2, rat(2)))],
      `${lhs}+${ratTex(h2)}=${rhsTex}${ratTex(h2)}`,
    ),
    step(salt, 'cs2', '左邊寫成完全平方', [T('(x+'), S('h', true), T(')^2='), S('k')], { h: numTile(h), k: numTile(k) }, [numTile(neg(h)), numTile(b), numTile(h2), numTile(neg(k)), numTile(add(h2, c))], `(${xPlus(h)})^2=${ratTex(k)}`),
  ];
  if (k.n < 0) steps.push(step(salt, 'cs4', '平方不會是負數', [T(`(${xPlus(h)})^2=${ratTex(k)}\\text{，所以方程式 }`), S('w')], { w: NO }, [TWO, DBL], `\\text{平方不會是負數，無解}`));
  else if (k.n === 0) steps.push(step(salt, 'cs3', '開平方', [T('x+'), S('h', true), T('=0')], { h: numTile(h) }, [numTile(neg(h)), numTile(b), numTile(h2)], `${xPlus(h)}=0`));
  else steps.push(step(salt, 'cs3', '兩邊開平方', [T('x+'), S('h', true), T('=\\pm'), { sqrt: [S('k')] }], { h: numTile(h), k: numTile(k) }, [numTile(neg(h)), numTile(h2), numTile(neg(k)), numTile(b)], `${xPlus(h)}=\\pm\\sqrt{${ratTex(k)}}`));
  return { pre, steps };
}

function qfPlan(item: QuadItem, salt: string): QuadStep[] {
  const [A, B, C] = workPoly(item.poly);
  const D = B * B - 4 * A * C;
  const par = (s: string): StepSeg[] => [T('('), S(s), T(')')];
  const disc: StepSeg[] = [T('('), S('b2'), T(')^2'), T('-4\\cdot'), ...par('a1'), T('\\cdot'), ...par('c1')];
  const p = (v: number) => (v < 0 ? `(${v})` : `${v}`);
  const discTex = `${p(B)}^2-4\\cdot${p(A)}\\cdot${p(C)}`;
  // 判定看「代進去的式子」：b² 那一格填 b 或 −b（平方一樣）、4ac 兩格的乘積是 ac（a、c 對調也行）
  const discOk = (v: Record<string, number>) => Math.abs(v.b2) === Math.abs(B) && v.a1 * v.c1 === A * C;
  // 判別式小於 0：先把 a、b、c 代進 b²－4ac（不寫出根號裡是負數的 x＝…）
  const qf1 =
    D < 0
      ? step(salt, 'qf1', '把 a、b、c 代進 b²－4ac', [T('b^2-4ac='), ...disc], { b2: n(B), a1: n(A), c1: n(C) }, [n(-A), n(-C), n(2 * A), n(B * B), n(D)], `b^2-4ac=${discTex}`, { max: 7, equiv: discOk })
      : step(
          salt,
          'qf1',
          '把 a、b、c 代進公式',
          [T('x='), { frac: [[T('-'), ...par('b1'), T('\\pm'), { sqrt: disc }], [T('2\\cdot'), ...par('a2')]] }],
          { b1: n(B), b2: n(B), a1: n(A), c1: n(C), a2: n(A) },
          [n(-B), n(-A), n(-C), n(2 * A), n(B * B)],
          `x=\\frac{-${p(B)}\\pm\\sqrt{${discTex}}}{2\\cdot${p(A)}}`,
          { max: 7, equiv: (v) => v.b1 === B && v.a2 === A && discOk(v) },
        );
  const steps: QuadStep[] = [
    qf1,
    step(salt, 'qf2', '算出 b²－4ac', [T('b^2-4ac='), S('d')], { d: n(D) }, [n(B * B + 4 * A * C), n(-D), n(B * B - A * C), n(B * B - 2 * A * C), n(D + 1)], `b^2-4ac=${D}`),
  ];
  const NO = word('無解'),
    TWO = word('有兩個解'),
    DBL = word('只有一個解（重根）');
  if (D < 0) {
    steps.push(step(salt, 'qf5', '判別式小於 0', [T(`b^2-4ac=${D}<0\\text{，所以方程式 }`), S('w')], { w: NO }, [TWO, DBL], `\\text{判別式小於 0，無解}`));
    return steps;
  }
  if (D === 0) {
    const x = rat(-B, 2 * A);
    steps.push(step(salt, 'qf5', '判別式是 0：重根', [{ tex: 'x=\\frac{-b}{2a}=' }, S('x')], { x: numTile(x) }, [numTile(rat(B, 2 * A)), numTile(rat(-B, A)), numTile(rat(-2 * A, B)), numTile(rat(B))], `x=${ratTex(x)}`));
    return steps;
  }
  const [s, r] = splitSquare(D);
  if (s !== 1 || r === 1) {
    // √D 化成最簡（完全平方數就是整數）
    const segs3: StepSeg[] = r === 1 ? [T(`\\sqrt{${D}}=`), S('s')] : [T(`\\sqrt{${D}}=`), S('s'), { sqrt: [S('r')] }];
    const right3: Record<string, Omit<QuadTile, 'id'>> = r === 1 ? { s: n(s) } : { s: n(s), r: n(r) };
    steps.push(step(salt, 'qf3', r === 1 ? '算出 √(b²－4ac)' : '把 √(b²－4ac) 化成最簡根式', segs3, right3, [n(D), n(s * s), n(2 * s), n(r * s), n(s + 1), n(Math.floor(D / 2))], `\\sqrt{${D}}=${r === 1 ? s : `${s}\\sqrt{${r}}`}`));
  }
  const root = r === 1 ? '' : `\\sqrt{${r}}`;
  const top: StepSeg[] = r === 1 ? [S('nb'), T('\\pm'), S('s')] : s === 1 ? [S('nb'), T(`\\pm\\sqrt{${r}}`)] : [S('nb'), T('\\pm'), S('s'), T(root)];
  const right4: Record<string, Omit<QuadTile, 'id'>> = r !== 1 && s === 1 ? { nb: n(-B), den: n(2 * A) } : { nb: n(-B), s: n(s), den: n(2 * A) };
  steps.push(
    step(salt, 'qf4', '寫出 x', [T('x='), { frac: [top, [S('den')]] }], right4, [n(B), n(A), n(4 * A), n(D), n(2 * B), n(s + 1)], `x=\\frac{${-B}\\pm${r === 1 ? s : `${s === 1 ? '' : s}${root}`}}{${2 * A}}`, {
      // 約分後、分母或係數帶負號的寫法也算（解一樣就對）
      equiv: (v) => v.den !== 0 && (v.s ?? 1) !== 0 && sameRoots([(v.nb - (v.s ?? 1) * Math.sqrt(r)) / v.den, (v.nb + (v.s ?? 1) * Math.sqrt(r)) / v.den], A, B, C),
    }),
  );
  return steps;
}

function rootPlan(item: QuadItem, salt: string): QuadStep[] {
  const NO = word('無解'),
    TWO = word('有兩個解'),
    DBL = word('只有一個解（重根）');
  if (item.form.t === 'ax2') {
    const { a, b } = item.form;
    const m = rat(b, a);
    // x²＝b（係數已經是 1）：不用同除，直接開平方
    const steps: QuadStep[] = a === 1 && b > 0 ? [] : [step(salt, 'rt1', '兩邊同除以 x² 的係數', [T('x^2='), S('m')], { m: numTile(m) }, [n(b), n(b - a), n(a * b), numTile(rat(a, b)), numTile(neg(m))], `x^2=${ratTex(m)}`)];
    const mv = m.n / m.d;
    if (Number.isInteger(mv) && mv > 0)
      steps.push(step(salt, 'rt2', '兩邊開平方（化成最簡）', [T('x=\\pm'), S('r')], { r: sqrtTile(mv) }, [n(mv), n(Math.floor(mv / 2) || 2), sqrtTile(b), surd(1, mv + 1 === 4 ? 6 : mv + 1), n(mv * 2)], `x=\\pm${sqrtTile(mv).tex}`));
    return steps;
  }
  if (item.form.t !== 'sq') throw new Error('不能開平方');
  const { a, b, c } = item.form;
  if (c < 0) return [step(salt, 'rt9', '平方不會是負數', [T(`(${lin(a, b)})^2=${c}\\text{，所以方程式 }`), S('w')], { w: NO }, [TWO, DBL], `\\text{平方不會是負數，無解}`)];
  const segs: StepSeg[] = [...coefSegs('a', a), T('+'), S('b', true), T('=\\pm'), { sqrt: [S('c')] }];
  const right: Record<string, Omit<QuadTile, 'id'>> = a === 1 ? { b: n(b), c: n(c) } : { a: n(a), b: n(b), c: n(c) };
  const steps = [step(salt, 'rt1', '兩邊開平方', segs, right, [n(-b), n(-c), n(a * a), n(c * c), n(b * b)], `${lin(a, b)}=\\pm\\sqrt{${c}}`)];
  const rt = sqrtTile(c);
  const top: StepSeg[] = [S('nb'), T('\\pm'), S('rt')];
  const segs2: StepSeg[] = a === 1 ? [T('x='), ...top] : [T('x='), { frac: [top, [S('den')]] }];
  const right2: Record<string, Omit<QuadTile, 'id'>> = a === 1 ? { nb: n(-b), rt } : { nb: n(-b), rt, den: n(a) };
  const [s0, r0] = splitSquare(c);
  steps.push(
    step(salt, 'rt2', '移項，√ 化成最簡', segs2, right2, [n(b), n(c), surd(1, c === 2 ? 3 : 2), n(2 * a), n(a * a), r0 === 1 ? n(s0 + 1) : surd(s0 + 1, r0)].filter((t) => t.key !== rt.key), `x=${a === 1 ? '' : '\\frac{'}${-b}\\pm${rt.tex}${a === 1 ? '' : `}{${a}}`}`, {
      equiv: (v) => (v.den ?? 1) !== 0 && v.rt > 0 && sameRoots([(v.nb - v.rt) / (v.den ?? 1), (v.nb + v.rt) / (v.den ?? 1)], ...workPoly(item.poly)),
    }),
  );
  return steps;
}

/** 最後一步：把答案卡拖進答案框（四個解集合，沿用題目的選項） */
export function answerStep(item: QuadItem): QuadStep {
  const tiles: QuadTile[] = item.options.map((_, i) => ({ id: `t${i}`, key: `a:${i}`, answer: i }));
  return {
    id: 'ans',
    title: '把答案卡拖進答案框',
    segs: [S('ans')],
    slots: ['ans'],
    tiles,
    answers: [{ ans: `a:${item.correct}` }],
    done: answerSegs(item.answer)
      .map((x) => ('tex' in x ? x.tex : `\\text{${x.text}}`))
      .join(''),
    final: true,
  };
}

/** 選了某個（可行的）方法之後的整套步驟（不含最後的答案步驟） */
export function quadPlan(item: QuadItem, method: QuadMethod): QuadPlan {
  const salt = `${item.key}|${item.eq}|${method}`;
  const [A, B, C] = workPoly(item.poly);
  switch (method) {
    case 'gcf':
      return { method, prelude: prelude(item, true), steps: gcfPlan(item, salt) };
    case 'special':
      return { method, prelude: prelude(item, true), steps: specialPlan(item, salt) };
    case 'cross': {
      const f = integerFactors(A, B, C);
      if (!f) throw new Error('不能十字交乘');
      const [p, q, r, s] = f;
      return { method, prelude: prelude(item, true), steps: [], cross: crossItemFor(strHash(salt), p, q, r, s), crossDone: `(${lin(p, q)})(${lin(r, s)})=0` };
    }
    case 'complete': {
      // 題目已經是「(px＋q)²＝r」或「ax²＝b」：配方法就直接從原式開平方，不再同除、展開、重新配方（老師 2026-12-11）
      if (item.form.t === 'sq' || item.form.t === 'ax2') return { method, prelude: [], steps: rootPlan(item, salt) };
      const { pre, steps } = completePlan(item, salt);
      return { method, prelude: [...prelude(item, true), ...pre], steps };
    }
    case 'qf':
      return { method, prelude: prelude(item, true), steps: qfPlan(item, salt) };
    case 'root':
      return { method, prelude: [], steps: rootPlan(item, salt) };
  }
}

/**
 * 判定一步：完全符合某一組 answers 就是對的；否則回傳錯的格子（和最接近的那一組比）。
 * fill：格子 → 磚的 key（空格是 null）。
 */
export function judgeStep(st: QuadStep, fill: Record<string, string | null>): { ok: boolean; wrong: string[] } {
  let best: string[] | null = null;
  for (const a of st.answers) {
    const wrong = st.slots.filter((s) => fill[s] !== a[s]);
    if (!best || wrong.length < best.length) best = wrong;
  }
  return { ok: best!.length === 0, wrong: best! };
}
