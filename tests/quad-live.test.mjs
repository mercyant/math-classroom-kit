// 解一元二次方程式・全班連線對戰（伺服器）：逐步判定、答案保密、冷卻（伺服器決定）、題型篩選、排行、紅藍分隊、暫停／重來。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'classroom-quad-live-'));
const homeworkFixture = { name: 'homework-fixture', setup(b) { b.onResolve({ filter: /homework\.generated\.json$/ }, () => ({ path: resolve('tests/fixtures/homework.json') })); } };
await build({ entryPoints: [resolve('worker/app.ts'), resolve('shared/quad-steps.ts'), resolve('shared/quad-duel.ts'), resolve('shared/cross.ts'), resolve('worker/quad-live.ts')], outdir: dir, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent', plugins: [homeworkFixture] });
const { handleApi, crossThrottleReset } = await import(pathToFileURL(join(dir, 'worker', 'app.mjs')).href);
const steps = await import(pathToFileURL(join(dir, 'shared', 'quad-steps.mjs')).href);
const duel = await import(pathToFileURL(join(dir, 'shared', 'quad-duel.mjs')).href);
const cross = await import(pathToFileURL(join(dir, 'shared', 'cross.mjs')).href);
const live = await import(pathToFileURL(join(dir, 'worker', 'quad-live.mjs')).href);
test.after(() => rm(dir, { recursive: true, force: true }));
const TEACHER = { role: 'teacher', account: 'teacher', password: '11235813' };

function fixture() {
  let data;
  const vaultMap = new Map();
  const vault = { async get(k) { const v = vaultMap.get(k); return v === undefined ? undefined : structuredClone(v); }, async put(k, v) { vaultMap.set(k, structuredClone(v)); }, async delete(k) { return vaultMap.delete(k); } };
  const store = { async read() { return data && structuredClone(data); }, async write(next) { data = structuredClone(next); } };
  const cookies = new Map();
  const seen = [];
  return {
    get data() { return data; }, store, seen,
    async call(path, method = 'GET', body, who = 'teacher') {
      const headers = { Origin: 'http://localhost' };
      if (cookies.has(who)) headers.Cookie = cookies.get(who);
      if (method !== 'GET') headers['Content-Type'] = 'application/json';
      const response = await handleApi(new Request(`http://localhost${path}`, { method, headers, body: method !== 'GET' ? JSON.stringify(body ?? {}) : undefined }), { store, env: { APP_MODE: 'demo' }, vault, scheduleCross: async () => {} });
      if (response.headers.has('Set-Cookie')) cookies.set(who, response.headers.get('Set-Cookie').split(';')[0]);
      const text = await response.text();
      if (who !== 'teacher') seen.push({ path, op: body?.op, text });
      return { status: response.status, body: text ? JSON.parse(text) : null, quiet: response.headers.get('X-Classroom-Quiet') === '1' };
    },
  };
}
async function setup(seats = [1, 2, 3], start = { types: ['qf'], seconds: 0 }) {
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
  if (start) assert.equal((await ctl({ action: 'quad-start', ...start })).status, 200);
  const runId = () => f.data.sessions[s.id].session.quad?.id;
  const act = (who, body) => f.call(`/api/sessions/${s.id}/quad`, 'POST', { runId: runId(), ...body }, who);
  return { f, s, ctl, act, runId };
}
/** 兩次送出的間隔、拿題限速不擋測試（冷卻照實際）。 */
function ready(f, s) {
  crossThrottleReset();
  for (const p of Object.values(f.data.sessions[s.id].quadPlay || {})) for (const x of Object.values(p.seats)) x.at -= 10_000;
}
function uncool(f, s) {
  for (const p of Object.values(f.data.sessions[s.id].quadPlay || {}))
    for (const x of Object.values(p.seats)) {
      delete x.cool;
      x.hits = [];
    }
}
const seatState = (f, s, seat) => f.data.sessions[s.id].quadPlay[f.data.sessions[s.id].session.quad.id].seats[String(seat)];
/** 測試用：從伺服器保存的題目（不是回應）算出這一步的正確填法（格子 → 磚 id）。 */
function rightFill(f, s, seat, view) {
  const cur = seatState(f, s, seat).cur;
  const plan = steps.quadPlan(cur.item, cur.method);
  const list = plan.cross ? [steps.answerStep(cur.item)] : [...plan.steps, steps.answerStep(cur.item)];
  const st = list[cur.step];
  assert.equal(st.id, view.step.id);
  const ans = st.answers[0];
  // 學生看到的是這一題的公開 id（伺服器用題目的鹽換過）
  return Object.fromEntries(st.slots.map((slot) => [slot, live.pubId(cur, st.id, st.tiles.find((t) => t.key === ans[slot]).id)]));
}
/** 把目前這一題用某個方法一路做完（每一步都填對）。 */
async function solveWith(f, s, act, seat, method) {
  const who = `seat${seat}`;
  ready(f, s);
  let r = await act(who, { op: 'next' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let it = r.body.mine.item;
  ready(f, s);
  r = await act(who, { op: 'method', itemId: it.id, method });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  it = r.body.mine.item;
  for (let i = 0; i < 12 && it; i++) {
    ready(f, s);
    if (it.stage === 'cross') {
      const cur = seatState(f, s, seat).cur;
      const c = steps.quadPlan(cur.item, cur.method).cross;
      const want = cross.crossAnswer(c);
      const used = new Set();
      const cards = {};
      for (const slot of ['lead0', 'lead1', 'const0', 'const1']) {
        if (c.leadLocked && slot.startsWith('lead')) continue;
        const card = c.cards.find((x) => !used.has(x.id) && x.kind === (slot.startsWith('lead') ? 'lead' : 'const') && x.value === want[slot]);
        used.add(card.id);
        cards[slot] = live.pubId(cur, 'cross', card.id);
      }
      r = await act(who, { op: 'cross', itemId: it.id, cards });
    } else r = await act(who, { op: 'step', itemId: it.id, stepId: it.step.id, fill: rightFill(f, s, seat, it) });
    assert.equal(r.body.ok, true, JSON.stringify(r.body));
    if (r.body.solved) return r.body;
    it = r.body.mine.item;
  }
  throw new Error('沒有做完');
}
/** 學生收到的回應（答對公布之前）不能有答案、可接受的填法、可行／最佳做法、題型、比對用的 key。 */
function assertNoLeak(text) {
  assert(!/"answers"|"correct"|"best"|"valid"|"why"|"key"|"type"|"secret"|"quadPlay"|"issuedAt"|"done"|"answer"|"v":/.test(text), `leak: ${text.slice(0, 300)}`);
}

test('a student gets an item with no answers, picks a method, walks every step, and the reveal comes only after solving', async () => {
  const { f, s, act } = await setup([1]);
  const r = await act('seat1', { op: 'next' });
  assert.equal(r.status, 200);
  const it = r.body.mine.item;
  assert.equal(it.stage, 'method');
  assert.equal(it.n, 1);
  assert.ok(it.eq.length > 0);
  assert.ok(it.shown.includes('qf') && it.shown.includes('complete'));
  assertNoLeak(JSON.stringify(r.body));
  // 公式解題型：最佳做法一定含公式解
  const out = await solveWith(f, s, act, 1, 'qf');
  assert.equal(out.solved.method, 'qf');
  assert.equal(out.solved.star, true);
  assert.equal(out.solved.type, 'qf');
  assert.ok(out.solved.best.includes('qf'));
  assert.equal(out.mine.solved, 1);
  assert.equal(out.mine.stars, 1);
  assert.equal(out.mine.item, undefined);
  assert.equal(out.mine.last.itemId, it.id);
  // 公布之前的每一個回應都沒有答案
  const quadSeen = f.seen.filter((x) => x.path.endsWith('/quad'));
  assert.ok(quadSeen.length >= 4);
  // 答對那一次的回應（有 solved 公布）以外，每一個都檢查；公布只在 solved 與 mine.last
  let checked = 0;
  for (const x of quadSeen) {
    const body = JSON.parse(x.text);
    if (body.solved) continue;
    delete body.mine?.last;
    assertNoLeak(JSON.stringify(body));
    checked++;
  }
  assert.ok(checked >= 3, `checked ${checked}`);
  // 下一題清掉公布
  ready(f, s);
  const n2 = await act('seat1', { op: 'next' });
  assert.equal(n2.body.mine.item.n, 2);
  assert.equal(n2.body.mine.last, undefined);
});

test('session views (student GET and the teacher board) never carry the student item answers', async () => {
  const { f, s, act } = await setup([1, 2]);
  ready(f, s);
  await act('seat1', { op: 'next' });
  const it = (await act('seat2', { op: 'next' })).body.mine.item;
  ready(f, s);
  await act('seat2', { op: 'method', itemId: it.id, method: 'qf' });
  const sv = await f.call(`/api/sessions/${s.id}`, 'GET', null, 'seat2');
  assert.equal(sv.status, 200);
  assert.ok(sv.body.quad.mine.item.step);
  assertNoLeak(JSON.stringify(sv.body.quad));
  assert.equal(sv.body.quad.rows, undefined, '學生看不到全班排行的細節');
  // 老師的 session.quad 只有設定
  const tv = await f.call(`/api/sessions/${s.id}`);
  assert.deepEqual(Object.keys(tv.body.session.quad).sort(), ['deadline', 'id', 'pausedAt', 'seconds', 'startedAt', 'team', 'teams', 'types', 'winner'].sort());
});

test('a method that does not work: why + server cooldown (3 s); retries during the cooldown are refused and not counted', async () => {
  const { f, s, act } = await setup([1]);
  ready(f, s);
  const it = (await act('seat1', { op: 'next' })).body.mine.item;
  ready(f, s);
  const r = await act('seat1', { op: 'method', itemId: it.id, method: 'gcf' });
  assert.equal(r.body.ok, false);
  assert.match(r.body.why, /常數項/);
  assert.deepEqual(r.body.mine.item.tried, ['gcf']);
  assert.equal(r.body.mine.misses, 1);
  const cool = r.body.mine.cool - r.body.serverNow;
  assert.ok(cool > 2500 && cool <= 3000, `cool ${cool}`);
  ready(f, s);
  const again = await act('seat1', { op: 'method', itemId: it.id, method: 'qf' });
  assert.equal(again.status, 429);
  assert.equal(seatState(f, s, 1).misses, 1);
  assert.equal(seatState(f, s, 1).cur.method, undefined);
  // 同一個方法不能再試
  uncool(f, s);
  ready(f, s);
  assert.equal((await act('seat1', { op: 'method', itemId: it.id, method: 'gcf' })).status, 409);
  // 不在畫面上的方法（開平方只在平方形式出現）
  if (!it.shown.includes('root')) assert.equal((await act('seat1', { op: 'method', itemId: it.id, method: 'root' })).status, 400);
});

test('a wrong step: wrong slots + 2.5 s cooldown; the same step can be fixed; a stale stepId is 409 and not a miss', async () => {
  const { f, s, act } = await setup([1]);
  ready(f, s);
  let it = (await act('seat1', { op: 'next' })).body.mine.item;
  ready(f, s);
  it = (await act('seat1', { op: 'method', itemId: it.id, method: 'qf' })).body.mine.item;
  assert.equal(it.stage, 'work');
  const right = rightFill(f, s, 1, it);
  const slot = it.step.slots[0];
  const other = it.step.tiles.find((t) => t.id !== right[slot]);
  ready(f, s);
  const bad = await act('seat1', { op: 'step', itemId: it.id, stepId: it.step.id, fill: { ...right, [slot]: other.id } });
  assert.equal(bad.body.ok, false);
  assert.ok(bad.body.wrong.includes(slot));
  const cool = bad.body.mine.cool - bad.body.serverNow;
  assert.ok(cool > 2000 && cool <= 2500, `cool ${cool}`);
  assert.equal(bad.body.mine.item.step.id, it.step.id, '不換題、不換步驟');
  ready(f, s);
  assert.equal((await act('seat1', { op: 'step', itemId: it.id, stepId: it.step.id, fill: right })).status, 429, '冷卻中');
  uncool(f, s);
  ready(f, s);
  const good = await act('seat1', { op: 'step', itemId: it.id, stepId: it.step.id, fill: right });
  assert.equal(good.body.ok, true);
  const misses = seatState(f, s, 1).misses;
  ready(f, s);
  const stale = await act('seat1', { op: 'step', itemId: it.id, stepId: it.step.id, fill: right });
  assert.equal(stale.status, 409);
  assert.equal(seatState(f, s, 1).misses, misses);
  // 格子不齊、磚不是這一步的：400
  const now = good.body.mine.item;
  ready(f, s);
  assert.equal((await act('seat1', { op: 'step', itemId: it.id, stepId: now.step.id, fill: {} })).status, 400);
  ready(f, s);
  assert.equal((await act('seat1', { op: 'step', itemId: it.id, stepId: now.step.id, fill: Object.fromEntries(now.step.slots.map((x) => [x, 'zz'])) })).status, 400);
});

test('a wrong answer card is disabled and costs 3 s; the item id must match; too-fast submissions are refused', async () => {
  const { f, s, act } = await setup([1]);
  ready(f, s);
  let it = (await act('seat1', { op: 'next' })).body.mine.item;
  ready(f, s);
  it = (await act('seat1', { op: 'method', itemId: it.id, method: 'qf' })).body.mine.item;
  while (!it.step.final) {
    ready(f, s);
    it = (await act('seat1', { op: 'step', itemId: it.id, stepId: it.step.id, fill: rightFill(f, s, 1, it) })).body.mine.item;
  }
  assert.equal(it.step.options.length, 4);
  const right = rightFill(f, s, 1, it).ans;
  const wrongCard = it.step.tiles.find((t) => t.id !== right).id;
  ready(f, s);
  const r = await act('seat1', { op: 'step', itemId: it.id, stepId: it.step.id, fill: { ans: wrongCard } });
  assert.equal(r.body.ok, false);
  assert.deepEqual(r.body.mine.item.step.tried, [wrongCard]);
  const cool = r.body.mine.cool - r.body.serverNow;
  assert.ok(cool > 2500 && cool <= 3000);
  uncool(f, s);
  ready(f, s);
  assert.equal((await act('seat1', { op: 'step', itemId: it.id, stepId: it.step.id, fill: { ans: wrongCard } })).status, 409);
  ready(f, s);
  assert.equal((await act('seat1', { op: 'step', itemId: 'nope', stepId: it.step.id, fill: { ans: right } })).status, 409);
  ready(f, s);
  assert.equal((await act('seat1', { op: 'step', itemId: it.id, stepId: it.step.id, fill: { ans: right } })).body.solved.itemId, it.id);
  // 太快（間隔不到 0.3 秒）
  ready(f, s);
  const n = (await act('seat1', { op: 'next' })).body.mine.item;
  await act('seat1', { op: 'method', itemId: n.id, method: 'complete' });
  const fast = await act('seat1', { op: 'method', itemId: n.id, method: 'qf' });
  assert.equal(fast.status, 429);
});

test('type filter: every item is of the chosen types; each student gets different items', async () => {
  const { f, s, act } = await setup([1, 2], { types: ['gcf', 'special'], seconds: 0 });
  const eqs = new Set();
  for (let i = 0; i < 6; i++)
    for (const seat of [1, 2]) {
      ready(f, s);
      const it = (await act(`seat${seat}`, { op: 'next' })).body.mine.item;
      const cur = seatState(f, s, seat).cur;
      assert.ok(['gcf', 'special'].includes(cur.item.type), cur.item.type);
      eqs.add(it.eq);
      // 直接做完（換下一題）
      const best = duel.quadMethods(cur.item).best[0];
      await solveWith(f, s, act, seat, best);
    }
  assert.ok(eqs.size >= 10, `題目要不一樣：${eqs.size}`);
  // 題型不正確、空的：400
  const { ctl } = await setup([1], null);
  assert.equal((await ctl({ action: 'quad-start', types: [], seconds: 0 })).status, 400);
  assert.equal((await ctl({ action: 'quad-start', types: ['nope'], seconds: 0 })).status, 400);
  assert.equal((await ctl({ action: 'quad-start', types: ['qf'], seconds: 77 })).status, 400);
});

test('cross method: the cross diagram is judged on the server (cards only, no answers), then the answer card', async () => {
  const { f, s, act } = await setup([1], { types: ['cross'], seconds: 0 });
  ready(f, s);
  let it = (await act('seat1', { op: 'next' })).body.mine.item;
  ready(f, s);
  it = (await act('seat1', { op: 'method', itemId: it.id, method: 'cross' })).body.mine.item;
  assert.equal(it.stage, 'cross');
  assert.ok(it.cross.cards.length >= 4);
  assertNoLeak(JSON.stringify(it));
  // 錯的擺法
  const cards = it.cross.cards;
  const consts = cards.filter((c) => c.kind === 'const');
  const leads = cards.filter((c) => c.kind === 'lead');
  const wrong = it.cross.leadLocked ? { const0: consts[0].id, const1: consts[0].id } : { lead0: leads[0].id, lead1: leads[1].id, const0: consts[0].id, const1: consts[1].id };
  ready(f, s);
  const dup = await act('seat1', { op: 'cross', itemId: it.id, cards: wrong });
  if (it.cross.leadLocked) assert.equal(dup.status, 400, '同一張卡不能用兩次');
  {
    uncool(f, s);
    ready(f, s);
    const cur = seatState(f, s, 1).cur;
    const c = steps.quadPlan(cur.item, cur.method).cross;
    const want = cross.crossAnswer(c);
    const used = new Set();
    const pick = {};
    for (const slot of ['lead0', 'lead1', 'const0', 'const1']) {
      if (c.leadLocked && slot.startsWith('lead')) continue;
      const card = c.cards.find((x) => !used.has(x.id) && x.kind === (slot.startsWith('lead') ? 'lead' : 'const') && x.value === want[slot]);
      used.add(card.id);
      pick[slot] = live.pubId(cur, 'cross', card.id);
    }
    const r = await act('seat1', { op: 'cross', itemId: it.id, cards: pick });
    assert.equal(r.body.ok, true);
    const ansStep = r.body.mine.item;
    assert.equal(ansStep.stage, 'work');
    assert.ok(ansStep.step.final);
    assert.ok(ansStep.lines.some((l) => l.includes(')(')));
    ready(f, s);
    const done = await act('seat1', { op: 'step', itemId: it.id, stepId: ansStep.step.id, fill: rightFill(f, s, 1, ansStep) });
    assert.equal(done.body.solved.star, true);
  }
});

test('leaderboard (solved, then stars), whole-class totals, recent solves; teams compare solved then stars', async () => {
  const { f, s, act, ctl, runId } = await setup([1, 2, 3], { types: ['qf'], seconds: 0, team: true });
  await solveWith(f, s, act, 1, 'qf');
  await solveWith(f, s, act, 2, 'complete');
  await solveWith(f, s, act, 2, 'qf');
  const tv = (await f.call(`/api/sessions/${s.id}`)).body.quad;
  assert.equal(tv.rows[0].seat, 2);
  assert.equal(tv.rows[0].solved, 2);
  assert.equal(tv.totals.solved, 3);
  assert.equal(tv.recent.length, 3);
  assert.equal(tv.recent[0].seat, 2);
  const teams = tv.run.teams;
  assert.ok(teams['1'] && teams['2'] && teams['3']);
  const sum = { red: 0, blue: 0 };
  sum[teams['1']] += 1;
  sum[teams['2']] += 2;
  assert.deepEqual(tv.teams.solved, sum);
  // 結束：記上勝負
  await ctl({ action: 'quad-end', runId: runId() });
  const end = (await f.call(`/api/sessions/${s.id}`)).body.quad;
  assert.ok(end.run.endedAt);
  assert.equal(end.run.winner, sum.red === sum.blue ? 'draw' : sum.red > sum.blue ? 'red' : 'blue');
  ready(f, s);
  assert.equal((await act('seat1', { op: 'next' })).status, 409, '結束後不能再拿題');
});

test('pause blocks answers and shifts the deadline; time up ends the run; reset keeps settings, clears scores; other activities close it', async () => {
  const { f, s, act, ctl, runId } = await setup([1], { types: ['qf', 'complete'], seconds: 180 });
  await solveWith(f, s, act, 1, 'qf');
  await ctl({ action: 'quad-pause', value: true, runId: runId() });
  ready(f, s);
  assert.equal((await act('seat1', { op: 'next' })).status, 409);
  const before = f.data.sessions[s.id].session.quad.deadline;
  f.data.sessions[s.id].session.quad.pausedAt -= 5000;
  await ctl({ action: 'quad-pause', value: false, runId: runId() });
  assert.ok(f.data.sessions[s.id].session.quad.deadline >= before + 5000);
  // 時間到（把截止時間移到過去）：settle 寫入結束
  f.data.sessions[s.id].session.quad.deadline = Date.now() - 10;
  const st = await act('seat1', { op: 'settle' });
  assert.equal(st.body.over, true);
  assert.ok(f.data.sessions[s.id].session.quad.endedAt);
  const old = f.data.sessions[s.id].session.quad.id;
  await ctl({ action: 'quad-reset', runId: runId() });
  const run = f.data.sessions[s.id].session.quad;
  assert.notEqual(run.id, old);
  assert.deepEqual([...run.types].sort(), ['complete', 'qf']);
  assert.equal(run.seconds, 180);
  ready(f, s);
  const n = await act('seat1', { op: 'next' });
  assert.equal(n.body.mine.solved, 0);
  assert.equal(n.body.mine.item.n, 1);
  // 開十字交乘對戰：解方程式對戰收起
  await ctl({ action: 'cross-start', focus: 'a1' });
  assert.equal(f.data.sessions[s.id].session.quad, null);
  assert.ok(f.data.sessions[s.id].quadRuns.find((r) => r.id === run.id).endedAt);
  // 再開解方程式對戰：十字交乘收起
  await ctl({ action: 'quad-start', types: ['qf'], seconds: 0 });
  assert.equal(f.data.sessions[s.id].session.cross, null);
  assert.ok(f.data.sessions[s.id].session.quad);
});

test('reconnect: the item, method and current step come back from the server exactly as they were', async () => {
  const { f, s, act } = await setup([1]);
  ready(f, s);
  let it = (await act('seat1', { op: 'next' })).body.mine.item;
  ready(f, s);
  it = (await act('seat1', { op: 'method', itemId: it.id, method: 'qf' })).body.mine.item;
  ready(f, s);
  it = (await act('seat1', { op: 'step', itemId: it.id, stepId: it.step.id, fill: rightFill(f, s, 1, it) })).body.mine.item;
  const again = (await f.call(`/api/sessions/${s.id}`, 'GET', null, 'seat1')).body.quad.mine.item;
  assert.deepEqual(again, it);
  ready(f, s);
  const next = (await act('seat1', { op: 'next' })).body.mine.item;
  assert.deepEqual(next, it, '拿題目＝原題奉還（含做到哪一步）');
});

test('teachers cannot play; students cannot control; wrong runId is 409', async () => {
  const { f, s, act, runId } = await setup([1]);
  assert.equal((await f.call(`/api/sessions/${s.id}/quad`, 'POST', { runId: runId(), op: 'next' })).status, 403);
  assert.equal((await f.call(`/api/sessions/${s.id}/control`, 'POST', { action: 'quad-end' }, 'seat1')).status, 403);
  assert.equal((await f.call(`/api/sessions/${s.id}/quad`, 'POST', { runId: 'x', op: 'next' }, 'seat1')).status, 409);
  ready(f, s);
  assert.equal((await act('seat1', { op: 'nope' })).status, 400);
});

test('tile and card ids are per-item secrets: the plan from the public equation does not match them, and their order is shuffled', async () => {
  const { f, s, act } = await setup([1, 2], { types: ['qf', 'cross'], seconds: 0 });
  for (const seat of [1, 2]) {
    ready(f, s);
    let it = (await act(`seat${seat}`, { op: 'next' })).body.mine.item;
    const cur = seatState(f, s, seat).cur;
    const method = duel.quadMethods(cur.item).best[0];
    ready(f, s);
    it = (await act(`seat${seat}`, { op: 'method', itemId: it.id, method })).body.mine.item;
    const plan = steps.quadPlan(cur.item, method);
    const pubIds = it.stage === 'cross' ? it.cross.cards.map((c) => c.id) : it.step.tiles.map((t) => t.id);
    const internal = it.stage === 'cross' ? plan.cross.cards.map((c) => c.id) : plan.steps[0].tiles.map((t) => t.id);
    for (const id of pubIds) assert.ok(!internal.includes(id), `internal id ${id} leaked`);
    // 用內部 id 送出：伺服器不認得
    ready(f, s);
    const bad = it.stage === 'cross'
      ? await act(`seat${seat}`, { op: 'cross', itemId: it.id, cards: Object.fromEntries(['lead0', 'lead1', 'const0', 'const1'].filter((x) => !(plan.cross.leadLocked && x.startsWith('lead'))).map((x, i) => [x, plan.cross.cards[i].id])) })
      : await act(`seat${seat}`, { op: 'step', itemId: it.id, stepId: it.step.id, fill: Object.fromEntries(it.step.slots.map((x) => [x, internal[0]])) });
    assert.equal(bad.status, 400);
    assert.equal(seatState(f, s, seat).misses, 0, '不認得的磚不算答錯');
    // 重新整理：同一題同一步的公開 id 不變
    const again = (await f.call('/api/student/session', 'GET', null, `seat${seat}`)).body.quad.mine.item;
    assert.deepEqual(again.stage === 'cross' ? again.cross.cards.map((c) => c.id) : again.step.tiles.map((t) => t.id), pubIds);
  }
});

test('a replayed wrong submission (same nonce) is judged once; students never see the chosen types', async () => {
  const { f, s, act } = await setup([1], { types: ['qf'], seconds: 0 });
  ready(f, s);
  let it = (await act('seat1', { op: 'next' })).body.mine.item;
  ready(f, s);
  it = (await act('seat1', { op: 'method', itemId: it.id, method: 'qf', nonce: 'n1' })).body.mine.item;
  const right = rightFill(f, s, 1, it);
  const slot = it.step.slots[0];
  const other = it.step.tiles.find((t) => t.id !== right[slot]).id;
  const body = { op: 'step', itemId: it.id, stepId: it.step.id, fill: { ...right, [slot]: other }, nonce: 'n2' };
  ready(f, s);
  const r1 = await act('seat1', body);
  assert.equal(r1.body.ok, false);
  assert.equal(seatState(f, s, 1).misses, 1);
  uncool(f, s);
  ready(f, s);
  const r2 = await act('seat1', body);
  assert.equal(r2.status, 409);
  assert.equal(seatState(f, s, 1).misses, 1, '重送不再扣');
  // 新的 nonce＝真的再送一次：照常判
  uncool(f, s);
  ready(f, s);
  assert.equal((await act('seat1', { ...body, nonce: 'n3' })).body.ok, false);
  assert.equal(seatState(f, s, 1).misses, 2);
  const v = (await f.call('/api/student/session', 'GET', null, 'seat1')).body.quad;
  assert.deepEqual(v.run.types, []);
});

test('teams: switching teams off and on keeps the old split and adds students who joined in between; solo mode hides badges', async () => {
  const { f, s, act, ctl, runId } = await setup([1], { types: ['qf'], seconds: 180, team: true });
  assert.equal((await ctl({ action: 'quad-team', value: false, runId: runId() })).status, 200);
  await f.call('/api/login', 'POST', { role: 'student', classCode: 'DEMO801', seat: 2 }, 'seat2');
  await solveWith(f, s, act, 2, 'qf');
  const solo = (await f.call('/api/student/session', 'GET', null, 'seat1')).body.quad.mine;
  assert.equal(solo.team, undefined, '個人模式不顯示隊伍');
  const before = { ...f.data.sessions[s.id].session.quad.teams };
  const qv = (await ctl({ action: 'quad-team', value: true, runId: runId() })).body.quad;
  const teams = f.data.sessions[s.id].session.quad.teams;
  for (const [seat, t] of Object.entries(before)) assert.equal(teams[seat], t, '原來的分隊保留');
  assert.ok(teams['2'], '中間加入、已經答對的同學也有隊伍');
  assert.equal(qv.teams.solved.red + qv.teams.solved.blue, qv.totals.solved);
});

test('time up: views say pending until settled; a late teacher pause still saves the settlement; stale runId controls are refused', async () => {
  const { f, s, ctl, runId } = await setup([1], { types: ['qf'], seconds: 180 });
  const stored = () => f.data.sessions[s.id].session.quad;
  const id0 = runId();
  // 改掉保存的截止時間（模擬時間到）
  const data = f.data;
  data.sessions[s.id].session.quad.deadline = Date.now() - 10;
  await f.store.write(data);
  const v = (await f.call('/api/student/session', 'GET', null, 'seat1')).body.quad;
  assert.ok(v.run.endedAt);
  assert.equal(v.pending, true);
  assert.equal(stored().endedAt ?? null, null);
  assert.equal((await ctl({ action: 'quad-pause', value: true, runId: id0 })).status, 200);
  assert.ok(stored().endedAt, '結算存下來了');
  const v2 = (await f.call('/api/student/session', 'GET', null, 'seat1')).body.quad;
  assert.equal(v2.pending, undefined);
  assert.equal((await ctl({ action: 'quad-end', runId: 'old-run' })).status, 409);
  assert.equal((await ctl({ action: 'quad-reset', runId: id0 })).status, 200);
  assert.notEqual(runId(), id0);
  assert.equal((await ctl({ action: 'quad-close', runId: id0 })).status, 409, '舊分頁的收起不套用到新的一場');
  assert.ok(stored());
});

test('opening a normal activity closes the quad run; closing the cross run alone does not', async () => {
  const { f, s, ctl } = await setup([1], { types: ['qf'], seconds: 0 });
  assert.equal((await ctl({ action: 'cross-close' })).status, 200);
  assert.ok(f.data.sessions[s.id].session.quad, '收起十字交乘不收起方程式對戰');
  const slides = f.data.sessions[s.id].lesson.slides;
  const at = slides.findIndex((x) => x.activity);
  assert.ok(at >= 0, '示範課有作答頁');
  assert.equal((await ctl({ action: 'slide', index: at })).status, 200);
  assert.ok(f.data.sessions[s.id].session.quad, '換頁不收起');
  assert.equal((await ctl({ action: 'activity', value: true })).status, 200);
  assert.equal(f.data.sessions[s.id].session.quad, null);
});

test('rate limit: 40 accepted submissions per minute, the 41st is refused without counting', async () => {
  const { f, s, act } = await setup([1], { types: ['qf'], seconds: 0 });
  ready(f, s);
  const it = (await act('seat1', { op: 'next' })).body.mine.item;
  const seat = seatState(f, s, 1);
  seat.hits = Array.from({ length: 39 }, (_, i) => Date.now() - 1000 - i);
  await f.store.write(f.data);
  ready(f, s);
  const ok = await act('seat1', { op: 'method', itemId: it.id, method: 'gcf' });
  assert.equal(ok.status, 200);
  const misses = seatState(f, s, 1).misses;
  delete seatState(f, s, 1).cool;
  await f.store.write(f.data);
  ready(f, s);
  const no = await act('seat1', { op: 'method', itemId: it.id, method: 'qf' });
  assert.equal(no.status, 429);
  assert.equal(seatState(f, s, 1).misses, misses);
});

test('interleaved replays (A, B, A) are each judged once; a control without the current runId is refused, but a stale one still saves a due settlement', async () => {
  const { f, s, act, ctl, runId } = await setup([1], { types: ['qf'], seconds: 180 });
  ready(f, s);
  let it = (await act('seat1', { op: 'next' })).body.mine.item;
  ready(f, s);
  it = (await act('seat1', { op: 'method', itemId: it.id, method: 'qf' })).body.mine.item;
  const right = rightFill(f, s, 1, it);
  const slot = it.step.slots[0];
  const others = it.step.tiles.filter((t) => t.id !== right[slot]).map((t) => t.id);
  const A = { op: 'step', itemId: it.id, stepId: it.step.id, fill: { ...right, [slot]: others[0] }, nonce: 'A' };
  const B = { ...A, fill: { ...right, [slot]: others[1] }, nonce: 'B' };
  for (const [body, status] of [[A, 200], [B, 200], [A, 409], [B, 409]]) {
    uncool(f, s);
    ready(f, s);
    assert.equal((await act('seat1', body)).status, status);
  }
  assert.equal(seatState(f, s, 1).misses, 2);
  assert.equal((await ctl({ action: 'quad-pause', value: true })).status, 409, '沒帶 runId 不執行');
  // 時間到、還沒結算：舊分頁送來的指令不執行（回 409 告訴老師），但結算存下來
  f.data.sessions[s.id].session.quad.deadline = Date.now() - 10;
  const r = await ctl({ action: 'quad-pause', value: true, runId: 'old-tab' });
  assert.equal(r.status, 409);
  assert.ok(f.data.sessions[s.id].session.quad.endedAt);
  assert.equal(f.data.sessions[s.id].session.quad.pausedAt, null);
  assert.ok(runId());
});

test('practice-start (redo for wrong answers) closes the quad run', async () => {
  const { f, s, ctl } = await setup([1], { types: ['qf'], seconds: 0 });
  const slides = f.data.sessions[s.id].lesson.slides;
  const at = slides.findIndex((x) => x.activity?.type === 'numeric');
  assert.ok(at >= 0);
  await ctl({ action: 'slide', index: at });
  // 含未作答（座號 1 在線上、沒作答）：一定派得出去
  const activity = slides[at].activity;
  const res = await ctl({ action: 'practice-start', includeUnanswered: true });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(f.data.sessions[s.id].session.quad, null);
  assert.ok(activity);
});

test('public ids are random per method choice (re-choosing gives a fresh, non-overlapping set); legacy items without ids still work', async () => {
  const { f, s, act } = await setup([1], { types: ['qf'], seconds: 0 });
  ready(f, s);
  let it = (await act('seat1', { op: 'next' })).body.mine.item;
  ready(f, s);
  it = (await act('seat1', { op: 'method', itemId: it.id, method: 'qf' })).body.mine.item;
  const cur = seatState(f, s, 1).cur;
  const ids1 = it.step.tiles.map((t) => t.id);
  // 同一題、同一個方法再選一次（把進度倒回去）：公開 id 整套重新產生
  cur.method = undefined;
  cur.ids = undefined;
  ready(f, s);
  const it2 = (await act('seat1', { op: 'method', itemId: it.id, method: 'qf' })).body.mine.item;
  const ids2 = it2.step.tiles.map((t) => t.id);
  assert.equal(new Set([...ids1, ...ids2]).size, ids1.length + ids2.length, '兩次的 id 完全不重疊');
  // 舊資料（沒有 cur.ids）：畫面與判定用同一套備用 id，還能接著做
  seatState(f, s, 1).cur.ids = undefined;
  const legacy = (await f.call('/api/student/session', 'GET', null, 'seat1')).body.quad.mine.item;
  ready(f, s);
  const ok = await act('seat1', { op: 'step', itemId: legacy.id, stepId: legacy.step.id, fill: rightFill(f, s, 1, legacy) });
  assert.equal(ok.body.ok, true, JSON.stringify(ok.body));
});
