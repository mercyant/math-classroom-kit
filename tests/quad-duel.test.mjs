// 解一元二次方程式・雙人大屏對戰（shared/quad-duel.ts）：
// 每題的正確答案代回方程式成立、干擾選項沒有一個也是正確的（防多重正解）、四個選項互不相同、
// 兩邊第 i 題同一個題型但方程式不同、整局不重複、同一個 seed 可重現、設定參數。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'mck-quad-duel-test-'));
test.after(() => rm(dir, { recursive: true, force: true }));
await build({ entryPoints: [resolve('shared/quad-duel.ts')], outdir: dir, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent' });
const Q = await import(pathToFileURL(join(dir, 'quad-duel.mjs')).href);

const EPS = 1e-9;
/** 這個選項是不是 Ax²＋Bx＋C＝0 的「完整」解集合 */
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

const seeds = [1, 2, 3, 42, 2026, 99991];
for (const focus of Q.QUAD_FOCUS_IDS)
  test(`${focus}: 每題恰好一個正確選項、選項互不相同、正確答案代回成立`, () => {
    for (const seed of seeds) {
      const deck = Q.quadDeck(seed, focus);
      for (let i = 0; i < 60; i++)
        for (const side of ['L', 'R']) {
          const it = deck.item(side, i);
          assert.equal(it.options.length, 4);
          const keys = it.options.map(Q.answerKey);
          assert.equal(new Set(keys).size, 4, `${it.eq} 選項重複：${it.options.map(Q.answerText)}`);
          assert.equal(Q.answerKey(it.options[it.correct]), Q.answerKey(it.answer));
          assert.ok(isSolution(it.answer, it.poly), `${it.eq} 的答案 ${Q.answerText(it.answer)} 不對`);
          for (const [j, o] of it.options.entries()) if (j !== it.correct) assert.ok(!isSolution(o, it.poly), `${it.eq} 多重正解：${Q.answerText(o)}`);
          // 題目方程式和 poly 同解：題目的每個根代回 poly（poly 是展開後的式子）
          for (const v of Q.answerValues(it.answer)) {
            const [A, B, C] = it.poly;
            assert.ok(Math.abs(A * v * v + B * v + C) < 1e-6, `${it.eq}: x=${v}`);
          }
          if (focus === 'factor') assert.equal(it.kind, 'factor');
          if (focus === 'formula') assert.ok(it.kind === 'sqrt' || it.kind === 'formula');
        }
    }
  });

test('公平與不重複：兩邊同題型、方程式不同；整局不重複；同 seed 可重現', () => {
  for (const focus of Q.QUAD_FOCUS_IDS)
    for (const seed of seeds) {
      const d1 = Q.quadDeck(seed, focus),
        d2 = Q.quadDeck(seed, focus);
      const used = new Set();
      for (let i = 0; i < 80; i++) {
        const L = d1.item('L', i),
          R = d1.item('R', i);
        assert.equal(L.shape, R.shape);
        assert.equal(L.kind, R.kind);
        assert.notEqual(L.key, R.key);
        assert.ok(!used.has(L.key) && !used.has(R.key), `第 ${i} 題重複 ${L.key} / ${R.key}`);
        used.add(L.key);
        used.add(R.key);
        assert.equal(d2.item('R', i).key, R.key);
        assert.equal(d2.item('L', i).key, L.key);
      }
    }
  assert.notEqual(Q.quadDeck(1, 'factor').item('L', 0).key + Q.quadDeck(1, 'factor').item('L', 1).key, Q.quadDeck(2, 'factor').item('L', 0).key + Q.quadDeck(2, 'factor').item('L', 1).key);
});

test('每個題型都出得來（混合也三種都會出現）', () => {
  for (const [focus, kinds] of [['factor', ['factor']], ['formula', ['sqrt', 'formula']]]) {
    const shapes = new Set();
    const deck = Q.quadDeck(7, focus);
    for (let i = 0; i < 300; i++) shapes.add(deck.item('L', i).shape);
    assert.deepEqual([...shapes].sort(), kinds.flatMap((k) => Q.QUAD_SHAPES[k].map(([s]) => s)).sort());
  }
  const kinds = new Set();
  const deck = Q.quadDeck(7, 'mix');
  for (let i = 0; i < 60; i++) kinds.add(deck.item('L', i).kind);
  assert.equal(kinds.size, 3);
});

test('化簡與排版', () => {
  assert.deepEqual(Q.pm(-4, 1, 8, 2), { t: 'pm', p: -2, q: 1, r: 2, d: 1 }); // (−4±2√2)/2 = −2±√2
  assert.equal(Q.answerText(Q.pm(-3, 1, 5, 2)), 'x=(−3±√5)/(2)');
  assert.equal(Q.answerText(Q.pm(0, 1, 12, 1)), 'x=±2√3');
  assert.equal(Q.answerKey(Q.pm(1, 1, 9, 1)), Q.answerKey(Q.two(Q.rat(4), Q.rat(-2))));
  assert.equal(Q.pm(1, 1, -3, 1).t, 'none');
  assert.equal(Q.answerText(Q.double(Q.rat(-3, 2))), 'x=−(3)/(2)（重根）');
  assert.equal(Q.answerText(Q.two(Q.rat(0), Q.rat(5))), 'x=0 或 x=5');
  assert.equal(Q.polyTex(1, -1, -6), 'x^2-x-6');
  assert.equal(Q.polyTex(-2, 0, 1), '-2x^2+1');
});

test('網址設定', () => {
  const s = (q) => Q.quadDuelSettings(new URLSearchParams(q));
  assert.deepEqual(s(''), { focus: 'factor', time: 300, seed: null, freeze: null });
  assert.deepEqual(s('focus=formula&time=180&seed=12'), { focus: 'formula', time: 180, seed: 12, freeze: null });
  assert.equal(s('focus=nope&time=7').time, 300);
  assert.equal(s('time=60').time, 300);
  assert.equal(s('time=420').time, 420);
  assert.equal(s('time=7&test=1').time, 7);
  assert.equal(s('freeze=0').freeze, null);
  assert.equal(s('freeze=0&test=1').freeze, Q.QUAD_ADVANCE_MS);
  assert.equal(s('freeze=1500&test=1').freeze, 1500);
  // 最長 420 秒、每題至少 QUAD_ADVANCE_MS（1.2 秒）→ 每邊最多 ceil(420000/1200)＝350 題，必須在整局不重複驗證的 400 對以內
  assert.ok(Math.ceil((Math.max(...Q.QUAD_DUEL_TIMES) * 1000) / Math.min(Q.QUAD_ADVANCE_MS, s('freeze=0&test=1').freeze)) <= 400);
});

test('Codex 回歸：同一題（約分後係數相同）整局不重出；同一對左右解不同（無解題型除外）；長局也成立', () => {
  // seed=18260/sqrt 曾在右 20、左 53 都出 4x²＝196；seed=0 第 9 題曾是 x²＝81 對 6x²＝486
  const cases = [[18260, 'sqrt'], [0, 'sqrt'], [0, 'mix'], ...seeds.flatMap((s) => Q.QUAD_FOCUS_IDS.map((f) => [s, f]))];
  for (const [seed, focus] of cases) {
    const d = Q.quadDeck(seed, focus);
    const used = new Set();
    for (let i = 0; i < 150; i++) {
      const L = d.item('L', i),
        R = d.item('R', i);
      for (const it of [L, R]) {
        assert.equal(it.key, Q.polyKey(it.poly));
        assert.ok(!used.has(it.key), `seed=${seed} ${focus} 第 ${i} 題重複 ${it.eq}`);
        used.add(it.key);
        assert.ok(isSolution(it.options[it.correct], it.poly));
        assert.equal(it.options.filter((o) => isSolution(o, it.poly)).length, 1, `${it.eq} 不是恰好一個正解`);
      }
      assert.equal(L.shape, R.shape);
      if (L.answer.t !== 'none') assert.notEqual(Q.answerKey(L.answer), Q.answerKey(R.answer), `seed=${seed} ${focus} 第 ${i} 題左右同解 ${L.eq} / ${R.eq}`);
    }
  }
  assert.equal(Q.polyKey([1, 0, -81]), Q.polyKey([6, 0, -486]));
  assert.equal(Q.polyKey([-2, 4, 0]), Q.polyKey([1, -2, 0]));
});

test('Codex 複審回歸：最長設定（420 秒）可能用到的題量內整局不重複；超長局只放寬整局不重複，左右仍不同題、不同解', () => {
  // 420 秒、每題至少 1.2 秒，每邊最多 350 題；這裡驗到 400 對。seed=18260/formula 曾在第 661 對重出題、第 781 對左右同解
  for (const focus of Q.QUAD_FOCUS_IDS)
    for (const seed of [18260, 0, 1, 7, 2026, 99991, 123456789]) {
      const d = Q.quadDeck(seed, focus);
      const used = new Set();
      for (let i = 0; i < 400; i++) {
        const L = d.item('L', i),
          R = d.item('R', i);
        assert.ok(!used.has(L.key) && !used.has(R.key), `seed=${seed} ${focus} 第 ${i} 對重複`);
        used.add(L.key);
        used.add(R.key);
      }
    }
  const d = Q.quadDeck(18260, 'formula');
  for (let i = 0; i < 900; i++) {
    const L = d.item('L', i),
      R = d.item('R', i);
    assert.notEqual(L.key, R.key);
    if (L.answer.t !== 'none') assert.notEqual(Q.answerKey(L.answer), Q.answerKey(R.answer), `第 ${i} 對左右同解`);
    for (const it of [L, R]) assert.equal(it.options.filter((o) => isSolution(o, it.poly)).length, 1);
  }
  assert.equal(Q.quadDuelSettings(new URLSearchParams('time=600&test=1')).time, 300);
  assert.equal(Q.quadDuelSettings(new URLSearchParams('time=420&test=1')).time, 420);
});
