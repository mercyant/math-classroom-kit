// 紅藍魔王對決（伺服器）：分隊、角色冷卻、抽題與作答、答案保密、隊長號令與署名（過濾、只有隊長、老師清除）、
// 老師換隊／換隊長、遊戲區開戰、收起其他活動、CSV／備份、合作魔王戰不受影響。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'raid-pvp-api-'));
const homeworkFixture = { name: 'homework-fixture', setup(b) { b.onResolve({ filter: /homework\.generated\.json$/ }, () => ({ path: resolve('tests/fixtures/homework.json') })); } };
await build({ entryPoints: [resolve('worker/app.ts'), resolve('worker/raid-pvp.ts')], outdir: dir, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent', plugins: [homeworkFixture] });
const { handleApi } = await import(pathToFileURL(join(dir, 'app.mjs')).href);
const lib = await import(pathToFileURL(join(dir, 'raid-pvp.mjs')).href);
test.after(() => rm(dir, { recursive: true, force: true }));
const TEACHER = { role: 'teacher', account: 'teacher', password: '11235813' };

function fixture() {
  let data;
  const vaultMap = new Map();
  const vault = { async get(k) { return structuredClone(vaultMap.get(k)); }, async put(k, v) { vaultMap.set(k, structuredClone(v)); }, async delete(k) { return vaultMap.delete(k); }, async list(prefix) { return [...vaultMap.keys()].filter((k) => k.startsWith(prefix)); } };
  const store = { async read() { return data && structuredClone(data); }, async write(next) { data = structuredClone(next); } };
  const cookies = new Map();
  return {
    get data() { return data; },
    async call(path, method = 'GET', body, user = 'teacher') {
      const headers = { Origin: 'http://localhost' };
      if (cookies.has(user)) headers.Cookie = cookies.get(user);
      if (method !== 'GET') headers['Content-Type'] = 'application/json';
      const response = await handleApi(new Request(`http://localhost${path}`, { method, headers, body: method !== 'GET' ? JSON.stringify(body ?? {}) : undefined }), { store, env: { APP_MODE: 'demo' }, vault });
      if (response.headers.has('Set-Cookie')) cookies.set(user, response.headers.get('Set-Cookie').split(';')[0]);
      const type = response.headers.get('Content-Type') || '';
      return { status: response.status, body: type.includes('json') ? await response.json() : await response.text() };
    },
  };
}
async function setup(seats = [1, 2, 3, 4, 5, 6]) {
  const f = fixture();
  assert.equal((await f.call('/api/login', 'POST', TEACHER)).status, 200);
  const s = (await f.call('/api/sessions', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class' })).body.session;
  for (const seat of seats) {
    await f.call('/api/login', 'POST', { role: 'student', classCode: 'DEMO801', seat }, `seat${seat}`);
    await f.call('/api/student/session', 'GET', null, `seat${seat}`);
  }
  const ctl = (body) => f.call(`/api/sessions/${s.id}/control`, 'POST', body);
  const bank = JSON.parse(await readFile('content/raids/g8-2-2d.json', 'utf8'));
  const right = (q) => {
    const it = bank.pools[q.kind].find((x) => x.id === q.id);
    return q.options.indexOf(it.options[it.answer]);
  };
  return { f, s, ctl, right };
}
// 作答一定要帶畫面上那一題的 ID 和出題憑證：測試沒帶就從學生畫面補上
async function withTok(f, s, who, body) {
  if (body.op !== 'answer' || 'q' in body) return body;
  const q = (await f.call('/api/student/session', 'GET', null, who)).body.pvp?.mine?.question;
  return q ? { ...body, q: q.id, tok: q.tok } : body;
}
const go = (f, s) => (f.data.sessions[s.id].session.pvp.startedAt -= 4000);

test('分隊：上線的同學蛇形分兩隊；開戰前可以選角色，開戰後換角色要等 20 秒', async () => {
  const { f, s, ctl } = await setup();
  assert.equal((await ctl({ action: 'pvp-start', seconds: 200 })).status, 400, 'only 5/8/10 minutes');
  assert.equal((await ctl({ action: 'pvp-start', seconds: 300 })).status, 200);
  const tv = (await f.call(`/api/sessions/${s.id}`)).body.pvp;
  assert.deepEqual(tv.size, { red: 3, blue: 3 });
  assert.equal(tv.run.roster.red.length + tv.run.roster.blue.length, 6);
  assert.equal(tv.run.config.lenK, 1.6);
  const run = tv.run;
  const pvp = (who, body) => withTok(f, s, who, body).then((b) => f.call(`/api/sessions/${s.id}/pvp`, 'POST', { runId: run.id, ...b }, who));
  assert.equal((await pvp('seat1', { op: 'role', role: 'guard' })).status, 200);
  assert.equal((await pvp('seat1', { op: 'role', role: 'caster' })).status, 200, 'free before the battle');
  assert.equal((await pvp('seat1', { op: 'role', role: 'king' })).status, 400);
  go(f, s);
  assert.equal((await pvp('seat1', { op: 'role', role: 'archer' })).status, 200);
  assert.equal((await pvp('seat1', { op: 'role', role: 'guard' })).status, 429, '20-second cooldown');
  f.data.sessions[s.id].pvpPlay[run.id].seats['1'].roleAt -= 21_000;
  assert.equal((await pvp('seat1', { op: 'role', role: 'guard' })).status, 200);
  const sv = (await f.call(`/api/sessions/${s.id}`, 'GET', null, 'seat1')).body.pvp;
  assert.equal(sv.mine.role, 'guard');
  assert.equal(sv.mine.team, run.teams['1']);
});

test('抽題與作答：選招抽題、答對出招、答錯鎖 5 秒、學生看不到答案與別人的成績；中途加入分到人少的一隊', async () => {
  const { f, s, ctl, right } = await setup([1, 2, 3, 4, 5]);
  await ctl({ action: 'pvp-start', seconds: 480 });
  const run = (await f.call(`/api/sessions/${s.id}`)).body.pvp.run;
  const pvp = (who, body) => withTok(f, s, who, body).then((b) => f.call(`/api/sessions/${s.id}/pvp`, 'POST', { runId: run.id, ...b }, who));
  await pvp('seat1', { op: 'role', role: 'archer' });
  assert.equal((await pvp('seat1', { op: 'draw', kind: 'attack' })).status, 409, 'countdown');
  go(f, s);
  assert.equal((await pvp('seat2', { op: 'draw', kind: 'attack' })).status, 409, 'pick a role first');
  assert.equal((await pvp('seat1', { op: 'draw', kind: 'analysis' })).status, 400, 'no analysis questions in pvp');
  const q = (await pvp('seat1', { op: 'draw', kind: 'attack' })).body.question;
  assert.equal(q.kind, 'attack');
  assert.equal(q.answer, undefined);
  assert.equal((await pvp('seat1', { op: 'draw', kind: 'attack' })).body.question.id, q.id, 'same kind again keeps the question');
  const ok = (await pvp('seat1', { op: 'answer', choice: right(q) })).body;
  assert.equal(ok.correct, true);
  const team = run.teams['1'];
  const foe = team === 'red' ? 'blue' : 'red';
  const tv = (await f.call(`/api/sessions/${s.id}`)).body.pvp;
  assert(tv.state.side[foe].hp < 1000);
  assert.equal(tv.ranks.archer[0].seat, 1);
  await pvp('seat2', { op: 'role', role: 'guard' });
  const q2 = (await pvp('seat2', { op: 'draw', kind: 'shield' })).body.question;
  const bad = (await pvp('seat2', { op: 'answer', choice: (right(q2) + 1) % 4 })).body;
  assert.equal(bad.correct, false);
  assert(bad.lockUntil > Date.now() + 4000);
  assert.equal((await pvp('seat2', { op: 'draw', kind: 'shield' })).status, 409, 'locked');
  const sv = (await f.call(`/api/sessions/${s.id}`, 'GET', null, 'seat1')).body.pvp;
  assert.deepEqual(Object.keys(sv.state.stats), ['1']);
  assert.equal(JSON.stringify(sv).includes('"answer"'), false);
  assert(sv.ranks.archer.length >= 1, 'leaderboards are public');
  // 第 6 位才登入：分到人少的一隊
  await f.call('/api/login', 'POST', { role: 'student', classCode: 'DEMO801', seat: 6 }, 'seat6');
  const before = (await f.call(`/api/sessions/${s.id}`)).body.pvp.size;
  await pvp('seat6', { op: 'role', role: 'caster' });
  const after = (await f.call(`/api/sessions/${s.id}`)).body.pvp;
  assert.deepEqual(after.size, { red: 3, blue: 3 });
  assert.equal(after.run.teams['6'], before.red < before.blue ? 'red' : 'blue');
  assert(after.run.roster[after.run.teams['6']].includes(6), 'joins the captain rotation');
});

test('隊長號令與署名：只有隊長能下令（冷卻 40 秒）、署名過濾後最多 8 個字，老師可以清除署名、換隊長、換隊', async () => {
  const { f, s, ctl } = await setup();
  await ctl({ action: 'pvp-start', seconds: 600 });
  const run = (await f.call(`/api/sessions/${s.id}`)).body.pvp.run;
  const pvp = (who, body) => withTok(f, s, who, body).then((b) => f.call(`/api/sessions/${s.id}/pvp`, 'POST', { runId: run.id, ...b }, who));
  go(f, s);
  const cap = run.roster.red[0];
  const mate = run.roster.red[1];
  const sv = (await f.call(`/api/sessions/${s.id}`, 'GET', null, `seat${cap}`)).body.pvp;
  assert.equal(sv.mine.captain, true);
  assert.equal(sv.captain.red, cap);
  assert.equal((await pvp(`seat${mate}`, { op: 'order', kind: 'attack' })).status, 403, 'only the captain');
  assert.equal((await pvp(`seat${cap}`, { op: 'order', kind: 'wave' })).status, 400);
  assert.equal((await pvp(`seat${cap}`, { op: 'order', kind: 'shield' })).status, 200);
  assert.equal((await pvp(`seat${cap}`, { op: 'order', kind: 'attack' })).status, 429, 'cooldown');
  const tv = (await f.call(`/api/sessions/${s.id}`)).body.pvp;
  assert.equal(tv.state.side.red.order, 'shield');
  // 署名
  assert.equal((await pvp(`seat${mate}`, { op: 'sign', sign: '隊員' })).status, 403);
  const signed = (await pvp(`seat${cap}`, { op: 'sign', sign: '<img src=x onerror=alert(1)>小火龍隊長大大' })).body;
  assert.equal(signed.sign, 'img srcx', 'HTML symbols removed, trimmed to 8 characters');
  assert.equal((await pvp(`seat${cap}`, { op: 'sign', sign: '  小火龍隊長大人萬歲 ' })).body.sign, '小火龍隊長大人萬');
  assert.equal((await f.call(`/api/sessions/${s.id}`, 'GET', null, `seat${mate}`)).body.pvp.run.sign.red, '小火龍隊長大人萬', 'everyone sees the signature');
  assert.equal((await pvp(`seat${cap}`, { op: 'sign', sign: 'x'.repeat(300) })).status, 400);
  await ctl({ action: 'pvp-sign-clear', team: 'red' });
  assert.equal((await f.call(`/api/sessions/${s.id}`)).body.pvp.run.sign.red, undefined);
  // 老師換下一位隊長
  await ctl({ action: 'pvp-captain-next', team: 'red' });
  assert.equal((await f.call(`/api/sessions/${s.id}`)).body.pvp.captain.red, mate);
  // 老師換隊：排到新隊伍名單最後
  assert.equal((await ctl({ action: 'pvp-team', seat: mate, team: 'blue' })).status, 200);
  const moved = (await f.call(`/api/sessions/${s.id}`)).body.pvp;
  assert.equal(moved.run.teams[String(mate)], 'blue');
  assert.deepEqual(moved.size, { red: 2, blue: 4 });
  assert.equal(moved.run.roster.blue.at(-1), mate);
  assert.equal((await ctl({ action: 'pvp-team', seat: mate, team: 'green' })).status, 400);
});

test('結束與紀錄：結算有排行榜；CSV、備份還原保留對決；開別的活動會收起對決；合作魔王戰照舊', async () => {
  const { f, s, ctl, right } = await setup([1, 2]);
  await ctl({ action: 'pvp-start', seconds: 300 });
  const run = (await f.call(`/api/sessions/${s.id}`)).body.pvp.run;
  const pvp = (who, body) => withTok(f, s, who, body).then((b) => f.call(`/api/sessions/${s.id}/pvp`, 'POST', { runId: run.id, ...b }, who));
  go(f, s);
  await pvp('seat1', { op: 'role', role: 'caster' });
  const q = (await pvp('seat1', { op: 'draw', kind: 'ultimate' })).body.question;
  await pvp('seat1', { op: 'answer', choice: right(q) });
  await ctl({ action: 'pvp-end' });
  const done = (await f.call(`/api/sessions/${s.id}`)).body.pvp;
  assert(done.run.endedAt);
  assert.deepEqual(done.results.map((r) => r.seat), [1]);
  assert.equal(done.ranks.caster[0].seat, 1);
  assert.equal((await pvp('seat1', { op: 'draw', kind: 'attack' })).status, 409, 'over');
  const csv = (await f.call(`/api/sessions/${s.id}/export?format=csv`)).body;
  assert.match(String(csv), /紅藍魔王對決/);
  const json = (await f.call(`/api/sessions/${s.id}/export`)).body;
  assert.equal(json.pvpRuns.length, 1);
  // 開場人數（0 號 team 動作）＋1 筆作答
  assert.deepEqual(json.pvpPlay[run.id].actions.map((x) => x.op || 'answer'), ['team', 'answer']);
  assert.equal(json.pvpPlay[run.id].actions[0].seat, 0);
  // 還原：備份裡的對決紀錄驗證後保留
  const restored = lib.restorePvp(json.pvpRuns, json.pvpPlay, 30);
  assert.equal(restored.pvpRuns[0].config.atk, run.config.atk);
  assert.throws(() => lib.restorePvp([{ ...json.pvpRuns[0], config: { ...json.pvpRuns[0].config, v: 2 } }], {}, 30));
  assert.throws(() => lib.restorePvp(json.pvpRuns, { [run.id]: { actions: [{ t: 1, seat: 1, team: 'green', kind: 'attack', w: 1 }] } }, 30));
  // 開合作魔王戰：對決收起；合作魔王戰的畫面照舊
  await ctl({ action: 'pvp-start', seconds: 300 });
  assert.equal((await ctl({ action: 'raid-start', difficulty: 'easy', seconds: 300 })).status, 200);
  const after = (await f.call(`/api/sessions/${s.id}`)).body;
  assert.equal(after.pvp, undefined);
  assert.equal(after.raid.run.difficulty, 'easy');
  assert.equal(after.session.pvp, null);
  // 反過來：開對決收起合作魔王戰
  await ctl({ action: 'pvp-start', seconds: 480 });
  const back = (await f.call(`/api/sessions/${s.id}`)).body;
  assert.equal(back.raid, undefined);
  assert(back.pvp.run.id);
  assert.equal(f.data.sessions[s.id].pvpRuns.length, 3);
});

test('遊戲區：魔王戰卡選「紅藍對決」先開等待大廳（QR、預定分隊），老師按開始才倒數 5 秒；同一場還在打就直接進去', async () => {
  const f = fixture();
  await f.call('/api/login', 'POST', TEACHER);
  const plan = (await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 480, dryRun: true })).body.plan;
  assert.equal(plan.mode, 'new');
  assert.equal((await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 420, token: plan.token })).status, 400, '5/8/10 minutes only');
  const lob = (await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 480, token: plan.token })).body;
  assert.equal(lob.lobby, true);
  const sid = lob.sessionId;
  assert.equal(f.data.sessions[sid].session.pvp ?? null, null, 'not started yet');
  // 學生陸續加入：大螢幕看得到代碼與預定分隊；學生端看到等待卡（沒有班級代碼以外的東西）
  for (const seat of [1, 2, 3, 4]) {
    await f.call('/api/login', 'POST', { role: 'student', classCode: 'DEMO801', seat }, `seat${seat}`);
    await f.call('/api/student/session', 'GET', null, `seat${seat}`);
  }
  const tv = (await f.call(`/api/sessions/${sid}`)).body;
  assert.equal(tv.session.raidLobby.mode, 'pvp');
  assert.equal(tv.raidLobbyInfo.code, 'DEMO801');
  assert.deepEqual(Object.keys(tv.raidLobbyInfo.teams).sort(), ['1', '2', '3', '4']);
  assert.equal(Object.values(tv.raidLobbyInfo.teams).filter((x) => x === 'red').length, 2);
  const stu = (await f.call('/api/student/session', 'GET', null, 'seat1')).body;
  assert.equal(stu.session.raidLobby.mode, 'pvp');
  assert.equal(stu.raidLobbyInfo, undefined, 'students do not get the lobby info');
  // 大廳開著再按一次遊戲卡：直接進去
  const p2 = (await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 480, dryRun: true })).body.plan;
  assert.equal(p2.mode, 'enter');
  assert.equal((await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 480, token: p2.token })).body.lobby, true);
  // 開始：用大廳的設定、倒數 5 秒，大廳收起；分隊和大廳顯示的一樣
  const t0 = Date.now();
  assert.equal((await f.call(`/api/sessions/${sid}/control`, 'POST', { action: 'raid-lobby-go' })).status, 409, 'the button carries its lobby');
  assert.equal((await f.call(`/api/sessions/${sid}/control`, 'POST', { action: 'raid-lobby-go', lobbyAt: f.data.sessions[sid].session.raidLobby.at })).status, 200);
  const st = f.data.sessions[sid].session;
  assert.equal(st.raidLobby, null);
  assert.equal(st.pvp.seconds, 480);
  assert(st.pvp.startedAt >= t0 + 4900 && st.pvp.startedAt <= Date.now() + 5000, '5-second countdown');
  assert.deepEqual(st.pvp.teams, tv.raidLobbyInfo.teams);
  assert.equal((await f.call(`/api/sessions/${sid}/control`, 'POST', { action: 'raid-lobby-go', lobbyAt: 1 })).status, 409, 'no lobby any more');
  const r = { pvpId: st.pvp.id };
  // Codex 審核：大廳開著又開了別的活動 → 大廳收起，舊大廳的「開始」不能把那個活動關掉；別的分頁換過的大廳不算
  const { body: v2 } = await f.call(`/api/sessions/${sid}`);
  assert.equal(v2.session.raidLobby, null);
  // 開戰後才加入的同學分到人少的一隊
  await f.call('/api/login', 'POST', { role: 'student', classCode: 'DEMO801', seat: 5 }, 'seat5');
  await f.call('/api/student/session', 'GET', null, 'seat5');
  const again = (await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 480, dryRun: true })).body.plan;
  assert.equal(again.mode, 'enter');
  const enter = (await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 480, token: again.token })).body;
  assert.equal(enter.pvpId, r.pvpId);
  // 合作模式的計畫：對決進行中會被列為要收起的活動
  const coop = (await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', dryRun: true })).body.plan;
  assert.equal(coop.mode, 'start');
  assert(coop.busy.includes('紅藍魔王對決'));
  assert.equal((await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'duel', dryRun: true })).status, 400);
});

test('突發事件：老師提早發動（10 秒預告）；事件中只能抽這一類、每人 2 題、答錯鎖 2 秒、不能下號令；事件前拿到的題目照一般招式算', async () => {
  const { f, s, ctl, right } = await setup([1, 2]);
  await ctl({ action: 'pvp-start', seconds: 480 });
  const run = (await f.call(`/api/sessions/${s.id}`)).body.pvp.run;
  assert(run.config.surge && Number.isInteger(run.config.seed), 'new runs carry the surge rules and a seed');
  const pvp = (who, body) => withTok(f, s, who, body).then((b) => f.call(`/api/sessions/${s.id}/pvp`, 'POST', { runId: run.id, ...b }, who));
  assert.equal((await ctl({ action: 'pvp-surge' })).status, 409, 'not before the battle starts');
  go(f, s);
  await pvp('seat1', { op: 'role', role: 'archer' });
  await pvp('seat2', { op: 'role', role: 'guard' });
  assert.equal((await ctl({ action: 'pvp-surge' })).status, 200);
  assert.equal((await ctl({ action: 'pvp-surge' })).status, 409, 'already announced');
  // 預告中 1 號先抽了護盾題
  const early = (await pvp('seat1', { op: 'draw', kind: 'shield' })).body.question;
  assert.equal(early.kind, 'shield');
  // 10 秒後事件開始
  f.data.sessions[s.id].session.pvp.startedAt -= 11_000;
  const tv = (await f.call(`/api/sessions/${s.id}`)).body.pvp;
  assert.equal(tv.state.surge.cur.kind, 'attack');
  // 老師 12/11：事件開始前拿到的題目照一般招式算（不被事件打斷），不算事件題
  const carried = await pvp('seat1', { op: 'answer', choice: right(early) });
  assert.equal(carried.status, 200, 'question drawn before the event still counts as a normal move');
  assert.equal(carried.body.correct, true);
  const acts = f.data.sessions[s.id].pvpPlay[run.id].actions;
  assert.equal(acts.at(-1).pre, true);
  const afterCarry = (await f.call(`/api/sessions/${s.id}`)).body.pvp.state;
  assert.equal(afterCarry.surge.cur.by['1'], undefined, 'not an event answer');
  assert.equal((await pvp('seat1', { op: 'draw', kind: 'shield' })).status, 409, 'only the event kind');
  assert.equal((await pvp('seat1', { op: 'order', kind: 'attack' })).status, 409, 'no orders during the event');
  const q1 = (await pvp('seat1', { op: 'draw', kind: 'attack' })).body.question;
  const bad = (await pvp('seat1', { op: 'answer', choice: (right(q1) + 1) % q1.options.length })).body;
  assert.equal(bad.correct, false);
  assert(bad.lockUntil <= Date.now() + 2100, 'event lock is 2 seconds');
  f.data.sessions[s.id].pvpPlay[run.id].seats['1'].lockUntil = 0;
  const q2 = (await pvp('seat1', { op: 'draw', kind: 'attack' })).body.question;
  await pvp('seat1', { op: 'answer', choice: right(q2) });
  // 做完 2 題：還能抽同一類的加分題（答對只加個人星星），別類仍不行
  assert.equal((await pvp('seat1', { op: 'draw', kind: 'shield' })).status, 409, 'still only the event kind');
  const q3 = (await pvp('seat1', { op: 'draw', kind: 'attack' })).body.question;
  assert(q3, 'bonus question after the two counted ones');
  assert.equal((await pvp('seat1', { op: 'answer', choice: right(q3) })).body.correct, true);
  const mid = (await f.call(`/api/sessions/${s.id}`)).body.pvp.state.surge.cur;
  assert.deepEqual(mid.by['1'], { team: mid.by['1'].team, n: 2, ok: 1, bonus: 1 }, 'bonus is counted apart from the team');
  // 2 號做完：兩隊都達到 80%（1 人隊＝1 人）→ 立刻結算、恢復戰鬥
  for (let i = 0; i < 2; i++) {
    const q = (await pvp('seat2', { op: 'draw', kind: 'attack' })).body.question;
    await pvp('seat2', { op: 'answer', choice: right(q) });
  }
  const after = (await f.call(`/api/sessions/${s.id}`)).body.pvp;
  assert.equal(after.state.surge.cur, null);
  assert.equal(after.state.surge.done.length, 1);
  assert.equal(after.state.stats['1'].bonus, 1, 'bonus star after the event');
  const team1 = after.state.surge.done[0].acc[after.run.teams['1']];
  assert.equal(team1, 50, 'team accuracy ignores the bonus question');
  assert.equal((await pvp('seat1', { op: 'draw', kind: 'shield' })).status, 200, 'battle resumes');
  // Codex 審核：事件前拿的題撐過一整次事件、留到下一次事件才送 → 不算（只算事件開始時手上那一題）
  const held = (await pvp('seat2', { op: 'draw', kind: 'attack' })).body.question;
  const sd = () => f.data.sessions[s.id];
  sd().pvpPlay[run.id].seats['2'].cur.at = sd().session.pvp.startedAt + 1000; // 第一次事件之前就拿到
  assert.equal((await ctl({ action: 'pvp-surge' })).status, 200);
  sd().session.pvp.startedAt -= 11_000;
  assert((await f.call(`/api/sessions/${s.id}`)).body.pvp.state.surge.cur, 'second event running');
  const late = await pvp('seat2', { op: 'answer', choice: right(held), q: held.id, tok: held.tok });
  assert.equal(late.status, 409, 'a question held through a whole event does not carry into the next one');
});

test('突發事件（Codex 審核）：學生看不到別人的事件明細；事件中抽的題在事件結算後送出不算；換過的題不判分；只做事件題也有個人結算；還原保留 80% 門檻', async () => {
  const { f, s, ctl, right } = await setup([1, 2, 3, 4]);
  await ctl({ action: 'pvp-start', seconds: 480 });
  const run = (await f.call(`/api/sessions/${s.id}`)).body.pvp.run;
  const pvp = (who, body) => withTok(f, s, who, body).then((b) => f.call(`/api/sessions/${s.id}/pvp`, 'POST', { runId: run.id, ...b }, who));
  go(f, s);
  for (const n of [1, 2, 3, 4]) await pvp(`seat${n}`, { op: 'role', role: 'archer' });
  assert.equal((await ctl({ action: 'pvp-surge' })).status, 200);
  f.data.sessions[s.id].session.pvp.startedAt -= 11_000;
  const two = async (who) => {
    for (let i = 0; i < 2; i++) {
      const q = (await pvp(who, { op: 'draw', kind: 'attack' })).body.question;
      assert.equal((await pvp(who, { op: 'answer', choice: right(q), q: q.id, tok: q.tok })).status, 200);
    }
  };
  await two('seat1');
  // 學生回應：自己的照給，別人的不標座號
  const sv = (await f.call('/api/student/session', 'GET', null, 'seat2')).body.pvp.state.surge.cur;
  assert(!sv.by['1'], 'no other seat numbers');
  assert.equal(Object.keys(sv.by).length, 1);
  assert.deepEqual(Object.values(sv.by)[0], { team: run.teams['1'] ?? Object.values(sv.by)[0].team, n: 2, ok: 2 });
  // 1 號抽加分題；舊分頁送出別的題 id：不判分
  const q3 = (await pvp('seat1', { op: 'draw', kind: 'attack' })).body.question;
  assert.equal((await pvp('seat1', { op: 'answer', choice: 0, q: 'not-this-one' })).status, 409);
  assert.equal(typeof q3.tok, 'number');
  assert.equal(typeof q3.sg, 'number', 'drawn during an event');
  assert.equal((await pvp('seat1', { op: 'answer', choice: 0, q: q3.id, tok: q3.tok - 1 })).status, 409, 'same id, older draw');
  // 出題憑證是序號：每一次出題都不一樣
  const seq = f.data.sessions[s.id].pvpPlay[run.id].seats['1'].seq;
  assert.equal(q3.tok, seq);
  assert.ok(seq >= 3);
  // 其他人做完 → 事件結算
  for (const w of ['seat2', 'seat3', 'seat4']) await two(w);
  const tv = (await f.call(`/api/sessions/${s.id}`)).body.pvp;
  assert.equal(tv.state.surge.cur, null);
  const n0 = f.data.sessions[s.id].pvpPlay[run.id].actions.length;
  // 1 號的加分題在事件結束後才送出：不算普攻，要重新選
  const late = await pvp('seat1', { op: 'answer', choice: right(q3), q: q3.id, tok: q3.tok });
  assert.equal(late.status, 409);
  assert.equal(f.data.sessions[s.id].pvpPlay[run.id].actions.length, n0, 'no attack recorded');
  // 老師換隊記一筆 team 動作（隊長活躍度不算它）
  await ctl({ action: 'pvp-team', seat: 2, team: run.teams['2'] === 'red' ? 'blue' : 'red' });
  assert.equal(f.data.sessions[s.id].pvpPlay[run.id].actions.at(-1).op, 'team');
  assert.equal((await f.call('/api/student/session', 'GET', null, 'seat1')).body.pvp.mine.question, undefined);
  // 結束：只做事件題的人也有個人結算
  await ctl({ action: 'pvp-end' });
  const res = (await f.call('/api/student/session', 'GET', null, 'seat2')).body.pvp.results;
  assert.equal(res.length, 1);
  assert.equal(res[0].correct, 2);
  // 備份還原：quorum 與兩隊人數保留，重播結果一樣
  const json = (await f.call(`/api/sessions/${s.id}/export`)).body;
  const restored = lib.restorePvp(json.pvpRuns, json.pvpPlay, 30);
  assert.equal(restored.pvpRuns[0].config.surge.quorum, 80);
  assert.deepEqual(restored.pvpPlay[run.id].actions.filter((a) => a.ws).length, json.pvpPlay[run.id].actions.filter((a) => a.ws).length);
});

test('等待大廳（Codex 審核）：開了課後檢核大廳就收起；舊畫面帶的大廳時間對不上就 409', async () => {
  const f = fixture();
  await f.call('/api/login', 'POST', TEACHER);
  const plan = (await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 300, dryRun: true })).body.plan;
  const sid = (await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 300, token: plan.token })).body.sessionId;
  const ctl = (body) => f.call(`/api/sessions/${sid}/control`, 'POST', body);
  const at = f.data.sessions[sid].session.raidLobby.at;
  assert.equal((await ctl({ action: 'raid-lobby-go', lobbyAt: at - 1 })).status, 409, 'another lobby');
  assert.equal((await ctl({ action: 'raid-lobby-close', lobbyAt: at - 1 })).status, 409);
  // 同一頁開了作答（魔王戰頁也有題目時）：「開始」不會直接收掉，要老師先收起
  f.data.sessions[sid].session.activityOpen = true;
  assert.equal((await ctl({ action: 'raid-lobby-go', lobbyAt: at })).status, 409, 'open answers are not closed by the lobby');
  f.data.sessions[sid].session.activityOpen = false;
  assert.equal((await ctl({ action: 'quiz-class', seconds: 600 })).status, 200);
  assert.equal(f.data.sessions[sid].session.raidLobby, null, 'lobby closed by the quiz');
  assert.equal((await ctl({ action: 'raid-lobby-go', lobbyAt: at })).status, 409);
  assert(f.data.sessions[sid].session.quiz && !f.data.sessions[sid].session.quiz.endedAt, 'quiz untouched');
  const again = (await f.call('/api/games/raid', 'POST', { lessonId: 'g8-2-2d', classId: 'demo-class', mode: 'pvp', seconds: 300, dryRun: true })).body.plan;
  assert.equal(again.mode, 'start', 'no stale "enter" into the old lobby');
  assert(again.busy.some((x) => x.includes('檢核') || x.includes('測驗')), JSON.stringify(again.busy));
});
