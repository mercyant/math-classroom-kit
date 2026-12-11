// 紅藍魔王對決（伺服器）：分隊、抽題、判斷對錯、隊長號令與署名、換角色、戰況與結算。
// 戰況規則在 shared/raid-pvp.ts（各裝置共用）。題目用這一課的魔王戰題庫（worker/raid.ts 的抽題與出題），分析題不用。
// 十字交乘對決（worker/cross.ts）也用這裡的分隊、號令、署名與畫面資料，只是題目由十字交乘出題。
import type { PvpResult, PvpRun, PvpSeat, PvpView, RaidBank, User } from '../shared/types';
import {
  PVP_BOARDS,
  PVP_KINDS,
  PVP_LOCK_MS,
  PVP_LOCK_ULT_MS,
  PVP_ROLE_COOL_MS,
  PVP_ROLES,
  PVP_TEAMS,
  pvpCaptain,
  pvpCaptainNext,
  pvpMaxMs,
  pvpOrderReady,
  pvpRanks,
  pvpReplay,
  pvpSign,
  type PvpAction,
  type PvpBoard,
  type PvpConfig,
  type PvpKind,
  type PvpRole,
  type PvpState,
  type PvpTeam,
} from '../shared/raid-pvp';
import { findItem, newQuestion, questionFor } from './raid';
import { assert, identifier, integer, record } from './validation';

export interface PvpPlay {
  actions: PvpAction[];
  seats: Record<string, PvpSeat>;
}
export interface PvpStore {
  /** 每一場紅藍魔王對決（含已結束的）。 */
  pvpRuns?: PvpRun[];
  /** 場次 ID → 動作（依時間先後）與每個座號的狀態。 */
  pvpPlay?: Record<string, PvpPlay>;
}
/** 分隊、隊長與署名（課堂的對決與十字交乘對決共用）。 */
export type PvpBattle = Pick<PvpRun, 'config' | 'teams' | 'roster' | 'shift' | 'sign'>;

function randomInt(n: number): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] % n;
}
function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 分隊：依程度由高到低蛇形排（紅、藍、藍、紅、紅、藍…），兩隊程度平均（和步驟格鬥 duelTeams 同一個做法）。
 * 回傳分隊與隊長輪替的名單（每隊照蛇形的順序：程度好的先當隊長）。
 */
/** seed：等待大廳用（同一批人、同一個種子 → 大螢幕預告的分隊和按「開始」後一樣，不會每次更新都換）。 */
export function pvpTeams(seats: number[], level: (seat: number) => number, seed?: number): Pick<PvpRun, 'teams' | 'roster'> {
  const mix = (n: number) => Math.imul((n + 1) ^ (seed! | 0), 2654435761) >>> 0;
  const base = seed === undefined ? shuffle(seats) : [...seats].sort((a, b) => mix(a) - mix(b) || a - b);
  const sorted = base.sort((a, b) => level(b) - level(a));
  const teams: Record<string, PvpTeam> = {};
  const roster: Record<PvpTeam, number[]> = { red: [], blue: [] };
  sorted.forEach((seat, i) => {
    const team: PvpTeam = i % 4 === 0 || i % 4 === 3 ? 'red' : 'blue';
    teams[String(seat)] = team;
    roster[team].push(seat);
  });
  return { teams, roster };
}
export function pvpSize(b: Pick<PvpBattle, 'teams'>): Record<PvpTeam, number> {
  const size = { red: 0, blue: 0 };
  for (const t of Object.values(b.teams)) size[t]++;
  return size;
}
/** 之後才加入：分到人少的一隊（一樣多就隨機），排進隊長名單的最後。 */
export function pvpJoin(b: PvpBattle, seat: number): PvpTeam {
  const key = String(seat);
  if (!b.teams[key]) {
    const n = pvpSize(b);
    b.teams[key] = n.red === n.blue ? PVP_TEAMS[randomInt(2)] : n.red < n.blue ? 'red' : 'blue';
  }
  const team = b.teams[key];
  if (!b.roster[team].includes(seat)) b.roster[team].push(seat);
  return team;
}
/** 老師手動換隊：從原本的隊長名單拿掉，排進新隊伍名單的最後。 */
export function pvpMove(b: PvpBattle, seat: number, team: PvpTeam) {
  for (const t of PVP_TEAMS) b.roster[t] = b.roster[t].filter((x) => x !== seat);
  b.teams[String(seat)] = team;
  b.roster[team].push(seat);
}
/** 開場時的兩隊人數（seat 0 的 team 動作）：突發事件的 80% 門檻從第一次事件就用對的人數。 */
export function pvpRosterAction(b: PvpBattle): PvpAction {
  return { t: 0, seat: 0, team: 'red', kind: 'attack', op: 'team', w: 1, ws: pvpSize(b) };
}
/** 老師換隊的紀錄（突發事件中，這個人的事件題跟著搬、兩隊人數更新；其他時候重播時不影響戰況）。 */
export function pvpMoveAction(b: PvpBattle, seat: number, team: PvpTeam, elapsed: number): PvpAction {
  const ws = pvpSize(b);
  return { t: Math.max(0, elapsed), seat, team, kind: 'attack', op: 'team', w: Math.max(1, ws[team]), ws };
}
/** 現任隊長（elapsed：開始後第幾毫秒）。名單裡已經換到別隊的人不算。 */
export function pvpCaptains(b: PvpBattle, actions: PvpAction[], elapsed: number): Record<PvpTeam, number | null> {
  const out = { red: null, blue: null } as Record<PvpTeam, number | null>;
  for (const team of PVP_TEAMS) {
    const roster = b.roster[team].filter((seat) => b.teams[String(seat)] === team);
    out[team] = pvpCaptain(
      roster,
      actions.filter((a) => a.team === team && a.op !== 'team'),
      Math.max(0, elapsed),
      b.shift[team] || 0,
    );
  }
  return out;
}

/** 開始後第幾毫秒（結束後停在結束時間）。 */
export function pvpElapsed(run: Pick<PvpRun, 'startedAt' | 'endedAt'>, now: number): number {
  return Math.min(now, run.endedAt ?? Infinity) - run.startedAt;
}
export function pvpState(run: PvpRun, store: PvpStore, now: number): PvpState {
  return pvpReplay(run.config, store.pvpPlay?.[run.id]?.actions || [], Math.max(0, pvpElapsed(run, now)));
}
export function pvpOver(run: PvpRun, state: PvpState): boolean {
  return !!run.endedAt || !!state.result;
}
export function pvpPlayOf(store: PvpStore, run: Pick<PvpRun, 'id'>): PvpPlay {
  return ((store.pvpPlay ||= {})[run.id] ||= { actions: [], seats: {} });
}

/** 開一場：config 由呼叫的人決定（課堂、遊戲區都是 pvpConfig(秒數)）。 */
export function newPvpRun(id: string, seconds: number, config: PvpConfig, split: Pick<PvpRun, 'teams' | 'roster'>, startedAt: number): PvpRun {
  return { id, startedAt, seconds, config, teams: split.teams, roster: split.roster, shift: { red: 0, blue: 0 }, sign: {} };
}

/** 選角色：開戰前隨時換；開戰後換完要等 20 秒才能再換（第一次選不算換）。 */
export function pvpSetRole(seat: PvpSeat, role: unknown, elapsed: number, now: number) {
  assert(PVP_ROLES.includes(role as PvpRole), '角色不正確');
  if (seat.role === role) return;
  if (elapsed > 0 && seat.role) {
    assert(!seat.roleAt || now - seat.roleAt >= PVP_ROLE_COOL_MS, `剛換過角色，${Math.ceil((PVP_ROLE_COOL_MS - (now - (seat.roleAt || 0))) / 1000)} 秒後才能再換`, 429);
    seat.roleAt = now;
  }
  seat.role = role as PvpRole;
}

/**
 * 隊長號令：只有現任隊長可以下令，冷卻 40 秒（戰況裡的冷卻）。回傳要記下的動作。
 */
export function pvpOrder(b: PvpBattle, actions: PvpAction[], state: PvpState, seat: number, kind: unknown, elapsed: number): PvpAction {
  assert(PVP_KINDS.includes(kind as PvpKind), '號令不正確');
  const team = b.teams[String(seat)];
  assert(team, '你還沒有分隊', 409);
  assert(pvpCaptains(b, actions, elapsed)[team] === seat, '只有隊長可以下號令', 403);
  const ready = pvpOrderReady(b.config, state.side[team]);
  assert(ready <= elapsed, `號令冷卻中，${Math.ceil((ready - elapsed) / 1000)} 秒後才能再下令`, 429);
  return { t: elapsed, seat, team, kind: kind as PvpKind, op: 'order', w: pvpSize(b)[team] };
}
/** 隊長署名：只有現任隊長可以改；過濾後是空的就清掉。 */
export function pvpSetSign(b: PvpBattle, actions: PvpAction[], seat: number, raw: unknown, elapsed: number): string {
  const team = b.teams[String(seat)];
  assert(team, '你還沒有分隊', 409);
  assert(pvpCaptains(b, actions, elapsed)[team] === seat, '只有隊長可以署名', 403);
  assert(typeof raw === 'string' && raw.length <= 200, '署名格式不正確');
  const text = pvpSign(raw);
  if (text) b.sign[team] = text;
  else delete b.sign[team];
  return text;
}

/** 抽題（只有三類：記憶＝普攻、理解＝護盾、應用＝大招）。同一類又按一次：給同一題。 */
export function pvpDraw(bank: RaidBank, seat: PvpSeat, kind: unknown, now: number, sg?: number) {
  assert(PVP_KINDS.includes(kind as PvpKind), '題目類型不正確');
  assert(!seat.lockUntil || seat.lockUntil <= now, '答錯了，等一下才能再作答', 409);
  // RaidSeat 和 PvpSeat 的抽題欄位（used、cur）相同：直接用合作魔王戰的抽題
  const rs = seat as unknown as Parameters<typeof newQuestion>[1];
  // 同一類又按一次：原題奉還；換一類、或跨過突發事件（事件中抽的、事件前抽的）：換新題
  if (seat.cur?.kind !== kind || seat.cur?.sg !== sg) {
    newQuestion(bank, rs, kind as PvpKind, now);
    // 出題憑證：每一次出題的序號（同一毫秒、答完再抽到同一題也不一樣）
    seat.seq = (seat.seq || 0) + 1;
    if (seat.cur) seat.cur.tok = seat.seq;
    if (sg !== undefined && seat.cur) seat.cur.sg = sg;
  }
  return pvpQuestion(bank, seat)!;
}
/** 這一題的出題憑證（舊資料沒有序號就用出題時間）。 */
export function pvpTok(cur: NonNullable<PvpSeat['cur']>) {
  return cur.tok ?? cur.at;
}
export function pvpQuestion(bank: RaidBank, seat: PvpSeat) {
  if (!seat.cur) return undefined;
  const q = questionFor(bank, seat.cur);
  if (!q) return undefined;
  const { kind, id, topic, stem, figure, options } = q;
  return { kind: kind as PvpKind, id, topic, stem, ...(figure ? { figure } : {}), options, tok: pvpTok(seat.cur), ...(seat.cur.sg !== undefined ? { sg: seat.cur.sg } : {}) };
}
/** 作答：判斷對錯，記下動作；答錯鎖 5 秒（應用題 3 秒）。 */
export function pvpAnswer(bank: RaidBank, run: PvpRun, store: PvpStore, seatNo: number, choice: number, now: number, surge = false, pre = false) {
  const play = pvpPlayOf(store, run);
  const seat = (play.seats[String(seatNo)] ||= { used: {} });
  const cur = seat.cur;
  assert(cur, '請先選一招', 409);
  const item = findItem(bank, cur.kind, cur.id);
  assert(item, '這一題已經不在題庫裡，請重新選題', 409);
  const original = cur.order[integer(choice, 0, cur.order.length - 1)];
  const ok = original === item.answer;
  const team = pvpJoin(run, seatNo);
  const t = Math.max(0, pvpElapsed(run, now));
  const ws = pvpSize(run);
  // 突發事件中另外記兩隊人數（80% 門檻用：有人中途加入時，另一隊的作答也會更新人數）
  play.actions.push({ t, seat: seatNo, team, kind: cur.kind, ok, w: ws[team], q: cur.id, ...(seat.role ? { role: seat.role } : {}), ...(surge || pre ? { ws } : {}), ...(pre ? { pre: true } : {}) });
  seat.lastTok = pvpTok(cur);
  delete seat.cur;
  // 答錯鎖 5 秒（應用題 3 秒）；突發事件中只鎖 2 秒
  if (!ok) seat.lockUntil = now + (surge && run.config.surge ? run.config.surge.lock : cur.kind === 'ultimate' ? PVP_LOCK_ULT_MS : PVP_LOCK_MS);
  return {
    correct: ok,
    answer: cur.order.indexOf(item.answer),
    ...(item.explanation ? { explanation: item.explanation } : {}),
    kind: cur.kind,
    ...(ok ? {} : { lockUntil: seat.lockUntil }),
  };
}

/** 結算：每個人的分數與統計（依分數排）。 */
export function pvpResults(state: PvpState): PvpResult[] {
  return Object.entries(state.stats)
    .map(([seat, stats]) => ({ seat: Number(seat), team: stats.team, score: stats.score, stats, correct: stats.ok.attack + stats.ok.shield + stats.ok.ultimate + (stats.sok || 0) }))
    // 只參加突發事件（含加分題）的人也算有作答
    .filter((r) => r.stats.n.attack + r.stats.n.shield + r.stats.n.ultimate + (r.stats.sn || 0) + (r.stats.bonus || 0) > 0)
    .sort((a, b) => b.score - a.score || a.seat - b.seat);
}
export function pvpBoards(state: PvpState): Record<PvpBoard, ReturnType<typeof pvpRanks>> {
  return Object.fromEntries(PVP_BOARDS.map((b) => [b, pvpRanks(state, b)])) as Record<PvpBoard, ReturnType<typeof pvpRanks>>;
}
/**
 * 畫面資料（課堂的對決與十字交乘對決共用）：老師看全部；學生的 stats 只有自己的、log 只留最近的。
 * 排行榜（每榜前 5）兩邊都有：大螢幕本來就公開。
 */
export function pvpLive(b: PvpBattle, actions: PvpAction[], state: PvpState, elapsed: number, seats: Record<string, { role?: PvpRole }>, user: User) {
  const roles = Object.fromEntries(Object.entries(seats).flatMap(([seat, s]) => (s.role ? [[seat, s.role]] : []))) as Record<string, PvpRole>;
  const base = { roles, size: pvpSize(b), captain: pvpCaptains(b, actions, elapsed), captainNext: pvpCaptainNext(Math.max(0, elapsed)), ranks: pvpBoards(state) };
  if (user.role === 'teacher') return { ...base, state };
  const me = String(user.seat);
  const { stats, ...rest } = state;
  return { ...base, state: { ...rest, log: rest.log.slice(-12), stats: stats[me] ? { [me]: stats[me] } : {}, ...(rest.surge ? { surge: pvpSurgeForStudent(rest.surge, me, b.config.surge?.per ?? 2) } : {}) } };
}
/**
 * 學生拿到的突發事件：自己的明細照給；別人的只給兩隊彙總（做完幾人、總題數、總答對數），
 * 改寫成「做完的人各 per 題、答對數平均攤」的假明細，看不出誰答對幾題、也看不出分布；別人的加分題不給。
 */
function pvpSurgeForStudent(g: NonNullable<PvpState['surge']>, me: string, per: number): NonNullable<PvpState['surge']> {
  if (!g.cur) return g;
  const by: typeof g.cur.by = {};
  for (const team of PVP_TEAMS) {
    const rows = Object.entries(g.cur.by).filter(([seat, x]) => seat !== me && x.team === team).map(([, x]) => x);
    const done = rows.filter((x) => x.n >= per).length;
    const left = rows.reduce((a, x) => a + (x.n >= per ? 0 : x.n), 0);
    let ok = rows.reduce((a, x) => a + x.ok, 0);
    const fake: { team: PvpTeam; n: number; ok: number }[] = [...Array.from({ length: done }, () => ({ team, n: per, ok: 0 })), ...Array.from({ length: left }, () => ({ team, n: 1, ok: 0 }))];
    // 答對數一題一題輪流攤到每一列（每列不超過自己的題數）
    for (let k = 0; ok > 0 && fake.length; k++) {
      const f = fake[k % fake.length];
      if (f.ok < f.n) {
        f.ok++;
        ok--;
      }
      if (k > 100000) break;
    }
    fake.forEach((f, n) => (by[`~${team}${n}`] = f));
  }
  if (g.cur.by[me]) by[me] = g.cur.by[me];
  return { ...g, cur: { ...g.cur, by } };
}
export function pvpView(bank: RaidBank | undefined, run: PvpRun, store: PvpStore, user: User, now: number): PvpView {
  const state = pvpState(run, store, now);
  const play = store.pvpPlay?.[run.id];
  const elapsed = Math.max(0, pvpElapsed(run, now));
  const over = pvpOver(run, state);
  const live = pvpLive(run, play?.actions || [], state, elapsed, play?.seats || {}, user);
  const all = over ? pvpResults(state) : undefined;
  const view: PvpView = { run, title: bank?.title || '', ...live };
  if (user.role === 'teacher') return { ...view, ...(all ? { results: all } : {}) };
  const me = String(user.seat);
  const seat = play?.seats[me];
  const team = run.teams[me];
  if (team) {
    view.mine = { team, captain: live.captain[team] === user.seat };
    if (seat?.role) view.mine.role = seat.role;
    if (seat?.roleAt) view.mine.roleAt = seat.roleAt;
    // 上一次突發事件中抽的題（事件已經結算）不再給：學生直接回到選招畫面
    const staleSurge = seat?.cur?.sg !== undefined && seat.cur.sg !== state.surge?.cur?.i;
    if (seat?.cur && !over && bank && !staleSurge) {
      const q = pvpQuestion(bank, seat);
      if (q) view.mine.question = q;
    }
    if (seat?.lockUntil && seat.lockUntil > now && !over) view.mine.lockUntil = seat.lockUntil;
    if (seat?.lastTok !== undefined) view.mine.lastTok = seat.lastTok;
  }
  if (all) view.results = all.filter((r) => String(r.seat) === me);
  return view;
}

/** CSV：每一題作答（號令不列）。 */
export function pvpCsvRows(store: PvpStore): (string | number)[][] {
  const rows: (string | number)[][] = [];
  const NAME: Record<PvpKind, string> = { attack: '記憶（普攻）', shield: '理解（護盾）', ultimate: '應用（大招）' };
  const TEAM: Record<PvpTeam, string> = { red: '紅隊', blue: '藍隊' };
  for (const run of store.pvpRuns || []) {
    const play = store.pvpPlay?.[run.id];
    if (!play) continue;
    const state = pvpReplay(run.config, play.actions, Math.max(0, run.endedAt !== undefined ? run.endedAt - run.startedAt : pvpMaxMs(run.config)));
    for (const a of play.actions) {
      if (a.op) continue;
      rows.push(['紅藍魔王對決', a.seat, NAME[a.kind], TEAM[a.team], '', a.ok ? 'Y' : 'N', state.stats[String(a.seat)]?.score ?? 0, '', '', new Date(run.startedAt + a.t).toISOString()]);
    }
  }
  return rows;
}

/** 備份還原（舊備份沒有就是空的）。 */
export function restorePvp(runsInput: unknown, playInput: unknown, seats: number): PvpStore {
  if (runsInput === undefined) return {};
  assert(Array.isArray(runsInput) && runsInput.length <= 200, '紅藍魔王對決紀錄格式不正確');
  const ms = (v: unknown) => integer(v, 0, 8.64e15);
  const team = (v: unknown): PvpTeam => {
    assert(v === 'red' || v === 'blue', '隊伍不正確');
    return v as PvpTeam;
  };
  const seatNo = (v: unknown) => integer(v, 1, seats);
  const pvpRuns: PvpRun[] = runsInput.map((x) => {
    const r = record(x);
    const c = record(r.config);
    const num = (k: string, lo = 0, hi = 1e7) => integer(c[k], lo, hi);
    const sub = (k: string, keys: string[]) => Object.fromEntries(keys.map((x2) => [x2, integer(record(c[k])[x2], 0, 1e7)]));
    assert(c.v === 1, '紅藍魔王對決規則版本不正確');
    const lenK = Number(c.lenK);
    assert(Number.isFinite(lenK) && lenK >= 0.5 && lenK <= 2, '紅藍魔王對決設定不正確');
    const config = {
      v: 1 as const,
      seconds: num('seconds', 60, 3600),
      hp: num('hp', 1),
      ref: num('ref', 1, 100),
      lenK,
      ...Object.fromEntries(['atk', 'ult', 'shieldMs', 'shieldMax', 'decayEvery', 'decayMs', 'blockMs', 'gauge', 'warnMs', 'cutPer', 'cutMax', 'shatter', 'blockStep', 'blockPer', 'comboMs', 'wrongGauge', 'low', 'lowGauge', 'finalMs', 'finalX'].map((k) => [k, num(k)])),
      passive: sub('passive', ['shield', 'attack', 'ultimate']),
      fatigue: sub('fatigue', ['window', 'from', 'min']),
      order: sub('order', ['boost', 'ms', 'cool']),
      // 突發事件（2026-12-11 之後的場次才有）
      ...(c.surge !== undefined
        ? (() => {
            const g = record(c.surge);
            assert(Array.isArray(g.pct) && g.pct.length >= 1 && g.pct.length <= 5, '紅藍魔王對決設定不正確');
            return {
              surge: { pct: g.pct.map((x) => integer(x, 1, 99)), ...Object.fromEntries(['jitter', 'warn', 'max', 'per', 'lock', 'heal', 'tie', 'atk', 'shield', 'gauge'].map((k) => [k, integer(g[k], 0, 1e7)])), ...(g.quorum !== undefined ? { quorum: integer(g.quorum, 1, 100) } : {}), ...(g.pause === 1 ? { pause: 1 as const } : {}), ...(g.maxBy !== undefined ? { maxBy: (() => { const m = record(g.maxBy); return Object.fromEntries(PVP_KINDS.map((k) => [k, integer(m[k], 1000, 600_000)])); })() } : {}) },
              seed: integer(c.seed ?? 1, 0, 2147483647),
            };
          })()
        : {}),
    } as unknown as PvpConfig;
    assert(!config.surge || (config.surge.max > 0 && config.surge.per > 0), '紅藍魔王對決設定不正確');
    assert(config.decayEvery > 0 && config.blockStep > 0, '紅藍魔王對決設定不正確');
    const teams: Record<string, PvpTeam> = {};
    for (const [k, v] of Object.entries(record(r.teams ?? {}))) teams[String(seatNo(Number(k)))] = team(v);
    const rr = record(r.roster ?? {});
    const roster = { red: [] as number[], blue: [] as number[] };
    for (const t of PVP_TEAMS) {
      const list = rr[t];
      if (Array.isArray(list)) roster[t] = [...new Set(list.slice(0, 200).map(seatNo))];
    }
    const sh = record(r.shift ?? {});
    const sg = record(r.sign ?? {});
    const sign: Partial<Record<PvpTeam, string>> = {};
    for (const t of PVP_TEAMS) {
      const text = pvpSign(sg[t]);
      if (text) sign[t] = text;
    }
    return {
      id: identifier(r.id),
      startedAt: ms(r.startedAt),
      seconds: integer(r.seconds, 60, 3600),
      ...(r.endedAt !== undefined ? { endedAt: ms(r.endedAt) } : {}),
      config,
      teams,
      roster,
      shift: { red: integer(sh.red ?? 0, 0, 1000), blue: integer(sh.blue ?? 0, 0, 1000) },
      sign,
    };
  });
  const pvpPlay: NonNullable<PvpStore['pvpPlay']> = {};
  for (const [runId, raw] of Object.entries(record(playInput ?? {}))) {
    assert(pvpRuns.some((r) => r.id === runId), '紅藍魔王對決作答對不到場次');
    const p = record(raw);
    assert(Array.isArray(p.actions) && p.actions.length <= 20000, '紅藍魔王對決作答格式不正確');
    const actions: PvpAction[] = p.actions.map((x) => {
      const a = record(x);
      assert(PVP_KINDS.includes(a.kind as PvpKind), '紅藍魔王對決題目類型不正確');
      return {
        t: ms(a.t),
        // 老師提早發動突發事件的動作是 0 號
        // 老師提早發動突發事件、開場人數的動作是 0 號
        seat: a.op === 'surge' || (a.op === 'team' && a.seat === 0) ? integer(a.seat, 0, 0) : seatNo(a.seat),
        team: team(a.team),
        kind: a.kind as PvpKind,
        w: integer(a.w, 1, 200),
        ...(a.op === 'order' || a.op === 'surge' || a.op === 'team' ? { op: a.op } : { ok: a.ok === true }),
        ...(typeof a.q === 'string' && /^[\w-]{1,80}$/.test(a.q) ? { q: a.q } : {}),
        ...(PVP_ROLES.includes(a.role as PvpRole) ? { role: a.role as PvpRole } : {}),
        ...(a.ws !== undefined ? { ws: (() => { const w = record(a.ws); return { red: integer(w.red, 0, 200), blue: integer(w.blue, 0, 200) }; })() } : {}),
        ...(a.pre === true && !a.op ? { pre: true } : {}),
      };
    });
    const seatsOut: Record<string, PvpSeat> = {};
    for (const [seat, s] of Object.entries(record(p.seats ?? {}))) {
      const v = record(s);
      const used: PvpSeat['used'] = {};
      for (const k of PVP_KINDS) {
        const list = record(v.used ?? {})[k];
        if (Array.isArray(list)) used[k] = list.slice(0, 1000).map((id) => String(id).slice(0, 120));
      }
      seatsOut[String(seatNo(Number(seat)))] = { ...(PVP_ROLES.includes(v.role as PvpRole) ? { role: v.role as PvpRole } : {}), used };
    }
    pvpPlay[runId] = { actions, seats: seatsOut };
  }
  return { pvpRuns, pvpPlay };
}
