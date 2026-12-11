import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'classroom-duel-match-'));
await build({
  entryPoints: [resolve('shared/duel-match.ts'), resolve('shared/duel-roster.ts')],
  outdir: dir,
  bundle: true,
  platform: 'node',
  format: 'esm',
  outExtension: { '.js': '.mjs' },
  logLevel: 'silent',
});

const {
  duelTierOfScore,
  mergeDuelRoster,
  normalizeDuelClass,
  pickMatchedPair,
  pickSimilarOpponent,
  recommendedCrossFocus,
  recommendedQuadTypes,
} = await import(pathToFileURL(join(dir, 'duel-match.mjs')).href);
const { DUEL_ROSTER } = await import(pathToFileURL(join(dir, 'duel-roster.mjs')).href);

test.after(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('三班基準名冊齊全且無姓名欄位', () => {
  assert.equal(DUEL_ROSTER['909'].length, 25);
  assert.equal(DUEL_ROSTER['806'].length, 28);
  assert.equal(DUEL_ROSTER['815'].length, 32);
  for (const list of Object.values(DUEL_ROSTER)) {
    for (const s of list) {
      assert.equal('name' in s, false);
      assert.ok(s.score >= 0 && s.score <= 100);
      assert.equal(s.tier, duelTierOfScore(s.score));
    }
  }
});

test('班級名稱正規化與數位成績合併會即時更新分數與分級', () => {
  assert.equal(normalizeDuelClass('8年15班'), '815');
  assert.equal(normalizeDuelClass('806'), '806');
  assert.equal(normalizeDuelClass('九年九班'), '909');
  assert.equal(normalizeDuelClass('801'), null);

  const merged = mergeDuelRoster(DUEL_ROSTER['815'], { 7: 100 });
  const s7Base = DUEL_ROSTER['815'].find((x) => x.seat === 7);
  const s7New = merged.find((x) => x.seat === 7);
  assert.ok(s7Base && s7New);
  assert.equal(s7New.digitalScore, 100);
  assert.equal(s7New.score, Math.round((0.85 * s7Base.score + 0.15 * 100) * 10) / 10);
  assert.equal(s7New.tier, duelTierOfScore(s7New.score));
});

test('相近程度對手配對優先同分級、分差最小且避開剛比過者', () => {
  const list = DUEL_ROSTER['815'];
  const opp12 = pickSimilarOpponent(list, 12);
  const s12 = list.find((x) => x.seat === 12);
  assert.ok(opp12 && s12);
  assert.notEqual(opp12.seat, 12);
  assert.equal(opp12.tier, s12.tier);

  const used = new Set();
  const p1 = pickMatchedPair(list, 'A', used, () => 0.1);
  assert.ok(p1);
  assert.equal(p1[0].tier, 'A');
  assert.equal(p1[1].tier, 'A');
  assert.notEqual(p1[0].seat, p1[1].seat);
  used.add(p1[0].seat);
  used.add(p1[1].seat);

  const p2 = pickMatchedPair(list, 'A', used, () => 0.1);
  assert.ok(p2);
  assert.equal(used.has(p2[0].seat), false);
  assert.equal(used.has(p2[1].seat), false);
});

test('依對戰程度平均分推薦合適難度重點與題型', () => {
  assert.equal(recommendedCrossFocus(45), 'a1');
  assert.equal(recommendedCrossFocus(62), 'a-not-1');
  assert.equal(recommendedCrossFocus(76), 'gcf');
  assert.equal(recommendedCrossFocus(88), 'mix');

  assert.deepEqual(recommendedQuadTypes(45), ['gcf', 'special']);
  assert.deepEqual(recommendedQuadTypes(90), ['gcf', 'special', 'cross', 'complete', 'qf']);
});
