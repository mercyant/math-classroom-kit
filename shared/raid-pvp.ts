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
  caster: '應用題答對，大招能量多 2%',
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
  /** 突發事件（2026-12-11 老師追加；沒有這一欄的場次沒有突發事件）。 */
  surge?: PvpSurgeConfig;
  /** 這一場的亂數種子（突發事件時間點的 ±15 秒，各裝置推算一致）。 */
  seed?: number;
}
/**
 * 突發事件：每場 3 次，依序記憶（普攻）、理解（護盾）、應用（大招）。
 * 時間點在「決戰時刻之前」那一段的 pct% 處，依種子 ±jitter 毫秒；開始前大螢幕預告 warn 毫秒。
 * 事件中一般戰鬥暫停（不能出招、護盾不流失、預告中的大招延後），兩隊全員只做這一類，每人只算前 per 題，
 * 兩隊做完 per 題的人數都達到隊伍人數的 quorum%（無條件進位；沒有 quorum 的舊場次＝全員）就立刻結算，
 * 最長 max 毫秒（maxBy 有寫的依題型：記憶 40 秒、理解 60 秒、應用 90 秒；沒做完的算錯）；答錯只鎖 lock 毫秒（伺服器）。
 * 做完 per 題的人可以繼續做同一類的「加分題」：答對只加個人星星（bonus），不影響隊伍答對率、補血與加碼。
 * （老師 2026-12-11：先做完的人不要乾等，80% 做完就結算；上限依題型 40／60／90 秒。）
 * 結算：兩隊各補 heal% × 答對率的最大血量；答對率高出 tie 個百分點以上的一隊再拿加碼
 * （普攻＝打對方 atk% 最大血量、不被護盾擋；護盾＝送 shield 毫秒護盾；大招＝大招計量 +gauge%）。
 */
export interface PvpSurgeConfig {
  pct: number[];
  jitter: number;
  warn: number;
  max: number;
  /** 依題型的最長時間（2026-12-11 老師決定；沒有＝都用 max）。 */
  maxBy?: Record<PvpKind, number>;
  /** 1＝事件中近期出招的時間窗（疲勞、陣型）也暫停（2026-12-11 起的新場次；舊場次沒有，重播照舊規則）。 */
  pause?: 1;
  per: number;
  /** 每隊做完的人數達到隊伍人數的幾 %（無條件進位）就結算；沒有＝全員（2026-12-11 以前的場次）。 */
  quorum?: number;
  lock: number;
  heal: number;
  tie: number;
  atk: number;
  shield: number;
  gauge: number;
}
/** 突發事件的題型順序（由易到難）。 */
export const PVP_SURGE_KINDS: PvpKind[] = ['attack', 'shield', 'ultimate'];
export const PVP_SURGE_NAME: Record<PvpKind, string> = { attack: '記憶大考驗', shield: '理解大考驗', ultimate: '應用大考驗' };
export const PVP_SURGE_BONUS: Record<PvpKind, string> = { attack: '立刻轟擊對方城堡', shield: '獲得 15 秒護盾', ultimate: '大招能量 +50%' };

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
  // 2026-12-11 試玩後（老師「照你的建議」）：大招流總勝率 71%→66–69%，其他平衡目標不變（docs/PLAYTEST 第 9 節）
  shatter: 40,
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
  surge: { pct: [25, 50, 75], jitter: 15_000, warn: 10_000, max: 40_000, maxBy: { attack: 40_000, shield: 60_000, ultimate: 90_000 }, per: 2, quorum: 80, lock: 2000, heal: 20, tie: 5, atk: 8, shield: 15_000, gauge: 50, pause: 1 } as PvpSurgeConfig | null,
};

/** 開戰的設定（存在這一場的紀錄裡，之後改數值不影響已經開打的場次）。tune：平衡模擬換數值用。 */
export function pvpConfig(seconds: number, tune: Partial<typeof PVP_TUNE> = {}, seed = 1): PvpConfig {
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
    ...(t.surge ? { surge: { ...t.surge, pct: [...t.surge.pct] }, seed: Math.abs(Math.round(seed)) % 2147483647 } : {}),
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
  /** order＝隊長號令；surge＝老師提早發動下一次突發事件（seat 0）；team＝老師把 seat 換到 team（2026-12-11 之後才記）。 */
  op?: 'order' | 'surge' | 'team';
  /** 題目 ID（學習紀錄用）。 */
  q?: string;
  /** 當下兩隊的人數（突發事件的 80% 門檻用；突發事件中的作答與換隊才有）。 */
  ws?: Record<PvpTeam, number>;
  /** 突發事件開始前就拿到、事件中才送出的題目（老師 12/11：作答中的題目不要被事件打斷）：照一般招式算。 */
  pre?: boolean;
}
/** 血量固定精度（避免浮點殘值：應歸零時剩 1e-12 不判勝）。大招計量不取整（逐筆取整會停在 99.998% 發不出大招）。 */
const fix = (x: number) => Math.round(x * 1000) / 1000;
/** 大招滿格的門檻（浮點：75 次 ×3%×12/27 數學上恰好 100，實際 99.99999999999991，也要算滿）。 */
const ULT_FULL = 100 - 1e-6;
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
  | 'timeout'
  | 'surge' // 突發事件開始（kind；n＝第幾次）
  | 'surgeEnd'; // 突發事件結算（kind；n＝第幾次；sg＝兩隊答對率、補血、加碼）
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
  sg?: PvpSurgeResult;
}
export interface PvpSurgeResult {
  i: number;
  kind: PvpKind;
  at: number;
  end: number;
  /** 兩隊答對率（%，整數）、補了多少血、贏得加碼的隊伍（差距 5 個百分點以內是平手：null）、加碼的數值。 */
  acc: Record<PvpTeam, number>;
  heal: Record<PvpTeam, number>;
  win: PvpTeam | null;
  bonus: number;
}
export interface PvpSurgeRun {
  i: number;
  kind: PvpKind;
  at: number;
  /** 最晚結束時間（開始＋max；事件中計時暫停，不佔對戰時間）。 */
  end: number;
  /** 每個座號算到的題數與答對數（只算前 per 題）。 */
  by: Record<string, { team: PvpTeam; n: number; ok: number; bonus?: number }>;
  /** 兩隊人數（開始時，事件中有人加入取較大的）。 */
  w: Record<PvpTeam, number>;
}
export interface PvpSurge {
  /** 已經開始過幾次。 */
  count: number;
  /** 已經結束的事件一共多久（毫秒）：事件中計時暫停，結束時間往後延這麼多。 */
  paused: number;
  /** 下一次開始的時間（預告從 next − warn 開始）；沒有下一次是 null。 */
  next: number | null;
  cur: PvpSurgeRun | null;
  done: PvpSurgeResult[];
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
  /** 這一隊有人作答或下令過（w 才是真的隊伍人數；突發事件算「全員做完」用）。 */
  acted?: boolean;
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
  /** 突發事件：2 題全對的次數（排行榜上的星星）、挑戰成功（做平常最少做的那一類還答對）的次數、事件中算到的題數與答對數。 */
  stars?: number;
  /** 加分題（做完 per 題之後同一類）答對幾題：個人星星，不影響隊伍。 */
  bonus?: number;
  challenge?: number;
  sn?: number;
  sok?: number;
}
export interface PvpState {
  t: number;
  /** 最新的兩隊人數（2026-12-11 之後：有帶 ws 的動作才開始記；突發事件開始時的人數用）。 */
  ws?: Record<PvpTeam, number>;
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
  /** 突發事件（設定裡有 surge 才有）。 */
  surge?: PvpSurge;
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
  const s: PvpState = { t: 0, side: { red: emptySide(c), blue: emptySide(c) }, result: null, nextDecay: c.decayEvery, final: false, log: [], seq: 0, tally: {}, stats: {}, leadSwaps: 0, lead: null };
  if (c.surge) s.surge = { count: 0, paused: 0, next: null, cur: null, done: [] };
  if (s.surge) s.surge.next = surgeNext(c, s.surge, 0);
  return s;
}

/* ───────── 突發事件 ───────── */
/** 種子決定的整數雜湊（各裝置一樣）。 */
function mix(seed: number, i: number) {
  let t = (seed * 2654435761 + (i + 1) * 0x9e3779b9) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}
/** 第 i 次（0 起）預定的開始時間：決戰時刻之前那一段的 pct%，依種子 ±jitter（整秒）。 */
export function pvpSurgePlan(c: PvpConfig, i: number): number {
  const g = c.surge!;
  const span = c.seconds * 1000 - c.finalMs;
  const j = Math.round(g.jitter / 1000);
  const off = j ? ((mix(c.seed || 1, i) % (2 * j + 1)) - j) * 1000 : 0;
  return Math.round((span * g.pct[i]) / 100 / 1000) * 1000 + off;
}
/** 決戰時刻之前，事件最少要有的長度（太靠近就不開，避免只剩幾秒）。 */
const SURGE_MIN = 15_000;
/** 下一次的開始時間：照預定時間，但和上一次結束至少隔一段預告；放不進決戰時刻之前就沒有下一次。 */
function surgeNext(c: PvpConfig, g: PvpSurge, after: number): number | null {
  const cfg = c.surge!;
  if (g.count >= cfg.pct.length) return null;
  const at = Math.max(pvpSurgePlan(c, g.count) + g.paused, after + cfg.warn);
  return at + SURGE_MIN > c.seconds * 1000 + g.paused - c.finalMs ? null : at;
}
/** 老師提早發動：預告 warn 毫秒後開始（已經在預告、進行中、或放不進決戰時刻之前就不動）。回傳新的開始時間或 null。 */
export function pvpSurgeEarly(c: PvpConfig, s: PvpState, t: number): number | null {
  const g = s.surge;
  if (!c.surge || !g || g.cur || g.next === null || s.result) return null;
  const at = t + c.surge.warn;
  if (at >= g.next || at + SURGE_MIN > pvpLimit(c, s) - c.finalMs) return null;
  return at;
}
function startSurge(c: PvpConfig, s: PvpState, at: number) {
  const g = s.surge!;
  const kind = PVP_SURGE_KINDS[g.count % PVP_SURGE_KINDS.length];
  g.count++;
  g.next = null;
  g.cur = { i: g.count, kind, at, end: at + pvpSurgeMax(c, kind), by: {}, w: s.ws ? { ...s.ws } : { red: s.side.red.acted ? s.side.red.w : 0, blue: s.side.blue.acted ? s.side.blue.w : 0 } };
  push(s, { t: at, k: 'surge', kind, n: g.count });
}
/** 每隊做完 per 題的人數、要幾個人做完才結算（隊伍人數 × quorum%，無條件進位；至少 1 人）。 */
export function pvpSurgeDone(c: PvpConfig, cur: PvpSurgeRun): { done: Record<PvpTeam, number>; need: Record<PvpTeam, number> } {
  const done = { red: 0, blue: 0 };
  for (const x of Object.values(cur.by)) if (x.n >= c.surge!.per) done[x.team]++;
  const q = c.surge!.quorum ?? 100;
  // 還沒有人作答過的隊伍人數不知道（0）：至少要有 1 人做完（兩隊都有人時才會開戰）
  const need = { red: Math.max(1, Math.ceil((cur.w.red * q) / 100 - 1e-9)), blue: Math.max(1, Math.ceil((cur.w.blue * q) / 100 - 1e-9)) };
  return { done, need };
}
/** 兩隊做完的人數都夠了嗎。 */
function surgeAllDone(c: PvpConfig, cur: PvpSurgeRun) {
  const { done, need } = pvpSurgeDone(c, cur);
  return PVP_TEAMS.every((t) => done[t] >= need[t]);
}
function endSurge(c: PvpConfig, s: PvpState, at: number) {
  const g = s.surge!,
    cur = g.cur!,
    cfg = c.surge!;
  // 事件中戰鬥暫停：護盾流失、預告中的大招、號令的有效時間都往後延
  const dur = at - cur.at;
  g.paused += dur;
  s.nextDecay += dur;
  for (const team of PVP_TEAMS) {
    const side = s.side[team];
    if (side.ultAt !== null) side.ultAt += dur;
    if (side.orderAt !== null) side.orderAt += dur;
    // 近期出招（疲勞、陣型、連擊的時間窗）也一起暫停：事件前（含事件中送出的事件前題目，記在事件開始那一刻）的招式不會因為事件而過期
    if (cfg.pause) {
      for (const r of side.recent) if (r.t <= cur.at) r.t += dur;
      for (const r of side.busy) if (r.t <= cur.at) r.t += dur;
    }
  }
  const ok = { red: 0, blue: 0 };
  for (const [seat, x] of Object.entries(cur.by)) {
    ok[x.team] += x.ok;
    const st = s.stats[seat];
    if (!st) continue;
    if (x.ok >= cfg.per) st.stars = (st.stars || 0) + 1;
    if (x.bonus) st.bonus = (st.bonus || 0) + x.bonus;
    // 挑戰成功：這一類是自己平常（事件以外）做最少的一類，還答對了
    const others = PVP_KINDS.filter((k) => k !== cur.kind).map((k) => st.n[k]);
    if (x.ok > 0 && st.n[cur.kind] <= Math.min(...others)) {
      st.challenge = (st.challenge || 0) + 1;
      st.score += 5;
    }
  }
  const acc = { red: 0, blue: 0 } as Record<PvpTeam, number>;
  const heal = { red: 0, blue: 0 } as Record<PvpTeam, number>;
  for (const team of PVP_TEAMS) {
    const rate = Math.min(1, ok[team] / Math.max(1, cur.w[team] * cfg.per));
    acc[team] = Math.round(rate * 100);
    const side = s.side[team];
    const add = fix(Math.min(c.hp - side.hp, Math.round(c.hp * (cfg.heal / 100) * rate)));
    side.hp = fix(side.hp + add);
    heal[team] = add;
  }
  // 答對率用整數百分比比較（畫面上顯示的數字），差距 tie 以內平手
  const win: PvpTeam | null = Math.abs(acc.red - acc.blue) <= cfg.tie ? null : acc.red > acc.blue ? 'red' : 'blue';
  let bonus = 0;
  if (win) bonus = cur.kind === 'attack' ? Math.round((c.hp * cfg.atk) / 100) : cur.kind === 'shield' ? Math.min(c.shieldMax - s.side[win].shield, cfg.shield) : Math.min(PVP_ULT_CAP - s.side[win].ult, cfg.gauge);
  const res: PvpSurgeResult = { i: cur.i, kind: cur.kind, at: cur.at, end: at, acc, heal, win, bonus };
  g.done.push(res);
  g.cur = null;
  push(s, { t: at, k: 'surgeEnd', kind: cur.kind, n: cur.i, sg: res, ...(win ? { team: win } : {}) });
  trackLead(c, s, at);
  if (win && bonus > 0) {
    const me = s.side[win];
    if (cur.kind === 'attack') hurt(c, s, other(win), bonus, at);
    else if (cur.kind === 'shield') {
      me.shield += bonus;
      me.bank.push({ seat: 0, ms: bonus });
    } else {
      me.ult += bonus;
      if (me.ult >= ULT_FULL && me.ultAt === null) warn(c, s, win, at);
    }
  }
  if (!s.result) g.next = surgeNext(c, g, at);
}
/** 事件中的作答：只算這一類、每人前 per 題（之後是加分題：答對只加個人星星）；兩隊做完的人數夠了就結算。 */
function surgeAnswer(c: PvpConfig, s: PvpState, a: PvpAction) {
  const cur = s.surge!.cur!;
  if (a.kind !== cur.kind) return;
  const key = String(a.seat);
  // 兩隊人數：送出時帶的兩隊人數（中途有人加入時，另一隊的作答也會更新人數）
  if (a.ws) for (const t of PVP_TEAMS) cur.w[t] = Math.max(1, a.ws[t] || 0);
  // 事件題跟著現在的隊伍算（老師在事件中換隊時記一筆 team 動作，題數、答對數一起搬；人數分母同一份）
  const mine = (cur.by[key] ||= { team: a.team, n: 0, ok: 0 });
  mine.team = a.team;
  if (mine.n >= c.surge!.per) {
    if (a.ok) mine.bonus = (mine.bonus || 0) + 1;
    if (surgeAllDone(c, cur)) endSurge(c, s, a.t);
    return;
  }
  mine.n++;
  const side = s.side[a.team];
  side.w = a.w;
  side.acted = true;
  cur.w[a.team] = Math.max(cur.w[a.team], a.w);
  const x = stat(s, a.seat, a.team);
  x.sn = (x.sn || 0) + 1;
  if (a.ok) {
    mine.ok++;
    x.sok = (x.sok || 0) + 1;
    x.score += PVP_KIND_SCORE[a.kind];
  }
  if (surgeAllDone(c, cur)) endSurge(c, s, a.t);
}
/** 這個座號在進行中的事件已經做完了嗎（伺服器擋抽題用）。 */
export function pvpSurgeLeft(c: PvpConfig, s: PvpState, seat: number): number {
  const cur = s.surge?.cur;
  if (!cur || !c.surge) return 0;
  return Math.max(0, c.surge.per - (cur.by[String(seat)]?.n || 0));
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
export function pvpFinal(c: PvpConfig, s: Pick<PvpState, 'surge'>, t: number) {
  return !s.surge?.cur && t >= pvpLimit(c, s) - c.finalMs;
}
/**
 * 結束時間（開始後第幾毫秒）：限時＋已經結束的突發事件時間（事件中計時暫停）。
 * 進行中的事件還沒算進去（事件結束時才加上）。
 */
export function pvpLimit(c: PvpConfig, s: Pick<PvpState, 'surge'>) {
  return c.seconds * 1000 + (s.surge?.paused || 0);
}
/** 這一場最晚在第幾毫秒結束（突發事件每次都拖到最長）：伺服器重算已結束場次用。 */
export function pvpMaxMs(c: PvpConfig) {
  return c.seconds * 1000 + (c.surge ? c.surge.pct.reduce((n, _, i) => n + pvpSurgeMax(c, PVP_SURGE_KINDS[i % PVP_SURGE_KINDS.length]), 0) : 0);
}
/** 這一類突發事件最長幾毫秒。 */
export function pvpSurgeMax(c: PvpConfig, kind: PvpKind) {
  return c.surge?.maxBy?.[kind] ?? c.surge?.max ?? 0;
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
/** 大招落下時先打碎多少護盾（和 landUlt 同一個取整）。 */
export function pvpShatterMs(c: PvpConfig, shieldMs: number) {
  return Math.round((shieldMs * c.shatter) / 100 / 100) * 100;
}
/** 現在的護盾遇到大招能擋幾 %（先碎盾再算；大螢幕顯示用，和結算一致）。 */
export function pvpUltBlockNow(c: PvpConfig, shieldMs: number) {
  return pvpUltBlock(c, Math.max(0, shieldMs - pvpShatterMs(c, shieldMs)));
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
  finish(s, pvpLimit(c, s), Math.abs(r - b) < 0.5 ? 'draw' : r > b ? 'red' : 'blue', 'timeout');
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
  side.hp = Math.max(0, fix(side.hp - n));
  if (!side.low && side.hp > 0 && side.hp < (c.hp * c.low) / 100) {
    side.low = true;
    push(s, { t, k: 'low', team });
  }
  trackLead(c, s, t);
  if (side.hp <= 0) finish(s, t, other(team), 'win');
}
/** 下一個依時間發生的事（護盾流失、大招落下、決戰時刻、突發事件開始／結束）在第幾毫秒。事件中只等事件結束。 */
function nextTime(c: PvpConfig, s: PvpState) {
  const g = s.surge;
  if (g?.cur) return g.cur.end;
  return Math.min(s.nextDecay, s.side.red.ultAt ?? Infinity, s.side.blue.ultAt ?? Infinity, s.final ? Infinity : pvpLimit(c, s) - c.finalMs, g?.next ?? Infinity);
}
/** 大招落下：先打碎對方 shatter%（40%）護盾，剩下的每 3 秒擋一成。 */
function landUlt(c: PvpConfig, s: PvpState, team: PvpTeam, at: number) {
  const me = s.side[team],
    foe = s.side[other(team)];
  const broke = pvpShatterMs(c, foe.shield);
  breakShield(foe, broke);
  const blockPct = pvpUltBlock(c, foe.shield);
  const fin = pvpFinal(c, s, at) ? c.finalX / 100 : 1;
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
  if (!s.result && me.ult >= ULT_FULL) warn(c, s, team, at);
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
  while (!s.result) {
    const g = s.surge;
    // 突發事件中：只等事件結束（計時暫停，結束時間往後延）
    if (g?.cur) {
      if (g.cur.end > to) break;
      s.t = g.cur.end;
      endSurge(c, s, g.cur.end);
      continue;
    }
    const limit = pvpLimit(c, s);
    const at = Math.min(nextTime(c, s), limit);
    if (at > to) break;
    s.t = at;
    // 同一毫秒先處理大招落下（時間到的那一刻落下的大招也算）
    if (s.side.red.ultAt === at || s.side.blue.ultAt === at) {
      // 兩隊同時落下：紅隊先（固定順序，各裝置一樣）
      for (const team of PVP_TEAMS) if (!s.result && s.side[team].ultAt === at) landUlt(c, s, team, at);
      continue;
    }
    if (g && g.next === at && at < limit - c.finalMs) {
      startSurge(c, s, at);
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
  if (!s.result) s.t = Math.max(s.t, s.surge?.cur ? to : Math.min(to, pvpLimit(c, s)));
  return s;
}

/** 一個動作（時間要先推到 a.t）。 */
export function pvpAct(c: PvpConfig, s: PvpState, a: PvpAction): PvpState {
  pvpAdvance(c, s, a.t);
  if (s.result) return s;
  // 最新的兩隊人數：帶 ws 的動作整份更新；之後一般動作的 w 是自己隊伍當下的人數
  if (a.ws) s.ws = { red: a.ws.red || 0, blue: a.ws.blue || 0 };
  else if (s.ws && a.op !== 'surge') s.ws[a.team] = a.w;
  if (a.op === 'surge') {
    const at = pvpSurgeEarly(c, s, a.t);
    if (at !== null) s.surge!.next = at;
    return s;
  }
  if (a.op === 'team') {
    // 換隊、中途加入：兩隊人數更新（事件開始時的人數用）；事件中這個人的事件題跟著搬
    const cur = s.surge?.cur;
    if (a.ws && !cur)
      for (const t of PVP_TEAMS)
        if (a.ws[t] > 0) {
          s.side[t].w = a.ws[t];
          s.side[t].acted = true;
        }
    if (cur) {
      if (a.ws) for (const t of PVP_TEAMS) cur.w[t] = Math.max(1, a.ws[t] || 0);
      const mine = cur.by[String(a.seat)];
      if (mine) mine.team = a.team;
      if (surgeAllDone(c, cur)) endSurge(c, s, a.t);
    }
    return s;
  }
  if (s.surge?.cur && !a.pre) {
    // 突發事件中：一般戰鬥暫停（號令不算），只算這一類的作答
    if (!a.op) surgeAnswer(c, s, a);
    return s;
  }
  // a.pre：事件開始前就拿到的題目，事件中才送出 → 照一般招式算（傷害、護盾、大招能量立刻生效）。
  // 事件中戰鬥時間停在事件開始那一刻：照那一刻算（大招預告、號令、疲勞都和其他招式同一個時鐘，結算後不會多等）
  if (s.surge?.cur && a.pre) a = { ...a, t: s.surge.cur.at };
  const me = s.side[a.team],
    foe = s.side[other(a.team)];
  const x = stat(s, a.seat, a.team);
  const k = pvpScale(c, a.w);
  me.w = a.w;
  me.acted = true;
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
    if (foe.ult >= ULT_FULL && foe.ultAt === null) warn(c, s, other(a.team), a.t);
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
    const fin = pvpFinal(c, s, a.t) ? c.finalX / 100 : 1;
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
    if (me.ult >= ULT_FULL && me.ultAt === null) warn(c, s, a.team, a.t);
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
  const g = s.surge;
  if (g?.cur && !s.result) {
    const k = g.cur.kind;
    return [{ text: `突發事件「${PVP_SURGE_NAME[k]}」：全員只做${PVP_KIND_LEVEL[k]}題，每人算 ${c.surge?.per ?? 2} 題（最多 ${sec(g.cur.end - t)} 秒）`, flash: [k], level: 'danger' }];
  }
  if (g && g.next !== null && c.surge && g.next > t && g.next - t <= c.surge.warn && !s.result) {
    const k = PVP_SURGE_KINDS[g.count % PVP_SURGE_KINDS.length];
    out.push({ text: `${sec(g.next - t)} 秒後突發事件「${PVP_SURGE_NAME[k]}」：準備做${PVP_KIND_LEVEL[k]}題！`, flash: [], level: 'warn' });
  }
  if (foe.ultAt !== null) {
    const left = sec(foe.ultAt - t);
    out.push({ text: `敵方大招 ${left} 秒後落下，我方護盾只剩 ${sec(me.shield)} 秒${foe.ultCut ? `（已削弱 ${Math.round(foe.ultCut)}%）` : ''}`, flash: ['shield', 'attack'], level: 'danger' });
  } else if (foe.ult >= 70) out.push({ text: `敵方大招快蓄滿（${Math.round(foe.ult)}%），先存護盾`, flash: ['shield'], level: 'warn' });
  // 隊長號令（作答中也看得到：號令的發光只在選招畫面）
  const order = pvpOrderLive(c, me, t);
  if (order) out.push({ text: `📣 隊長號令「${PVP_ORDER_NAME[order]}」：做${PVP_KIND_NAME[order]}效果 +${c.order.boost}%（${sec(me.orderAt! + c.order.ms - t)} 秒）`, flash: [order], level: 'info' });
  if (me.ultAt !== null) out.push({ text: `我方大招 ${sec(me.ultAt - t)} 秒後落下${me.ultCut ? `，被削弱 ${Math.round(me.ultCut)}%` : ''}`, flash: [], level: 'info' });
  if (foe.shield >= 8000) out.push({ text: `敵方護盾還有 ${sec(foe.shield)} 秒，普攻打不進去，改蓄大招`, flash: ['ultimate'], level: 'warn' });
  else if (foe.shield === 0 && foe.ultAt === null && me.ultAt === null && out.length === 0) out.push({ text: '敵方沒有護盾，普攻直接打到城堡！', flash: ['attack'], level: 'info' });
  if (pvpFinal(c, s, t) && !s.result) out.unshift({ text: '決戰時刻！最後 60 秒傷害 ×1.5', flash: [], level: 'danger' });
  if (me.low && me.hp < (c.hp * c.low) / 100 && !s.result) out.push({ text: `背水一戰：大招能量 ×${1 + c.lowGauge / 100}`, flash: ['ultimate'], level: 'warn' });
  return out;
}

/**
 * 白話說明（老師 12/11：「學生會搞不懂各種效果是什麼，要邊玩邊顯示」）：依當下戰況挑最相關的一句「為什麼」。
 * 和 pvpAlerts 不同：警示說「發生了什麼」，這裡說「這個效果是什麼、該怎麼做」。沒有特別狀況就輪流介紹三招（每 12 秒換一句）。
 */
export function pvpExplain(c: PvpConfig, s: PvpState, team: PvpTeam, t: number): string {
  const me = s.side[team],
    foe = s.side[other(team)];
  if (s.result) return '';
  const sec = (ms: number) => Math.max(0, Math.round(ms / 1000));
  if (s.surge?.cur) return `突發事件：兩隊比答對率，答對率越高補越多血（最多補 ${c.surge?.heal ?? 20}%），贏的一隊還有加碼`;
  if (foe.ultAt !== null) return `敵方大招要落下了：多補護盾能減少傷害（每 ${sec(c.blockStep)} 秒護盾擋 ${c.blockPer}%），多打普攻能削弱它（每下 −${c.cutPer}%）`;
  if (me.ultAt !== null) return `我方大招預告中：落下時先打碎對方 ${c.shatter}% 護盾，再打城堡`;
  if (!me.shield && foe.ult >= 50) return '我方沒有護盾：敵方的普攻和大招都會直接打到城堡，快做理解題補盾';
  const form = pvpFormation(me, t);
  const n = form.attack + form.shield + form.ultimate;
  if (n >= 3 && form.attack / n < 0.2 && foe.shield >= 4000) return '我方普攻太少：對方護盾會一直累積，我們的普攻要先磨掉護盾才打得到城堡';
  if (foe.shield >= 8000) return `敵方護盾很厚：普攻會先被護盾吃掉；蓄大招，大招會打碎 ${c.shatter}% 護盾`;
  const tired = PVP_KINDS.find((k) => pvpFatigue(c, me, k, t, me.w) < 0.9);
  if (tired) return `同一招做太多，${PVP_KIND_NAME[tired]}的威力會變差：換另一招效果比較好`;
  if (me.hp < (c.hp * c.low) / 100) return `背水一戰：血量低於一半，我方大招能量 ×${1 + c.lowGauge / 100}，多做應用題有機會翻盤`;
  const basics = [
    `普攻（記憶題）：直接打對方城堡；對方有護盾時先扣護盾`,
    `護盾（理解題）：每題存 ${sec(c.shieldMs)} 秒，能完全擋下普攻；大招打來只能擋一部分`,
    `大招（應用題）：能量滿 100% 預告 ${sec(c.warnMs)} 秒後落下，打碎對方 ${c.shatter}% 護盾再打城堡`,
  ];
  return basics[Math.floor(Math.max(0, t) / 12_000) % basics.length];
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
  /** 突發事件 2 題全對的次數（名字旁的星星）、加分題答對數（✨）與挑戰成功次數。 */
  stars: number;
  bonus?: number;
  challenge: number;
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
    rows.push({ seat: Number(seat), team: x.team, ...r, stars: x.stars || 0, ...(x.bonus ? { bonus: x.bonus } : {}), challenge: x.challenge || 0 });
  }
  return rows.sort((a, b) => b.main - a.main || b.sub - a.sub || a.seat - b.seat).slice(0, top);
}
