// 紅藍魔王對決（2026-12-11）：全班分「烈焰軍團」「寒霜軍團」兩隊，互相攻打對方的城堡。
// 伺服器只存「誰在什麼時候答對／答錯哪一類題目、隊長下了什麼號令」，戰況（城堡血量、護盾、大招計量、預告中的大招）
// 由這裡依時間先後推算；伺服器、大螢幕、學生平板用同一份程式（和合作魔王戰 shared/raid.ts 一樣的做法）。
// 這個檔案不 import 別的檔案：平衡模擬 scripts/raid-pvp-sim.ts 直接用 node 執行。
//
// 三招互相剋制：
// - 護盾（理解題）完全擋住普攻：每一下普攻先扣對方 1 秒護盾，有護盾就打不到血。
// - 普攻（記憶題）削弱對方的大招：對方大招預告的 10 秒內，每一下沒被擋的普攻讓那發大招威力 −3%（最多削一半）。
// - 大招（應用題）打穿護盾：落下時先打碎對方一半的護盾存量，剩下的護盾每 3 秒只擋一成傷害。
// 所以只做一種題型一定會輸；陣型條、隊長號令、戰況警示、疲乏讓全隊隨時調派人力。

export type PvpTeam = 'red' | 'blue';
export type PvpKind = 'attack' | 'shield' | 'ultimate';
/** 三種角色（兩隊能力對稱，名稱與圖案不同）：守衛＝護盾、射手＝普攻、術士＝大招。 */
export type PvpRole = 'guard' | 'archer' | 'caster';

export const PVP_TEAMS: PvpTeam[] = ['red', 'blue'];
export const PVP_KINDS: PvpKind[] = ['attack', 'shield', 'ultimate'];
export const PVP_ROLES: PvpRole[] = ['guard', 'archer', 'caster'];
export const PVP_TEAM_NAME: Record<PvpTeam, string> = { red: '烈焰軍團', blue: '寒霜軍團' };
export const PVP_TEAM_SHORT: Record<PvpTeam, string> = { red: '紅隊', blue: '藍隊' };
export const PVP_ROLE_NAME: Record<PvpTeam, Record<PvpRole, string>> = {
  red: { guard: '熔岩重盾兵', archer: '火羽射手', caster: '爆焰術士' },
  blue: { guard: '冰晶守衛', archer: '霜狼獵人', caster: '極光術士' },
};
/** 角色擅長的題型（被動技能）。角色不限制能做哪類題。 */
export const PVP_ROLE_KIND: Record<PvpRole, PvpKind> = { guard: 'shield', archer: 'attack', caster: 'ultimate' };
export const PVP_ROLE_TIP: Record<PvpRole, string> = {
  guard: '理解題答對，護盾多存 0.5 秒',
  archer: '記憶題答對，普攻威力 +30%',
  caster: '應用題答對，大招計量多 2%',
};
export const PVP_KIND_NAME: Record<PvpKind, string> = { attack: '普攻', shield: '護盾', ultimate: '大招' };
export const PVP_KIND_LEVEL: Record<PvpKind, string> = { attack: '記憶', shield: '理解', ultimate: '應用' };
/** 隊長號令的名稱。 */
export const PVP_ORDER_NAME: Record<PvpKind, string> = { attack: '集火攻擊', shield: '全員舉盾', ultimate: '全力蓄力' };
export const PVP_SECONDS = [300, 480, 600] as const;
export const PVP_COUNTDOWN_MS = 3000;
/** 答錯鎖住（應用題 3 秒）。 */
export const PVP_LOCK_MS = 5000;
export const PVP_LOCK_ULT_MS = 3000;
/** 換角色的冷卻。 */
export const PVP_ROLE_COOL_MS = 20_000;
/** 隊長每 2 分鐘輪替。 */
export const PVP_CAPTAIN_MS = 120_000;
/** 輪到隊長時，最近 90 秒有作答的人優先（不在場的同學跳過）。 */
export const PVP_CAPTAIN_ACTIVE_MS = 90_000;
/** 陣型條看最近 30 秒。 */
export const PVP_FORMATION_MS = 30_000;
/** 隊長署名最多 8 個字。 */
export const PVP_SIGN_MAX = 8;

export interface PvpConfig {
  /** 規則版本（之後改規則，舊場次照當時的數值重算）。 */
  v: 1;
  seconds: number;
  /** 城堡血量（兩隊一樣）。 */
  hp: number;
  /** 基準隊伍人數：人數換算＝ref ÷ 自己隊伍人數（人多的隊伍每一題的效果比較小，大小隊公平）。 */
  ref: number;
  /** 時間長度的換算（以 8 分鐘為 1）：普攻傷害、大招計量都乘上它，短的場次節奏快一點。 */
  lenK: number;
  /** 普攻每一下的傷害（基準人數、8 分鐘）。 */
  atk: number;
  /** 大招的基本傷害（合擊倍率 1 倍時）。 */
  ult: number;
  /** 護盾：每一題存幾毫秒、上限、每 decayEvery 毫秒流失 decayMs；普攻每一下扣 blockMs。 */
  shieldMs: number;
  shieldMax: number;
  decayEvery: number;
  decayMs: number;
  blockMs: number;
  /** 大招：每一題的計量（滿 100 預告 warnMs 再落下）。 */
  gauge: number;
  warnMs: number;
  /** 預告期間每一下沒被擋的普攻削掉的威力（%）與上限。 */
  cutPer: number;
  cutMax: number;
  /** 大招落下：打碎對方護盾的比例（%）；剩下的護盾每 blockStep 毫秒擋 blockPer% 傷害。 */
  shatter: number;
  blockStep: number;
  blockPer: number;
  /** 合擊倍率：最近 comboMs 毫秒有幾位隊友答對應用題，每多 1 人 +10%（人數依隊伍大小換算），最多 2 倍。 */
  comboMs: number;
  /** 答錯：對方的大招計量 +wrongGauge（%）。 */
  wrongGauge: number;
  /** 角色被動：護盾多存 ms、普攻威力 +%、大招計量 +。 */
  passive: { shield: number; attack: number; ultimate: number };
  /** 疲乏：最近 window 毫秒自己隊伍答對的題裡，某一類超過 from% 就開始降，全部同一類時剩 min%。 */
  fatigue: { window: number; from: number; min: number };
  /** 隊長號令：聽令答對效果 +boost%（下令後 ms 毫秒內）；冷卻 cool 毫秒。 */
  order: { boost: number; ms: number; cool: number };
  /** 背水一戰：血量低於 low% 時大招計量 ×(1＋lowGauge%)。 */
  low: number;
  lowGauge: number;
  /** 決戰時刻：最後 finalMs 毫秒傷害 ×finalX%。 */
  finalMs: number;
  finalX: number;
}

/** 平衡數值（scripts/raid-pvp-sim.ts 校準，結果寫在 docs/RAID-PVP.md）。 */
export const PVP_TUNE = {
  hp: 1000,
  ref: 12,
  // 2026-12-11 校準（scripts/raid-pvp-sim.ts，3 個種子各 1000 場；結果見 docs/RAID-PVP.md）：
  // 規劃時的「護盾每題 1 秒、大招每題 +25%」模擬起來大招太強（只拚大招的隊伍對三類平均勝率九成）、
  // 普攻划不來（護盾答一題 25 秒才擋一下），改成護盾每題 2 秒、大招每題 +11%（約 9 題一發，一發 18～25% 血）。
  atk: 9,
  ult: 180,
  shieldMs: 2000,
  shieldMax: 30_000,
  decayEvery: 10_000,
  decayMs: 1000,
  blockMs: 1000,
  gauge: 11,
  warnMs: 10_000,
  cutPer: 3,
  cutMax: 50,
  shatter: 50,
  blockStep: 3000,
  blockPer: 10,
  comboMs: 45_000,
  wrongGauge: 3,
  passive: { shield: 500, attack: 30, ultimate: 2 },
  fatigue: { window: 30_000, from: 60, min: 60 },
  order: { boost: 20, ms: 20_000, cool: 40_000 },
  // 背水一戰：血量低於一半，大招計量 ×4（落後的隊伍有翻盤機會；模擬中程度差 10 個百分點的隊伍勝率從 76% 降到 65%）
  low: 50,
  lowGauge: 300,
  finalMs: 60_000,
  finalX: 150,
};

/** 開戰的設定（存在這一場的紀錄裡，之後改數值不影響已經開打的場次）。tune：平衡模擬換數值用。 */
export function pvpConfig(seconds: number, tune: Partial<typeof PVP_TUNE> = {}): PvpConfig {
  const t = { ...PVP_TUNE, ...tune };
  const s = Math.max(60, Math.min(3600, Math.round(seconds)));
  return {
    v: 1,
    seconds: s,
    hp: t.hp,
    ref: t.ref,
    lenK: Math.round(Math.max(0.8, Math.min(1.6, 480 / s)) * 100) / 100,
    atk: t.atk,
    ult: t.ult,
    shieldMs: t.shieldMs,
    shieldMax: t.shieldMax,
    decayEvery: t.decayEvery,
    decayMs: t.decayMs,
    blockMs: t.blockMs,
    gauge: t.gauge,
    warnMs: t.warnMs,
    cutPer: t.cutPer,
    cutMax: t.cutMax,
    shatter: t.shatter,
    blockStep: t.blockStep,
    blockPer: t.blockPer,
    comboMs: t.comboMs,
    wrongGauge: t.wrongGauge,
    passive: { ...t.passive },
    fatigue: { ...t.fatigue },
    order: { ...t.order },
    low: t.low,
    lowGauge: t.lowGauge,
    finalMs: t.finalMs,
    finalX: t.finalX,
  };
}

/**
 * 一個動作（t：開始後第幾毫秒；w：作答當時自己隊伍的人數，中途有人加入，之前的效果不變）。
 * 作答：kind＋ok（role＝作答時的角色）。隊長號令：op＝'order'、kind＝號令的類型。
 */
export interface PvpAction {
  t: number;
  seat: number;
  team: PvpTeam;
  kind: PvpKind;
  ok?: boolean;
  w: number;
  role?: PvpRole;
  op?: 'order';
  /** 題目 ID（學習紀錄用）。 */
  q?: string;
}
export type PvpEventKind =
  | 'atk' // 普攻打到血（n＝傷害；cut＝削掉對方大招幾 %）
  | 'block' // 普攻被護盾擋下（n＝扣掉的護盾毫秒）
  | 'shield' // 存護盾（n＝現在的存量毫秒）
  | 'charge' // 大招計量（n＝現在的計量）
  | 'warn' // 大招預告（n＝落下前幾毫秒；x＝合擊倍率）
  | 'ult' // 大招落下（n＝傷害；broke＝打碎的護盾毫秒；cut＝被削幾 %；blockPct＝剩下的護盾擋了幾 %）
  | 'wrong'
  | 'order' // 隊長號令
  | 'low' // 背水一戰
  | 'final' // 決戰時刻
  | 'win'
  | 'timeout';
export interface PvpEvent {
  t: number;
  k: PvpEventKind;
  team?: PvpTeam;
  seat?: number;
  kind?: PvpKind;
  n?: number;
  x?: number;
  cut?: number;
  broke?: number;
  blockPct?: number;
  /** 普攻被護盾擋掉一部分：扣了對方幾毫秒護盾。 */
  blocked?: number;
  /** 這一下的效果（疲乏／聽令，只有不是 1 的時候才有）。 */
  eff?: number;
  obey?: boolean;
}
export interface PvpSide {
  hp: number;
  /** 護盾存量（毫秒）。 */
  shield: number;
  /** 護盾是誰存的（依先後；擋下攻擊時記在最早存的人身上，守護榜用）。 */
  bank: { seat: number; ms: number }[];
  /** 大招計量 0～100。 */
  ult: number;
  /** 預告中的大招：落下時間、合擊倍率、被削掉的 %、參與的座號。 */
  ultAt: number | null;
  ultX: number;
  ultCut: number;
  ultSeats: number[];
  /** 這一格計量是誰累積的。 */
  ultBy: number[];
  /** 最近答對的題（疲乏、合擊用；只留 comboMs 內的）。 */
  recent: { t: number; kind: PvpKind; seat: number }[];
  /** 最近的作答（陣型條用；只留 30 秒內的）。 */
  busy: { t: number; kind: PvpKind; seat: number }[];
  /** 隊長號令：最後一次下令的時間與類型。 */
  orderAt: number | null;
  order: PvpKind | null;
  /** 背水一戰已經觸發。 */
  low: boolean;
  /** 最近一次作答時的隊伍人數（合擊人數換算用）。 */
  w: number;
}
export interface PvpSeatStats {
  team: PvpTeam;
  n: Record<PvpKind, number>;
  ok: Record<PvpKind, number>;
  /** 對城堡造成的傷害（普攻＋大招依累積題數分）。 */
  dmg: number;
  /** 其中普攻打出的傷害（突擊榜）。 */
  atk: number;
  /** 存進護盾的毫秒數、護盾擋下幾次普攻、參與幾次大招、貢獻的大招計量（%）、聽令答對幾題、下過幾次號令。 */
  shield: number;
  blocks: number;
  ults: number;
  gauge: number;
  obeyed: number;
  orders: number;
  streak: number;
  best: number;
  score: number;
}
export interface PvpState {
  t: number;
  side: Record<PvpTeam, PvpSide>;
  result: PvpTeam | 'draw' | null;
  endAt?: number;
  /** 下一次護盾流失的時間。 */
  nextDecay: number;
  final: boolean;
  log: PvpEvent[];
  seq: number;
  tally: Record<string, number>;
  stats: Record<string, PvpSeatStats>;
  /** 領先者換了幾次（大螢幕、模擬器用；開戰 30 秒後才算）。 */
  leadSwaps: number;
  lead: PvpTeam | null;
}
const LOG_KEEP = 40;
/** 大招計量最多存到 200%（預告中又蓄滿的部分留給下一發；小隊一題的計量比較多，不會被 100% 截掉）。 */
export const PVP_ULT_CAP = 200;
export const PVP_KIND_SCORE: Record<PvpKind, number> = { attack: 10, shield: 14, ultimate: 25 };

const other = (t: PvpTeam): PvpTeam => (t === 'red' ? 'blue' : 'red');
export const pvpOther = other;
function emptySide(c: PvpConfig): PvpSide {
  return { hp: c.hp, shield: 0, bank: [], ult: 0, ultAt: null, ultX: 1, ultCut: 0, ultSeats: [], ultBy: [], recent: [], busy: [], orderAt: null, order: null, low: false, w: c.ref };
}
export function pvpStart(c: PvpConfig): PvpState {
  return { t: 0, side: { red: emptySide(c), blue: emptySide(c) }, result: null, nextDecay: c.decayEvery, final: false, log: [], seq: 0, tally: {}, stats: {}, leadSwaps: 0, lead: null };
}
function push(s: PvpState, e: PvpEvent) {
  s.seq++;
  const key = e.team ? `${e.team}:${e.k}` : e.k;
  s.tally[key] = (s.tally[key] || 0) + 1;
  if (e.n) s.tally[`${key}:n`] = (s.tally[`${key}:n`] || 0) + e.n;
  s.log.push(e);
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}
function stat(s: PvpState, seat: number, team: PvpTeam): PvpSeatStats {
  const x = (s.stats[String(seat)] ||= { team, n: { attack: 0, shield: 0, ultimate: 0 }, ok: { attack: 0, shield: 0, ultimate: 0 }, dmg: 0, atk: 0, shield: 0, blocks: 0, ults: 0, gauge: 0, obeyed: 0, orders: 0, streak: 0, best: 0, score: 0 });
  // 老師中途換隊：之後的成績算新的隊伍
  x.team = team;
  return x;
}
/** 人數換算：基準人數 ÷ 自己隊伍人數（0.25～4 倍）。 */
export function pvpScale(c: PvpConfig, w: number) {
  return Math.max(0.25, Math.min(4, c.ref / Math.max(1, w)));
}
/** 合擊倍率（每多 1 人 +10%，最多 2 倍）。 */
export function pvpCombo(people: number) {
  return Math.round(Math.min(2, 1 + 0.1 * Math.max(0, people - 1)) * 10) / 10;
}
/** 決戰時刻（最後 60 秒）嗎。 */
export function pvpFinal(c: PvpConfig, t: number) {
  return t >= c.seconds * 1000 - c.finalMs;
}
/**
 * 疲乏：最近 30 秒自己隊伍答對的題裡，這一類超過 60%，效果逐漸降到最低 60%（全部同一類時）。
 * 答對的題太少（少於 max(4, 人數的 1/3)）時不算，剛開戰不會誤判。
 */
export function pvpFatigue(c: PvpConfig, side: Pick<PvpSide, 'recent'>, kind: PvpKind, t: number, w: number): number {
  const list = side.recent.filter((x) => x.t > t - c.fatigue.window);
  if (list.length < Math.max(4, Math.ceil(w / 3))) return 1;
  const share = (list.filter((x) => x.kind === kind).length / list.length) * 100;
  if (share <= c.fatigue.from) return 1;
  const k = Math.min(1, (share - c.fatigue.from) / (100 - c.fatigue.from));
  return Math.round((1 - k * (1 - c.fatigue.min / 100)) * 100) / 100;
}
/** 隊長號令還有效嗎（下令後 20 秒內、同一類）。 */
export function pvpOrderLive(c: PvpConfig, side: Pick<PvpSide, 'order' | 'orderAt'>, t: number): PvpKind | null {
  return side.order && side.orderAt !== null && t - side.orderAt < c.order.ms ? side.order : null;
}
/** 號令冷卻到第幾毫秒（可以下令就回傳 ≤ t 的值）。 */
export function pvpOrderReady(c: PvpConfig, side: Pick<PvpSide, 'orderAt'>): number {
  return side.orderAt === null ? 0 : side.orderAt + c.order.cool;
}
/** 大招剩下的護盾能擋幾 %（每 3 秒擋一成，最多全擋）。 */
export function pvpUltBlock(c: PvpConfig, shieldMs: number) {
  return Math.min(100, Math.floor(shieldMs / c.blockStep) * c.blockPer);
}
/** 從最早存的開始扣護盾，回傳用到誰的（守護榜記擋下次數）。 */
function takeShield(side: PvpSide, ms: number): number[] {
  const seats: number[] = [];
  let left = Math.min(ms, side.shield);
  side.shield -= left;
  while (left > 0 && side.bank.length) {
    const x = side.bank[0];
    const take = Math.min(x.ms, left);
    x.ms -= take;
    left -= take;
    if (!seats.includes(x.seat)) seats.push(x.seat);
    if (x.ms <= 0) side.bank.shift();
  }
  return seats;
}
/** 從最新存的開始打碎（大招）。 */
function breakShield(side: PvpSide, ms: number) {
  let left = Math.min(ms, side.shield);
  side.shield -= left;
  while (left > 0 && side.bank.length) {
    const x = side.bank[side.bank.length - 1];
    const take = Math.min(x.ms, left);
    x.ms -= take;
    left -= take;
    if (x.ms <= 0) side.bank.pop();
  }
}
function finish(s: PvpState, t: number, result: PvpTeam | 'draw', k: 'win' | 'timeout') {
  s.result = result;
  s.endAt = t;
  push(s, { t, k, ...(result !== 'draw' ? { team: result } : {}) });
}
/** 時間到：比剩餘血量百分比（兩隊血量上限一樣，所以就是比血量）。 */
function timeUp(c: PvpConfig, s: PvpState) {
  const r = s.side.red.hp,
    b = s.side.blue.hp;
  finish(s, c.seconds * 1000, Math.abs(r - b) < 0.5 ? 'draw' : r > b ? 'red' : 'blue', 'timeout');
}
function trackLead(c: PvpConfig, s: PvpState, t: number) {
  const r = s.side.red.hp,
    b = s.side.blue.hp;
  // 差距超過 1% 血量才算領先（差一點點來回跳不算換領先）
  const lead: PvpTeam | null = Math.abs(r - b) < c.hp * 0.01 ? s.lead : r > b ? 'red' : 'blue';
  if (lead && s.lead && lead !== s.lead && t >= 30_000) s.leadSwaps++;
  s.lead = lead;
}
function hurt(c: PvpConfig, s: PvpState, team: PvpTeam, n: number, t: number) {
  const side = s.side[team];
  side.hp = Math.max(0, side.hp - n);
  if (!side.low && side.hp > 0 && side.hp < (c.hp * c.low) / 100) {
    side.low = true;
    push(s, { t, k: 'low', team });
  }
  trackLead(c, s, t);
  if (side.hp <= 0) finish(s, t, other(team), 'win');
}
/** 下一個依時間發生的事（護盾流失、大招落下、決戰時刻）在第幾毫秒。 */
function nextTime(c: PvpConfig, s: PvpState) {
  return Math.min(s.nextDecay, s.side.red.ultAt ?? Infinity, s.side.blue.ultAt ?? Infinity, s.final ? Infinity : c.seconds * 1000 - c.finalMs);
}
/** 大招落下：先打碎對方一半護盾，剩下的每 3 秒擋一成。 */
function landUlt(c: PvpConfig, s: PvpState, team: PvpTeam, at: number) {
  const me = s.side[team],
    foe = s.side[other(team)];
  const broke = Math.round((foe.shield * c.shatter) / 100 / 100) * 100;
  breakShield(foe, broke);
  const blockPct = pvpUltBlock(c, foe.shield);
  const fin = pvpFinal(c, at) ? c.finalX / 100 : 1;
  const dmg = Math.max(0, Math.round(c.ult * me.ultX * (1 - me.ultCut / 100) * (1 - blockPct / 100) * fin));
  const seats = me.ultSeats;
  // 傷害平均分給參與的人
  for (const seat of seats) {
    const x = s.stats[String(seat)];
    if (x) x.dmg += dmg / Math.max(1, seats.length);
  }
  push(s, { t: at, k: 'ult', team, n: dmg, x: me.ultX, ...(me.ultCut ? { cut: me.ultCut } : {}), ...(broke ? { broke } : {}), ...(blockPct ? { blockPct } : {}) });
  me.ultAt = null;
  me.ultCut = 0;
  me.ultSeats = [];
  if (dmg > 0) hurt(c, s, other(team), dmg, at);
  // 預告期間又蓄滿了：馬上預告下一發
  if (!s.result && me.ult >= 100) warn(c, s, team, at);
}
function warn(c: PvpConfig, s: PvpState, team: PvpTeam, at: number) {
  const me = s.side[team];
  me.ult = Math.max(0, me.ult - 100);
  const people = new Set(me.recent.filter((r) => r.kind === 'ultimate' && r.t > at - c.comboMs).map((r) => r.seat)).size;
  // 合擊人數依隊伍大小換算（大隊不會因為人多就容易 2 倍）
  me.ultX = pvpCombo(Math.round(people * pvpScale(c, me.w)));
  me.ultAt = at + c.warnMs;
  me.ultCut = 0;
  me.ultSeats = [...new Set(me.ultBy)];
  for (const seat of me.ultSeats) {
    const g = s.stats[String(seat)];
    if (g) g.ults++;
  }
  me.ultBy = [];
  push(s, { t: at, k: 'warn', team, n: c.warnMs, x: me.ultX });
}

/** 時間往前推到 to（毫秒）：護盾流失、大招落下、決戰時刻，時間到就結束。 */
export function pvpAdvance(c: PvpConfig, s: PvpState, to: number): PvpState {
  const limit = c.seconds * 1000;
  while (!s.result) {
    const at = Math.min(nextTime(c, s), limit);
    if (at > to) break;
    s.t = at;
    // 同一毫秒先處理大招落下（時間到的那一刻落下的大招也算）
    if (s.side.red.ultAt === at || s.side.blue.ultAt === at) {
      // 兩隊同時落下：紅隊先（固定順序，各裝置一樣）
      for (const team of PVP_TEAMS) if (!s.result && s.side[team].ultAt === at) landUlt(c, s, team, at);
      continue;
    }
    if (!s.final && at === limit - c.finalMs) {
      s.final = true;
      push(s, { t: at, k: 'final' });
      continue;
    }
    if (at === s.nextDecay && at < limit) {
      s.nextDecay += c.decayEvery;
      for (const team of PVP_TEAMS) takeShield(s.side[team], c.decayMs);
      continue;
    }
    if (at >= limit) {
      timeUp(c, s);
      break;
    }
  }
  if (!s.result) s.t = Math.max(s.t, Math.min(to, limit));
  return s;
}

/** 一個動作（時間要先推到 a.t）。 */
export function pvpAct(c: PvpConfig, s: PvpState, a: PvpAction): PvpState {
  pvpAdvance(c, s, a.t);
  if (s.result) return s;
  const me = s.side[a.team],
    foe = s.side[other(a.team)];
  const x = stat(s, a.seat, a.team);
  const k = pvpScale(c, a.w);
  me.w = a.w;
  if (a.op === 'order') {
    // 冷卻中的號令不算（伺服器會先擋；這裡是保險，重算舊紀錄也一致）
    if (pvpOrderReady(c, me) > a.t) return s;
    me.order = a.kind;
    me.orderAt = a.t;
    x.orders++;
    push(s, { t: a.t, k: 'order', team: a.team, seat: a.seat, kind: a.kind });
    return s;
  }
  me.busy = me.busy.filter((r) => r.t > a.t - PVP_FORMATION_MS);
  me.busy.push({ t: a.t, kind: a.kind, seat: a.seat });
  x.n[a.kind]++;
  if (!a.ok) {
    x.streak = 0;
    // 答錯：對方的大招計量 +3%（人數換算）
    foe.ult = Math.min(PVP_ULT_CAP, foe.ult + c.wrongGauge * k);
    push(s, { t: a.t, k: 'wrong', team: a.team, seat: a.seat, kind: a.kind });
    if (foe.ult >= 100 && foe.ultAt === null) warn(c, s, other(a.team), a.t);
    return s;
  }
  x.ok[a.kind]++;
  x.streak++;
  x.best = Math.max(x.best, x.streak);
  x.score += PVP_KIND_SCORE[a.kind] + (x.streak >= 3 ? 3 : 0);
  // 效果：疲乏（依「這一題之前」最近 30 秒的比例）× 聽令
  const fat = pvpFatigue(c, me, a.kind, a.t, a.w);
  const obey = pvpOrderLive(c, me, a.t) === a.kind;
  if (obey) {
    x.obeyed++;
    x.score += 3;
  }
  const eff = Math.round(fat * (obey ? 1 + c.order.boost / 100 : 1) * 100) / 100;
  me.recent = me.recent.filter((r) => r.t > a.t - Math.max(c.comboMs, c.fatigue.window));
  me.recent.push({ t: a.t, kind: a.kind, seat: a.seat });
  const passive = a.role && PVP_ROLE_KIND[a.role] === a.kind;
  const tag = { ...(eff !== 1 ? { eff } : {}), ...(obey ? { obey } : {}) };
  if (a.kind === 'attack') {
    // 有護盾：先扣對方護盾（這一下要扣 blockMs×人數換算×效果）。護盾夠就完全擋下；
    // 不夠（只剩一點點）就照比例擋掉一部分，其餘打到血（大隊的一下比較小，小隊的一下比較大，兩邊才公平）
    const need = Math.max(1, Math.round(c.blockMs * k * eff));
    const used = Math.min(foe.shield, need);
    if (used > 0) {
      for (const seat of takeShield(foe, used)) {
        const g = s.stats[String(seat)];
        if (g) {
          g.blocks++;
          g.score += 2;
        }
      }
    }
    const pass = 1 - used / need;
    if (pass <= 0) {
      push(s, { t: a.t, k: 'block', team: a.team, seat: a.seat, n: used, ...tag });
      return s;
    }
    const fin = pvpFinal(c, a.t) ? c.finalX / 100 : 1;
    const dmg = Math.round(c.atk * c.lenK * k * eff * pass * (passive ? 1 + c.passive.attack / 100 : 1) * fin * 10) / 10;
    // 對方大招預告中：每一下沒被擋的普攻削掉 3% 威力（人數換算），最多一半
    let cut = 0;
    if (foe.ultAt !== null && foe.ultCut < c.cutMax) {
      cut = Math.min(c.cutMax - foe.ultCut, Math.round(c.cutPer * k * eff * pass * 10) / 10);
      foe.ultCut = Math.round((foe.ultCut + cut) * 10) / 10;
    }
    x.dmg += dmg;
    x.atk += dmg;
    push(s, { t: a.t, k: 'atk', team: a.team, seat: a.seat, n: dmg, ...(cut ? { cut } : {}), ...(used ? { blocked: used } : {}), ...tag });
    hurt(c, s, other(a.team), dmg, a.t);
  } else if (a.kind === 'shield') {
    const add = Math.round((c.shieldMs * eff + (passive ? c.passive.shield : 0)) * k);
    const before = me.shield;
    me.shield = Math.min(c.shieldMax, me.shield + add);
    if (me.shield > before) me.bank.push({ seat: a.seat, ms: me.shield - before });
    x.shield += me.shield - before;
    push(s, { t: a.t, k: 'shield', team: a.team, seat: a.seat, n: me.shield, ...tag });
  } else {
    // 背水一戰：血量低於 low%（一半），大招計量 ×(1＋lowGauge%)
    const low = me.hp < (c.hp * c.low) / 100 ? 1 + c.lowGauge / 100 : 1;
    const add = (c.gauge * eff * low + (passive ? c.passive.ultimate : 0)) * k * c.lenK;
    const gained = Math.min(PVP_ULT_CAP, me.ult + add) - me.ult;
    me.ult += gained;
    x.gauge += gained;
    me.ultBy.push(a.seat);
    push(s, { t: a.t, k: 'charge', team: a.team, seat: a.seat, n: Math.round(me.ult), ...tag });
    if (me.ult >= 100 && me.ultAt === null) warn(c, s, a.team, a.t);
  }
  return s;
}

/** 從頭推算到 to（開始後第幾毫秒）：伺服器與各裝置都用這個。 */
export function pvpReplay(c: PvpConfig, actions: PvpAction[], to: number): PvpState {
  const s = pvpStart(c);
  for (const a of actions) {
    if (a.t > to) break;
    pvpAct(c, s, a);
  }
  return pvpAdvance(c, s, to);
}

/** 陣型條：最近 30 秒三類各有幾位不同的同學在做（作答過，對錯都算）。 */
export function pvpFormation(side: Pick<PvpSide, 'busy'>, t: number): Record<PvpKind, number> {
  const out: Record<PvpKind, Set<number>> = { attack: new Set(), shield: new Set(), ultimate: new Set() };
  // 每個人只算最近的一類
  const last = new Map<number, PvpKind>();
  for (const r of side.busy) if (r.t > t - PVP_FORMATION_MS) last.set(r.seat, r.kind);
  for (const [seat, kind] of last) out[kind].add(seat);
  return { attack: out.attack.size, shield: out.shield.size, ultimate: out.ultimate.size };
}

/** 戰況警示（學生作答卡上方、大螢幕）：最急的排前面；flash＝要閃爍的選招鈕。 */
export interface PvpAlert {
  text: string;
  flash: PvpKind[];
  level: 'danger' | 'warn' | 'info';
}
export function pvpAlerts(c: PvpConfig, s: PvpState, team: PvpTeam, t: number): PvpAlert[] {
  const me = s.side[team],
    foe = s.side[other(team)];
  const out: PvpAlert[] = [];
  const sec = (ms: number) => Math.max(0, Math.ceil(ms / 1000));
  if (foe.ultAt !== null) {
    const left = sec(foe.ultAt - t);
    out.push({ text: `敵方大招 ${left} 秒後落下，我方護盾只剩 ${sec(me.shield)} 秒${foe.ultCut ? `（已削弱 ${Math.round(foe.ultCut)}%）` : ''}`, flash: ['shield', 'attack'], level: 'danger' });
  } else if (foe.ult >= 70) out.push({ text: `敵方大招快蓄滿（${Math.round(foe.ult)}%），先存護盾`, flash: ['shield'], level: 'warn' });
  if (me.ultAt !== null) out.push({ text: `我方大招 ${sec(me.ultAt - t)} 秒後落下${me.ultCut ? `，被削弱 ${Math.round(me.ultCut)}%` : ''}`, flash: [], level: 'info' });
  if (foe.shield >= 8000) out.push({ text: `敵方護盾還有 ${sec(foe.shield)} 秒，普攻打不進去，改蓄大招`, flash: ['ultimate'], level: 'warn' });
  else if (foe.shield === 0 && foe.ultAt === null && me.ultAt === null && out.length === 0) out.push({ text: '敵方沒有護盾，普攻直接打到城堡！', flash: ['attack'], level: 'info' });
  if (pvpFinal(c, t) && !s.result) out.unshift({ text: '決戰時刻！最後 60 秒傷害 ×1.5', flash: [], level: 'danger' });
  if (me.low && !s.result) out.push({ text: `背水一戰：大招計量 ×${1 + c.lowGauge / 100}`, flash: ['ultimate'], level: 'warn' });
  return out;
}

/**
 * 隊長：依名單順序每 2 分鐘輪一位（shift：老師按「換下一位」加的位移）。
 * 輪到的人最近 90 秒沒作答（可能不在場）就往後找；大家都沒作答（剛開戰）就照名單順序。
 */
export function pvpCaptain(roster: number[], actions: Pick<PvpAction, 't' | 'seat'>[], t: number, shift = 0): number | null {
  if (!roster.length) return null;
  const slot = Math.max(0, Math.floor(t / PVP_CAPTAIN_MS));
  const from = slot * PVP_CAPTAIN_MS;
  const active = new Set(actions.filter((a) => a.t <= from && a.t > from - PVP_CAPTAIN_ACTIVE_MS).map((a) => a.seat));
  const start = (((slot + shift) % roster.length) + roster.length) % roster.length;
  if (active.size) {
    for (let i = 0; i < roster.length; i++) {
      const seat = roster[(start + i) % roster.length];
      if (active.has(seat)) return seat;
    }
  }
  return roster[start];
}
/** 隊長下一次輪替在第幾毫秒。 */
export function pvpCaptainNext(t: number) {
  return (Math.floor(Math.max(0, t) / PVP_CAPTAIN_MS) + 1) * PVP_CAPTAIN_MS;
}

/**
 * 隊長署名：拿掉 HTML 符號、控制字元與換行，前後空白，最多 8 個字（以字元計，emoji 算一個）。
 * 畫面另外會跳脫，這裡讓存下來的內容本身就乾淨。
 */
export function pvpSign(raw: unknown): string {
  // 控制字元、零寬字元、方向控制字元（用碼位判斷，原始碼裡不放看不見的字元）
  const hidden = (cp: number) => cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x2028 && cp <= 0x202e) || (cp >= 0x2060 && cp <= 0x206f) || cp === 0xfeff;
  const text = Array.from(String(raw ?? '').normalize('NFC'))
    .filter((ch) => !hidden(ch.codePointAt(0)!))
    .join('')
    .replace(/[<>&"'`\\/=]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(text).slice(0, PVP_SIGN_MAX).join('').trim();
}

/** 剩餘血量百分比（整數）。 */
export function pvpHpPct(c: PvpConfig, s: PvpState, team: PvpTeam) {
  return Math.max(0, Math.min(100, Math.round((s.side[team].hp / c.hp) * 100)));
}

/* ───────── 三種分工的排行榜（守護榜、突擊榜、術者榜）─────────
 * 依每個人在這一類題目的實際貢獻排名（換過角色的人照做的題目分別計入），兩隊合在一起排，每榜前 5 名。
 * - 守護榜：存了幾秒護盾（同分比擋下幾次）。
 * - 突擊榜：普攻打出的傷害（同分比答對幾題）。
 * - 術者榜：貢獻的大招計量（同分比參與幾次）。 */
export type PvpBoard = 'guard' | 'archer' | 'caster';
export const PVP_BOARDS: PvpBoard[] = ['guard', 'archer', 'caster'];
export const PVP_BOARD_NAME: Record<PvpBoard, string> = { guard: '守護榜', archer: '突擊榜', caster: '術者榜' };
export const PVP_BOARD_KIND: Record<PvpBoard, PvpKind> = { guard: 'shield', archer: 'attack', caster: 'ultimate' };
export interface PvpRankRow {
  seat: number;
  team: PvpTeam;
  /** 主要數值（守護：護盾秒數；突擊：傷害；術者：計量 %）與次要數值（擋下次數／答對題數／參與次數）。 */
  main: number;
  sub: number;
}
export function pvpRanks(s: Pick<PvpState, 'stats'>, board: PvpBoard, top = 5): PvpRankRow[] {
  const rows: PvpRankRow[] = [];
  for (const [seat, x] of Object.entries(s.stats)) {
    const r =
      board === 'guard'
        ? { main: Math.round(x.shield / 100) / 10, sub: x.blocks }
        : board === 'archer'
          ? { main: Math.round(x.atk), sub: x.ok.attack }
          : { main: Math.round(x.gauge), sub: x.ults };
    if (r.main <= 0 && r.sub <= 0) continue;
    rows.push({ seat: Number(seat), team: x.team, ...r });
  }
  return rows.sort((a, b) => b.main - a.main || b.sub - a.sub || a.seat - b.seat).slice(0, top);
}
