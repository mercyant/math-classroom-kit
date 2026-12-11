// 解一元二次方程式對戰的「題型複選」（老師 2026-12-11）：提公因式、乘法公式、十字交乘、配方法、公式解任意複選。
// - 31 種組合都出得來；出的題全部屬於選到的題型（題型＝最佳做法，開平方算配方法），而且仍然只有一個正確答案；
// - 選到的題型一輪一輪出（每一輪每種一題）、左右同題型同一組方法；
// - 題數：每種題型有幾道不重複的題（polyKey 去重），以及用「最快的作答速度」玩滿 7 分鐘時會用掉幾題 → 整局不重複；
// - 網址：?types=、舊的 ?focus=。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'mck-quad-types-test-'));
test.after(() => rm(dir, { recursive: true, force: true }));
// 一起打包：quad-steps 與測試用的是同一份 quad-duel
await build({ entryPoints: [resolve('shared/quad-steps.ts')], outdir: dir, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent' });
await build({ entryPoints: [resolve('shared/quad-duel.ts')], outdir: dir, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent' });
const S = await import(pathToFileURL(join(dir, 'quad-steps.mjs')).href);
const Q = await import(pathToFileURL(join(dir, 'quad-duel.mjs')).href);

const EPS = 1e-9;
function isSolution(a, [A, B, C]) {
  const D = B * B - 4 * A * C;
  const vals = Q.answerValues(a);
  if (D < 0) return a.t === 'none';
  if (a.t === 'none' || a.t === 'one') return false;
  const exact = D === 0 ? [-B / (2 * A)] : [(-B - Math.sqrt(D)) / (2 * A), (-B + Math.sqrt(D)) / (2 * A)].sort((x, y) => x - y);
  if (D === 0) return a.t === 'double' && Math.abs(vals[0] - exact[0]) < EPS;
  if (a.t === 'double') return false;
  return vals.length === 2 && vals.every((v, i) => Math.abs(v - exact[i]) < EPS);
}

const T = Q.QUAD_TYPES;
/** 31 種非空組合 */
const COMBOS = [];
for (let mask = 1; mask < 1 << T.length; mask++) COMBOS.push(T.filter((_, i) => mask & (1 << i)));

/** 每種題型的不重複題數（polyKey 去重；docs/REVIEW-2026-12-11-quad-types.md 的表） */
const POOL = { gcf: 226, special: 174, cross: 1256, complete: 2173, qf: 1328 };

/**
 * 最快的作答速度（每題秒數）：看題 1 秒＋每個動作 1 秒（點方法卡、每一格拖一次、十字交乘每張卡、最後拖答案卡）＋答對後換題 1.2 秒。
 * 用這個題型題池裡「動作最少」的題算（最快的情況）。
 */
function actionsOf(it) {
  return Math.min(
    ...Q.quadMethods(it).best.map((m) => {
      const p = S.quadPlan(it, m);
      const cross = p.cross ? (p.cross.p === 1 && p.cross.r === 1 ? 2 : 4) : 0;
      return 1 + p.steps.reduce((a, st) => a + st.slots.length, 0) + cross + 1;
    }),
  );
}
const FASTEST = {};
for (const t of T) {
  let min = Infinity;
  // 多個 seed、每個 150 對（Codex：只看一個 seed 的前 80 對，會漏掉公式解題型裡 x²＋5＝0 這種配方法更快的題）
  for (const seed of [3, 8, 11, 2026])
    for (let i = 0, d = Q.quadDeck(seed, [t]); i < 150; i++) for (const s of ['L', 'R']) min = Math.min(min, actionsOf(d.item(s, i)));
  FASTEST[t] = 1 + min + Q.QUAD_ADVANCE_MS / 1000;
}
/** 玩滿 7 分鐘、兩邊都用最快速度：要幾對題（每對＝左右各一題） */
const pairsNeeded = (types) => Math.ceil((Math.max(...Q.QUAD_DUEL_TIMES)) / Math.min(...types.map((t) => FASTEST[t])));

test('題數統計：每種題型的不重複題數（抽樣估計：抽 20 萬次與 40 萬次結果一樣）', () => {
  for (const t of T) {
    const a = Q.quadTypePool(t, 200_000);
    assert.equal(a.size, POOL[t], `${t} 題數`);
    assert.equal(Q.quadTypePool(t, 400_000).size, a.size, `${t} 還沒抽齊`);
  }
  // 最快速度（看題 1 秒、每個動作 1 秒、換題 1.2 秒）
  assert.deepEqual(FASTEST, { gcf: 5.2, special: 6.2, cross: 6.2, complete: 5.2, qf: 6.2 });
  for (const t of T) {
    const need = 2 * pairsNeeded([t]);
    // 題池至少是 7 分鐘最快速度用量的 1.3 倍
    assert.ok(POOL[t] >= 1.25 * need, `${t}：題池 ${POOL[t]}，7 分鐘最快用 ${need}`);
  }
});

test('31 種組合：都出得來、只出選到的題型、每一輪每種一題、左右同題型同一組方法、只有一個正確答案', () => {
  for (const types of COMBOS)
    for (const seed of [1, 2026]) {
      const d = Q.quadDeck(seed, types);
      const k = types.length;
      for (let i = 0; i < Math.max(30, 3 * k); i++) {
        const L = d.item('L', i),
          R = d.item('R', i);
        assert.ok(types.includes(L.type), `${types} 第 ${i} 題出了 ${L.type}`);
        assert.equal(L.type, R.type);
        assert.equal(L.shape, R.shape);
        assert.equal(Q.methodsKey(L), Q.methodsKey(R), `${L.eq} / ${R.eq}`);
        assert.notEqual(L.key, R.key);
        for (const it of [L, R]) {
          assert.ok(Q.quadTypesOf(it).includes(it.type), `${it.eq} 的最佳做法 ${Q.quadMethods(it).best} 不含 ${it.type}`);
          assert.ok(Q.quadTypesOf(it).every((x) => types.includes(x) || Q.quadTypesOf(it).length === 2), it.eq);
          const keys = it.options.map((o) => Q.answerKey(o));
          assert.equal(new Set(keys).size, 4, `${it.eq} 選項重複`);
          assert.equal(it.options.filter((o) => isSolution(o, it.poly)).length, 1, `${it.eq} 不是恰好一個正解`);
          assert.ok(isSolution(it.options[it.correct], it.poly));
        }
      }
      // 每一輪（k 題）每種題型剛好一題
      for (let r = 0; r < 6; r++) {
        const round = Array.from({ length: k }, (_, j) => d.item('L', r * k + j).type).sort();
        assert.deepEqual(round, [...types].sort(), `${types} 第 ${r} 輪`);
      }
    }
});

test('玩滿 7 分鐘（最快速度）用到的題量內整局不重複：31 種組合 × 4 個 seed', () => {
  for (const types of COMBOS) {
    const need = pairsNeeded(types);
    for (const seed of [0, 7, 18260, 123456789]) {
      const d = Q.quadDeck(seed, types);
      const used = new Set();
      for (let i = 0; i < need; i++)
        for (const s of ['L', 'R']) {
          const it = d.item(s, i);
          assert.ok(!used.has(it.key), `${types} seed=${seed}：第 ${i} 對重複 ${it.eq}（需要 ${need} 對）`);
          used.add(it.key);
        }
    }
  }
});

test('Codex 回歸：放寬重複前先窮舉剩下的題（單選乘法公式 seed=11 曾在第 85 對、提公因式 seed=14 曾在第 113 對重出題）', () => {
  // 單選時能撐的對數＝每組 methodsKey 的題數 ÷ 2 取整再加總（左右要同一組）：提公因式 178、48 → 113；乘法公式 68、57、30、19 → 86
  const maxPairs = (t) => [...Q.quadTypePool(t, 200_000).values()].reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
  for (const t of ['gcf', 'special']) {
    const cap = [...maxPairs(t).values()].reduce((a, n) => a + Math.floor(n / 2), 0);
    assert.equal(cap, { gcf: 113, special: 86 }[t]);
    // 窮舉用的候選清單＝題池（抽 6 萬次的清單和抽 20 萬次的題池一樣）
    const cands = Q.QUAD_TYPE_SHAPES[t].flatMap(([[k, s]]) => Q.quadCandidates(t, k, s).map((c) => c.key));
    assert.equal(new Set(cands).size, POOL[t]);
    for (const seed of [0, 5, 11, 14]) {
      const d = Q.quadDeck(seed, [t]);
      const used = new Set();
      for (let i = 0; i < cap; i++)
        for (const s of ['L', 'R']) {
          const it = d.item(s, i);
          assert.ok(!used.has(it.key), `${t} seed=${seed} 第 ${i} 對重複 ${it.eq}`);
          used.add(it.key);
        }
    }
  }
});

test('題池用完以後（超過估計的最快用量時仍可能發生）仍是選到的題型，左右不同題、不同解', () => {
  for (const t of ['gcf', 'special']) {
    const d = Q.quadDeck(5, [t]);
    for (let i = 0; i < 250; i++) {
      const L = d.item('L', i),
        R = d.item('R', i);
      assert.equal(L.type, t);
      assert.notEqual(L.key, R.key);
      assert.notEqual(Q.answerKey(L.answer), Q.answerKey(R.answer));
      assert.equal(Q.methodsKey(L), Q.methodsKey(R));
    }
  }
});

test('平方差（最佳做法：乘法公式＋十字交乘）兩種題型都會出；開平方型歸配方法；a＝1、b 偶數的無理根兩種都會出', () => {
  const seen = { special: new Set(), cross: new Set(), complete: new Set(), qf: new Set() };
  for (const t of Object.keys(seen)) {
    const d = Q.quadDeck(11, [t]);
    for (let i = 0; i < 80; i++) {
      const it = d.item('L', i);
      seen[t].add(it.shape);
      if (it.form.t === 'sq' || it.form.t === 'ax2') assert.equal(t, 'complete');
      if (t === 'complete' && it.form.t === 'std') {
        const [A, B] = Q.workPoly(it.poly);
        assert.ok(A === 1 && B % 2 === 0, `${it.eq} 不是 a＝1、b 偶數`);
      }
    }
  }
  assert.ok(seen.special.has('diff') && seen.cross.has('diff'));
  assert.ok(seen.complete.has('shift') && seen.complete.has('c-irr'));
  assert.ok(seen.qf.has('irr1') && seen.qf.has('irrA'));
});

test('計算過程：新題型的每一題、每個可行方法都做得出來（每一步的正解都在磚裡）', () => {
  for (const t of T) {
    const d = Q.quadDeck(4, [t]);
    for (let i = 0; i < 40; i++)
      for (const it of [d.item('L', i), d.item('R', i)])
        for (const m of Q.quadMethods(it).valid) {
          const p = S.quadPlan(it, m);
          if (p.cross) continue; // 十字交乘的卡片另有測試（tests/quad-steps.test.mjs）
          for (const st of p.steps) {
            assert.ok(st.answers.length >= 1, `${it.eq} ${m} ${st.id} 沒有正解`);
            const fill = st.answers[0];
            assert.ok(S.judgeStep(st, fill).ok, `${it.eq} ${m} ${st.id} 正解被判錯`);
            for (const sl of st.slots) assert.ok(st.tiles.some((tl) => tl.key === fill[sl]), `${it.eq} ${m} ${st.id} 格 ${sl} 的正解不在磚裡`);
          }
        }
  }
});

test('網址：?types= 與舊的 ?focus=', () => {
  const s = (q) => Q.quadDuelSettings(new URLSearchParams(q)).types;
  assert.deepEqual(s(''), T);
  assert.deepEqual(s('types=qf,gcf'), ['gcf', 'qf']);
  assert.deepEqual(s('types=cross,cross,nope'), ['cross']);
  assert.deepEqual(s('types=nope'), T);
  assert.deepEqual(s('types='), T);
  assert.deepEqual(s('focus=factor'), ['gcf', 'special', 'cross']);
  assert.deepEqual(s('focus=formula'), ['complete', 'qf']);
  assert.deepEqual(s('focus=sqrt'), ['complete', 'qf']);
  assert.deepEqual(s('focus=mix'), T);
  assert.deepEqual(s('focus=factor&types=qf'), ['qf']);
  assert.throws(() => Q.quadDeck(1, []));
  // 舊的重點 id 也能直接出題
  assert.equal(Q.quadDeck(1, 'formula').item('L', 0).type === 'complete' || Q.quadDeck(1, 'formula').item('L', 0).type === 'qf', true);
});
