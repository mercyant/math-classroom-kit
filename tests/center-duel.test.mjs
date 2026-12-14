// 三角形的三心・雙人大屏對戰：每個題型的答案用題目裡的數字重新算一次（獨立驗算）、選項互不相同、
// 兩邊同題型、整局不重複、同一個 seed 可重現。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'mck-center-duel-test-'));
test.after(() => rm(dir, { recursive: true, force: true }));
await build({
  entryPoints: [resolve('shared/center-duel.ts')],
  outdir: dir,
  bundle: true,
  platform: 'node',
  format: 'esm',
  outExtension: { '.js': '.mjs' },
  logLevel: 'silent',
});
const C = await import(pathToFileURL(join(dir, 'center-duel.mjs')).href);

const nums = (s) => [...s.matchAll(/(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
const val = (s) => Number(s.replace('°', ''));

/** 依題目重新算答案（回傳字串或數字） */
function expected(item) {
  const p = item.prompt;
  const t = item.type;
  if (t === 'def') {
    if (/中垂線|三個頂點距離|外接圓|同時通過|PA = PB = PC/.test(p)) return '外心';
    if (/角平分線|三邊距離|內切圓|三邊都相切|到 AB、BC、CA 的距離/.test(p)) return '內心';
    if (/中線|平衡點|面積相等/.test(p)) return '重心';
    throw new Error('unknown def ' + p);
  }
  if (t === 'pos') {
    const [A, B, Cc] = nums(p.split('，')[1]);
    const angs = { A, B, C: Cc };
    assert.equal(A + B + Cc, 180, p);
    const max = Math.max(A, B, Cc);
    const big = Object.keys(angs).find((k) => angs[k] === max);
    const opp = 'ABC'.replace(big, '');
    if (!p.includes('外心')) return '△ABC 的內部';
    return max < 90 ? '△ABC 的內部' : max > 90 ? '△ABC 的外部' : `${opp} 邊的中點`;
  }
  if (t === 'area') {
    const n = nums(p.replace(/△ABC/g, '').replace(/BDGF|GAB|GBD|GBC|GCE/g, ''));
    const x = n[0];
    if (p.includes('△GBC 面積 =')) return 3 * x;
    if (p.includes('△GCE 面積 =')) return 6 * x;
    if (p.includes('△GAB 面積 = ？') || p.includes('BDGF')) return x / 3;
    if (p.includes('△GBD 面積 = ？')) return x / 6;
  }
  if (t === 'median') {
    const x = nums(p.split('。')[1])[0];
    const given = p.split('。')[1].slice(0, 2);
    const unit = given === 'AD' ? x / 3 : given === 'AG' ? x / 2 : x;
    const ask = p.match(/，(\w+) = ？/)[1];
    return ask === 'AD' ? 3 * unit : ask === 'AG' ? 2 * unit : unit;
  }
  if (t === 'rightR') {
    if (p.includes('斜邊 AB')) return nums(p.split('斜邊 AB =')[1])[0] / 2;
    const [a, b] = nums(p.split('AC =')[1]);
    return Math.hypot(a, b) / 2;
  }
  if (t === 'rightr') {
    const [a, b, c] = nums(p.split('AC =')[1]);
    assert.equal(a * a + b * b, c * c, p);
    const area = (a * b) / 2;
    return (2 * area) / (a + b + c);
  }
  if (t === 'rp') {
    if (p.includes('面積 = ？')) {
      const [per, r] = nums(p);
      return (r * per) / 2;
    }
    const [per, area] = nums(p);
    return (2 * area) / per;
  }
  if (t === 'inAngle') {
    if (p.includes('∠IBC')) {
      const [x, y] = nums(p);
      return 180 - 2 * x - 2 * y;
    }
    if (p.includes('∠BIC = ？')) return 90 + nums(p)[0] / 2;
    return (nums(p)[0] - 90) * 2;
  }
  if (t === 'outAngle') {
    if (p.includes('∠BOC = ？')) return 2 * nums(p)[0];
    if (p.includes('∠A = ？')) return nums(p)[0] / 2;
    return 90 - nums(p)[0];
  }
  if (t === 'equil') {
    const q = p.split('。')[1];
    const x = nums(q)[0];
    const h = q.startsWith('正△ABC 的高')
      ? x
      : q.includes('外接圓半徑 =') && q.indexOf('外接圓半徑 =') < q.indexOf('，')
        ? x * 1.5
        : x * 3;
    if (q.endsWith('外接圓半徑 = ？')) return (2 * h) / 3;
    if (q.endsWith('內切圓半徑 = ？')) return h / 3;
    if (q.endsWith('高 = ？')) return h;
  }
  throw new Error('unhandled ' + t + ' ' + p);
}

test('every type: answer recomputed from the numbers in the prompt; choices distinct', () => {
  for (const type of Object.keys(C.CENTER_TYPES)) {
    for (let s = 1; s <= 400; s++) {
      const it = C.centerItem(type, s * 7919 + 13);
      assert.ok(it.answer >= 0 && it.answer < it.choices.length, `${type} answer index`);
      assert.equal(new Set(it.choices).size, it.choices.length, `${type} distinct: ${it.choices}`);
      assert.ok(it.choices.length >= 3, type);
      const exp = expected(it);
      const got = it.choices[it.answer];
      if (typeof exp === 'number') {
        assert.ok(
          Math.abs(val(got) - exp) < 1e-9,
          `${type}: ${it.prompt} → ${got}, expected ${exp}`,
        );
        // 錯誤選項都不等於正確答案
        for (const [i, c] of it.choices.entries())
          if (i !== it.answer)
            assert.ok(Math.abs(val(c) - exp) > 1e-9, `${type} dup correct ${it.choices}`);
        assert.ok(
          it.choices.every((c) => val(c) > 0),
          `${type} positive ${it.choices}`,
        );
      } else assert.equal(got, exp, `${type}: ${it.prompt}`);
      if (it.figure) assert.ok(!/NaN|Infinity/.test(it.figure), `${type} figure ok`);
    }
  }
});

test('deck: both sides same type each pair, no repeats in a game, reproducible', () => {
  for (const focus of ['mix', 'concept', 'calc']) {
    for (const seed of [1, 2, 3, 12345, 999999]) {
      const d = C.centerDuelDeck(seed, focus);
      const d2 = C.centerDuelDeck(seed, focus);
      const keys = new Set();
      const allowed = C.centerTypesFor(focus);
      for (let i = 0; i < 40; i++) {
        const [a, b] = d.pair(i);
        assert.equal(a.type, b.type);
        assert.ok(allowed.includes(a.type));
        assert.ok(!keys.has(a.key) && !keys.has(b.key), `repeat ${focus} ${seed} ${i}`);
        keys.add(a.key);
        keys.add(b.key);
        assert.equal(d2.pair(i)[0].key, a.key);
        if (i > 0 && i < 15) assert.notEqual(d.pair(i - 1)[0].type, a.type);
      }
    }
  }
});

test('incircle (r = 2A / perimeter) items come from real triangles (Heron)', () => {
  assert.ok(C.RP_TRIANGLES.length >= 20);
  for (const t of C.RP_TRIANGLES) {
    const [a, b, c] = t.sides;
    assert.ok(a + b > c && a + c > b && b + c > a);
    const s = t.p / 2;
    assert.equal(t.A * t.A, s * (s - a) * (s - b) * (s - c));
    assert.equal(t.r, (2 * t.A) / t.p);
  }
  for (let s = 1; s <= 300; s++) {
    const it = C.centerItem('rp', s);
    const [per, x] = it.prompt.match(/\d+/g).map(Number);
    const ok = it.prompt.includes('面積 = ？')
      ? C.RP_TRIANGLES.some((t) => t.p === per && t.r === x)
      : C.RP_TRIANGLES.some((t) => t.p === per && t.A === x);
    assert.ok(ok, it.prompt);
  }
});

test('deck: each pair uses the same sub-type (same steps) and, for calculations, different answers', () => {
  for (const focus of ['mix', 'calc', 'concept']) {
    for (let seed = 1; seed <= 30; seed++) {
      const d = C.centerDuelDeck(seed, focus);
      for (let i = 0; i < 30; i++) {
        const [a, b] = d.pair(i);
        assert.equal(a.key.split('|')[0], b.key.split('|')[0], `${a.key} vs ${b.key}`);
        if (a.type !== 'def' && a.type !== 'pos')
          assert.notEqual(a.choices[a.answer], b.choices[b.answer], `${a.prompt} / ${b.prompt}`);
      }
    }
  }
});

test('deck: every type actually appears in its focus (definition questions included)', () => {
  for (const focus of ['concept', 'mix']) {
    const seenTypes = new Set();
    for (let seed = 1; seed <= 10; seed++) {
      const d = C.centerDuelDeck(seed, focus);
      for (let i = 0; i < 30; i++) seenTypes.add(d.pair(i)[0].type);
    }
    for (const t of C.centerTypesFor(focus)) assert.ok(seenTypes.has(t), `${focus} missing ${t}`);
  }
});
