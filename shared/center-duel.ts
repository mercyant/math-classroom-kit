/**
 * 三角形的三心（內心、外心、重心）・雙人大屏對戰（純邏輯，沒有 DOM；src/center-duel.ts 用、單元測試用）。
 *
 * 九年級「三角形的三心」：定義與等距性質、位置判斷、重心分中線 2:1 與面積六等分、
 * 直角三角形外心在斜邊中點、內切圓半徑 r = 2A ÷ 周長、∠BIC = 90° + ∠A/2、∠BOC = 2∠A（銳角）、正三角形三心重合。
 *
 * 公平：第 i 題兩邊一定是同一種題型（同一個產生器、同一個子題型），數字或敘述不同。
 * 不重複：整局（左右兩邊合起來）每一題只出一次；某題型出不出新題時，那一對改用別的題型（兩邊一起換）。
 * 可重現：同一個 seed、同一個重點一定得到同一串配對。
 */

export type CenterFocusId = 'mix' | 'concept' | 'calc';
export const CENTER_FOCUS: { id: CenterFocusId; label: string; note: string }[] = [
  { id: 'mix', label: '綜合', note: '觀念＋計算混合' },
  { id: 'concept', label: '觀念', note: '定義、等距、位置判斷、重心面積' },
  { id: 'calc', label: '計算', note: '重心 2:1、內切圓、外接圓、角度' },
];
export const isCenterFocus = (x: unknown): x is CenterFocusId =>
  x === 'mix' || x === 'concept' || x === 'calc';

export interface CenterItem {
  /** 整局不重複的鍵 */
  key: string;
  /** 題型（兩邊同一種） */
  type: string;
  /** 題目文字（純文字，可含 △ ∠ ° 等符號） */
  prompt: string;
  /** SVG 圖（可無） */
  figure: string;
  choices: string[];
  /** 正確選項的索引 */
  answer: number;
}

/* ── 亂數 ── */
export function centerRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const int = (r: Rng, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
function shuffle<T>(r: Rng, xs: T[]): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** 數字 → 文字（.5 寫成小數） */
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/**
 * 組選項：正確答案＋錯誤選項（去掉重複、和答案相同、非正數的），不夠時用 extra 補。
 * 回傳的選項一定互不相同、恰好 count 個、正確答案恰好一個。
 */
function numericChoices(
  r: Rng,
  correct: number,
  wrongs: number[],
  unit = '',
  count = 4,
): { choices: string[]; answer: number } {
  const seen = new Set<string>([fmt(correct)]);
  const ws: string[] = [];
  const add = (n: number) => {
    if (!(n > 0) || !Number.isFinite(n)) return;
    const s = fmt(n);
    if (seen.has(s)) return;
    seen.add(s);
    ws.push(s);
  };
  for (const w of wrongs) if (ws.length < count - 1) add(w);
  for (let d = 1; ws.length < count - 1 && d < 200; d++) {
    add(correct + d);
    if (ws.length < count - 1) add(correct - d);
  }
  const all = shuffle(r, [fmt(correct), ...ws.slice(0, count - 1)]);
  return { choices: all.map((s) => s + unit), answer: all.indexOf(fmt(correct)) };
}
function textChoices(
  r: Rng,
  correct: string,
  wrongs: string[],
): { choices: string[]; answer: number } {
  const all = shuffle(r, [correct, ...wrongs.filter((w) => w !== correct)]);
  return { choices: all, answer: all.indexOf(correct) };
}

/* ── SVG 圖 ── */
type P = [number, number];
const dist = (p: P, q: P) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const mid = (p: P, q: P): P => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
function incenter(A: P, B: P, C: P): { c: P; r: number } {
  const a = dist(B, C),
    b = dist(C, A),
    c = dist(A, B);
  const s = a + b + c;
  const I: P = [(a * A[0] + b * B[0] + c * C[0]) / s, (a * A[1] + b * B[1] + c * C[1]) / s];
  const area = Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])) / 2;
  return { c: I, r: (2 * area) / s };
}
function circumcenter(A: P, B: P, C: P): { c: P; r: number } {
  const d = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1]));
  const sq = (p: P) => p[0] * p[0] + p[1] * p[1];
  const ux = (sq(A) * (B[1] - C[1]) + sq(B) * (C[1] - A[1]) + sq(C) * (A[1] - B[1])) / d;
  const uy = (sq(A) * (C[0] - B[0]) + sq(B) * (A[0] - C[0]) + sq(C) * (B[0] - A[0])) / d;
  const O: P = [ux, uy];
  return { c: O, r: dist(O, A) };
}
interface FigOpts {
  incircle?: boolean;
  circumcircle?: boolean;
  /** 畫哪些中線：'A'、'B'、'C' */
  medians?: string;
  /** 標出重心 G */
  centroid?: boolean;
  /** 從某個心連到哪些頂點，例如 { name: 'I', to: 'BC' } */
  spokes?: { name: string; to: string; at: 'in' | 'circ' };
  /** 直角記號在哪個頂點 */
  right?: 'A' | 'B' | 'C';
  /** 邊上的數字：{ AB: '10' } */
  sides?: Record<string, string>;
  /** 中點標名：{ BC: 'D' } */
  mids?: Record<string, string>;
  /** 心的點標名 */
  centerLabel?: { name: string; at: 'in' | 'circ' };
}
/** 三角形（世界座標，y 向上）→ SVG，縮放到 360×240 的框內 */
export function triangleSvg(pts: { A: P; B: P; C: P }, o: FigOpts = {}): string {
  const { A, B, C } = pts;
  const V: Record<string, P> = { A, B, C };
  const inc = incenter(A, B, C);
  const circ = circumcenter(A, B, C);
  // 外框：三頂點（＋外接圓）
  const xs = [A[0], B[0], C[0]],
    ys = [A[1], B[1], C[1]];
  if (o.circumcircle)
    (xs.push(circ.c[0] - circ.r, circ.c[0] + circ.r),
      ys.push(circ.c[1] - circ.r, circ.c[1] + circ.r));
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const W = 400,
    H = 260,
    pad = 34;
  const k = Math.min((W - 2 * pad) / (maxX - minX || 1), (H - 2 * pad) / (maxY - minY || 1));
  const ox = (W - k * (maxX - minX)) / 2,
    oy = (H - k * (maxY - minY)) / 2;
  const T = (p: P): P => [ox + k * (p[0] - minX), H - (oy + k * (p[1] - minY))];
  const f = (n: number) => n.toFixed(1);
  const G: P = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
  const parts: string[] = [];
  const line = (p: P, q: P, cls = 'f-line') => {
    const [x1, y1] = T(p),
      [x2, y2] = T(q);
    parts.push(`<line class="${cls}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`);
  };
  const label = (p: P, text: string, away: P, cls = 'f-label') => {
    const [x, y] = T(p),
      [ax, ay] = T(away);
    let dx = x - ax,
      dy = y - ay;
    const n = Math.hypot(dx, dy) || 1;
    dx /= n;
    dy /= n;
    parts.push(
      `<text class="${cls}" x="${f(x + dx * 18)}" y="${f(y + dy * 18 + 7)}" text-anchor="middle">${text}</text>`,
    );
  };
  const dot = (p: P, cls = 'f-dot') => {
    const [x, y] = T(p);
    parts.push(`<circle class="${cls}" cx="${f(x)}" cy="${f(y)}" r="5"/>`);
  };
  if (o.circumcircle) {
    const [cx, cy] = T(circ.c);
    parts.push(`<circle class="f-circ" cx="${f(cx)}" cy="${f(cy)}" r="${f(circ.r * k)}"/>`);
  }
  const [a1, a2] = [T(A), T(B)],
    a3 = T(C);
  parts.push(
    `<polygon class="f-tri" points="${[a1, a2, a3].map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}"/>`,
  );
  // 內切圓畫在三角形上面（三角形有底色）
  if (o.incircle) {
    const [cx, cy] = T(inc.c);
    parts.push(`<circle class="f-circ" cx="${f(cx)}" cy="${f(cy)}" r="${f(inc.r * k)}"/>`);
  }
  if (o.right) {
    const v = V[o.right];
    const others = 'ABC'
      .replace(o.right, '')
      .split('')
      .map((x) => V[x]);
    const s = 14 / k;
    const u = others.map((q) => {
      const d = dist(v, q);
      return [(q[0] - v[0]) / d, (q[1] - v[1]) / d] as P;
    });
    const p1: P = [v[0] + u[0][0] * s, v[1] + u[0][1] * s],
      p3: P = [v[0] + u[1][0] * s, v[1] + u[1][1] * s],
      p2: P = [p1[0] + u[1][0] * s, p1[1] + u[1][1] * s];
    const pts2 = [p1, p2, p3].map(T);
    parts.push(
      `<polyline class="f-thin" points="${pts2.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}"/>`,
    );
  }
  for (const m of o.medians ?? '') {
    const others = 'ABC'
      .replace(m, '')
      .split('')
      .map((x) => V[x]);
    line(V[m], mid(others[0], others[1]), 'f-med');
  }
  for (const [side, name] of Object.entries(o.mids ?? {})) {
    const p = mid(V[side[0]], V[side[1]]);
    dot(p, 'f-dot small');
    const opp = 'ABC'.replace(side[0], '').replace(side[1], '');
    label(p, name, V[opp]);
  }
  if (o.spokes) {
    const c = o.spokes.at === 'in' ? inc.c : circ.c;
    for (const v of o.spokes.to) line(c, V[v], 'f-med');
  }
  if (o.centroid) {
    dot(G);
    label(G, 'G', mid(A, B), 'f-label center');
  }
  if (o.centerLabel) {
    const c = o.centerLabel.at === 'in' ? inc.c : circ.c;
    dot(c);
    // 標在離重心較遠的方向（和重心重合時標在右下）
    const away: P = dist(c, G) > 1e-6 * (k ? 1 / k : 1) ? G : [c[0] - 1, c[1] + 1];
    label(c, o.centerLabel.name, away, 'f-label center');
  }
  for (const [side, text] of Object.entries(o.sides ?? {})) {
    const p = mid(V[side[0]], V[side[1]]);
    const opp = 'ABC'.replace(side[0], '').replace(side[1], '');
    label(p, text, V[opp], 'f-label num');
  }
  for (const v of 'ABC') label(V[v], v, G);
  return `<svg class="cd-fig" viewBox="0 0 ${W} ${H}" role="img" aria-label="三角形示意圖">${parts.join('')}</svg>`;
}

/* ── 題型產生器 ── */
interface Raw {
  key: string;
  prompt: string;
  figure?: string;
  choices: string[];
  answer: number;
}
type Gen = (r: Rng) => Raw;

const CENTERS = ['內心', '外心', '重心'] as const;
/** 定義與等距性質（答案是哪一個心） */
const DEF: [string, (typeof CENTERS)[number]][] = [
  ['三角形三邊的中垂線交於一點，這個點是三角形的？', '外心'],
  ['三角形三個內角的角平分線交於一點，這個點是三角形的？', '內心'],
  ['三角形三條中線交於一點，這個點是三角形的？', '重心'],
  ['到三角形三個頂點距離都相等的點是？', '外心'],
  ['三角形內到三邊距離都相等的點是？', '內心'],
  ['三角形外接圓的圓心是三角形的？', '外心'],
  ['三角形內切圓的圓心是三角形的？', '內心'],
  ['用一根手指可以把三角形紙板平穩撐住的點（平衡點）是？', '重心'],
  ['點 P 與三頂點連線，把△ABC 分成面積相等的三個三角形，P 是△ABC 的？', '重心'],
  ['以點 P 為圓心畫圓，可以同時通過 A、B、C 三點，P 是△ABC 的？', '外心'],
  ['以點 P 為圓心畫圓，可以和△ABC 三邊都相切，P 是△ABC 的？', '內心'],
  ['△ABC 中，PA = PB = PC，則 P 是△ABC 的？', '外心'],
  ['點 P 在△ABC 內部，且 P 到 AB、BC、CA 的距離都相等，則 P 是△ABC 的？', '內心'],
  ['AD、BE、CF 都是△ABC 的中線，它們的交點是△ABC 的？', '重心'],
];
const genDef: Gen = (r) => {
  const i = int(r, 0, DEF.length - 1);
  const [prompt, ans] = DEF[i];
  return {
    key: `def|${i}`,
    prompt,
    ...textChoices(
      r,
      ans,
      CENTERS.filter((c) => c !== ans),
    ),
  };
};

/** 位置判斷：用三個角判斷外心（或內心、重心）在哪裡 */
const genPos: Gen = (r) => {
  const kind = pick(r, ['acute', 'right', 'obtuse', 'acute', 'right', 'obtuse'] as const);
  const center = r() < 0.7 ? '外心' : pick(r, ['內心', '重心'] as const);
  // 產生三個角（度，整數），最大角依 kind
  let big: number;
  if (kind === 'right') big = 90;
  else if (kind === 'obtuse')
    big = int(r, 10, 14) * 10 - int(r, 0, 1) * 5; // 95～140
  else big = int(r, 13, 17) * 5; // 65～85
  let small: number;
  do small = int(r, 4, 16) * 5;
  while (
    !(
      small < big &&
      180 - big - small > 0 &&
      180 - big - small < big &&
      180 - big - small !== small
    ) &&
    true
  );
  const other = 180 - big - small;
  // 把三個角隨機分給 A、B、C
  const names = shuffle(r, ['A', 'B', 'C']);
  const ang: Record<string, number> = { [names[0]]: big, [names[1]]: small, [names[2]]: other };
  const opp = names.slice(1).sort().join(''); // 最大角對邊
  const prompt = `△ABC 中，∠A = ${ang.A}°、∠B = ${ang.B}°、∠C = ${ang.C}°，則△ABC 的${center}位置在？`;
  const inside = '△ABC 的內部',
    outside = '△ABC 的外部',
    onMid = `${opp} 邊的中點`,
    onVertex = `頂點 ${names[0]}`;
  const ans =
    center !== '外心' ? inside : kind === 'acute' ? inside : kind === 'obtuse' ? outside : onMid;
  return {
    key: `pos${center === '外心' ? 'O' : 'I'}|${center}|${ang.A},${ang.B},${ang.C}`,
    prompt,
    ...textChoices(r, ans, [inside, outside, onMid, onVertex]),
  };
};

/** 重心與面積：六個小三角形面積相等 */
const genArea: Gen = (r) => {
  const k = int(r, 2, 12);
  const S = 6 * k;
  const v = int(r, 0, 4);
  const fig = triangleSvg(
    { A: [1.2, 3.4], B: [0, 0], C: [4.6, 0] },
    { medians: 'ABC', centroid: true, mids: { BC: 'D', CA: 'E', AB: 'F' } },
  );
  const lead = 'G 是△ABC 的重心，D、E、F 分別是 BC、CA、AB 的中點。';
  let prompt: string, ans: number, wrongs: number[];
  if (v === 0)
    [prompt, ans, wrongs] = [
      `${lead}△ABC 面積 = ${S}，△GAB 面積 = ？`,
      S / 3,
      [S / 2, S / 6, S / 4, (2 * S) / 3],
    ];
  else if (v === 1)
    [prompt, ans, wrongs] = [
      `${lead}△ABC 面積 = ${S}，△GBD 面積 = ？`,
      S / 6,
      [S / 3, S / 4, S / 2, S / 12],
    ];
  else if (v === 2)
    [prompt, ans, wrongs] = [
      `${lead}△GBC 面積 = ${2 * k}，△ABC 面積 = ？`,
      6 * k,
      [4 * k, 12 * k, 3 * k, 9 * k],
    ];
  else if (v === 3)
    [prompt, ans, wrongs] = [
      `${lead}△GCE 面積 = ${k}，△ABC 面積 = ？`,
      6 * k,
      [3 * k, 4 * k, 12 * k, 2 * k],
    ];
  else
    [prompt, ans, wrongs] = [
      `${lead}△ABC 面積 = ${S}，四邊形 BDGF 面積 = ？`,
      S / 3,
      [S / 6, S / 2, S / 4, (2 * S) / 3],
    ];
  return { key: `area${v}|${k}`, prompt, figure: fig, ...numericChoices(r, ans, wrongs) };
};

/** 重心分中線 2:1 */
const genMedian: Gen = (r) => {
  const k = int(r, 2, 12);
  const v = int(r, 0, 5);
  const fig = triangleSvg(
    { A: [1.3, 3.4], B: [0, 0], C: [4.6, 0] },
    { medians: 'A', centroid: true, mids: { BC: 'D' } },
  );
  const lead = 'AD 是△ABC 的中線，G 是△ABC 的重心。';
  const q: [string, number][] = [
    [`AD = ${3 * k}，AG = ？`, 2 * k],
    [`AD = ${3 * k}，GD = ？`, k],
    [`AG = ${2 * k}，GD = ？`, k],
    [`AG = ${2 * k}，AD = ？`, 3 * k],
    [`GD = ${k}，AG = ？`, 2 * k],
    [`GD = ${k}，AD = ？`, 3 * k],
  ];
  const [t, ans] = q[v];
  return {
    key: `med${v}|${k}`,
    prompt: lead + t,
    figure: fig,
    ...numericChoices(r, ans, [k, 2 * k, 3 * k, 1.5 * k, 4 * k, 6 * k]),
  };
};

/** 畢氏數（兩股、斜邊） */
const TRIPLES: [number, number, number][] = [
  [3, 4, 5],
  [6, 8, 10],
  [9, 12, 15],
  [12, 16, 20],
  [15, 20, 25],
  [5, 12, 13],
  [10, 24, 26],
  [8, 15, 17],
  [7, 24, 25],
  [20, 21, 29],
  [12, 35, 37],
  [9, 40, 41],
];
/** 直角三角形的圖：∠C = 90°，CB 在下方（長 b）、CA 在左側（長 a） */
const rightFig = (a: number, b: number, o: FigOpts) =>
  triangleSvg({ A: [0, a], B: [b, 0], C: [0, 0] }, { right: 'C', ...o });

/** 直角三角形外心在斜邊中點：外接圓半徑 = 斜邊 ÷ 2 */
const genRightR: Gen = (r) => {
  const [p, q, c] = pick(r, TRIPLES);
  const [a, b] = r() < 0.5 ? [p, q] : [q, p];
  const v = int(r, 0, 2);
  const R = c / 2;
  if (v === 0)
    return {
      key: `rR0|${Math.min(a, b)},${Math.max(a, b)}`,
      prompt: `直角△ABC 中，∠C = 90°，AC = ${a}、BC = ${b}。△ABC 的外接圓半徑 = ？`,
      figure: rightFig(a, b, { circumcircle: true, sides: { CA: String(a), BC: String(b) } }),
      ...numericChoices(r, R, [c, a / 2, b / 2, (a + b) / 2, (a + b - c) / 2]),
    };
  if (v === 1)
    return {
      key: `rR1|${Math.min(a, b)},${Math.max(a, b)}`,
      prompt: `直角△ABC 中，∠C = 90°，AC = ${a}、BC = ${b}，O 是△ABC 的外心。OC = ？`,
      figure: rightFig(a, b, {
        circumcircle: true,
        sides: { CA: String(a), BC: String(b) },
        centerLabel: { name: 'O', at: 'circ' },
      }),
      ...numericChoices(r, R, [c, a / 2, b / 2, (a + b - c) / 2, a, b]),
    };
  return {
    key: `rR2|${c}`,
    prompt: `直角△ABC 中，∠C = 90°，斜邊 AB = ${c}，O 是△ABC 的外心。O 到 C 的距離 = ？`,
    figure: rightFig(a, b, { circumcircle: true, centerLabel: { name: 'O', at: 'circ' } }),
    ...numericChoices(r, R, [c, 2 * c, R + 2, R - 2]),
  };
};

/** 直角三角形內切圓半徑 r = (a + b − c) ÷ 2 = 2A ÷ 周長 */
const genRightr: Gen = (r) => {
  const [p, q, c] = pick(r, TRIPLES);
  const [a, b] = r() < 0.5 ? [p, q] : [q, p];
  const ri = (a + b - c) / 2;
  return {
    key: `rr|${Math.min(a, b)},${Math.max(a, b)}`,
    prompt: `直角△ABC 中，∠C = 90°，AC = ${a}、BC = ${b}、AB = ${c}。△ABC 的內切圓半徑 = ？`,
    figure: rightFig(a, b, {
      incircle: true,
      sides: { CA: String(a), BC: String(b), AB: String(c) },
    }),
    ...numericChoices(r, ri, [c / 2, 2 * ri, ri + 1, (a * b) / (a + b + c) / 2, ri - 1]),
  };
};

/** 一般三角形：r = 2A ÷ 周長；A = r × 周長 ÷ 2 */
/** 真的存在的三角形：整數邊（≤ 40）、海龍公式面積是整數、內切圓半徑是整數（2～8） */
export const RP_TRIANGLES: { sides: [number, number, number]; p: number; A: number; r: number }[] =
  (() => {
    const out: { sides: [number, number, number]; p: number; A: number; r: number }[] = [];
    for (let a = 3; a <= 40; a++)
      for (let b = a; b <= 40; b++)
        for (let c = b; c < a + b && c <= 40; c++) {
          const p = a + b + c;
          const s = p / 2;
          const sq = s * (s - a) * (s - b) * (s - c);
          const A = Math.round(Math.sqrt(sq));
          if (A * A !== sq || A <= 0) continue;
          const r = (2 * A) / p;
          if (Number.isInteger(r) && r >= 2 && r <= 8) out.push({ sides: [a, b, c], p, A, r });
        }
    return out;
  })();
const genRP: Gen = (r) => {
  const t = pick(r, RP_TRIANGLES);
  const [ri, p, A] = [t.r, t.p, t.A];
  // 依實際三邊畫圖：B 在原點、C 在 x 軸（BC = 最長邊）
  const [x, y, z] = t.sides; // x ≤ y ≤ z
  const ax = (z * z + y * y - x * x) / (2 * z); // AB = y、AC = x
  const fig = triangleSvg(
    { A: [ax, Math.sqrt(Math.max(0, y * y - ax * ax))], B: [0, 0], C: [z, 0] },
    { incircle: true, centerLabel: { name: 'I', at: 'in' } },
  );
  if (r() < 0.5)
    return {
      key: `rp0|${ri},${p}`,
      prompt: `△ABC 的周長 = ${p}、面積 = ${A}，I 是△ABC 的內心。△ABC 的內切圓半徑 = ？`,
      figure: fig,
      ...numericChoices(r, ri, [ri / 2, 2 * ri, ri + 2, ri + 1]),
    };
  return {
    key: `rp1|${ri},${p}`,
    prompt: `△ABC 的周長 = ${p}，內切圓半徑 = ${ri}。△ABC 的面積 = ？`,
    figure: fig,
    ...numericChoices(r, A, [ri * p, (ri * p) / 3, (ri * p) / 4, A + p]),
  };
};

/** 一般銳角三角形的頂點（∠A 為指定角度，畫在外接圓上，O 在原點） */
function acuteWithA(angA: number): { A: P; B: P; C: P } {
  // B、C 對 O 的圓心角 = 2∠A；A 放在 BC 弧的對面，稍微偏一點讓三角形不等腰
  const rad = (d: number) => (d * Math.PI) / 180;
  const half = angA; // 圓心角的一半
  const B: P = [Math.cos(rad(-90 - half)), Math.sin(rad(-90 - half))];
  const C: P = [Math.cos(rad(-90 + half)), Math.sin(rad(-90 + half))];
  // A 在 B、C 外側的大弧上：角度範圍 (-90+half, 270-half)，取中間偏右一點
  const lo = -90 + half,
    hi = 270 - half;
  const t = lo + (hi - lo) * 0.42;
  const A: P = [Math.cos(rad(t)), Math.sin(rad(t))];
  return { A, B, C };
}

/** 內心角度：∠BIC = 90° + ∠A ÷ 2；∠IBC、∠ICB 是 ∠B、∠C 的一半 */
const genInAngle: Gen = (r) => {
  const v = int(r, 0, 2);
  if (v === 2) {
    // ∠IBC = x、∠ICB = y → ∠A = 180 − 2x − 2y
    let x: number, y: number;
    do {
      x = int(r, 15, 40);
      y = int(r, 15, 40);
    } while (!(180 - 2 * x - 2 * y >= 20 && x !== y));
    const ans = 180 - 2 * x - 2 * y;
    const B = 2 * x,
      C = 2 * y;
    const pts = anglesTriangle(ans, B, C);
    return {
      key: `ia2|${x},${y}`,
      prompt: `I 是△ABC 的內心，∠IBC = ${x}°、∠ICB = ${y}°。∠A = ？`,
      figure: triangleSvg(pts, {
        centerLabel: { name: 'I', at: 'in' },
        spokes: { name: 'I', to: 'BC', at: 'in' },
      }),
      ...numericChoices(
        r,
        ans,
        [
          180 - x - y,
          90 - x - y > 0 ? 90 - x - y : ans + 20,
          2 * (180 - x - y) - 180,
          ans + 10,
          ans - 10,
        ],
        '°',
      ),
    };
  }
  const t = int(r, 13, 40); // ∠A = 2t：26°～80°
  const A = 2 * t;
  const B = Math.round((180 - A) * 0.55),
    C = 180 - A - B;
  const fig = triangleSvg(anglesTriangle(A, B, C), {
    centerLabel: { name: 'I', at: 'in' },
    spokes: { name: 'I', to: 'BC', at: 'in' },
  });
  if (v === 0)
    return {
      key: `ia0|${A}`,
      prompt: `I 是△ABC 的內心，∠A = ${A}°。∠BIC = ？`,
      figure: fig,
      ...numericChoices(r, 90 + t, [2 * A, 180 - A, 90 + A, 180 - t, 90 - t], '°'),
    };
  return {
    key: `ia1|${A}`,
    prompt: `I 是△ABC 的內心，∠BIC = ${90 + t}°。∠A = ？`,
    figure: fig,
    ...numericChoices(r, A, [t, 90 - t, t + 45, 180 - (90 + t), 2 * (90 + t) - 180 + 10], '°'),
  };
};

/** 依三個角畫三角形（B 在原點、C 在 x 軸上） */
function anglesTriangle(A: number, B: number, C: number): { A: P; B: P; C: P } {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = 4; // BC
  const c = (a * Math.sin(rad(C))) / Math.sin(rad(A)); // AB
  return { B: [0, 0], C: [a, 0], A: [c * Math.cos(rad(B)), c * Math.sin(rad(B))] };
}

/** 外心角度（銳角三角形）：∠BOC = 2∠A；OB = OC 所以 ∠OBC = 90° − ∠A */
const genOutAngle: Gen = (r) => {
  const a = int(r, 35, 85);
  const v = int(r, 0, 2);
  const fig = triangleSvg(acuteWithA(a), {
    circumcircle: true,
    centerLabel: { name: 'O', at: 'circ' },
    spokes: { name: 'O', to: 'BC', at: 'circ' },
  });
  if (v === 0)
    return {
      key: `oa0|${a}`,
      prompt: `O 是銳角△ABC 的外心，∠A = ${a}°。∠BOC = ？`,
      figure: fig,
      ...numericChoices(r, 2 * a, [90 + a / 2, 180 - a, a, 180 - 2 * a, 90 + a], '°'),
    };
  if (v === 1)
    return {
      key: `oa1|${a}`,
      prompt: `O 是銳角△ABC 的外心，∠BOC = ${2 * a}°。∠A = ？`,
      figure: fig,
      ...numericChoices(
        r,
        a,
        [2 * a, 180 - 2 * a, 90 - a, 2 * a - 90 > 0 ? 2 * a - 90 : a + 15, a + 10],
        '°',
      ),
    };
  return {
    key: `oa2|${a}`,
    prompt: `O 是銳角△ABC 的外心，∠A = ${a}°。∠OBC = ？`,
    figure: fig,
    ...numericChoices(r, 90 - a, [2 * a, 180 - 2 * a, a, 90 - a / 2, 90 - a + 10], '°'),
  };
};

/** 正三角形：三心重合，重心分高 2:1 → 外接圓半徑 = 高 × 2/3、內切圓半徑 = 高 × 1/3 */
const genEquil: Gen = (r) => {
  const k = int(r, 2, 12);
  const v = int(r, 0, 4);
  const h = Math.sqrt(3) / 2;
  const fig = triangleSvg(
    { A: [0.5, h], B: [0, 0], C: [1, 0] },
    { medians: 'ABC', incircle: true, circumcircle: true, centerLabel: { name: 'O', at: 'circ' } },
  );
  const lead = '正△ABC 的內心、外心、重心是同一點 O。';
  const q: [string, number][] = [
    [`正△ABC 的高 = ${3 * k}，外接圓半徑 = ？`, 2 * k],
    [`正△ABC 的高 = ${3 * k}，內切圓半徑 = ？`, k],
    [`正△ABC 的外接圓半徑 = ${2 * k}，內切圓半徑 = ？`, k],
    [`正△ABC 的內切圓半徑 = ${k}，外接圓半徑 = ？`, 2 * k],
    [`正△ABC 的內切圓半徑 = ${k}，高 = ？`, 3 * k],
  ];
  const [t, ans] = q[v];
  return {
    key: `eq${v}|${k}`,
    prompt: lead + t,
    figure: fig,
    ...numericChoices(r, ans, [k, 2 * k, 3 * k, 1.5 * k, 4 * k]),
  };
};

export const CENTER_TYPES: Record<string, { gen: Gen; focus: 'concept' | 'calc'; label: string }> =
  {
    def: { gen: genDef, focus: 'concept', label: '定義與等距性質' },
    pos: { gen: genPos, focus: 'concept', label: '位置判斷' },
    area: { gen: genArea, focus: 'concept', label: '重心與面積' },
    median: { gen: genMedian, focus: 'calc', label: '重心分中線 2:1' },
    rightR: { gen: genRightR, focus: 'calc', label: '直角三角形外心' },
    rightr: { gen: genRightr, focus: 'calc', label: '直角三角形內切圓' },
    rp: { gen: genRP, focus: 'calc', label: 'r = 2A ÷ 周長' },
    inAngle: { gen: genInAngle, focus: 'calc', label: '內心與角度' },
    outAngle: { gen: genOutAngle, focus: 'calc', label: '外心與角度' },
    equil: { gen: genEquil, focus: 'calc', label: '正三角形三心' },
  };
export function centerTypesFor(focus: CenterFocusId): string[] {
  return Object.keys(CENTER_TYPES).filter(
    (t) => focus === 'mix' || CENTER_TYPES[t].focus === focus,
  );
}
/** 產生一題（測試用、也給 deck 用） */
export function centerItem(type: string, seed: number): CenterItem {
  const raw = CENTER_TYPES[type].gen(centerRng(seed));
  return {
    type,
    key: `${type}:${raw.key}`,
    prompt: raw.prompt,
    figure: raw.figure ?? '',
    choices: raw.choices,
    answer: raw.answer,
  };
}

export type CenterDuelSide = 'L' | 'R';
export interface CenterDuelDeck {
  pair(index: number): [CenterItem, CenterItem];
  item(side: CenterDuelSide, index: number): CenterItem;
}
/**
 * 一局的題目：第 i 對先依 seed 選題型（不和上一對同型），兩邊各用不同的子種子產生，整局不重複。
 * 某題型連續 40 次都產生不出新題：這一對改用別的題型；全部題型都出不出新題才允許重複（實際上一局到不了）。
 */
export function centerDuelDeck(seed: number, focus: CenterFocusId): CenterDuelDeck {
  const types = centerTypesFor(focus);
  const pairs: [CenterItem, CenterItem][] = [];
  const seen = new Set<string>();
  const r = centerRng(seed ^ 0x9e3779b9);
  let sub = 0;
  let last = '';
  /** 子題型：鍵的「|」前面（例如 med3、rR0）；同一對兩邊一定同一個子題型（同樣的步驟） */
  const subOf = (it: CenterItem) => it.key.split('|')[0];
  const textType = (t: string) => t === 'def' || t === 'pos';
  const fresh = (type: string, partner?: CenterItem): CenterItem | null => {
    for (let i = 0; i < 300; i++) {
      const it = centerItem(type, (seed * 31 + ++sub * 7919) >>> 0);
      if (seen.has(it.key)) continue;
      if (partner) {
        if (it.key === partner.key || subOf(it) !== subOf(partner)) continue;
        // 計算題：兩邊的答案不能一樣（避免同一組數字只是對調）
        if (!textType(type) && it.choices[it.answer] === partner.choices[partner.answer]) continue;
      }
      return it;
    }
    return null;
  };
  const make = (): [CenterItem, CenterItem] => {
    const order = shuffle(
      r,
      types.filter((t) => t !== last),
    );
    // 其他題型都出不出新題時，最後才允許和上一對同型
    if (last && types.includes(last)) order.push(last);
    else if (!order.length) order.push(...types);
    for (const t of order) {
      const a = fresh(t);
      if (!a) continue;
      const b = fresh(t, a);
      if (!b) continue;
      last = t;
      seen.add(a.key);
      seen.add(b.key);
      return [a, b];
    }
    // 全部用完（不會發生）：允許重複
    const t = order[0];
    return [centerItem(t, ++sub), centerItem(t, ++sub + 1000)];
  };
  const pair = (index: number) => {
    while (pairs.length <= index) pairs.push(make());
    return pairs[index];
  };
  return { pair, item: (side, index) => pair(index)[side === 'L' ? 0 : 1] };
}
