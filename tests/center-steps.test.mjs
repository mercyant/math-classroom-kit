// 三角形的三心・引導式解題：每一題的計畫（選性質 → 拖數字 → 拖答案卡）和題目答案一致、數字磚夠用、判定正確。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'mck-center-steps-test-'));
test.after(() => rm(dir, { recursive: true, force: true }));
await build({
  entryPoints: [resolve('shared/center-duel.ts'), resolve('shared/center-steps.ts')],
  outdir: dir,
  bundle: true,
  platform: 'node',
  format: 'esm',
  outExtension: { '.js': '.mjs' },
  logLevel: 'silent',
});
const C = await import(pathToFileURL(join(dir, 'center-duel.mjs')).href);
const P = await import(pathToFileURL(join(dir, 'center-steps.mjs')).href);

const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());

test('every plan: one correct property, enough tiles, last step equals the answer card', () => {
  for (const type of Object.keys(C.CENTER_TYPES)) {
    for (let s = 1; s <= 300; s++) {
      const it = C.centerItem(type, s * 7919 + 13);
      const plan = P.centerPlan(it);
      assert.ok(plan.prop >= 0 && plan.prop < plan.props.length, it.key);
      assert.equal(new Set(plan.props).size, plan.props.length, it.key);
      assert.ok(plan.props.length >= 3, it.key);
      for (const st of plan.steps) {
        const have = count(st.tiles);
        for (const ans of st.answers) {
          for (const [v, n] of count(Object.values(ans)))
            assert.ok((have.get(v) || 0) >= n, `${it.key}: tile ${v} missing in ${st.tiles}`);
          // 每一組正解判定為全對
          assert.equal(P.judgeCenterStep(st, ans).size, 0, it.key);
        }
        // 都是空的：不判定
        assert.equal(P.judgeCenterStep(st, {}), null);
        assert.ok(st.tiles.length <= 10, `${it.key} too many tiles`);
      }
      if (plan.steps.length && type !== 'pos') {
        const last = plan.steps.at(-1);
        const slots = Object.keys(last.answers[0]);
        const v = last.answers[0][slots.at(-1)];
        assert.equal(
          v,
          it.choices[it.answer].replace('°', ''),
          `${it.key}: ${P.stepLine(last, last.answers[0])} vs ${it.choices[it.answer]}`,
        );
      }
    }
  }
});

test('position plan: largest angle and triangle kind match the answer', () => {
  for (let s = 1; s <= 300; s++) {
    const it = C.centerItem('pos', s);
    const plan = P.centerPlan(it);
    const ans = it.choices[it.answer];
    if (!it.prompt.includes('外心')) {
      assert.equal(plan.props[plan.prop], P.PROP.posIn);
      assert.equal(ans, '△ABC 的內部');
      continue;
    }
    const kind = plan.steps[0].answers[0].k;
    assert.equal(
      ans === '△ABC 的內部' ? '銳角' : ans === '△ABC 的外部' ? '鈍角' : '直角',
      kind,
      it.prompt,
    );
  }
});

test('distractor properties are never also correct for the question', () => {
  const pairs = [
    [P.PROP.bic, P.PROP.bisect],
    [P.PROP.median, P.PROP.equil],
  ];
  for (const type of Object.keys(C.CENTER_TYPES))
    for (let s = 1; s <= 200; s++) {
      const plan = P.centerPlan(C.centerItem(type, s));
      const ok = plan.props[plan.prop];
      for (const [a, b] of pairs)
        if (ok === a || ok === b)
          assert.ok(!plan.props.includes(ok === a ? b : a), plan.props.join(' / '));
    }
});

test('judge marks only the wrong slots', () => {
  const it = C.centerItem('median', 5);
  const st = P.centerPlan(it).steps[0];
  const good = st.answers[0];
  const slots = Object.keys(good);
  const bad = { ...good, [slots[0]]: 'x' };
  assert.deepEqual([...P.judgeCenterStep(st, bad)], [slots[0]]);
});

test('position questions: both sides of a pair need the same amount of work', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const d = C.centerDuelDeck(seed, 'concept');
    for (let i = 0; i < 30; i++) {
      const [a, b] = d.pair(i);
      assert.equal(
        P.centerPlan(a).steps.length,
        P.centerPlan(b).steps.length,
        `${a.key} vs ${b.key}`,
      );
    }
  }
});

test('usable properties are never offered as wrong choices', () => {
  for (let s = 1; s <= 300; s++) {
    const pos = P.centerPlan(C.centerItem('pos', s));
    assert.ok(!pos.props.includes(P.PROP.rightO));
    const area = P.centerPlan(C.centerItem('area', s));
    assert.ok(!area.props.includes(P.PROP.median));
  }
});
