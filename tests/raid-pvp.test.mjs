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
const C = (patch = {}) => ({ ...P.pvpConfig(480), fatigue: { window: 30_000, from: 100, min: 60 }, ...patch });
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

test('大招：計量滿 100 預告 10 秒再落下；落下時先打碎一半護盾，剩下的每 3 秒擋一成', () => {
  const c = C({ gauge: 50 });
  // 藍隊存 12 秒護盾
  const shields = Array.from({ length: 6 }, (_, i) => ans(100 + i, 9, 'blue', 'shield'));
  const ults = [ans(1000, 1, 'red', 'ultimate'), ans(1100, 2, 'red', 'ultimate')];
  let s = P.pvpReplay(c, [...shields, ...ults], 1100);
  assert.equal(s.side.red.ultAt, 11_100);
  assert.equal(s.log.at(-1).k, 'warn');
  s = P.pvpReplay(c, [...shields, ...ults], 11_100);
  const e = s.log.find((x) => x.k === 'ult');
  // 12 秒護盾 −（10 秒時流失 1 秒）＝ 11 秒；打碎一半（5.5 秒），剩 5.5 秒擋 10%
  assert.equal(e.broke, 5500);
  assert.equal(e.blockPct, 10);
  // 2 人合擊 1.1 倍
  assert.equal(e.x, 1.1);
  assert.equal(e.n, Math.round(c.ult * 1.1 * 0.9));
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
