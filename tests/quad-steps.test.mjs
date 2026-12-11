// 解一元二次方程式對戰的「計算過程」（shared/quad-steps.ts）與方法規則（shared/quad-duel.ts quadMethods）：
// - 可行／最佳做法的規則（老師 2026-12-10）；
// - 每個方法、每一步：把所有可能的填法（磚 × 格子）都試一遍，用另外寫的數學判斷（不看程式的 answers）核對：
//   「數學上成立」⇔「程式判定為對」。所以正確填法一定被接受、干擾磚不會也成立（防多重正解），等價寫法（4·a·c＝4·c·a）也接受；
// - 十字交乘：做出來的 CrossItem 的四格正解乘回去等於題目；
// - 左右配對：同一個題型、同一組可行方法與最佳做法。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'mck-quad-steps-test-'));
test.after(() => rm(dir, { recursive: true, force: true }));
await build({ entryPoints: [resolve('shared/quad-steps.ts'), resolve('shared/quad-duel.ts'), resolve('shared/cross.ts')], outdir: dir, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent' });
const S = await import(pathToFileURL(join(dir, 'quad-steps.mjs')).href);
const Q = await import(pathToFileURL(join(dir, 'quad-duel.mjs')).href);
const X = await import(pathToFileURL(join(dir, 'cross.mjs')).href);

const EPS = 1e-9;
const close = (a, b) => Math.abs(a - b) < EPS;
const sameSet = (xs, ys) => xs.length === ys.length && [...xs].sort((a, b) => a - b).every((v, i) => close(v, [...ys].sort((a, b) => a - b)[i]));
/** 磚的值：數字（含根號）、文字、公式卡 */
function val(key) {
  if (key === null || key === undefined) return null;
  const [t, rest] = [key.slice(0, 1), key.slice(2)];
  if (t === 'n') {
    const [p, q] = rest.split('/').map(Number);
    return p / q;
  }
  if (t === 's') {
    const [s, r] = rest.split(',').map(Number);
    return s * Math.sqrt(r);
  }
  return key;
}
const isInt = (v) => typeof v === 'number' && Number.isInteger(Math.round(v * 1e9) / 1e9) && close(v, Math.round(v));
const squareFree = (r) => {
  for (let f = 2; f * f <= r; f++) if (r % (f * f) === 0) return false;
  return true;
};
/** 實數根（由小到大）；無解是空陣列 */
function roots([A, B, C]) {
  const D = B * B - 4 * A * C;
  if (D < 0) return [];
  if (D === 0) return [-B / (2 * A)];
  return [(-B - Math.sqrt(D)) / (2 * A), (-B + Math.sqrt(D)) / (2 * A)];
}

/** 獨立的數學判斷：這一步的填法在數學上成立嗎？ */
function truth(item, plan, st, fill) {
  const [A, B, C] = Q.workPoly(item.poly);
  const v = (s) => val(fill[s]);
  const D = B * B - 4 * A * C;
  const b = B / A,
    c = C / A,
    h = b / 2;
  const coef = (s, dflt) => (st.slots.includes(s) ? v(s) : dflt);
  switch (st.id) {
    case 'gcf1':
      return close(coef('p', 1), A) && close(v('q'), B);
    case 'sp1':
      return fill.f === (B === 0 ? 'f:diff' : B > 0 ? 'f:plus' : 'f:minus');
    case 'sp2': {
      if (B === 0) {
        const p1 = coef('p1', 1),
          p2 = coef('p2', 1),
          m1 = v('m1'),
          m2 = v('m2');
        // (p1x＋m1)(p2x－m2)＝A x²＋0x＋C
        return close(p1 * p2, A) && close(p1 * -m2 + m1 * p2, 0) && close(-m1 * m2, C);
      }
      const p = coef('p', 1),
        q = (B > 0 ? 1 : -1) * v('q');
      return close(p * p, A) && close(2 * p * q, B) && close(q * q, C);
    }
    case 'cs0':
      return close(v('k'), -c);
    case 'cs1':
      return close(v('s1'), v('s2')) && close(v('s1'), (b / 2) ** 2);
    case 'cs2':
      return close(v('h'), h) && close(v('k'), h * h - c);
    case 'cs3':
      return close(v('h'), h) && (st.slots.includes('k') ? close(v('k'), h * h - c) : true);
    case 'cs4':
    case 'qf5':
    case 'rt9':
      if (fill.w !== undefined) return fill.w === 'w:無解';
      return close(v('x'), -B / (2 * A));
    case 'qf1': {
      // 代進去的式子一樣：b² 那一格 ±b、4ac 兩格乘積＝ac；x＝ 那一版另有 −(b)、2·(a)
      const discOk = close(Math.abs(v('b2')), Math.abs(B)) && close(v('a1') * v('c1'), A * C);
      if (!st.slots.includes('b1')) return D < 0 && discOk;
      return D >= 0 && close(v('b1'), B) && close(v('a2'), A) && discOk;
    }
    case 'qf2':
      return close(v('d'), D);
    case 'qf3': {
      const s = v('s');
      if (!st.slots.includes("r")) return s > 0 && close(s * s, D);
      const r = v('r');
      return isInt(s) && isInt(r) && s > 0 && r > 1 && squareFree(Math.round(r)) && close(s * s * r, D);
    }
    case 'qf4': {
      const [, r] = Q.splitSquare(D);
      const s = st.slots.includes('s') ? v('s') : 1;
      const rad = s * Math.sqrt(r === 1 ? 1 : r);
      const nb = v('nb'),
        den = v('den');
      // 解集合一樣就對（分母、係數帶負號的等價寫法也算）
      if (!den || !s) return false;
      return sameSet([(nb - rad) / den, (nb + rad) / den], roots([A, B, C]));
    }
    case 'rt1':
      if (item.form.t === 'ax2') return close(v('m'), item.form.b / item.form.a);
      return close(coef('a', 1), item.form.a) && close(v('b'), item.form.b) && close(v('c'), item.form.c);
    case 'rt2': {
      if (item.form.t === 'ax2') return close(v('r'), Math.sqrt(item.form.b / item.form.a));
      const den = coef('den', 1);
      // √ 那一格是主平方根，要填正的（Codex 2026-12-11：5±(−5) 不算）
      if (!den || !(v('rt') > 0)) return false;
      const xs = [(v('nb') - v('rt')) / den, (v('nb') + v('rt')) / den];
      return sameSet([...new Set(xs.map((x) => Math.round(x * 1e9)))].map((x) => x / 1e9), roots([A, B, C]));
    }
    case 'ans':
      return fill.ans === `a:${item.correct}`;
  }
  throw new Error(`沒有判斷：${st.id}`);
}
/** 所有填法 */
function* fills(st) {
  const keys = st.tiles.map((t) => t.key);
  const idx = st.slots.map(() => 0);
  for (;;) {
    yield Object.fromEntries(st.slots.map((s, i) => [s, keys[idx[i]]]));
    let i = 0;
    while (i < idx.length && ++idx[i] === keys.length) idx[i++] = 0;
    if (i === idx.length) return;
  }
}

const seeds = [1, 7, 2026];
const items = [];
for (const focus of [...Q.QUAD_FOCUS_IDS, ...Q.QUAD_TYPES.map((t) => [t])])
  for (const seed of seeds) {
    const d = Q.quadDeck(seed, focus);
    for (let i = 0; i < 25; i++) items.push(d.item('L', i), d.item('R', i));
  }

test('方法規則：可行／最佳做法', () => {
  const m = (eq) => Q.quadMethods(eq);
  const std = (poly) => ({ poly, form: { t: 'std' } });
  assert.deepEqual(m(std([1, 5, 0])).best, ['gcf']);
  assert.deepEqual(m(std([1, -6, 9])).best, ['special']);
  assert.deepEqual(m(std([4, 0, -9])).best, ['special', 'cross']);
  assert.deepEqual(m(std([1, 1, -6])).best, ['cross']);
  assert.deepEqual(m(std([1, -8, 3])).best, ['complete', 'qf']);
  assert.deepEqual(m(std([1, -9, -9])).best, ['qf']);
  assert.deepEqual(m(std([2, 3, -1])).best, ['qf']);
  assert.deepEqual(m(std([1, 2, 5])).best, ['complete', 'qf']);
  assert.deepEqual(m({ poly: [1, -14, 34], form: { t: 'sq', a: 1, b: -7, c: 15 } }).best, ['root', 'complete']);
  assert.deepEqual(m({ poly: [3, 0, -12], form: { t: 'ax2', a: 3, b: 12 } }).best, ['root', 'complete']);
  // 可行
  const v = (eq) => m(eq).valid;
  assert.deepEqual(v(std([1, 5, 0])), ['gcf', 'complete', 'qf']);
  assert.deepEqual(v(std([1, -6, 9])), ['special', 'cross', 'complete', 'qf']);
  assert.deepEqual(v(std([1, -8, 3])), ['complete', 'qf']);
  assert.deepEqual(v(std([1, 2, 5])), ['complete', 'qf']);
  assert.ok(!m(std([1, 1, -6])).shown.includes('root'));
  assert.ok(m({ poly: [3, 0, -12], form: { t: 'ax2', a: 3, b: 12 } }).valid.includes('special')); // x²－4＝0 是平方差
  for (const it of items) {
    const mm = Q.quadMethods(it);
    assert.ok(mm.best.length >= 1 && mm.best.length <= 2);
    for (const b of mm.best) assert.ok(mm.valid.includes(b), `${it.eq} 最佳做法 ${b} 不可行`);
    assert.ok(mm.valid.includes('complete') && mm.valid.includes('qf'));
    for (const x of mm.shown) assert.equal(mm.valid.includes(x), !mm.why[x], `${it.eq} ${x}`);
  }
});

test('重點：因式分解法只出最佳做法是提公因式／乘法公式／十字交乘的題；配方法／公式解只出不能整係數分解、開平方、重根、無解', () => {
  for (const seed of seeds) {
    const f = Q.quadDeck(seed, 'factor'),
      g = Q.quadDeck(seed, 'formula');
    for (let i = 0; i < 40; i++) {
      for (const it of [f.item('L', i), f.item('R', i)]) assert.ok(Q.quadMethods(it).best.every((b) => ['gcf', 'special', 'cross'].includes(b)), it.eq);
      for (const it of [g.item('L', i), g.item('R', i)]) {
        const [A, B, C] = Q.workPoly(it.poly);
        const D = B * B - 4 * A * C;
        const sq = it.form.t === 'sq' || it.form.t === 'ax2';
        assert.ok(sq || D <= 0 || !Number.isInteger(Math.sqrt(D)), `${it.eq} 可以整係數分解`);
      }
    }
  }
  // 舊網址 focus=sqrt 改成配方法＋公式解
  assert.deepEqual(Q.quadDuelSettings(new URLSearchParams('focus=sqrt')).types, ['complete', 'qf']);
});

test('左右配對：同題型、同一組可行方法與最佳做法、不同題', () => {
  for (const focus of Q.QUAD_FOCUS_IDS)
    for (const seed of seeds) {
      const d = Q.quadDeck(seed, focus);
      for (let i = 0; i < 60; i++) {
        const L = d.item('L', i),
          R = d.item('R', i);
        assert.equal(L.shape, R.shape);
        assert.equal(Q.methodsKey(L), Q.methodsKey(R), `${L.eq} / ${R.eq}`);
        assert.notEqual(L.key, R.key);
      }
    }
});

test('每個方法、每一步：數學上成立 ⇔ 程式判定為對（窮舉所有填法）', () => {
  let steps = 0,
    combos = 0;
  for (const it of items) {
    const mm = Q.quadMethods(it);
    for (const method of mm.valid) {
      const plan = S.quadPlan(it, method);
      const all = [...plan.steps, S.answerStep(it)];
      for (const st of all) {
        steps++;
        // 同一步裡不會有兩張同值的磚
        assert.equal(new Set(st.tiles.map((t) => t.key)).size, st.tiles.length, `${it.eq} ${st.id} 有重複的磚`);
        assert.ok(st.tiles.length >= Math.min(4, st.slots.length + 1), `${it.eq} ${st.id} 磚太少`);
        let accepted = 0;
        for (const f of fills(st)) {
          combos++;
          const t = truth(it, plan, st, f);
          const j = S.judgeStep(st, f);
          assert.equal(j.ok, t, `${it.eq} [${method}] ${st.id} 填法 ${JSON.stringify(f)}：數學 ${t}、程式 ${j.ok}`);
          if (j.ok) accepted++;
        }
        assert.ok(accepted >= 1, `${it.eq} [${method}] ${st.id} 沒有正解`);
        assert.equal(accepted, st.answers.length, `${it.eq} [${method}] ${st.id} 正解數 ${accepted}`);
      }
      if (method === 'cross') {
        const c = plan.cross;
        assert.ok(c);
        const [A, B, C] = Q.workPoly(it.poly);
        assert.deepEqual([c.p * c.r, c.p * c.s + c.q * c.r, c.q * c.s], [A, B, C]);
        assert.ok(X.crossJudge(c, X.crossAnswer(c)).ok, `${it.eq} 十字交乘正解不過`);
        // 十字交乘的答案卡（正解）都在卡片匣裡
        const ans = X.crossAnswer(c);
        for (const slot of ['const0', 'const1']) assert.ok(c.cards.some((k) => k.kind === 'const' && k.value === ans[slot]));
      } else assert.ok(plan.steps.length >= 1);
    }
  }
  assert.ok(steps > 500 && combos > 10000, `只檢查了 ${steps} 步、${combos} 種填法`);
});

test('判定：錯的格子標出來；公式解 4·a·c 與 4·c·a 都接受', () => {
  const it = { key: 'k', eq: '2x^2+3x-1=0', poly: [2, 3, -1], form: { t: 'std' }, options: [], correct: 0, answer: Q.NONE };
  const st = S.quadPlan(it, 'qf').steps[0];
  const key = (v) => `n:${v}/1`;
  assert.ok(S.judgeStep(st, { b1: key(3), b2: key(3), a1: key(2), c1: key(-1), a2: key(2) }).ok);
  assert.ok(S.judgeStep(st, { b1: key(3), b2: key(3), a1: key(-1), c1: key(2), a2: key(2) }).ok);
  const j = S.judgeStep(st, { b1: key(-3), b2: key(3), a1: key(2), c1: key(-1), a2: key(2) });
  assert.deepEqual(j, { ok: false, wrong: ['b1'] });
  // 公式解的化簡：√17 已最簡，不出「化成最簡根式」那一步；x＝(−3±√17)/4
  const ids = S.quadPlan(it, 'qf').steps.map((s) => s.id);
  assert.deepEqual(ids, ['qf1', 'qf2', 'qf4']);
  assert.equal(S.quadPlan(it, 'qf').steps[2].done, 'x=\\frac{-3\\pm\\sqrt{17}}{4}');
});

test('公平：同一對左右兩題，每個可行方法的步驟與每一步的格數都一樣', () => {
  for (const focus of ['factor', 'formula', 'mix'])
    for (const seed of [3, 11, 2026]) {
      const deck = Q.quadDeck(seed, focus);
      for (let i = 0; i < 60; i++) {
        const L = deck.item('L', i),
          R = deck.item('R', i);
        const mL = Q.quadMethods(L);
        assert.deepEqual(Q.quadMethods(R).valid, mL.valid);
        for (const m of mL.valid) {
          const shape = (it) => {
            const p = S.quadPlan(it, m);
            return { cross: !!p.cross, crossLead: p.cross ? p.cross.p !== 1 || p.cross.r !== 1 : null, steps: p.steps.map((st) => `${st.id}:${st.slots.length}`) };
          };
          assert.deepEqual(shape(R), shape(L), `${focus}/${seed}/${i} ${m}: ${L.eq} vs ${R.eq}`);
        }
      }
    }
});

test('老師 2026-12-11：題目已是 (px＋q)²＝r 或 ax²＝b，選配方法直接從原式開平方（不同除、不展開）', () => {
  // (5x＋4)²＝17：第一步 □x＋□＝±√□，正解 5、4、17；干擾磚（−4、−17、25…）都不對
  const it = { key: '25,40,-1', eq: '(5x+4)^2=17', kind: 'sqrt', shape: 'scaled-irr', type: 'complete', poly: [25, 40, -1], form: { t: 'sq', a: 5, b: 4, c: 17 }, answer: Q.pm(-4, 1, 17, 5), options: [], correct: 0 };
  const p = S.quadPlan(it, 'complete');
  assert.deepEqual(p.prelude, []);
  assert.deepEqual(p.steps.map((x) => x.id), ['rt1', 'rt2']);
  const st = p.steps[0];
  assert.deepEqual(st.slots, ['a', 'b', 'c']);
  assert.deepEqual(st.answers, [{ a: 'n:5/1', b: 'n:4/1', c: 'n:17/1' }]);
  for (const t of ['n:-4/1', 'n:-17/1', 'n:25/1']) assert.ok(st.tiles.some((x) => x.key === t), `少了干擾磚 ${t}`);
  assert.ok(!JSON.stringify(p).includes('同除'));
  assert.ok(S.judgeStep(st, { a: 'n:5/1', b: 'n:4/1', c: 'n:17/1' }).ok);
  assert.ok(!S.judgeStep(st, { a: 'n:5/1', b: 'n:-4/1', c: 'n:17/1' }).ok);
  assert.ok(!S.judgeStep(st, { a: 'n:25/1', b: 'n:4/1', c: 'n:17/1' }).ok);
  // 一般式仍走同除、配方
  const g = { key: '2,3,-1', eq: '2x^2+3x-1=0', kind: 'formula', shape: 'irrA', type: 'qf', poly: [2, 3, -1], form: { t: 'std' }, answer: Q.pm(-3, 1, 17, 4), options: [], correct: 0 };
  assert.ok(JSON.stringify(S.quadPlan(g, 'complete')).includes('同除'));
  // 抽出來的所有平方形式題：配方法的步驟＝開平方的步驟（同樣的格子），每一步都有正解在磚裡
  for (const t of [['complete']])
    for (const seed of [1, 7, 2026]) {
      const d = Q.quadDeck(seed, t);
      for (let i = 0; i < 40; i++)
        for (const x of [d.item('L', i), d.item('R', i)]) {
          if (x.form.t === 'std') continue;
          const a = S.quadPlan(x, 'complete'),
            b = S.quadPlan(x, 'root');
          assert.deepEqual(a.steps.map((q) => `${q.id}:${q.slots}`), b.steps.map((q) => `${q.id}:${q.slots}`), x.eq);
          assert.deepEqual(a.prelude, []);
          for (const q of a.steps) assert.ok(S.judgeStep(q, q.answers[0]).ok && q.slots.every((sl) => q.tiles.some((tl) => tl.key === q.answers[0][sl])), `${x.eq} ${q.id}`);
        }
    }
});

test('Codex 2026-12-11：開平方的 √ 格放負數不算對；x²＝b 不用同除', () => {
  const it = { key: '1,-10,0', eq: '(x-5)^2=25', kind: 'sqrt', shape: 'sq', type: 'complete', poly: [1, -10, 0], form: { t: 'sq', a: 1, b: -5, c: 25 }, answer: null, options: [], correct: 0 };
  for (const m of ['complete', 'root']) {
    const st = S.quadPlan(it, m).steps[1];
    assert.equal(st.id, 'rt2');
    assert.ok(S.judgeStep(st, st.answers[0]).ok);
    const neg = st.tiles.find((t) => t.v === -5);
    if (neg) assert.ok(!S.judgeStep(st, { ...st.answers[0], rt: neg.key }).ok, `${m}：5±(−5) 不該算對`);
  }
  const x1 = { key: '1,0,-26', eq: 'x^2=26', kind: 'sqrt', shape: 'ax2', type: 'complete', poly: [1, 0, -26], form: { t: 'ax2', a: 1, b: 26 }, answer: null, options: [], correct: 0 };
  assert.deepEqual(S.quadPlan(x1, 'complete').steps.map((x) => x.id), ['rt2']);
  const x2 = { ...x1, key: '2,0,-4', eq: '2x^2=4', poly: [2, 0, -4], form: { t: 'ax2', a: 2, b: 4 } };
  assert.deepEqual(S.quadPlan(x2, 'complete').steps.map((x) => x.id), ['rt1', 'rt2']);
});
