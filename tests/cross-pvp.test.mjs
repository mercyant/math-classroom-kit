// 十字交乘紅藍對決（取代拔河）：L1＝普攻、L2＝護盾、L3＝大招；角色、號令、署名、突發事件（L1→L2→L3）、結束與勝負。
// 舊的拔河場次（沒有 pvp）照舊，見 tests/cross-live.test.mjs。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'classroom-cross-pvp-'));
const homeworkFixture = { name: 'homework-fixture', setup(b) { b.onResolve({ filter: /homework\.generated\.json$/ }, () => ({ path: resolve('tests/fixtures/homework.json') })); } };
await build({ entryPoints: [resolve('worker/app.ts'), resolve('shared/cross.ts'), resolve('shared/raid-pvp.ts')], outdir: dir, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent', plugins: [homeworkFixture] });
const { handleApi, crossThrottleReset } = await import(pathToFileURL(join(dir, 'worker', 'app.mjs')).href);
const cross = await import(pathToFileURL(join(dir, 'shared', 'cross.mjs')).href);
const P = await import(pathToFileURL(join(dir, 'shared', 'raid-pvp.mjs')).href);
test.after(() => rm(dir, { recursive: true, force: true }));
const TEACHER = { role: 'teacher', account: 'teacher', password: '11235813' };

function fixture() {
  let data;
  const sched = [];
  const vaultMap = new Map();
  const vault = { async get(k) { const v = vaultMap.get(k); return v === undefined ? undefined : structuredClone(v); }, async put(k, v) { vaultMap.set(k, structuredClone(v)); }, async delete(k) { return vaultMap.delete(k); } };
  const store = { async read() { return data && structuredClone(data); }, async write(next) { data = structuredClone(next); } };
  const cookies = new Map();
  const seen = [];
  return {
    get data() { return data; }, store, seen, sched,
    async call(path, method = 'GET', body, who = 'teacher') {
      const headers = { Origin: 'http://localhost' };
      if (cookies.has(who)) headers.Cookie = cookies.get(who);
      if (method !== 'GET') headers['Content-Type'] = 'application/json';
      const response = await handleApi(new Request(`http://localhost${path}`, { method, headers, body: method !== 'GET' ? JSON.stringify(body ?? {}) : undefined }), { store, env: { APP_MODE: 'demo' }, vault, scheduleCross: async (id, at) => void sched.push([id, at]) });
      if (response.headers.has('Set-Cookie')) cookies.set(who, response.headers.get('Set-Cookie').split(';')[0]);
      const text = await response.text();
      // 學生收到的每一個回應都記下來（檢查有沒有洩漏答案）
      if (who !== 'teacher') seen.push({ path, op: body?.op, text });
      return { status: response.status, body: text ? JSON.parse(text) : null, quiet: response.headers.get('X-Classroom-Quiet') === '1', changed: response.headers.get('X-Classroom-Changed') === '1' };
    },
    cookie(who) { return cookies.get(who); },
  };
}
async function setup(seats = [1, 2, 3, 4]) {
  const f = fixture();
  assert.equal((await f.call('/api/login', 'POST', TEACHER)).status, 200);
  const dash = (await f.call('/api/dashboard')).body;
  const cl = dash.classes[0];
  await f.call(`/api/classes/${cl.id}`, 'PATCH', { requireCode: false });
  const s = (await f.call('/api/sessions', 'POST', { lessonId: dash.lessons[0].id, classId: cl.id })).body.session;
  for (const seat of seats) {
    assert.equal((await f.call('/api/login', 'POST', { role: 'student', classCode: 'DEMO801', seat }, `seat${seat}`)).status, 200);
    await f.call('/api/student/session', 'GET', null, `seat${seat}`);
  }
  const ctl = (body) => f.call(`/api/sessions/${s.id}/control`, 'POST', body);
  const act = async (who, body) => f.call(`/api/sessions/${s.id}/cross`, 'POST', { runId: (await f.call(`/api/sessions/${s.id}`)).body.session.cross?.id, ...body }, who);
  return { f, s, ctl, act };
}
/** 讓限速、冷卻、每分鐘上限不擋測試：上一次動作往前移、發題時間至少 5 秒前（速度分照算）、清掉冷卻與送出紀錄、清掉拿題限速。 */
function unthrottle(f, s) {
  crossThrottleReset();
  const t = Date.now();
  for (const p of Object.values(f.data.sessions[s.id].crossPlay || {}))
    for (const x of Object.values(p.seats)) {
      x.at -= 10_000;
      if (x.cur) x.cur.issuedAt = Math.min(x.cur.issuedAt, t - 5000);
      delete x.cool;
      x.hits = [];
    }
}
/** 只讓「兩次動作間隔」與拿題限速不擋（冷卻、每分鐘上限、發題時間都照實際）。 */
function ready(f, s) {
  crossThrottleReset();
  for (const p of Object.values(f.data.sessions[s.id].crossPlay || {})) for (const x of Object.values(p.seats)) x.at -= 10_000;
}
/** 學生端自己從原式算答案（測試用；不讀伺服器的答案）：列舉卡片擺法，用 crossJudge 檢查。 */
function solve(item) {
  const inner = innerOf(item);
  const leads = item.cards.filter((c) => c.kind === 'lead');
  const consts = item.cards.filter((c) => c.kind === 'const');
  const pairs = (list) => list.flatMap((a) => list.filter((b) => b !== a).map((b) => [a, b]));
  for (const k of item.kOptions || [1]) {
    if (k !== inner.k) continue;
    for (const [c0, c1] of pairs(consts)) {
      if (item.leadLocked) {
        const j = cross.crossJudge({ inner: inner.t, leadLocked: true }, { const0: c0.value, const1: c1.value });
        if (j.ok) return { cards: { const0: c0.id, const1: c1.id }, k };
        continue;
      }
      for (const [l0, l1] of pairs(leads)) {
        const j = cross.crossJudge({ inner: inner.t, leadLocked: false }, { lead0: l0.value, lead1: l1.value, const0: c0.value, const1: c1.value });
        if (j.ok) return { cards: { lead0: l0.id, lead1: l1.id, const0: c0.id, const1: c1.id }, k };
      }
    }
  }
  throw new Error('no solution');
}
/** 從原式自己提公因數（a 為正的本原三項式）。 */
function innerOf(item) {
  const { a, b, c } = item.poly;
  const g = cross.gcd(cross.gcd(a, b), c) * Math.sign(a);
  return { k: g, t: { a: a / g, b: b / g, c: c / g } };
}
function wrongOf(item) {
  const sol = solve(item);
  const ids = Object.values(sol.cards);
  // 換一張同種類的卡（有干擾卡用干擾卡，沒有就兩張常數對調成正負號錯的），保證不成立
  const spare = item.cards.find((c) => c.kind === 'const' && !ids.includes(c.id));
  const cards = { ...sol.cards };
  if (spare) cards.const0 = spare.id;
  else [cards.lead0, cards.lead1] = [cards.lead1, cards.lead0];
  return { cards, k: sol.k };
}

const view = async (f, s, who = 'teacher') => (await f.call(`/api/sessions/${s.id}`, 'GET', null, who)).body;
/** 戰鬥時鐘往前推 ms（deadline 往前移；伺服器的戰鬥時鐘＝pvpMaxMs − 剩餘時間）。 */
function travel(f, s, ms) {
  f.data.sessions[s.id].session.cross.deadline -= ms;
}
async function pvpSetup(seats = [1, 2, 3, 4], seconds = 0) {
  const t = await setup(seats);
  assert.equal((await t.ctl({ action: 'cross-start', focus: 'a1', team: true, pvp: true, seconds })).status, 200);
  for (const seat of seats) assert.equal((await t.act(`seat${seat}`, { op: 'role', role: ['guard', 'archer', 'caster'][seat % 3] })).status, 200);
  return t;
}
/** 選一招、拿題目、作答（right：答對或答錯）。 */
async function play(t, seat, kind, right = true) {
  unthrottle(t.f, t.s);
  const r = await t.act(`seat${seat}`, { op: 'next', kind });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  unthrottle(t.f, t.s);
  const it = r.body.item;
  const sub = await t.act(`seat${seat}`, { op: 'submit', itemId: it.id, ...(right ? solve(it) : wrongOf(it)) });
  return { item: it, sub };
}

test('cross pvp: start (5 min, snake teams, captains), role first, the chosen move decides the level, answers become battle actions', async () => {
  const t = await setup([1, 2, 3, 4]);
  const { f, s, ctl, act } = t;
  assert.equal((await ctl({ action: 'cross-start', focus: 'a1', team: true, pvp: true, seconds: 180 })).status, 200);
  const run = (await view(f, s)).session.cross;
  assert(run.pvp, 'pvp battle stored on the run');
  assert.equal(run.seconds, 300, '3 minutes is not a battle length: 5 minutes');
  assert.equal(run.deadline - run.startedAt, P.pvpMaxMs(run.pvp.config));
  assert.deepEqual(Object.values(run.teams).sort(), ['blue', 'blue', 'red', 'red']);
  assert.equal(run.pvp.roster.red.length + run.pvp.roster.blue.length, 4);
  // 還沒選角色不能拿題目；沒有選招也不行
  assert.equal((await act('seat1', { op: 'next', kind: 'attack' })).status, 409);
  assert.equal((await act('seat1', { op: 'role', role: 'archer' })).status, 200);
  assert.equal((await act('seat1', { op: 'next' })).status, 400);
  // L1／L2／L3：選的招決定題目的等級
  for (const [kind, level] of [['attack', 1], ['shield', 2], ['ultimate', 3]]) {
    unthrottle(f, s);
    const r = await act('seat1', { op: 'next', kind });
    assert.equal(r.status, 200);
    assert.equal(r.body.item.level, level);
  }
  // 答對 L2：戰況多一筆護盾
  await act('seat2', { op: 'role', role: 'guard' });
  const { sub } = await play(t, 2, 'shield');
  assert.equal(sub.status, 200);
  assert.equal(sub.body.ok, true);
  const tv = (await view(f, s)).cross;
  assert(tv.pvp.state.log.some((e) => e.k === 'shield' && e.seat === 2), 'shield in the battle log');
  assert.equal(tv.pvp.roles['2'], 'guard');
  assert.equal(tv.pvp.title, '十字交乘');
  // 學生只看到自己的統計；送出前看不到答案
  const sv = (await view(f, s, 'seat2')).cross;
  assert.deepEqual(Object.keys(sv.pvp.state.stats), ['2']);
  for (const x of f.seen) assert(!/"factored"/.test(x.op === 'submit' ? '' : x.text), `no factored form before submit (${x.op})`);
  // 不會自動升級（招式決定等級）
  for (let i = 0; i < 3; i++) await play(t, 2, 'attack');
  const mine = (await view(f, s, 'seat2')).cross.mine;
  assert.equal(mine.level, 1);
  // 對決中不能關閉分隊
  assert.equal((await ctl({ action: 'cross-team', value: false })).status, 409);
});

test('cross pvp: wrong answers lock 5 s (L3: 3 s) instead of the usual cooldown', async () => {
  const t = await pvpSetup([1, 2]);
  const a = await play(t, 1, 'attack', false);
  assert.equal(a.sub.body.ok, false);
  const lock1 = a.sub.body.mine.cool - Date.now();
  assert(lock1 > 4000 && lock1 <= 5000, `L1 lock ${lock1}`);
  crossThrottleReset();
  assert.equal((await t.act('seat1', { op: 'next', kind: 'attack' })).status, 429);
  const b = await play(t, 2, 'ultimate', false);
  const lock3 = b.sub.body.mine.cool - Date.now();
  assert(lock3 > 2000 && lock3 <= 3000, `L3 lock ${lock3}`);
});

test('cross pvp: only the captain orders and signs; the signature is filtered; teacher clears it, moves seats and shifts captains', async () => {
  const t = await pvpSetup([1, 2, 3, 4]);
  const { f, s, ctl, act } = t;
  const v = (await view(f, s)).cross.pvp;
  const cap = v.captain.red;
  const mate = Object.entries(v.run.teams).find(([seat, team]) => team === 'red' && Number(seat) !== cap)[0];
  assert.equal((await act(`seat${mate}`, { op: 'order', kind: 'attack' })).status, 403);
  assert.equal((await act(`seat${cap}`, { op: 'order', kind: 'attack' })).status, 200);
  assert.equal((await act(`seat${cap}`, { op: 'order', kind: 'shield' })).status, 429, 'order cooldown');
  const sg = await act(`seat${cap}`, { op: 'sign', sign: '<b>小火龍隊長大大</b>' });
  assert.equal(sg.status, 200);
  assert.equal(sg.body.sign, 'b小火龍隊長大大'.slice(0, 8));
  assert.equal((await view(f, s)).session.cross.pvp.sign.red, sg.body.sign);
  assert.equal((await ctl({ action: 'cross-pvp-sign-clear' })).status, 200);
  assert.equal((await view(f, s)).session.cross.pvp.sign.red, undefined);
  assert.equal((await ctl({ action: 'cross-pvp-captain-next', team: 'red' })).status, 200);
  assert.notEqual((await view(f, s)).cross.pvp.captain.red, cap);
  assert.equal((await ctl({ action: 'cross-pvp-team', seat: Number(mate), team: 'blue' })).status, 200);
  const after = (await view(f, s)).session.cross;
  assert.equal(after.teams[mate], 'blue');
  assert(after.pvp.roster.blue.includes(Number(mate)));
  // 紀錄裡的那一場也跟著改
  assert.equal(f.data.sessions[s.id].crossRuns.at(-1).teams[mate], 'blue');
});

test('cross pvp: teacher triggers a surge (10 s preview, L1 only, 2 answers each, ends when everyone is done, both castles heal)', async () => {
  const t = await pvpSetup([1, 2, 3, 4]);
  const { f, s, ctl, act } = t;
  const teams = (await view(f, s)).session.cross.teams;
  // 先打一下：兩邊都有傷
  for (const seat of [1, 2, 3, 4]) await play(t, seat, 'attack');
  travel(f, s, 2000);
  assert.equal((await ctl({ action: 'cross-pvp-surge' })).status, 200);
  assert.equal((await ctl({ action: 'cross-pvp-surge' })).status, 409, 'already announced');
  // 預告中先拿一題 L2（老師 12/11：事件開始後送出照一般招式算，不算事件題）
  unthrottle(f, s);
  const held = (await act('seat1', { op: 'next', kind: 'shield' })).body.item;
  travel(f, s, 10_500);
  let st = (await view(f, s)).cross.pvp.state;
  assert(st.surge.cur, 'surge running');
  assert.equal(st.surge.cur.kind, 'attack');
  unthrottle(f, s);
  const carried = await act('seat1', { op: 'submit', itemId: held.id, ...solve(held) });
  assert.equal(carried.status, 200, 'held item still counts as a normal move');
  assert.equal(carried.body.ok, true);
  { const st0 = f.data.sessions[s.id]; assert.equal(st0.crossPlay[st0.session.cross.id].pvp.actions.at(-1).pre, true, 'recorded as a carried-over move'); }
  st = (await view(f, s)).cross.pvp.state;
  assert.equal(st.surge.cur.by['1'], undefined, 'not an event answer');
  assert.equal((await act('seat2', { op: 'next', kind: 'shield' })).status, 409, 'only L1 during the surge');
  assert.equal((await act(`seat2`, { op: 'order', kind: 'attack' })).status !== 200, true, 'no orders during the surge');
  const hp0 = { red: st.side.red.hp, blue: st.side.blue.hp };
  for (const seat of [1, 2, 3, 4]) {
    await play(t, seat, 'attack');
    await play(t, seat, 'attack', seat !== 4);
  }
  unthrottle(f, s);
  assert.equal((await act('seat1', { op: 'next', kind: 'attack' })).status, 200, 'surge over: normal play again');
  st = (await view(f, s)).cross.pvp.state;
  assert.equal(st.surge.cur, null);
  assert.equal(st.surge.done.length, 1);
  const done = st.surge.done[0];
  const redAcc = teams['4'] === 'red' ? 75 : 100;
  assert.equal(done.acc.red, redAcc);
  assert.equal(done.acc.blue, 175 - redAcc);
  for (const team of ['red', 'blue']) assert(st.side[team].hp >= hp0[team], `${team} healed`);
  // 2 題全對的同學有星星
  assert.equal(st.stats['1'].stars, 1);
  assert(!st.stats['4'].stars);
});

test('cross pvp: the battle ends when its battle time is used up (surge time does not count); the winner comes from the castles; reset keeps the battle with a new seed', async () => {
  const t = await pvpSetup([1, 2]);
  const { f, s, ctl, act } = t;
  await play(t, 1, 'attack');
  await play(t, 1, 'attack');
  const run = (await view(f, s)).session.cross;
  // 5 分鐘過去了還沒結束：突發事件（沒人作答，每次 60 秒）的時間不算戰鬥時間
  travel(f, s, 300_500);
  assert.equal((await act('seat2', { op: 'settle' })).body.over, false);
  const mid = (await view(f, s)).cross.pvp.state;
  assert(mid.surge.count >= 1, JSON.stringify(mid.surge));
  assert(mid.surge.paused > 0 || mid.surge.cur, JSON.stringify(mid.surge));
  // 3 次事件都沒人作答（各 60 秒）：到 pvpMaxMs 才用完
  travel(f, s, P.pvpMaxMs(run.pvp.config) - 300_500 + 500);
  const r = await act('seat2', { op: 'settle' });
  assert.equal(r.body.over, true);
  const ended = (await view(f, s)).session.cross;
  assert(ended.endedAt);
  const st = (await view(f, s)).cross.pvp.state;
  assert.equal(ended.winner, st.result);
  assert.equal(ended.winner, run.teams['1'], 'the team that hit the castle wins on HP');
  assert.equal((await act('seat1', { op: 'next', kind: 'attack' })).status, 409);
  assert.equal((await ctl({ action: 'cross-reset' })).status, 200);
  const next = (await view(f, s)).session.cross;
  assert(next.pvp);
  assert.notEqual(next.id, run.id);
  assert.equal(next.deadline - next.startedAt, P.pvpMaxMs(next.pvp.config));
});
