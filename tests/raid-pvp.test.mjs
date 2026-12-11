// 紅藍魔王對決的戰況規則（shared/raid-pvp.ts）：剋制、疲乏、號令、人數換算、背水一戰、決戰時刻、隊長輪替、署名過濾、三種角色排行榜。
// 伺服器的 API（分隊、抽題、作答、號令、署名、換角色）在 tests/raid-pvp-api.test.mjs。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'raid-pvp-'));
test.after(() => rm(dir, { recursive: true, force: true }));
await build({ entryPoints: [resolve('shared/raid-pvp.ts')], outdir: dir, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent' });
const P = await import(pathToFileURL(join(dir, 'raid-pvp.mjs')).href);

// 預設關掉疲乏（from 100%），只測要測的規則；疲乏的測試用 P.pvpConfig(480)
// 突發事件另外測（下面的「突發事件」各題），其他規則的測試先關掉
const C = (patch = {}) => ({ ...P.pvpConfig(480), fatigue: { window: 30_000, from: 100, min: 60 }, surge: undefined, ...patch });
const ans = (t, seat, team, kind, ok = true, w = 12, extra = {}) => ({ t, seat, team, kind, ok, w, ...extra });
const order = (t, seat, team, kind, w = 12) => ({ t, seat, team, kind, op: 'order', w });

test('config: 8 分鐘為基準，短的場次普攻與計量變快（最多 1.6 倍）', () => {
  assert.equal(P.pvpConfig(480).lenK, 1);
  assert.equal(P.pvpConfig(300).lenK, 1.6);
  assert.equal(P.pvpConfig(600).lenK, 0.8);
  assert.equal(P.pvpConfig(480).hp, 1000);
});

test('普攻：沒有護盾直接扣血；有護盾就扣對方護盾、打不到血（護盾完全擋普攻）', () => {
  const c = C();
  let s = P.pvpReplay(c, [ans(1000, 1, 'red', 'attack')], 1000);
  assert.equal(s.side.blue.hp, 1000 - c.atk);
  // 藍隊先存護盾（每題 2 秒），紅隊的普攻扣 1 秒護盾、不扣血
  s = P.pvpReplay(c, [ans(1000, 2, 'blue', 'shield'), ans(2000, 1, 'red', 'attack')], 2000);
  assert.equal(s.side.blue.hp, 1000);
  assert.equal(s.side.blue.shield, c.shieldMs - c.blockMs);
  assert.equal(s.log.at(-1).k, 'block');
  // 守護榜：擋下的次數記在存護盾的人身上
  assert.equal(s.stats['2'].blocks, 1);
});

test('普攻：護盾只剩一點點時照比例擋掉一部分', () => {
  const c = C({ shieldMs: 500, decayEvery: 9e9 });
  const s = P.pvpReplay(c, [ans(1000, 2, 'blue', 'shield'), ans(2000, 1, 'red', 'attack')], 2000);
  assert.equal(s.side.blue.shield, 0);
  assert.equal(s.side.blue.hp, 1000 - c.atk / 2);
});

test('護盾：每題存 2 秒、上限 30 秒、每 10 秒流失 1 秒；角色被動多 0.5 秒', () => {
  const c = C();
  const many = Array.from({ length: 20 }, (_, i) => ans(100 + i, 2, 'blue', 'shield'));
  let s = P.pvpReplay(c, many, 200);
  assert.equal(s.side.blue.shield, c.shieldMax);
  s = P.pvpReplay(c, many, 10_000);
  assert.equal(s.side.blue.shield, c.shieldMax - c.decayMs);
  s = P.pvpReplay(c, [ans(1000, 2, 'blue', 'shield', true, 12, { role: 'guard' })], 1000);
  assert.equal(s.side.blue.shield, c.shieldMs + c.passive.shield);
});

test('大招：計量滿 100 預告 10 秒再落下；落下時先打碎 40% 護盾，剩下的每 3 秒擋一成', () => {
  const c = C({ gauge: 50 });
  // 藍隊存 12 秒護盾
  const shields = Array.from({ length: 6 }, (_, i) => ans(100 + i, 9, 'blue', 'shield'));
  const ults = [ans(1000, 1, 'red', 'ultimate'), ans(1100, 2, 'red', 'ultimate')];
  let s = P.pvpReplay(c, [...shields, ...ults], 1100);
  assert.equal(s.side.red.ultAt, 11_100);
  assert.equal(s.log.at(-1).k, 'warn');
  s = P.pvpReplay(c, [...shields, ...ults], 11_100);
  const e = s.log.find((x) => x.k === 'ult');
  // 12 秒護盾 −（10 秒時流失 1 秒）＝ 11 秒；打碎 40%（4.4 秒），剩 6.6 秒擋 20%
  assert.equal(e.broke, 4400);
  assert.equal(e.blockPct, 20);
  // 2 人合擊 1.1 倍
  assert.equal(e.x, 1.1);
  assert.equal(e.n, Math.round(c.ult * 1.1 * 0.8));
  assert.equal(s.side.blue.hp, 1000 - e.n);
});

test('剋制：對方大招預告中，每一下沒被擋的普攻削 3%（最多 50%）；被擋下的不算', () => {
  const c = C({ gauge: 100 });
  const base = [ans(1000, 1, 'red', 'ultimate')];
  const hits = Array.from({ length: 5 }, (_, i) => ans(2000 + i * 100, 20, 'blue', 'attack'));
  let s = P.pvpReplay(c, [...base, ...hits], 11_000);
  const e = s.log.find((x) => x.k === 'ult');
  assert.equal(e.cut, 15);
  assert.equal(e.n, Math.round(c.ult * (1 - 0.15)));
  // 削到 50% 就停
  const lots = Array.from({ length: 30 }, (_, i) => ans(2000 + i * 100, 20, 'blue', 'attack'));
  s = P.pvpReplay(c, [...base, ...lots], 11_000);
  assert.equal(s.log.find((x) => x.k === 'ult').cut, 50);
  // 紅隊有護盾：藍隊的普攻被擋下，不會削
  const guard = Array.from({ length: 10 }, (_, i) => ans(500 + i, 3, 'red', 'shield'));
  s = P.pvpReplay(c, [...guard, ...base, ...hits], 11_000);
  assert.equal(s.log.find((x) => x.k === 'ult').cut, undefined);
});

test('答錯：對方大招計量 +3%（人數換算），自己不扣血', () => {
  const c = C();
  const s = P.pvpReplay(c, [ans(1000, 1, 'red', 'attack', false)], 1000);
  assert.equal(s.side.blue.ult, c.wrongGauge);
  assert.equal(s.side.red.hp, 1000);
  const small = P.pvpReplay(c, [ans(1000, 1, 'red', 'attack', false, 6)], 1000);
  assert.equal(small.side.blue.ult, c.wrongGauge * 2);
});

test('人數換算：6 人隊伍每一題效果是 12 人隊伍的 2 倍', () => {
  const c = C();
  const a = P.pvpReplay(c, [ans(1000, 1, 'red', 'attack', true, 6)], 1000);
  const b = P.pvpReplay(c, [ans(1000, 1, 'red', 'attack', true, 12)], 1000);
  assert.equal(1000 - a.side.blue.hp, 2 * (1000 - b.side.blue.hp));
  assert.equal(P.pvpScale(c, 24), 0.5);
  assert.equal(P.pvpScale(c, 100), 0.25);
});

test('疲乏：最近 30 秒答對的題裡某一類超過 60%，效果逐漸降到最低 60%', () => {
  const c = P.pvpConfig(480);
  const side = { recent: Array.from({ length: 10 }, (_, i) => ({ t: 1000 + i, kind: 'attack', seat: i })) };
  assert.equal(P.pvpFatigue(c, side, 'attack', 2000, 12), 0.6);
  assert.equal(P.pvpFatigue(c, side, 'shield', 2000, 12), 1);
  // 80%：降一半（0.8）
  side.recent = [...side.recent.slice(0, 8), { t: 1100, kind: 'shield', seat: 99 }, { t: 1100, kind: 'ultimate', seat: 98 }];
  assert.equal(P.pvpFatigue(c, side, 'attack', 2000, 12), 0.8);
  // 30 秒前的不算；題數太少不算
  assert.equal(P.pvpFatigue(c, side, 'attack', 40_000, 12), 1);
  assert.equal(P.pvpFatigue(c, { recent: side.recent.slice(0, 3) }, 'attack', 2000, 12), 1);
  // 實際效果：全隊連續普攻後傷害變小
  const hits = Array.from({ length: 10 }, (_, i) => ans(1000 + i * 100, i + 1, 'red', 'attack'));
  const s = P.pvpReplay(c, hits, 3000);
  const last = s.log.filter((x) => x.k === 'atk').at(-1);
  assert.equal(last.eff, 0.6);
});

test('隊長號令：20 秒內聽令答對效果 +20%；冷卻 40 秒內的號令不算', () => {
  const c = C();
  let s = P.pvpReplay(c, [order(1000, 5, 'red', 'attack'), ans(2000, 1, 'red', 'attack')], 2000);
  const e = s.log.at(-1);
  assert.equal(e.obey, true);
  assert.equal(e.eff, 1.2);
  assert.equal(s.side.blue.hp, 1000 - c.atk * 1.2);
  assert.equal(s.stats['1'].obeyed, 1);
  // 21 秒後已經過期
  s = P.pvpReplay(c, [order(1000, 5, 'red', 'attack'), ans(22_000, 1, 'red', 'attack')], 22_000);
  assert.equal(s.log.at(-1).obey, undefined);
  // 不同類：沒有加成
  s = P.pvpReplay(c, [order(1000, 5, 'red', 'shield'), ans(2000, 1, 'red', 'attack')], 2000);
  assert.equal(s.log.at(-1).obey, undefined);
  // 冷卻中
  s = P.pvpReplay(c, [order(1000, 5, 'red', 'attack'), order(10_000, 5, 'red', 'shield')], 10_000);
  assert.equal(s.side.red.order, 'attack');
  assert.equal(P.pvpOrderReady(c, s.side.red), 41_000);
  s = P.pvpReplay(c, [order(1000, 5, 'red', 'attack'), order(41_000, 5, 'red', 'shield')], 41_000);
  assert.equal(s.side.red.order, 'shield');
});

test('背水一戰：血量低於一半時大招計量加倍；決戰時刻（最後 60 秒）傷害 ×1.5', () => {
  const c = C({ atk: 600, decayEvery: 9e9 });
  let s = P.pvpReplay(c, [ans(1000, 1, 'red', 'attack'), ans(2000, 2, 'blue', 'ultimate')], 2000);
  assert.ok(s.side.blue.low);
  assert.equal(s.log.find((x) => x.k === 'low').team, 'blue');
  assert.equal(s.side.blue.ult, c.gauge * (1 + c.lowGauge / 100));
  const c2 = C();
  s = P.pvpReplay(c2, [ans(421_000, 1, 'red', 'attack')], 421_000);
  assert.ok(s.final);
  assert.equal(s.side.blue.hp, 1000 - c2.atk * 1.5);
  assert.ok(s.log.some((x) => x.k === 'final'));
});

test('勝負：先打到 0 獲勝；時間到比剩餘血量，一樣是平手', () => {
  const c = C({ atk: 600 });
  let s = P.pvpReplay(c, [ans(1000, 1, 'red', 'attack'), ans(2000, 1, 'red', 'attack')], 3000);
  assert.equal(s.result, 'red');
  assert.equal(s.endAt, 2000);
  // 結束後的動作不算
  s = P.pvpReplay(c, [ans(1000, 1, 'red', 'attack'), ans(2000, 1, 'red', 'attack'), ans(2500, 2, 'blue', 'attack')], 3000);
  assert.equal(s.side.red.hp, 1000);
  s = P.pvpReplay(C(), [ans(1000, 1, 'blue', 'attack')], 480_000);
  assert.equal(s.result, 'blue');
  assert.equal(s.log.at(-1).k, 'timeout');
  s = P.pvpReplay(C(), [], 480_000);
  assert.equal(s.result, 'draw');
});

test('重算一致：同一串動作在任何時間點分段推算，結果和一次推算一樣', () => {
  const c = C();
  const acts = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let t = 500; t < 470_000; t += 400 + Math.floor(rnd() * 1500)) {
    const team = rnd() < 0.5 ? 'red' : 'blue';
    if (rnd() < 0.03) acts.push(order(t, 1, team, P.PVP_KINDS[Math.floor(rnd() * 3)]));
    else acts.push(ans(t, 1 + Math.floor(rnd() * 24), team, P.PVP_KINDS[Math.floor(rnd() * 3)], rnd() < 0.75, 12, { role: P.PVP_ROLES[Math.floor(rnd() * 3)] }));
  }
  const whole = P.pvpReplay(c, acts, 480_000);
  const s = P.pvpStart(c);
  for (const a of acts) {
    P.pvpAdvance(c, s, a.t - 1);
    P.pvpAct(c, s, a);
  }
  P.pvpAdvance(c, s, 480_000);
  assert.deepEqual(s, whole);
});

test('隊長：每 2 分鐘照名單輪一位；最近 90 秒沒作答的人跳過；老師可以換下一位', () => {
  const roster = [3, 5, 8];
  assert.equal(P.pvpCaptain(roster, [], 0), 3);
  assert.equal(P.pvpCaptain(roster, [], 119_999), 3);
  assert.equal(P.pvpCaptain(roster, [], 120_000), 5);
  assert.equal(P.pvpCaptain(roster, [], 360_000), 3);
  // 輪到 5 號但他 90 秒內沒作答，8 號有：換 8 號
  assert.equal(P.pvpCaptain(roster, [{ t: 100_000, seat: 8 }], 130_000), 8);
  // 老師按換下一位（shift）
  assert.equal(P.pvpCaptain(roster, [], 1000, 1), 5);
  assert.equal(P.pvpCaptain([], [], 0), null);
  assert.equal(P.pvpCaptainNext(130_000), 240_000);
});

test('署名過濾：拿掉 HTML 符號、控制與零寬字元，最多 8 個字', () => {
  assert.equal(P.pvpSign('<b>火焰</b>'), 'b火焰b');
  assert.equal(P.pvpSign('  一二三四五六七八九十 '), '一二三四五六七八');
  assert.equal(P.pvpSign('a​b‮c\nd'), 'abcd');
  assert.equal(P.pvpSign('"onload=x'), 'onloadx');
  assert.equal(P.pvpSign('🔥🔥🔥🔥🔥🔥🔥🔥🔥'), '🔥'.repeat(8));
  assert.equal(P.pvpSign(null), '');
  assert.equal(P.pvpSign('   '), '');
});

test('三種角色排行榜：守護（護盾秒數）、突擊（普攻傷害）、術者（大招計量），兩隊合排、每榜前 5', () => {
  const c = C({ decayEvery: 9e9 });
  const acts = [
    ans(1000, 1, 'red', 'shield'),
    ans(1100, 1, 'red', 'shield'),
    ans(1200, 2, 'blue', 'shield'),
    ans(1300, 3, 'blue', 'attack'),
    ans(1400, 4, 'red', 'attack'),
    ans(1500, 4, 'red', 'attack'),
    ans(1600, 5, 'blue', 'ultimate'),
    ans(1700, 6, 'red', 'ultimate'),
    ans(1800, 6, 'red', 'ultimate'),
    // 1 號換角色後也做普攻：分別計入
    ans(1900, 1, 'red', 'attack'),
  ];
  const s = P.pvpReplay(c, acts, 2000);
  const guard = P.pvpRanks(s, 'guard');
  assert.deepEqual(guard.map((r) => [r.seat, r.team, r.main]), [[1, 'red', 4], [2, 'blue', 2]]);
  const archer = P.pvpRanks(s, 'archer');
  // 4 號的兩下都被藍隊的 2 秒護盾擋下（0 傷害，但答對 2 題）；1 號換做普攻時藍隊護盾已經被打光，打到血
  assert.deepEqual(archer.map((r) => [r.seat, r.main, r.sub]), [[1, c.atk, 1], [4, 0, 2], [3, 0, 1]]);
  const caster = P.pvpRanks(s, 'caster');
  assert.deepEqual(caster.map((r) => r.seat), [6, 5]);
  assert.equal(caster[0].main, Math.round(2 * c.gauge));
  // 前 5 名
  const lots = Array.from({ length: 9 }, (_, i) => ans(1000 + i, i + 1, i % 2 ? 'red' : 'blue', 'shield'));
  assert.equal(P.pvpRanks(P.pvpReplay(c, lots, 2000), 'guard').length, 5);
});

test('戰況警示：敵方大招預告時提醒護盾秒數並閃護盾／普攻；敵方護盾厚時建議蓄大招', () => {
  const c = C({ gauge: 100 });
  let s = P.pvpReplay(c, [ans(1000, 1, 'red', 'ultimate'), ans(1100, 2, 'blue', 'shield')], 2000);
  const a = P.pvpAlerts(c, s, 'blue', 2000);
  assert.match(a[0].text, /敵方大招 9 秒後落下，我方護盾只剩 2 秒/);
  assert.deepEqual(a[0].flash, ['shield', 'attack']);
  const thick = Array.from({ length: 5 }, (_, i) => ans(1000 + i, 9, 'blue', 'shield'));
  s = P.pvpReplay(C(), thick, 2000);
  assert.ok(P.pvpAlerts(C(), s, 'red', 2000).some((x) => x.flash.includes('ultimate') && /敵方護盾/.test(x.text)));
});

test('陣型條：最近 30 秒三類各有幾位同學在做（每人只算最近的一類）', () => {
  const c = C();
  const s = P.pvpReplay(c, [ans(1000, 1, 'red', 'attack'), ans(2000, 1, 'red', 'shield', false), ans(3000, 2, 'red', 'ultimate'), ans(4000, 3, 'red', 'ultimate')], 5000);
  assert.deepEqual(P.pvpFormation(s.side.red, 5000), { attack: 0, shield: 1, ultimate: 2 });
  assert.deepEqual(P.pvpFormation(s.side.red, 40_000), { attack: 0, shield: 0, ultimate: 0 });
});

/* ───────── 突發事件 ───────── */
// 2 人對 2 人（w＝2），種子固定；疲乏關掉
const S = (seed = 1, patch = {}) => ({ ...P.pvpConfig(480, {}, seed), fatigue: { window: 30_000, from: 100, min: 60 }, ...patch });
const span = 480_000 - 60_000;

test('突發事件：時間點在決戰前那一段的 25／50／75%，依種子 ±15 秒（整秒、各裝置一樣）', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const c = S(seed);
    for (let i = 0; i < 3; i++) {
      const at = P.pvpSurgePlan(c, i);
      const base = (span * [25, 50, 75][i]) / 100;
      assert.ok(Math.abs(at - base) <= 15_000, `${seed}/${i}: ${at}`);
      assert.equal(at % 1000, 0);
      assert.equal(at, P.pvpSurgePlan(S(seed), i));
      seen.add(at - base);
    }
  }
  assert.ok(seen.size > 5, '不同種子要有不同的偏移');
  // 開戰時就排好第一次
  const c = S();
  assert.equal(P.pvpStart(c).surge.next, P.pvpSurgePlan(c, 0));
  // 預告：開始前 10 秒的警示
  const at = P.pvpSurgePlan(c, 0);
  const s = P.pvpReplay(c, [], at - 4000);
  assert.match(P.pvpAlerts(c, s, 'red', at - 4000)[0].text, /4 秒後突發事件「記憶大考驗」/);
});

test('突發事件：依序記憶→理解→應用，每場 3 次；事件中計時暫停，決戰時刻不會有事件', () => {
  const c = S();
  const s = P.pvpReplay(c, [], P.pvpMaxMs(c));
  assert.deepEqual(s.surge.done.map((d) => d.kind), ['attack', 'shield', 'ultimate']);
  // 沒人作答：每次都拖滿上限（記憶 40、理解 60、應用 90 秒），結束時間延後 3 分 10 秒
  assert.deepEqual(c.surge.maxBy, { attack: 40_000, shield: 60_000, ultimate: 90_000 });
  assert.deepEqual(s.surge.done.map((d) => d.end - d.at), [40_000, 60_000, 90_000]);
  assert.equal(s.surge.paused, 190_000);
  assert.equal(s.endAt, 480_000 + 190_000);
  assert.equal(P.pvpMaxMs(c), 480_000 + 190_000);
  const final = s.log.find((x) => x.k === 'final');
  assert.ok(s.surge.done.every((d) => d.end <= final.t));
});

test('突發事件：一般戰鬥暫停（普攻、號令不算、護盾不流失、預告中的大招延後）', () => {
  const c = S(1, { gauge: 100 });
  // 事件開始的那一刻剛好是護盾流失的時間時，那一次流失會延到事件結束；這裡選不重疊的種子
  assert.notEqual(P.pvpSurgePlan(c, 0) % c.decayEvery, 0);
  const at = P.pvpSurgePlan(c, 0);
  const acts = [ans(at - 3000, 1, 'red', 'ultimate', true, 2), ans(at - 2000, 3, 'blue', 'shield', true, 2), ans(at + 1000, 1, 'red', 'shield', true, 2), order(at + 1500, 1, 'red', 'attack', 2)];
  const s = P.pvpReplay(c, acts, at + 30_000);
  assert.ok(s.surge.cur, '紅隊 1 號沒做這一類、藍隊沒人作答：還沒達到 80%');
  assert.equal(s.side.red.shield, 0, '事件中別的題型不算');
  assert.equal(s.side.red.order, null, '事件中號令不算');
  assert.equal(s.side.blue.hp, 1000, '大招還沒落下');
  const blueShield = s.side.blue.shield;
  // 事件結束（最長 40 秒）後：大招延後 40 秒、護盾在事件中沒有流失
  const t2 = P.pvpReplay(c, acts, at + 40_000);
  assert.equal(t2.surge.cur, null);
  assert.equal(t2.side.blue.shield, blueShield);
  assert.equal(t2.side.red.ultAt, at - 3000 + c.warnMs + 40_000);
});

test('突發事件：每人只算前 2 題；全員做完立刻結算；補血＝20%×答對率、不超過最大血量；答對率高的一隊拿加碼', () => {
  const c = S(1, { atk: 100 });
  const k = P.pvpScale(c, 2);
  const at = P.pvpSurgePlan(c, 0);
  // 開戰後紅隊被打掉 300 血、藍隊 100 血（w＝2）
  const pre = [ans(1000, 3, 'blue', 'attack', true, 2), ans(2000, 1, 'red', 'attack', true, 2)];
  // 事件中：紅隊 4/4 全對、藍隊 2/4；1 號多做的第 3 題是加分題（答錯，不算隊伍）
  const ev = [
    ans(at + 1000, 1, 'red', 'attack', true, 2),
    ans(at + 2000, 1, 'red', 'attack', true, 2),
    ans(at + 2500, 1, 'red', 'attack', false, 2),
    ans(at + 3000, 2, 'red', 'attack', true, 2),
    ans(at + 4000, 3, 'blue', 'attack', true, 2),
    ans(at + 5000, 3, 'blue', 'attack', false, 2),
    ans(at + 6000, 4, 'blue', 'attack', true, 2),
    ans(at + 6200, 4, 'blue', 'attack', false, 2),
  ];
  let s = P.pvpReplay(c, [...pre, ...ev], at + 6500);
  assert.ok(s.surge.cur, '2 號還差 1 題');
  const red0 = 1000 - c.atk * c.lenK * k;
  assert.equal(s.side.red.hp, red0);
  const last = ans(at + 7000, 2, 'red', 'attack', true, 2);
  s = P.pvpReplay(c, [...pre, ...ev, last], at + 7000);
  const d = s.surge.done[0];
  assert.equal(d.end, at + 7000, '全員做完立刻結算');
  assert.deepEqual(d.acc, { red: 100, blue: 50 });
  assert.equal(d.heal.red, Math.min(1000 - red0, 200));
  assert.equal(d.heal.blue, Math.min(c.atk * c.lenK * k, 100));
  assert.equal(d.win, 'red');
  // 普攻事件的加碼：打對方 8% 最大血量（不被護盾擋）
  assert.equal(s.side.blue.hp, Math.min(1000, 1000 - c.atk * c.lenK * k + d.heal.blue) - 80);
  // 個人：1、2 號 2 題全對得星星；計時延後事件的長度
  assert.equal(s.stats['1'].stars, 1);
  assert.equal(s.stats['2'].stars, 1);
  assert.equal(s.stats['3'].stars || 0, 0);
  assert.equal(s.surge.paused, 7000);
  // 挑戰成功：2 號之前沒做過任何題，記憶是他做最少的一類
  assert.equal(s.stats['2'].challenge, 1);
  // 補血不超過最大血量：沒受傷的隊伍全對也補 0
  const s2 = P.pvpReplay(c, [ans(1000, 1, 'red', 'shield', true, 1), ans(1000, 3, 'blue', 'shield', true, 1), ans(at + 1000, 1, 'red', 'attack', true, 1), ans(at + 2000, 1, 'red', 'attack', true, 1), ans(at + 3000, 3, 'blue', 'attack', true, 1), ans(at + 4000, 3, 'blue', 'attack', true, 1)], at + 4000);
  assert.deepEqual(s2.surge.done[0].heal, { red: 0, blue: 0 });
});

test('突發事件：兩隊差 5 個百分點以內平手（沒有加碼）；護盾、大招事件的加碼', () => {
  // 這裡要等兩隊 10 人全做完才結算（全員門檻），比較答對率
  const c0 = S(3);
  const c = { ...c0, surge: { ...c0.surge, quorum: 100 } };
  // 10 人對 10 人：紅 15/20＝75%、藍 14/20＝70% → 平手
  const at = P.pvpSurgePlan(c, 0);
  // 開戰後兩隊都有人作答過（隊伍人數 10 記在戰況裡）
  const acts = [ans(1000, 1, 'red', 'shield', true, 10), ans(1000, 21, 'blue', 'shield', true, 10)];
  for (let i = 0; i < 10; i++) {
    acts.push(ans(at + 100 + i, i + 1, 'red', 'attack', i < 8, 10), ans(at + 200 + i, i + 1, 'red', 'attack', i < 7, 10));
    acts.push(ans(at + 300 + i, i + 21, 'blue', 'attack', i < 7, 10), ans(at + 400 + i, i + 21, 'blue', 'attack', i < 7, 10));
  }
  const s = P.pvpReplay(c, acts, at + 1000);
  assert.deepEqual(s.surge.done[0].acc, { red: 75, blue: 70 });
  assert.equal(s.surge.done[0].win, null);
  assert.equal(s.surge.done[0].bonus, 0);
  // 第 2 次（護盾）：只有紅隊作答 → 紅隊送 15 秒護盾；第 3 次（大招）→ 計量 +50%
  const full = P.pvpReplay(c, [], P.pvpMaxMs(c));
  const ev2 = full.surge.done[1].at,
    ev3 = full.surge.done[2].at;
  const s2 = P.pvpReplay(c, [ans(ev2 + 100, 1, 'red', 'shield', true, 1), ans(ev2 + 200, 1, 'red', 'shield', true, 1)], ev2 + 60_000);
  assert.equal(s2.surge.done[0].win, null, '第 1 次沒人作答：兩隊都 0%');
  assert.equal(s2.surge.done[1].win, 'red');
  assert.equal(s2.side.red.shield, 15_000);
  const s3 = P.pvpReplay(c, [ans(ev2 + 100, 1, 'red', 'shield', true, 1), ans(ev3 + 100, 1, 'blue', 'ultimate', true, 1), ans(ev3 + 200, 1, 'blue', 'ultimate', true, 1)], ev3 + 90_000);
  assert.equal(s3.surge.done[2].win, 'blue');
  assert.equal(s3.side.blue.ult, 50);
});

test('突發事件：老師提早發動（10 秒預告後開始），總數仍 3 次；進行中、預告中、太靠近決戰都不能提早', () => {
  const c = S();
  const call = (t) => ({ t, seat: 0, team: 'red', kind: 'attack', op: 'surge', w: 1 });
  let s = P.pvpReplay(c, [call(20_000)], 20_000);
  assert.equal(s.surge.next, 30_000);
  s = P.pvpReplay(c, [call(20_000)], P.pvpMaxMs(c));
  assert.equal(s.surge.done.length, 3);
  assert.equal(s.surge.done[0].at, 30_000);
  // 預告中再按：不動
  s = P.pvpReplay(c, [call(20_000), call(25_000)], 25_000);
  assert.equal(s.surge.next, 30_000);
  // 進行中：不動
  assert.equal(P.pvpSurgeEarly(c, P.pvpReplay(c, [call(20_000)], 40_000), 40_000), null);
  // 太靠近決戰時刻（開始後不到 15 秒就進決戰）：不能提早
  // （沒人作答的場次：三次都拖滿上限 40＋60＋90 秒，決戰時刻從 610 秒開始）
  const fin = P.pvpMaxMs(c) - c.finalMs;
  const late = P.pvpReplay(c, [], fin - 20_000);
  assert.equal(fin, 610_000);
  assert.equal(P.pvpSurgeEarly(c, { ...late, surge: { ...late.surge, cur: null, next: 999_999 } }, fin - 20_000), null);
  assert.equal(P.pvpSurgeEarly(c, { ...late, surge: { ...late.surge, cur: null, next: 999_999 } }, fin - 30_000), fin - 20_000);
  // 還剩幾題
  s = P.pvpReplay(c, [call(20_000), ans(31_000, 5, 'blue', 'attack', true, 3)], 31_000);
  assert.equal(P.pvpSurgeLeft(c, s, 5), 1);
  assert.equal(P.pvpSurgeLeft(c, s, 6), 2);
});

test('突發事件（2026-12-11）：兩隊做完 2 題的人數都達到 80%（無條件進位）就結算，沒做完的算錯', () => {
  const c = S(3);
  assert.equal(c.surge.quorum, 80);
  const at = P.pvpSurgePlan(c, 0);
  // 9 人對 9 人：80% → 7.2 → 要 8 人
  const acts = [ans(1000, 1, 'red', 'shield', true, 9), ans(1000, 21, 'blue', 'shield', true, 9)];
  for (let i = 0; i < 8; i++) acts.push(ans(at + 100 + i, i + 1, 'red', 'attack', true, 9), ans(at + 200 + i, i + 1, 'red', 'attack', true, 9));
  for (let i = 0; i < 7; i++) acts.push(ans(at + 300 + i, i + 21, 'blue', 'attack', true, 9), ans(at + 400 + i, i + 21, 'blue', 'attack', true, 9));
  let s = P.pvpReplay(c, acts, at + 1000);
  assert.ok(s.surge.cur, '藍隊只有 7 人做完');
  assert.deepEqual(P.pvpSurgeDone(c, s.surge.cur), { done: { red: 8, blue: 7 }, need: { red: 8, blue: 8 } });
  const last = [ans(at + 2000, 28, 'blue', 'attack', true, 9), ans(at + 2100, 28, 'blue', 'attack', true, 9)];
  s = P.pvpReplay(c, [...acts, ...last], at + 2100);
  const d = s.surge.done[0];
  assert.equal(d.end, at + 2100, '兩隊都 8 人做完：立刻結算');
  // 沒做完的 1 人算錯：16/18
  assert.deepEqual(d.acc, { red: 89, blue: 89 });
  // 10 人：80% → 8 人；整除時不多要一人
  assert.equal(P.pvpSurgeDone(c, { by: {}, w: { red: 10, blue: 5 } }).need.red, 8);
  assert.equal(P.pvpSurgeDone(c, { by: {}, w: { red: 10, blue: 5 } }).need.blue, 4);
  // 舊場次（設定沒有 quorum）：全員
  const old = { ...c, surge: { ...c.surge, quorum: undefined } };
  assert.equal(P.pvpSurgeDone(old, { by: {}, w: { red: 9, blue: 9 } }).need.red, 9);
});

test('突發事件（2026-12-11）：沒達到 80% 時最長 40 秒結算', () => {
  const c = S(3);
  const at = P.pvpSurgePlan(c, 0);
  const acts = [ans(1000, 1, 'red', 'shield', true, 3), ans(1000, 21, 'blue', 'shield', true, 3), ans(at + 1000, 1, 'red', 'attack', true, 3), ans(at + 2000, 1, 'red', 'attack', true, 3)];
  assert.ok(P.pvpReplay(c, acts, at + 39_999).surge.cur);
  const s = P.pvpReplay(c, acts, at + 40_000);
  assert.equal(s.surge.cur, null);
  assert.equal(s.surge.done[0].end, at + 40_000);
  assert.deepEqual(s.surge.done[0].acc, { red: 33, blue: 0 });
});

test('突發事件（2026-12-11）：做完 2 題後的加分題只加個人星星，不影響隊伍答對率、補血、加碼與結算時間', () => {
  const c = S(1, { atk: 100 });
  const at = P.pvpSurgePlan(c, 0);
  const pre = [ans(1000, 3, 'blue', 'attack', true, 2), ans(2000, 1, 'red', 'attack', true, 2)];
  const base = [
    ans(at + 1000, 1, 'red', 'attack', true, 2),
    ans(at + 2000, 1, 'red', 'attack', false, 2),
    ans(at + 4000, 3, 'blue', 'attack', true, 2),
    ans(at + 5000, 3, 'blue', 'attack', true, 2),
  ];
  // 1 號做完 2 題後又做 3 題加分題（2 對 1 錯），藍隊 3 號做 1 題加分題（對）
  const bonus = [ans(at + 2500, 1, 'red', 'attack', true, 2), ans(at + 2600, 1, 'red', 'attack', true, 2), ans(at + 2700, 1, 'red', 'attack', false, 2), ans(at + 5500, 3, 'blue', 'attack', true, 2)];
  const end = [ans(at + 9000, 2, 'red', 'attack', true, 2), ans(at + 9100, 2, 'red', 'attack', true, 2), ans(at + 9200, 4, 'blue', 'attack', false, 2), ans(at + 9300, 4, 'blue', 'attack', false, 2)];
  const a = P.pvpReplay(c, [...pre, ...base, ...end], at + 10_000);
  const b = P.pvpReplay(c, [...pre, ...base, ...bonus, ...end].sort((x, y) => x.t - y.t), at + 10_000);
  const strip = (d) => ({ ...d });
  assert.deepEqual(strip(b.surge.done[0]), strip(a.surge.done[0]), '隊伍的答對率、補血、加碼、結算時間都一樣');
  assert.deepEqual(b.side, a.side);
  assert.equal(b.stats['1'].bonus, 2);
  assert.equal(b.stats['3'].bonus, 1);
  assert.equal(a.stats['1'].bonus, undefined);
  // 個人分數、題數不變（加分題不灌分）
  assert.equal(b.stats['1'].score, a.stats['1'].score);
  assert.equal(b.stats['1'].sn, a.stats['1'].sn);
  // 排行榜帶加分題星星
  const row = P.pvpRanks(b, 'archer').find((r) => r.seat === 1);
  assert.equal(row?.bonus, 2);
});

test('突發事件（Codex 審核）：中途加入的人數由送出時的兩隊人數（ws）更新，80% 門檻跟著變', () => {
  const c = S(3);
  const at = P.pvpSurgePlan(c, 0);
  const ws5 = { red: 5, blue: 5 };
  const acts = [ans(1000, 1, 'red', 'shield', true, 5), ans(1000, 21, 'blue', 'shield', true, 5)];
  // 紅隊 4/5 做完
  for (let i = 0; i < 4; i++) acts.push(ans(at + 100 + i, i + 1, 'red', 'attack', true, 5, { ws: ws5 }), ans(at + 200 + i, i + 1, 'red', 'attack', true, 5, { ws: ws5 }));
  // 紅隊來了第 6 人：藍隊的人作答時帶的 ws 已經是 6 對 5
  const ws6 = { red: 6, blue: 5 };
  for (let i = 0; i < 4; i++) acts.push(ans(at + 300 + i, i + 21, 'blue', 'attack', true, 5, { ws: ws6 }), ans(at + 400 + i, i + 21, 'blue', 'attack', true, 5, { ws: ws6 }));
  const s = P.pvpReplay(c, acts, at + 1000);
  assert.ok(s.surge.cur, '紅隊變 6 人：要 5 人做完才結算');
  assert.deepEqual(P.pvpSurgeDone(c, s.surge.cur).need, { red: 5, blue: 4 });
});

test('突發事件（Codex 複審）：事件中老師換隊記一筆 team 動作，事件題跟著搬、兩隊人數同一份；全員做完照樣結算', () => {
  const c = S(3);
  const at = P.pvpSurgePlan(c, 0);
  const w55 = { red: 5, blue: 5 },
    w37 = { red: 3, blue: 7 };
  const acts = [ans(1000, 1, 'red', 'shield', true, 5), ans(1000, 21, 'blue', 'shield', true, 5)];
  // 紅 1–5、藍 21–25 各答 1 題
  for (let i = 0; i < 5; i++) acts.push(ans(at + 100 + i, i + 1, 'red', 'attack', true, 5, { ws: w55 }), ans(at + 110 + i, i + 21, 'blue', 'attack', true, 5, { ws: w55 }));
  // 老師把紅隊 1、2 號換到藍隊
  acts.push({ t: at + 500, seat: 1, team: 'blue', kind: 'attack', op: 'team', w: 6, ws: { red: 4, blue: 6 } }, { t: at + 501, seat: 2, team: 'blue', kind: 'attack', op: 'team', w: 7, ws: w37 });
  let s = P.pvpReplay(c, acts, at + 600);
  assert.equal(s.surge.cur.by['1'].team, 'blue');
  assert.deepEqual(s.surge.cur.w, { red: 3, blue: 7 });
  // 10 人各答第 2 題（照現在的隊伍）
  for (let i = 0; i < 5; i++) acts.push(ans(at + 1000 + i, i + 1, i < 2 ? 'blue' : 'red', 'attack', true, 5, { ws: w37 }), ans(at + 1010 + i, i + 21, 'blue', 'attack', true, 5, { ws: w37 }));
  s = P.pvpReplay(c, acts, at + 2000);
  assert.equal(s.surge.cur, null, '全員做完：立刻結算，不會等到逾時');
  assert.equal(s.surge.done[0].end, at + 1014);
  // 不在事件中的換隊不影響戰況
  const calm = [ans(1000, 1, 'red', 'attack', true, 5), { t: 2000, seat: 1, team: 'blue', kind: 'attack', op: 'team', w: 6, ws: { red: 4, blue: 6 } }];
  const hp = (x) => [x.side.red.hp, x.side.blue.hp, x.side.red.ult, x.side.blue.ult];
  assert.deepEqual(hp(P.pvpReplay(c, calm, 3000)), hp(P.pvpReplay(c, calm.slice(0, 1), 3000)));
});

test('血量固定精度：數學上恰好歸零就判勝（不會剩 1e-12）', () => {
  const c = C({ hp: 1000 });
  // 直接驗 hurt 的精度：50×17.3＋6×22.5＝1000
  let x = 1000;
  for (let i = 0; i < 50; i++) x -= 17.3;
  for (let i = 0; i < 6; i++) x -= 22.5;
  assert.ok(x > 0, '浮點直接減會剩一點點（這就是要修的狀況）');
  const fix = (v) => Math.round(v * 1000) / 1000;
  let y = 1000;
  for (let i = 0; i < 50; i++) y = fix(y - 17.3);
  for (let i = 0; i < 6; i++) y = fix(y - 22.5);
  assert.equal(y, 0);
  // 引擎：大量普攻後血量、計量都是千分位以內
  const acts = [];
  for (let i = 0; i < 200; i++) acts.push(ans(1000 + i * 700, (i % 5) + 1, 'red', i % 3 ? 'attack' : 'ultimate', true, 7));
  const s = P.pvpReplay(c, acts, 200_000);
  for (const t of ['red', 'blue']) {
    assert.equal(s.side[t].hp, fix(s.side[t].hp));
  }
});

test('突發事件（Codex 第 4 輪）：事件中換隊後的人數帶到下一次事件開場', () => {
  const c = S(3);
  const full = P.pvpReplay(c, [], P.pvpMaxMs(c));
  const ev1 = full.surge.done[0].at;
  const w55 = { red: 5, blue: 5 };
  const acts = [ans(1000, 1, 'red', 'shield', true, 5, { ws: w55 }), ans(1000, 21, 'blue', 'shield', true, 5, { ws: w55 })];
  acts.push({ t: ev1 + 100, seat: 1, team: 'blue', kind: 'attack', op: 'team', w: 6, ws: { red: 4, blue: 6 } });
  const s = P.pvpReplay(c, acts, P.pvpMaxMs(c));
  assert.equal(s.surge.done.length, 3);
  const s2 = P.pvpReplay(c, acts, s.surge.done[1].at + 1);
  assert.deepEqual(s2.surge.cur.w, { red: 4, blue: 6 });
  assert.deepEqual(P.pvpSurgeDone(c, s2.surge.cur).need, { red: 4, blue: 5 });
});

test('突發事件（Codex 第 5 輪）：開場人數（0 號 team 動作）讓第一次事件就用對的人數', () => {
  const c = S(3);
  const at = P.pvpSurgePlan(c, 0);
  const acts = [{ t: 0, seat: 0, team: 'red', kind: 'attack', op: 'team', w: 1, ws: { red: 5, blue: 5 } }, ans(1000, 1, 'red', 'shield', true, 5)];
  const s = P.pvpReplay(c, acts, at + 1);
  assert.deepEqual(s.surge.cur.w, { red: 5, blue: 5 });
  assert.deepEqual(P.pvpSurgeDone(c, s.surge.cur).need, { red: 4, blue: 4 });
});

test('大螢幕「大招打來可擋」先扣碎盾再算，和結算一致（Codex 第 10 輪）', () => {
  const c = C({});
  assert.equal(c.shatter, 40);
  // 11 秒護盾：碎 4.4 秒、剩 6.6 秒 → 擋 20%（不是用 11 秒算的 30%）
  assert.equal(P.pvpUltBlockNow(c, 11_000), 20);
  assert.equal(P.pvpUltBlock(c, 11_000 - P.pvpShatterMs(c, 11_000)), 20);
  const old = C({ shatter: 50 });
  assert.equal(P.pvpUltBlockNow(old, 11_000), 10);
});

test('突發事件（老師 12/11）：事件開始前拿到的題目在事件中送出（pre），照一般招式算，不算事件題', () => {
  const c = S(3);
  const at = P.pvpSurgePlan(c, 0);
  const base = [ans(1000, 1, 'red', 'attack', true, 5), ans(1100, 9, 'blue', 'attack', true, 5)];
  const before = P.pvpReplay(c, base, at + 1000);
  assert.ok(before.surge.cur, '事件進行中');
  // 一般作答（沒有 pre）在事件中不打城堡
  const plain = P.pvpReplay(c, [...base, ans(at + 1000, 2, 'red', 'shield', true, 5)], at + 1000);
  assert.equal(plain.side.blue.hp, before.side.blue.hp);
  // pre：照一般普攻打到對方城堡，不算事件題
  const carried = P.pvpReplay(c, [...base, ans(at + 1000, 2, 'red', 'shield', true, 5, { pre: true }), ans(at + 1200, 3, 'red', 'attack', true, 5, { pre: true })], at + 1200);
  assert.ok(carried.side.red.shield > before.side.red.shield, '護盾照一般算');
  assert.ok(carried.side.blue.hp < before.side.blue.hp, '普攻照一般打城堡');
  assert.equal(carried.surge.cur.by['2'], undefined, '不算事件題');
  assert.equal(carried.surge.cur.by['3'], undefined);
  assert.ok(carried.surge.cur, '事件繼續');
});

test('突發事件：事件中送出的事件前題目照「事件開始那一刻」算（大招預告結算後照樣 10 秒、不會多等）', () => {
  const c = S(5);
  const at = P.pvpSurgePlan(c, 0);
  // 紅隊先把大招能量集到接近滿
  const base = [];
  for (let i = 0; i < 400; i++) {
    base.push(ans(1000 + i, 1 + (i % 5), 'red', 'ultimate', true, 5));
    const st = P.pvpReplay(c, base, 1000 + i);
    if (st.side.red.ult >= 90 || st.side.red.ultAt !== null) break;
  }
  const pre = P.pvpReplay(c, base, at + 500);
  assert.equal(pre.side.red.ultAt, null, "還沒放大招"); assert.ok(pre.surge.cur, "事件進行中");
  const acts = [...base];
  let t = at + 20_000;
  let st;
  for (let i = 0; i < 20; i++) {
    acts.push(ans(t, 1 + (i % 5), 'red', 'ultimate', true, 5, { pre: true }));
    st = P.pvpReplay(c, acts, t);
    if (st.side.red.ultAt !== null) break;
    t += 10;
  }
  assert.notEqual(st.side.red.ultAt, null, '事件中照一般招式集滿大招');
  assert.equal(st.side.red.ultAt - st.surge.cur.at, c.warnMs, '預告從事件開始那一刻算');
});

test('突發事件：新場次（surge.pause）事件中近期出招的時間窗也暫停；舊場次沒有這個設定，重播照舊規則', () => {
  const neu = S(7);
  const old = { ...neu, surge: { ...neu.surge } };
  delete old.surge.pause;
  const at = P.pvpSurgePlan(neu, 0);
  const acts = [ans(at - 2000, 1, 'red', 'attack', true, 5), ans(at - 1000, 9, 'blue', 'attack', true, 5)];
  const end = at + P.pvpSurgeMax(neu, 'attack') + 1000;
  const a = P.pvpReplay(neu, acts, end);
  const b = P.pvpReplay(old, acts, end);
  assert.equal(a.surge.done.length, 1);
  assert.equal(b.surge.done.length, 1);
  const dur = a.surge.done[0].end - a.surge.done[0].at;
  assert.equal(a.side.red.recent[0].t, at - 2000 + dur, 'shifted by the pause');
  assert.equal(b.side.red.recent[0].t, at - 2000, 'old runs replay unchanged');
});
