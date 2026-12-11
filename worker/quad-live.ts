// 解一元二次方程式・全班連線對戰（伺服器）：每位同學各自的題目（伺服器出題、伺服器逐步判定）、冷卻、排行、紅藍分隊。
// 出題與步驟用 shared/quad-duel.ts、shared/quad-steps.ts（和大屏雙人對戰同一套）；
// 題目的答案、可行／最佳做法、每一步可接受的填法只在伺服器（StoredSession.quadPlay），學生端只拿到畫面要的東西。
import type { DuelTeam } from '../shared/duel';
import { DUEL_TEAMS } from '../shared/duel';
import type { QuadLiveItem, QuadLiveMine, QuadLiveReveal, QuadLiveRow, QuadLiveRun, QuadLiveStep, QuadLiveView, User } from '../shared/types';
import { crossJudge, type CrossSlot } from '../shared/cross';
import { QUAD_METHODS, QUAD_METHOD_LABEL, QUAD_STEP_FREEZE_MS, QUAD_TYPE_LABEL, QUAD_WRONG_FREEZE_MS, quadMethods, quadSoloItem, type QuadItem, type QuadMethod } from '../shared/quad-duel';
import { answerStep, judgeStep, quadPlan, type QuadStep } from '../shared/quad-steps';
import { assert } from './validation';

/** 一位同學目前這一題（只在伺服器）。 */
export interface QuadSeatCur {
  id: string;
  /**
   * 學生看到的磚／卡片 id：選方法時替這個方法的每一步（含十字圖、答案卡）各自產生亂數 id（內部 id → 公開 id），
   * 排列照公開 id 排。和題目、內部 id 都無關，重新整理照用同一份。
   */
  ids?: Record<string, Record<string, string>>;
  n: number;
  item: QuadItem;
  issuedAt: number;
  /** 選過、做不下去的方法。 */
  tried: QuadMethod[];
  method?: QuadMethod;
  /** 十字交乘：十字圖做對了沒。 */
  crossDone?: boolean;
  /** 做到第幾步（steps 的索引）。 */
  step: number;
  lines: string[];
  /** 最後一步答錯過的答案卡（磚的 id）。 */
  triedAns: string[];
  /** 這一題判定過的送出代號（最近 64 個；同一份請求重送不再判一次、不再扣一次）。 */
  nonces?: string[];
}
export interface QuadSeat {
  solved: number;
  stars: number;
  /** 答錯次數（選錯方法、步驟填錯、答案卡錯都算一次）。 */
  misses: number;
  streak: number;
  best: number;
  /** 發到第幾題（出題種子用）。 */
  n: number;
  /** 上一次送出的時間（限速）。 */
  at: number;
  cool?: number;
  hits?: number[];
  cur?: QuadSeatCur;
  /** 上一題答對時的公布（拿下一題時清掉）。 */
  last?: QuadLiveReveal;
  /** 做過的題（polyKey，最近 60 題；出題時避開）。 */
  past: string[];
}
/** 一題答對的紀錄（大螢幕的「最近答對」、匯出）。 */
export interface QuadRecord {
  id: string;
  seat: number;
  n: number;
  eq: string;
  type: QuadItem['type'];
  method: QuadMethod;
  star: boolean;
  misses: number;
  ms: number;
  at: number;
}
export interface QuadPlay {
  secret: number;
  seats: Record<string, QuadSeat>;
  log?: QuadRecord[];
  dropped?: number;
}
export interface QuadStore {
  quadRuns?: QuadLiveRun[];
  quadPlay?: Record<string, QuadPlay>;
}

/** 限時選項（秒；0＝不限時）。 */
export const QUAD_LIVE_TIMES = [0, 180, 300, 420, 600];
/** 兩次送出至少隔多久（毫秒）。 */
export const QUAD_MIN_GAP = 300;
/** 每分鐘最多送出幾次（一題有好幾步，比十字交乘寬）。 */
export const QUAD_PER_MINUTE = 40;
/** 每一場最多留幾筆答對紀錄；最多留幾場。 */
export const QUAD_LOG_CAP = 2400;
export const QUAD_MAX_RUNS = 20;

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
const randomInt = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

export function quadPlayOf(store: QuadStore, run: QuadLiveRun): QuadPlay {
  return ((store.quadPlay ||= {})[run.id] ||= { secret: crypto.getRandomValues(new Uint32Array(1))[0], seats: {} });
}
function seatOf(store: QuadStore, run: QuadLiveRun, seatNo: number): QuadSeat {
  return (quadPlayOf(store, run).seats[String(seatNo)] ||= { solved: 0, stars: 0, misses: 0, streak: 0, best: 0, n: 0, at: 0, past: [] });
}
export function quadSeat(store: QuadStore, run: QuadLiveRun, seatNo: number): QuadSeat | undefined {
  return store.quadPlay?.[run.id]?.seats[String(seatNo)];
}

/* ───────── 時間、勝負 ───────── */
export function quadExpired(run: QuadLiveRun, now: number) {
  return !!run.deadline && !run.pausedAt && now >= run.deadline;
}
export function quadOver(run: QuadLiveRun, now: number) {
  return !!run.endedAt || quadExpired(run, now);
}
export function quadLeft(run: QuadLiveRun, now: number) {
  if (!run.deadline) return null;
  return Math.max(0, run.deadline - (run.endedAt ?? run.pausedAt ?? now));
}
export const quadSize = (run: QuadLiveRun): Record<DuelTeam, number> => {
  const size = { red: 0, blue: 0 };
  for (const t of Object.values(run.teams)) size[t]++;
  return size;
};
/** 之後才加入：分到人少的一隊（一樣多就隨機）。 */
export function quadJoin(run: QuadLiveRun, seat: number): DuelTeam {
  const key = String(seat);
  if (!run.teams[key]) {
    const n = quadSize(run);
    run.teams[key] = n.red === n.blue ? DUEL_TEAMS[randomInt(2)] : n.red < n.blue ? 'red' : 'blue';
  }
  return run.teams[key];
}
/** 兩隊：人數、答對題數、★。 */
export function quadTeams(run: QuadLiveRun, store: QuadStore) {
  const seats = store.quadPlay?.[run.id]?.seats || {};
  const solved = { red: 0, blue: 0 },
    stars = { red: 0, blue: 0 };
  for (const [seat, team] of Object.entries(run.teams)) {
    solved[team] += seats[seat]?.solved || 0;
    stars[team] += seats[seat]?.stars || 0;
  }
  return { size: quadSize(run), solved, stars };
}
/** 勝負：先比兩隊答對題數，一樣再比 ★，都一樣平手。 */
export function quadWinner(run: QuadLiveRun, store: QuadStore): DuelTeam | 'draw' | null {
  if (!run.team) return null;
  const t = quadTeams(run, store);
  const d = t.solved.red - t.solved.blue || t.stars.red - t.stars.blue;
  return d === 0 ? 'draw' : d > 0 ? 'red' : 'blue';
}
/** 時間到：記上結束時間與勝負（回傳這次才結束）。 */
export function quadSettle(run: QuadLiveRun, store: QuadStore, now: number): boolean {
  if (run.endedAt || !quadExpired(run, now)) return false;
  run.endedAt = run.deadline!;
  run.winner = quadWinner(run, store);
  return true;
}
/** 老師結束（或收起、換活動）：還沒結束的記上現在。 */
export function quadEnd(run: QuadLiveRun, store: QuadStore, now: number) {
  if (run.endedAt) return;
  if (quadSettle(run, store, now)) return;
  quadPause(run, store, false, now);
  run.endedAt = now;
  run.winner = quadWinner(run, store);
}
/** 暫停／繼續：繼續時把限時與每個人目前這一題的發題時間往後移。 */
export function quadPause(run: QuadLiveRun, store: QuadStore, pause: boolean, now: number) {
  if (pause) {
    run.pausedAt ??= now;
    return;
  }
  if (!run.pausedAt) return;
  const d = now - run.pausedAt;
  if (run.deadline) run.deadline += d;
  for (const x of Object.values(store.quadPlay?.[run.id]?.seats || {})) if (x.cur) x.cur.issuedAt += d;
  run.pausedAt = null;
}
/** 只留最近 QUAD_MAX_RUNS 場的紀錄。 */
export function quadPrune(store: QuadStore) {
  const runs = store.quadRuns || [];
  if (runs.length > QUAD_MAX_RUNS) for (const old of runs.splice(0, runs.length - QUAD_MAX_RUNS)) delete store.quadPlay?.[old.id];
  const ids = new Set(runs.map((r) => r.id));
  for (const id of Object.keys(store.quadPlay || {})) if (!ids.has(id)) delete store.quadPlay![id];
}

/* ───────── 學生看到的磚／卡片 id ───────── */
/** 選了方法：替每一步的每一塊磚、十字圖每一張卡產生亂數公開 id（同一步內不重複）。 */
function assignIds(cur: QuadSeatCur) {
  const plan = quadPlan(cur.item, cur.method!);
  const ids: Record<string, Record<string, string>> = {};
  const give = (step: string, list: string[]) => {
    const used = new Set<string>();
    ids[step] = {};
    for (const id of list) {
      let p = '';
      do p = `q${randomId()}`;
      while (used.has(p));
      used.add(p);
      ids[step][id] = p;
    }
  };
  for (const st of [...plan.steps, answerStep(cur.item)]) give(st.id, st.tiles.map((t) => t.id));
  if (plan.cross) give(CROSS_STEP, plan.cross.cards.map((c) => c.id));
  cur.ids = ids;
}
/**
 * 學生看到的 id（選方法時就產生好了，畫面只讀）。
 * 沒有 cur.ids 的題（這個功能上線前、開發中的資料）一直用同一套備用 id，畫面和判定一致，仍然能接著做。
 */
export const pubId = (cur: Pick<QuadSeatCur, 'ids'>, step: string, id: string) => cur.ids?.[step]?.[id] ?? `q-${step}-${id}`;
/** 依公開 id 排序（每題的排列不同，從題目重建不出來）。 */
function pubOrder<T>(cur: QuadSeatCur, step: string, list: T[], idOf: (x: T) => string): T[] {
  return [...list].sort((a, b) => (pubId(cur, step, idOf(a)) < pubId(cur, step, idOf(b)) ? -1 : 1));
}
/** 公開 id → 內部 id（找不到是 undefined）。 */
function fromPub<T>(cur: QuadSeatCur, step: string, list: T[], idOf: (x: T) => string, pub: unknown): T | undefined {
  return typeof pub === 'string' ? list.find((x) => pubId(cur, step, idOf(x)) === pub) : undefined;
}
const CROSS_STEP = 'cross';

/* ───────── 出題、步驟 ───────── */
/** 發一題（這位同學的下一題；避開自己做過的）。 */
export function issueQuad(run: QuadLiveRun, store: QuadStore, seatNo: number, now: number): QuadSeat {
  const play = quadPlayOf(store, run);
  const seat = seatOf(store, run, seatNo);
  const seed = (play.secret ^ Math.imul(seatNo, 0x27d4eb2d)) >>> 0;
  const item = quadSoloItem(seed, run.types, seat.n, new Set(seat.past));
  seat.n++;
  seat.cur = { id: randomId(), n: seat.n, item, issuedAt: now, tried: [], step: 0, lines: [], triedAns: [] };
  delete seat.last;
  return seat;
}
/** 選了方法之後的步驟（十字交乘：十字圖做對之後只剩答案）。 */
function stepsOf(cur: QuadSeatCur): QuadStep[] {
  if (!cur.method) return [];
  const plan = quadPlan(cur.item, cur.method);
  if (plan.cross) return cur.crossDone ? [answerStep(cur.item)] : [];
  return [...plan.steps, answerStep(cur.item)];
}
const stageOf = (cur: QuadSeatCur): QuadLiveItem['stage'] => (!cur.method ? 'method' : quadPlan(cur.item, cur.method).cross && !cur.crossDone ? 'cross' : 'work');
/** 學生看到的一步：去掉比對用的 key、數值與可接受的填法；磚的 id 換成這一題的公開 id，排列也跟著打亂。 */
function stepView(cur: QuadSeatCur, st: QuadStep): QuadLiveStep {
  const item = cur.item;
  // 答案卡照選項的順序（選項本來就是這一題自己洗過的）；計算過程的磚照公開 id 排
  const tiles = st.final ? st.tiles : pubOrder(cur, st.id, st.tiles, (t) => t.id);
  return {
    id: st.id,
    title: st.title,
    segs: st.segs,
    slots: [...st.slots],
    tiles: tiles.map((t) => ({ id: pubId(cur, st.id, t.id), ...(t.tex !== undefined ? { tex: t.tex } : {}), ...(t.text !== undefined ? { text: t.text } : {}), ...(t.answer !== undefined ? { opt: t.answer } : {}), ...(t.neg ? { neg: true } : {}) })),
    ...(st.final ? { final: true, options: item.options.map((o) => JSON.parse(JSON.stringify(o))), tried: cur.triedAns.map((id) => pubId(cur, st.id, id)) } : {}),
  };
}
/** 學生手上這一題的畫面資料（不含答案、可行／最佳做法、題型）。 */
export function quadItemView(seat: QuadSeat | undefined): QuadLiveItem | undefined {
  const cur = seat?.cur;
  if (!cur) return undefined;
  const stage = stageOf(cur);
  const out: QuadLiveItem = { id: cur.id, n: cur.n, eq: cur.item.eq, shown: quadMethods(cur.item).shown, tried: [...cur.tried], stage, lines: [...cur.lines] };
  if (cur.method) out.method = cur.method;
  if (stage === 'cross') {
    const c = quadPlan(cur.item, cur.method!).cross!;
    out.cross = { poly: { ...c.poly }, leadLocked: c.leadLocked, cards: pubOrder(cur, CROSS_STEP, c.cards, (x) => x.id).map((x) => ({ ...x, id: pubId(cur, CROSS_STEP, x.id) })) };
  } else if (stage === 'work') {
    const st = stepsOf(cur)[cur.step];
    if (st) out.step = stepView(cur, st);
  }
  return out;
}

/* ───────── 作答 ───────── */
export type QuadOp = { op: 'method'; method: unknown } | { op: 'step'; stepId: unknown; fill: unknown } | { op: 'cross'; cards: unknown };
export interface QuadResult {
  itemId: string;
  ok: boolean;
  /** 選錯方法：為什麼做不下去。 */
  why?: string;
  /** 填錯的格子（步驟）。 */
  wrong?: string[];
  /** 十字交乘填錯的原因。 */
  reason?: string;
  /** 這一題做完了（答對）：公布題型、最佳做法、★。 */
  solved?: QuadLiveReveal;
}
/**
 * 一次送出（選方法、交一步、交十字圖）：itemId 要是目前這一題；冷卻中、太快、每分鐘超過上限都拒絕（不算一次作答）。
 * 錯了：答錯次數加一、連對歸零、冷卻（選錯方法、答案卡錯 3 秒；步驟、十字圖填錯 2.5 秒），都由伺服器決定。
 */
export function submitQuad(run: QuadLiveRun, store: QuadStore, seatNo: number, body: Record<string, unknown>, now: number): QuadResult {
  const seat = seatOf(store, run, seatNo);
  const cur = seat.cur;
  assert(cur, '這一題已經做完了，請拿下一題', 409);
  assert(typeof body.itemId === 'string' && body.itemId === cur.id, '這一題已經做完了，請拿下一題', 409);
  assert(!seat.cool || now >= seat.cool, '答錯了，等一下才能再作答', 429);
  assert(now - seat.at >= QUAD_MIN_GAP, '太快了，等一下再試', 429);
  const hits = (seat.hits || []).filter((x) => now - x < 60_000 && x <= now);
  assert(hits.length < QUAD_PER_MINUTE, '這一分鐘送出太多次了，先想一想再送', 429);
  // 同一份請求重送（網路重試）：已經判定過，不再判一次、不再扣一次
  const nonce = typeof body.nonce === 'string' && body.nonce.length <= 40 ? body.nonce : undefined;
  assert(!nonce || !cur.nonces?.includes(nonce), '這一次已經送出過了', 409);
  const wrong = (ms: number) => {
    seat.misses++;
    seat.streak = 0;
    seat.cool = now + ms;
  };
  const accept = () => {
    seat.at = now;
    seat.hits = [...hits, now];
    if (nonce) cur.nonces = [...(cur.nonces || []), nonce].slice(-64);
  };
  if (body.op === 'method') {
    assert(!cur.method, '這一題已經選好方法了', 409);
    const m = body.method as QuadMethod;
    const info = quadMethods(cur.item);
    assert(QUAD_METHODS.includes(m) && info.shown.includes(m), '方法不正確');
    assert(!cur.tried.includes(m), '這個方法已經試過了', 409);
    accept();
    if (!info.valid.includes(m)) {
      cur.tried.push(m);
      wrong(QUAD_WRONG_FREEZE_MS);
      return { itemId: cur.id, ok: false, why: info.why[m] || `這題用${QUAD_METHOD_LABEL[m]}做不下去` };
    }
    cur.method = m;
    cur.step = 0;
    assignIds(cur);
    cur.lines = [...quadPlan(cur.item, m).prelude];
    return { itemId: cur.id, ok: true };
  }
  if (body.op === 'cross') {
    assert(stageOf(cur) === 'cross', '這一步不是十字圖', 409);
    const raw = body.cards;
    assert(raw && typeof raw === 'object' && !Array.isArray(raw), '卡片格式不正確');
    const c = quadPlan(cur.item, cur.method!).cross!;
    const picks = raw as Record<string, unknown>;
    for (const key of Object.keys(picks)) assert(['lead0', 'lead1', 'const0', 'const1'].includes(key), '卡片格式不正確');
    const used = new Set<string>();
    const fill: Partial<Record<CrossSlot, number>> = {};
    for (const slot of ['lead0', 'lead1', 'const0', 'const1'] as CrossSlot[]) {
      const id = picks[slot];
      const lead = slot.startsWith('lead');
      if (lead && c.leadLocked) {
        assert(id === undefined || id === null, '左欄已經固定是 x，不用放卡');
        continue;
      }
      assert(typeof id === 'string', '四格都要放卡片');
      const card = fromPub(cur, CROSS_STEP, c.cards, (x) => x.id, id);
      assert(card, '這張卡片不是這一題的');
      assert(!used.has(card.id), '同一張卡片不能用兩次');
      assert(card.kind === (lead ? 'lead' : 'const'), lead ? 'x 係數卡只能放左欄' : '常數卡只能放右欄');
      used.add(card.id);
      fill[slot] = card.value;
    }
    accept();
    const j = crossJudge({ inner: c.inner, leadLocked: c.leadLocked, cards: c.cards }, fill);
    if (!j.ok) {
      wrong(QUAD_STEP_FREEZE_MS);
      return { itemId: cur.id, ok: false, reason: j.reason || 'sum' };
    }
    cur.crossDone = true;
    cur.step = 0;
    cur.lines.push(quadPlan(cur.item, cur.method!).crossDone!);
    return { itemId: cur.id, ok: true };
  }
  assert(body.op === 'step', '未知的操作');
  assert(stageOf(cur) === 'work', cur.method ? '先完成十字圖' : '請先選方法', 409);
  const st = stepsOf(cur)[cur.step];
  assert(st, '這一題已經做完了，請拿下一題', 409);
  // 晚到的送出（已經換到下一步）：不判定、不算錯
  assert(body.stepId === st.id, '這一步已經做完了', 409);
  const raw = body.fill;
  assert(raw && typeof raw === 'object' && !Array.isArray(raw), '格子格式不正確');
  const picks = raw as Record<string, unknown>;
  assert(Object.keys(picks).length === st.slots.length && st.slots.every((x) => typeof picks[x] === 'string'), '每一格都要放磚');
  const fill: Record<string, string> = {};
  let ansId = '';
  for (const slot of st.slots) {
    const tile = fromPub(cur, st.id, st.tiles, (t) => t.id, picks[slot]);
    assert(tile, '這塊磚不是這一步的');
    assert(!st.final || !cur.triedAns.includes(tile.id), '這張答案卡已經試過了', 409);
    fill[slot] = tile.key;
    if (st.final) ansId = tile.id;
  }
  accept();
  const j = judgeStep(st, fill);
  if (!j.ok) {
    if (st.final) {
      cur.triedAns.push(ansId);
      wrong(QUAD_WRONG_FREEZE_MS);
    } else wrong(QUAD_STEP_FREEZE_MS);
    return { itemId: cur.id, ok: false, wrong: j.wrong };
  }
  // 上一步已經寫出 x＝…（公式解、開平方）時，答案卡那一行不再重複寫（和大屏一樣）
  const lastLine = cur.lines[cur.lines.length - 1] || '';
  if (!(st.final && lastLine.startsWith('x='))) cur.lines.push(st.done);
  if (!st.final) {
    cur.step++;
    return { itemId: cur.id, ok: true };
  }
  // 答對：計分、公布題型與最佳做法
  const best = quadMethods(cur.item).best;
  const star = best.includes(cur.method!);
  seat.solved++;
  if (star) seat.stars++;
  seat.streak++;
  seat.best = Math.max(seat.best, seat.streak);
  delete seat.cool;
  seat.past.push(cur.item.key);
  if (seat.past.length > 60) seat.past.shift();
  const ms = Math.max(0, now - cur.issuedAt);
  const reveal: QuadLiveReveal = { itemId: cur.id, n: cur.n, eq: cur.item.eq, answer: JSON.parse(JSON.stringify(cur.item.answer)), lines: [...cur.lines], type: cur.item.type, best: [...best], method: cur.method!, star };
  const play = quadPlayOf(store, run);
  const log = (play.log ||= []);
  log.push({ id: cur.id, seat: seatNo, n: cur.n, eq: cur.item.eq, type: cur.item.type, method: cur.method!, star, misses: seat.misses, ms, at: now });
  if (log.length > QUAD_LOG_CAP) play.dropped = (play.dropped || 0) + log.splice(0, log.length - QUAD_LOG_CAP).length;
  seat.last = reveal;
  seat.cur = undefined;
  return { itemId: reveal.itemId, ok: true, solved: reveal };
}

/* ───────── 畫面 ───────── */
export function quadRows(run: QuadLiveRun, store: QuadStore): QuadLiveRow[] {
  const seats = store.quadPlay?.[run.id]?.seats || {};
  return Object.entries(seats)
    .map(([seat, x]) => ({ seat: Number(seat), solved: x.solved, stars: x.stars, misses: x.misses, streak: x.streak, ...(run.team && run.teams[seat] ? { team: run.teams[seat] } : {}) }))
    .sort((a, b) => b.solved - a.solved || b.stars - a.stars || a.misses - b.misses || a.seat - b.seat);
}
/** 學生自己的統計（回應與推送同一份；前端直接指派）。 */
export function quadMine(run: QuadLiveRun, store: QuadStore, seatNo: number, now: number): QuadLiveMine {
  const me = String(seatNo);
  const seat = quadSeat(store, run, seatNo);
  const rows = quadRows(run, store);
  const rank = rows.findIndex((r) => String(r.seat) === me);
  const item = !quadOver(run, now) ? quadItemView(seat) : undefined;
  return {
    solved: seat?.solved || 0,
    stars: seat?.stars || 0,
    misses: seat?.misses || 0,
    streak: seat?.streak || 0,
    ...(seat?.cool && seat.cool > now ? { cool: seat.cool } : {}),
    ...(run.team && run.teams[me] ? { team: run.teams[me] } : {}),
    ...(rank >= 0 ? { rank: rank + 1 } : {}),
    players: rows.length,
    ...(item ? { item } : {}),
    ...(seat?.last ? { last: JSON.parse(JSON.stringify(seat.last)) } : {}),
  };
}
/** 老師：排行、全班答對、最近答對；學生：自己的狀態與題目（不含別人的題目）。 */
export function quadView(stored: QuadLiveRun, store: QuadStore, user: User, now: number): QuadLiveView {
  // 唯讀：時間到了但還沒結算時，畫面先當作結束
  // （pending：還沒寫進紀錄，前端要送 settle）
  const pending = !stored.endedAt && quadExpired(stored, now);
  const run: QuadLiveRun = pending ? { ...stored, endedAt: stored.deadline!, winner: quadWinner(stored, store) } : stored;
  // 學生看不到這一場選了哪些題型（只選一種時等於直接告訴學生最佳做法）
  const types = user.role === 'teacher' ? [...run.types] : [];
  const base: QuadLiveView = { run: { ...run, types, teams: { ...run.teams } }, left: quadLeft(run, now), ...(run.team ? { teams: quadTeams(run, store) } : {}), ...(pending ? { pending: true } : {}) };
  if (user.role === 'teacher') {
    const rows = quadRows(run, store);
    const recent = (store.quadPlay?.[run.id]?.log || [])
      .slice(-8)
      .reverse()
      .map((p) => ({ seat: p.seat, id: p.id, n: p.n, eq: p.eq, method: p.method, star: p.star, at: p.at }));
    return { ...base, rows, totals: { players: rows.length, solved: rows.reduce((s, r) => s + r.solved, 0), stars: rows.reduce((s, r) => s + r.stars, 0), misses: rows.reduce((s, r) => s + r.misses, 0) }, recent };
  }
  return { ...base, mine: quadMine(run, store, user.seat!, now) };
}
/** 匯出 JSON：每一場的答對紀錄與每人總計（只有老師能匯出）。 */
export function quadExport(store: QuadStore) {
  return Object.fromEntries(
    Object.entries(store.quadPlay || {}).map(([id, play]) => [
      id,
      {
        dropped: play.dropped || 0,
        totals: Object.fromEntries(Object.entries(play.seats).map(([seat, x]) => [seat, { solved: x.solved, stars: x.stars, misses: x.misses, best: x.best }])),
        log: (play.log || []).map((p) => ({ ...p, typeLabel: QUAD_TYPE_LABEL[p.type], methodLabel: QUAD_METHOD_LABEL[p.method] })),
      },
    ]),
  );
}
