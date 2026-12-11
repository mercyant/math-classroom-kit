// 紅藍魔王對決的畫面：老師大螢幕（兩座城堡、血量／護盾／大招、陣型條、號令、突發事件、三種角色排行榜、結算）、
// 老師控制區、學生作答卡（選角色、選招、作答、隊長號令與署名、戰況警示）。
// 戰況由 shared/raid-pvp.ts 依時間推算：伺服器給「某一刻」的戰況，各裝置每 0.25 秒往前推。
// 課堂的對決（PvpView）和十字交乘對決（src/cross-live.ts）都用這裡的大螢幕、排行榜與戰況列，只是題目不同。
import './raid-pvp.css';
import { pvpFx } from './raid-pvp-fx';
import type { PvpResult, PvpView } from '../shared/types';
import {
  PVP_BOARDS,
  PVP_BOARD_NAME,
  PVP_KINDS,
  PVP_KIND_LEVEL,
  PVP_KIND_NAME,
  PVP_ORDER_NAME,
  PVP_ROLES,
  PVP_ROLE_KIND,
  PVP_ROLE_NAME,
  PVP_ROLE_TIP,
  PVP_ROLE_COOL_MS,
  PVP_SURGE_BONUS,
  PVP_SURGE_KINDS,
  PVP_SURGE_NAME,
  PVP_TEAMS,
  PVP_TEAM_NAME,
  pvpAdvance,
  pvpSurgeDone,
  pvpAlerts,
  pvpFatigue,
  pvpFinal,
  pvpFormation,
  pvpHpPct,
  pvpLimit,
  pvpOrderLive,
  pvpOrderReady,
  pvpOther,
  pvpUltBlockNow,
  pvpExplain,
  type PvpBoard,
  type PvpConfig,
  type PvpEvent,
  type PvpKind,
  type PvpRankRow,
  type PvpRole,
  type PvpState,
  type PvpSurgeRun,
  type PvpTeam,
} from '../shared/raid-pvp';

export interface PvpHelpers {
  esc(s: string): string;
  md(s: string): string;
  btn(label: string, action: string, cls?: string, icon?: string, attrs?: string): string;
  icon(name: string): string;
  figure(svg: string | undefined): string;
  serverTime(): number;
  route(): number;
}
let H: PvpHelpers;
export function initPvpUi(h: PvpHelpers) {
  H = h;
}

/**
 * 大螢幕與排行榜要的資料（課堂的對決、十字交乘對決共用）。
 * elapsed：開始後第幾毫秒（十字交乘有暫停，自己算）；state 是伺服器那一刻的戰況。
 */
export interface PvpLive {
  id: string;
  title: string;
  config: PvpConfig;
  state: PvpState;
  startedAt: number;
  endedAt?: number;
  sign: Partial<Record<PvpTeam, string>>;
  teams: Record<string, PvpTeam>;
  roles: Record<string, PvpRole>;
  size: Record<PvpTeam, number>;
  captain: Record<PvpTeam, number | null>;
  captainNext: number;
  ranks: Record<PvpBoard, PvpRankRow[]>;
  results?: PvpResult[];
  elapsed(now: number): number;
  /** 三類招式的說法（課堂：記憶／理解／應用；十字交乘：L1／L2／L3）。 */
  level?: Record<PvpKind, string>;
}
export function pvpLiveOf(v: PvpView): PvpLive {
  const r = v.run;
  return {
    id: r.id,
    title: v.title,
    config: r.config,
    state: v.state,
    startedAt: r.startedAt,
    ...(r.endedAt ? { endedAt: r.endedAt } : {}),
    sign: r.sign,
    teams: r.teams,
    roles: v.roles,
    size: v.size,
    captain: v.captain,
    captainNext: v.captainNext,
    ranks: v.ranks,
    ...(v.results ? { results: v.results } : {}),
    elapsed: (now) => Math.min(now, r.endedAt ?? Infinity) - r.startedAt,
  };
}

/* ───────── 戰況：伺服器那一刻往前推到現在（同一份 state 只複製一次，之後原地往前推） ───────── */
const cache = new WeakMap<PvpState, PvpState>();
export function pvpNow(l: PvpLive, now: number): PvpState {
  const to = Math.max(0, l.elapsed(now));
  let s = cache.get(l.state);
  if (!s || s.t > to) {
    s = structuredClone(l.state);
    cache.set(l.state, s);
  }
  return pvpAdvance(l.config, s, Math.max(to, s.t));
}
export function pvpPhase(l: PvpLive, s: PvpState, now: number): 'pre' | 'on' | 'over' {
  if (l.endedAt || s.result) return 'over';
  return l.elapsed(now) < 0 ? 'pre' : 'on';
}
const levelOf = (l: Pick<PvpLive, 'level'>, k: PvpKind) => (l.level || PVP_KIND_LEVEL)[k];
/** 突發事件的名稱：記憶大考驗（課堂）、L1 大考驗（十字交乘）。 */
export const surgeName = (l: Pick<PvpLive, 'level'>, k: PvpKind) => (l.level ? `${levelOf(l, k)} 大考驗` : PVP_SURGE_NAME[k]);
const mmss = (ms: number) => {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
const pct = (a: number, b: number) => `${Math.max(0, Math.min(100, (a / Math.max(1, b)) * 100)).toFixed(1)}%`;
/** 對戰剩下的時間（突發事件中計時暫停）。 */
export function pvpLeft(l: PvpLive, s: PvpState) {
  const cur = s.surge?.cur;
  return pvpLimit(l.config, s) - (cur ? cur.at : s.t);
}

/* ───────── 美術：六個角色（兩隊不同圖案）、城堡 ───────── */
const TEAM_COLOR: Record<PvpTeam, { main: string; dark: string; light: string }> = {
  red: { main: '#e5484d', dark: '#9f1d22', light: '#ffd1c2' },
  blue: { main: '#2f80ed', dark: '#173f86', light: '#cfe6ff' },
};
/** 角色的 SVG（viewBox 0 0 64 64）：紅隊火焰系、藍隊冰霜系。 */
const ROLE_ART: Record<PvpTeam, Record<PvpRole, string>> = {
  red: {
    // 熔岩重盾兵：大盾＋熔岩裂紋
    guard: `<path d="M32 6 54 14v18c0 14-10 22-22 27C20 54 10 46 10 32V14Z" fill="#7a1c12"/><path d="M32 11 49 17v15c0 11-8 18-17 22-9-4-17-11-17-22V17Z" fill="#e5484d"/><path d="M24 20l6 9-5 7 8 9M40 22l-6 8 6 6-4 8" stroke="#ffb020" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="32" cy="30" r="4" fill="#ffd36b"/>`,
    // 火羽射手：弓＋火焰羽箭
    archer: `<path d="M18 8c14 8 14 40 0 48" stroke="#7a1c12" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M18 8v48" stroke="#ffd1c2" stroke-width="1.6"/><path d="M14 32h38" stroke="#5b2a10" stroke-width="3"/><path d="M52 32l-8-5v10Z" fill="#e5484d"/><path d="M14 32c-4-6 0-10 3-12 0 4 3 5 3 8 2-3 1-6 4-8 1 5 1 9-2 12Z" fill="#ffb020"/><path d="M15 32c-2-3 0-5 2-6 0 2 2 3 2 5" fill="#ffe08a"/>`,
    // 爆焰術士：法杖＋火球
    caster: `<path d="M24 58 36 22" stroke="#5b2a10" stroke-width="5" stroke-linecap="round"/><circle cx="38" cy="16" r="11" fill="#e5484d"/><path d="M38 4c5 5 9 8 9 13a9 9 0 0 1-18 0c0-3 2-6 4-8 0 3 2 5 4 5-1-4 0-7 1-10Z" fill="#ffb020"/><circle cx="38" cy="18" r="4" fill="#fff3c4"/><path d="M14 40l4 2-2 4 4-1 1 4 2-4" stroke="#ffb020" stroke-width="2" fill="none"/>`,
  },
  blue: {
    // 冰晶守衛：六角冰晶盾
    guard: `<path d="M32 5 54 18v28L32 59 10 46V18Z" fill="#173f86"/><path d="M32 11 49 21v22L32 53 15 43V21Z" fill="#2f80ed"/><path d="M32 16v32M20 24l24 16M44 24 20 40" stroke="#cfe6ff" stroke-width="2.4" stroke-linecap="round"/><circle cx="32" cy="32" r="4" fill="#fff"/>`,
    // 霜狼獵人：狼頭＋冰箭
    archer: `<path d="M12 18 22 8l6 10h8l6-10 10 10-4 14c-2 9-8 16-16 18-8-2-14-9-16-18Z" fill="#2f80ed"/><path d="M22 28l5 3M42 28l-5 3" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M28 40l4 4 4-4" fill="#173f86"/><path d="M6 58 58 50" stroke="#cfe6ff" stroke-width="3"/><path d="M58 50l-9-4 2 7Z" fill="#cfe6ff"/>`,
    // 極光術士：法杖＋極光星
    caster: `<path d="M24 58 36 22" stroke="#173f86" stroke-width="5" stroke-linecap="round"/><path d="M38 4l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="#9ff3ff"/><circle cx="38" cy="15" r="3" fill="#fff"/><path d="M8 34c8-6 16 4 24-2s14 2 24-4" stroke="#7b61ff" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M8 42c8-6 16 4 24-2s14 2 24-4" stroke="#12a39a" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  },
};
export function pvpRoleSvg(team: PvpTeam, role: PvpRole, cls = '') {
  return `<svg class="pvp-role-svg ${cls}" viewBox="0 0 64 64" aria-hidden="true">${ROLE_ART[team][role]}</svg>`;
}
function castleSvg(team: PvpTeam) {
  const c = TEAM_COLOR[team];
  return `<svg class="pvp-castle-svg" viewBox="0 0 200 110" aria-hidden="true"><path d="M20 110V46h18v-12h14v12h18V30h16v-10h28v10h16v16h18v-12h14v12h18v64Z" fill="${c.dark}"/><path d="M28 110V54h160v56Z" fill="${c.main}" opacity=".85"/><path d="M88 110V82a12 12 0 0 1 24 0v28Z" fill="#1d1d2e"/><path d="M100 20V2" stroke="${c.dark}" stroke-width="3"/><path d="M100 3l18 6-18 6Z" fill="${c.light}"/>${team === 'red' ? '<path d="M40 70c4-8 10-6 8-14 6 4 8 10 4 16Z M150 72c4-8 10-6 8-14 6 4 8 10 4 16Z" fill="#ffb020"/>' : '<path d="M44 62l4 10 4-10M154 62l4 10 4-10" stroke="#cfe6ff" stroke-width="3" fill="none"/>'}</svg>`;
}

/* ───────── 戰況文字 ───────── */
function seatText(e: PvpEvent) {
  return e.seat ? `${e.seat} 號` : '';
}
export function pvpEventText(e: PvpEvent, l: Pick<PvpLive, 'level'> & { config?: PvpConfig }): string {
  const team = e.team ? PVP_TEAM_NAME[e.team] : '';
  const eff = e.eff && e.eff < 1 ? `（疲乏 ${Math.round(e.eff * 100)}%）` : e.obey ? '（聽令 +20%）' : '';
  switch (e.k) {
    case 'atk':
      return `⚔ ${team} ${seatText(e)}普攻 −${Math.round((e.n || 0) * 10) / 10}${e.cut ? `，削弱敵方大招 ${e.cut}%` : ''}${eff}`;
    case 'block':
      return `🛡 ${team} ${seatText(e)}的普攻被護盾擋下`;
    case 'shield':
      return `🛡 ${team} ${seatText(e)}存護盾（${Math.round((e.n || 0) / 100) / 10} 秒）${eff}`;
    case 'charge':
      return `✨ ${team} ${seatText(e)}蓄力（大招 ${e.n}%）${eff}`;
    case 'warn':
      return `⚠ ${team}大招預告！${(e.n || 0) / 1000} 秒後落下（合擊 ×${e.x}）`;
    case 'ult':
      return `💥 ${team}大招命中 −${e.n}${e.broke ? `，打碎護盾 ${Math.round(e.broke / 1000)} 秒` : ''}${e.blockPct ? `，護盾擋下 ${e.blockPct}%` : ''}${e.cut ? `，被削弱 ${e.cut}%` : ''}`;
    case 'wrong':
      return `✗ ${team} ${seatText(e)}答錯，敵方大招 +`;
    case 'order':
      return `📣 ${team}隊長號令：${PVP_ORDER_NAME[e.kind!]}`;
    case 'low':
      return `🔥 ${team}背水一戰！大招能量 ×${l.config ? 1 + l.config.lowGauge / 100 : 4}`;
    case 'final':
      return '⏳ 決戰時刻！最後 60 秒傷害 ×1.5';
    case 'surge':
      return `🌀 突發事件「${surgeName(l, e.kind!)}」：全員只做${levelOf(l, e.kind!)}題！`;
    case 'surgeEnd': {
      const g = e.sg!;
      return `🌀 事件結算：補血 紅 +${Math.round(g.heal.red)}・藍 +${Math.round(g.heal.blue)}${g.win ? `，${PVP_TEAM_NAME[g.win]}答對率高，${PVP_SURGE_BONUS[g.kind]}` : '，答對率相近，平手'}`;
    }
    case 'win':
      return `🏆 ${team}攻破敵方城堡！`;
    case 'timeout':
      return e.team ? `🏆 時間到，${team}剩餘血量較多` : '時間到，平手';
  }
}

/* ───────── 排行榜（兩隊合排，每榜前 5） ───────── */
const BOARD_ICON: Record<PvpBoard, PvpRole> = { guard: 'guard', archer: 'archer', caster: 'caster' };
function rankValue(b: PvpBoard, r: PvpRankRow, l: Pick<PvpLive, 'level'>) {
  if (b === 'guard') return `<b>${r.main}</b> 秒<small>擋下 ${r.sub}</small>`;
  if (b === 'archer') return `<b>${r.main}</b> 傷害<small>${levelOf(l, 'attack')}答對 ${r.sub}</small>`;
  // 累計的大招能量用「幾發」表示（100% 能量＝1 發），不寫成看不懂的 1271%
  return `<b>${(Math.round(r.main / 10) / 10).toFixed(1)}</b> 發能量<small>大招 ${r.sub} 次</small>`;
}
export function pvpRanksHtml(l: Pick<PvpLive, 'ranks' | 'roles' | 'level'>, cls = ''): string {
  return `<div class="pvp-ranks ${cls}" data-testid="pvp-ranks">${PVP_BOARDS.map((b) => {
    // 0 不顯示（0 傷害、0 秒會讓還沒得分的同學難堪）
    const rows = (l.ranks[b] || []).filter((r) => r.main > 0);
    return `<section class="pvp-rank" data-testid="pvp-rank-${b}"><h3>${pvpRoleSvg('red', BOARD_ICON[b], 'tiny')}${PVP_BOARD_NAME[b]}${pvpRoleSvg('blue', BOARD_ICON[b], 'tiny')}</h3><ol>${
      rows.length
        ? rows
            .map((r, i) => {
              const role = l.roles[String(r.seat)] || BOARD_ICON[b];
              const stars = r.stars ? `<span class="pvp-stars" title="突發事件 2 題全對 ${r.stars} 次">${r.stars > 2 ? `★×${r.stars}` : '★'.repeat(r.stars)}</span>` : '';
              return `<li class="t-${r.team}"><span class="pvp-rk">${i + 1}</span>${pvpRoleSvg(r.team, role, 'tiny')}<span class="pvp-who"><b>${r.seat} 號</b>${stars}${r.bonus ? `<span class="pvp-bonus" title="加分題答對 ${r.bonus} 題">✨${r.bonus}</span>` : ''}${r.challenge ? `<i class="pvp-chal" title="挑戰成功 ${r.challenge} 次：突發事件做的是自己平常最少做的一類，而且答對">🎯${r.challenge > 1 ? r.challenge : ''}</i>` : ''}</span><span class="pvp-val">${rankValue(b, r, l)}</span></li>`;
            })
            .join('')
        : '<li class="pvp-empty">還沒有人上榜</li>'
    }</ol></section>`;
  }).join('')}<p class="pvp-rank-key">★ 突發事件 2 題全對　✨ 加分題答對　🎯 挑戰成功（做自己平常最少做的一類也答對）　術者榜：蓄滿一次大招＝1 發能量</p></div>`;
}

/* ───────── 大螢幕 ───────── */
function roleCount(l: PvpLive, team: PvpTeam): Record<PvpRole, number> {
  const n = { guard: 0, archer: 0, caster: 0 };
  for (const [seat, role] of Object.entries(l.roles)) if (l.teams[seat] === team) n[role]++;
  return n;
}
function teamCol(l: PvpLive, s: PvpState, team: PvpTeam): string {
  const c = l.config,
    side = s.side[team],
    t = s.t;
  const cap = l.captain[team];
  const sign = l.sign[team];
  const order = pvpOrderLive(c, side, t);
  // 事件中戰鬥時間停在事件開始那一刻：陣型也照那一刻算（不會在事件中過期、結算後又跳回）
  const form = pvpFormation(side, s.surge?.cur && c.surge?.pause ? s.surge.cur.at : t);
  const fTotal = Math.max(1, form.attack + form.shield + form.ultimate);
  const counts = roleCount(l, team);
  const ultLine =
    side.ultAt !== null
      ? `<span class="pvp-warn" data-testid="pvp-warn-${team}">⚠ 大招 ${Math.max(0, Math.ceil((side.ultAt - (s.surge?.cur ? s.surge.cur.at : t)) / 1000))} 秒後落下（×${side.ultX}${side.ultCut ? `，被削 ${Math.round(side.ultCut)}%` : ''}）</span>`
      : `<span>💥 大招 ${Math.round(Math.min(100, side.ult))}%${side.ult > 100 ? `＋${Math.round(side.ult - 100)}` : ''}</span>`;
  return `<div class="pvp-team t-${team}" data-testid="pvp-team-${team}"><header><h2>${PVP_TEAM_NAME[team]}</h2><p class="pvp-sign" data-testid="pvp-sign-${team}">${cap ? `👑 隊長 ${cap} 號` : '隊長輪替中'}${sign ? `<b>「${H.esc(sign)}」</b>` : ''}</p><p class="pvp-size">${l.size[team]} 人${side.low && side.hp < (c.hp * c.low) / 100 ? '<i class="pvp-low">背水一戰</i>' : ''}</p></header><div class="pvp-castle" id="pvp-castle-${team}">${castleSvg(team)}<div class="pvp-shield-dome" style="opacity:${Math.min(0.85, side.shield / c.shieldMax + (side.shield ? 0.2 : 0)).toFixed(2)}"></div><div class="pvp-heroes">${PVP_ROLES.map((r) => `<figure title="${PVP_ROLE_NAME[team][r]}">${pvpRoleSvg(team, r)}<figcaption>${PVP_ROLE_NAME[team][r]}<b>${counts[r]}</b></figcaption></figure>`).join('')}</div></div><div class="pvp-bars"><div class="pvp-bar hp"><i style="width:${pct(side.hp, c.hp)}"></i><span>城堡 ${Math.ceil(side.hp)}（${pvpHpPct(c, s, team)}%）</span></div><div class="pvp-bar shield"><i style="width:${pct(side.shield, c.shieldMax)}"></i><span>🛡 護盾 ${Math.round(side.shield / 100) / 10} 秒${side.shield ? `・大招打來可擋 ${pvpUltBlockNow(c, side.shield)}%` : ''}</span></div><div class="pvp-bar ult ${side.ultAt !== null ? 'armed' : ''}"><i style="width:${pct(side.ultAt !== null ? 100 : side.ult, 100)}"></i>${ultLine}</div></div><div class="pvp-form" title="最近 30 秒的陣型"><span class="k-attack" style="flex:${form.attack || 0.001}">${PVP_KIND_NAME.attack} ${form.attack}</span><span class="k-shield" style="flex:${form.shield || 0.001}">${PVP_KIND_NAME.shield} ${form.shield}</span><span class="k-ultimate" style="flex:${form.ultimate || 0.001}">${PVP_KIND_NAME.ultimate} ${form.ultimate}</span>${fTotal === 1 && !form.attack && !form.shield && !form.ultimate ? '<em>陣型：等大家出招</em>' : ''}</div><p class="pvp-order ${order ? 'on' : ''}">${order ? `📣 ${PVP_ORDER_NAME[order]}（${Math.ceil((side.orderAt! + c.order.ms - t) / 1000)} 秒）` : '&nbsp;'}</p>${s.t > 0 && !s.result ? `<p class="pvp-explain board" data-testid="pvp-explain-${team}">💡 ${H.esc(pvpExplain(c, s, team, t))}</p>` : ''}</div>`;
}
/** 突發事件：預告、進行中（兩隊即時答對率與完成人數）、剛結算（8 秒內）。 */
function surgeHtml(l: PvpLive, s: PvpState): string {
  const g = s.surge,
    cfg = l.config.surge;
  if (!g || !cfg || s.result) return '';
  const t = s.t;
  if (g.cur) {
    const cur = g.cur;
    const p = pvpSurgeProgress(l.config, cur);
    const team = (tm: PvpTeam) => `<div class="t-${tm}" data-testid="pvp-surge-team-${tm}"><b>${p[tm].acc}%</b><small>答對 ${p[tm].ok}／${p[tm].total}・完成 ${p[tm].done}／${p[tm].w} 人（滿 ${p[tm].need} 人結算）</small></div>`;
    return `<div class="pvp-surge on" data-testid="pvp-surge"><h3>🌀 突發事件 ${cur.i}／${cfg.pct.length}：${surgeName(l, cur.kind)}</h3><p>戰鬥暫停！全員只做<b>${levelOf(l, cur.kind)}題</b>，每人算 ${cfg.per} 題・最多 <b data-testid="pvp-surge-left">${Math.max(0, Math.ceil((cur.end - t) / 1000))}</b> 秒</p><div class="pvp-surge-acc">${team('red')}${team('blue')}</div><small>兩隊都補血（答對率 × ${cfg.heal}%）；答對率高的一隊再加碼：${PVP_SURGE_BONUS[cur.kind]}</small></div>`;
  }
  const last = g.done.at(-1);
  if (last && t - last.end < 8000) {
    return `<div class="pvp-surge done" data-testid="pvp-surge-result"><h3>🌀 ${surgeName(l, last.kind)} 結算</h3><div class="pvp-surge-acc"><div class="t-red"><b>${last.acc.red}%</b><small>補血 +${Math.round(last.heal.red)}</small></div><div class="t-blue"><b>${last.acc.blue}%</b><small>補血 +${Math.round(last.heal.blue)}</small></div></div><p>${last.win ? `<b class="t-${last.win}">${PVP_TEAM_NAME[last.win]}</b>答對率較高：${PVP_SURGE_BONUS[last.kind]}！` : '兩隊答對率差距 5% 以內：平手，沒有加碼'}</p></div>`;
  }
  if (g.next !== null && g.next - t <= cfg.warn && g.next > t) {
    const k = PVP_SURGE_KINDS[g.count % PVP_SURGE_KINDS.length];
    return `<div class="pvp-surge soon" data-testid="pvp-surge-soon"><h3>🌀 <b>${Math.ceil((g.next - t) / 1000)}</b> 秒後突發事件</h3><p>「${surgeName(l, k)}」：全員只做${levelOf(l, k)}題</p></div>`;
  }
  return '';
}
function resultTitle(l: PvpLive, s: PvpState) {
  if (!s.result) return '對決結束（提前結束，不分勝負）';
  if (s.result === 'draw') return '平手！';
  return `${PVP_TEAM_NAME[s.result]}獲勝！`;
}
function boardInner(l: PvpLive, now: number): string {
  const s = pvpNow(l, now),
    phase = pvpPhase(l, s, now);
  const left = pvpLeft(l, s);
  const clock = phase === 'pre' ? `${Math.max(0, Math.ceil(-l.elapsed(now) / 1000))} 秒後開戰` : phase === 'over' ? '結束' : s.surge?.cur ? `${mmss(left)}（暫停）` : mmss(left);
  const log = s.log
    .filter((e) => !['charge', 'shield', 'wrong'].includes(e.k))
    // 國中生試玩：一直刷看不完，只留最近 3 行
    .slice(-3)
    .reverse()
    .map((e) => `<li class="${e.team ? `t-${e.team}` : ''}">${pvpEventText(e, l)}</li>`)
    .join('');
  const over =
    phase === 'over'
      ? `<div class="pvp-over ${s.result || 'ended'}" data-testid="pvp-result"><h2>${resultTitle(l, s)}</h2><p>${PVP_TEAMS.map((t) => `${PVP_TEAM_NAME[t]} 剩 ${pvpHpPct(l.config, s, t)}%`).join('・')}${s.surge?.done.length ? `・突發事件 ${s.surge.done.length} 次` : ''}</p>${pvpRanksHtml(l, 'wide')}${resultsTable(l)}</div>`
      : '';
  return `<header class="pvp-top"><strong>⚔ 紅藍魔王對決<small>${H.esc(l.title)}</small></strong><span class="pvp-clock" data-testid="pvp-clock">${clock}</span><span class="pvp-phase">${s.final ? '決戰時刻 ×1.5' : s.surge?.cur ? '突發事件中' : phase === 'pre' ? '倒數' : ''}</span></header><div class="pvp-field">${teamCol(l, s, 'red')}<div class="pvp-mid"><div class="pvp-vs">VS</div>${surgeHtml(l, s)}<ul class="pvp-log" data-testid="pvp-log">${log}</ul></div>${teamCol(l, s, 'blue')}</div>${phase === 'over' ? '' : pvpRanksHtml(l)}${over}`;
}
function resultsTable(l: PvpLive) {
  const res = l.results;
  if (!res) return '<p class="muted">結算中…</p>';
  if (!res.length) return '';
  return `<details class="pvp-table-wrap"><summary>全部成績（${res.length} 人）</summary><table class="pvp-table"><thead><tr><th></th><th>座號</th><th>隊伍</th><th>貢獻</th><th>答對</th><th>普攻</th><th>護盾</th><th>大招</th><th>★</th></tr></thead><tbody>${res
    .map(
      (r, i) =>
        `<tr class="t-${r.team}"><td>${i + 1}</td><td><b>${r.seat} 號</b></td><td>${PVP_TEAM_NAME[r.team]}</td><td>${r.score}</td><td>${r.correct}</td><td>${r.stats.ok.attack}/${r.stats.n.attack}</td><td>${r.stats.ok.shield}/${r.stats.n.shield}</td><td>${r.stats.ok.ultimate}/${r.stats.n.ultimate}</td><td>${r.stats.stars || 0}${r.stats.bonus ? `・✨${r.stats.bonus}` : ''}${r.stats.challenge ? '・挑戰' : ''}</td></tr>`,
    )
    .join('')}</tbody></table></details>`;
}
export function pvpBoardHtml(l: PvpLive): string {
  return `<section class="pvp-board" data-testid="pvp-board" data-run="${H.esc(l.id)}">${boardInner(l, H.serverTime())}</section>`;
}
const seen = new Map<string, number>();
/** 每 0.25 秒：只改有變的節點；新的大招命中讓城堡震動。 */
export function updatePvpBoard(host: HTMLElement, l: PvpLive, now: number, patch: (el: Element, html: string) => void) {
  let board = host.querySelector<HTMLElement>('[data-testid="pvp-board"]');
  if (!board || board.dataset.run !== l.id) {
    host.innerHTML = pvpBoardHtml(l);
    board = host.querySelector<HTMLElement>('[data-testid="pvp-board"]')!;
  }
  patch(board, boardInner(l, now));
  const s = pvpNow(l, now);
  board.classList.toggle('final', s.final && !s.result);
  board.classList.toggle('surge', !!s.surge?.cur);
  const last = seen.get(l.id) ?? s.seq;
  if (s.seq > last) {
    const fresh = s.log.slice(-(s.seq - last));
    for (const e of fresh) {
      if ((e.k === 'ult' || (e.k === 'surgeEnd' && e.sg?.win && e.kind === 'attack')) && e.team) shake(board, pvpOther(e.team));
      if (e.k === 'atk' && e.team) shake(board, pvpOther(e.team), 'tap');
    }
  }
  // 攻擊動畫（src/raid-pvp-fx.ts）：只演這一次新出現的事件，第一次畫面不重播
  pvpFx(host, board, s, l.config, s.seq > last ? s.log.slice(-Math.min(s.seq - last, s.log.length)) : []);
  seen.set(l.id, s.seq);
}
function shake(board: HTMLElement, team: PvpTeam, cls = 'hit') {
  const el = board.querySelector<HTMLElement>(`#pvp-castle-${team}`);
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/* ───────── 老師：控制區 ───────── */
export function pvpPanelHtml(v: PvpView | undefined, seconds: number): string {
  const head = `<header><strong>${H.icon('bolt')}紅藍魔王對決</strong></header>`;
  const setup = `<div class="tool-row"><label class="time-limit">${H.icon('clock')}<select id="pvp-seconds" aria-label="對決時間">${[300, 480, 600].map((x) => `<option value="${x}" ${seconds === x ? 'selected' : ''}>${x / 60} 分鐘</option>`).join('')}</select></label></div>`;
  if (!v) {
    return `${head}<p class="muted small-text">全班依學習紀錄的答對率蛇形分成<b>烈焰軍團</b>與<b>寒霜軍團</b>互打城堡。記憶題＝普攻、理解題＝護盾、應用題＝大招；同一類做太多效果會變差（最低 60%）。隊長每 2 分鐘自動輪替，可以下號令（聽令答對 +20%）和署名。每場 3 次<b>突發事件</b>（記憶→理解→應用）：戰鬥暫停、全員做同一類題，兩隊依答對率補血，答對率高的一隊拿加碼。最後 60 秒決戰時刻傷害 ×1.5。先把對方城堡打到 0 獲勝；時間到比剩餘血量。</p>${setup}<div class="tool-row">${H.btn('開始對決', 'pvp-start', 'primary', 'bolt', 'data-testid="pvp-start"')}</div>`;
  }
  const l = pvpLiveOf(v);
  const now = H.serverTime();
  const s = pvpNow(l, now),
    phase = pvpPhase(l, s, now);
  const status = phase === 'pre' ? '倒數中' : phase === 'on' ? (s.surge?.cur ? '突發事件中' : '對決中') : resultTitle(l, s);
  if (phase === 'over')
    return `${head}<p class="quiz-status" data-testid="pvp-status">${v.run.seconds / 60} 分鐘・${status}</p>${setup}<div class="tool-row">${H.btn('再戰一場', 'pvp-start', 'primary', 'bolt', 'data-testid="pvp-again"')}${H.btn('關閉', 'pvp-close', 'quiet', 'x', 'data-testid="pvp-close"')}</div>`;
  const g = s.surge;
  const surgeInfo = !g ? '' : g.cur ? '突發事件進行中' : g.next === null ? `突發事件 ${g.count} 次（已全部用完）` : `突發事件 ${g.count}／3・下一次約剩 ${mmss(g.next - Math.max(0, s.t))}`;
  return `${head}<p class="quiz-status" data-testid="pvp-status">${v.run.seconds / 60} 分鐘・${status}｜${surgeInfo}</p>${pvpTeamControlsHtml(v, s, phase === 'on', 'pvp', H.btn('提前結束', 'pvp-end', 'quiet danger', 'x', 'data-testid="pvp-end"'))}`;
}
/**
 * 老師的對決控制（課堂的紅藍魔王對決與十字交乘紅藍對決共用）：發動突發事件、換隊長、清除署名、點座號換隊。
 * prefix：data-action 的開頭（pvp-surge／xl-pvp-surge…）；extra：和「發動突發事件」同一排的按鈕。
 */
export function pvpTeamControlsHtml(v: PvpView, s: PvpState, on: boolean, prefix: string, extra = '') {
  const g = s.surge;
  const roster = (team: PvpTeam) =>
    `<div class="pvp-roster t-${team}"><b>${PVP_TEAM_NAME[team]}（${v.size[team]}）</b>${Object.entries(v.run.teams)
      .filter(([, t]) => t === team)
      .map(([seat]) => Number(seat))
      .sort((a, b) => a - b)
      .map((seat) => `<button type="button" class="chip" data-action="${prefix}-team" data-seat="${seat}" data-team="${pvpOther(team)}" title="換到${PVP_TEAM_NAME[pvpOther(team)]}" data-testid="pvp-move-${seat}">${seat}${v.captain[team] === seat ? '👑' : ''}</button>`)
      .join('')}</div>`;
  return `<div class="tool-row">${H.btn('發動突發事件', `${prefix}-surge`, 'secondary', 'spark', `data-testid="pvp-surge-btn" ${g && !g.cur && g.next !== null && on ? '' : 'disabled'}`)}${extra}</div><div class="tool-row">${PVP_TEAMS.map((t) => H.btn(`換${t === 'red' ? '紅' : '藍'}隊隊長`, `${prefix}-captain-next`, 'quiet', 'users', `data-team="${t}" data-testid="pvp-captain-${t}"`)).join('')}${H.btn('清除署名', `${prefix}-sign-clear`, 'quiet', 'x', `data-testid="pvp-sign-clear" ${v.run.sign.red || v.run.sign.blue ? '' : 'disabled'}`)}</div><p class="muted small-text">點座號可以換隊（👑＝現任隊長）：</p>${roster('red')}${roster('blue')}`;
}
export function pvpPanelKey(v: PvpView | undefined, now: number) {
  if (!v) return 'none';
  const l = pvpLiveOf(v);
  const s = pvpNow(l, now);
  const g = s.surge;
  return [v.run.id, pvpPhase(l, s, now), JSON.stringify(v.run.teams), JSON.stringify(v.captain), v.run.sign.red || '', v.run.sign.blue || '', g ? `${g.count}/${!!g.cur}/${g.next}/${Math.floor((g.next ?? 0) / 10000)}` : '', !!v.results].join('|');
}

/* ───────── 學生：作答卡 ───────── */
export interface PvpLocal {
  flash: string;
  /** flash 是哪一場的（換場後不顯示上一場的作答回饋）。 */
  flashRun?: string;
  sending: { run: string; route: number; q?: string; tok?: number; choice?: number } | null;
}
export const pvpLocal: PvpLocal = { flash: '', sending: null };
const flashOf = (v: PvpView) => (pvpLocal.flashRun === undefined || pvpLocal.flashRun === v.run.id ? pvpLocal.flash : '');
export function pvpBusy(v: PvpView) {
  const p = pvpLocal.sending;
  return !!p && p.run === v.run.id && p.route === H.route();
}
/** 突發事件的即時進度（大螢幕、學生的加分題畫面共用）：每隊答對、應答總題數、答對率、做完的人數、要幾個人做完才結算。 */
export function pvpSurgeProgress(c: PvpConfig, cur: PvpSurgeRun): Record<PvpTeam, { ok: number; total: number; acc: number; done: number; need: number; w: number }> {
  const per = c.surge?.per ?? 2;
  const { done, need } = pvpSurgeDone(c, cur);
  const out = {} as Record<PvpTeam, { ok: number; total: number; acc: number; done: number; need: number; w: number }>;
  for (const tm of PVP_TEAMS) {
    let ok = 0;
    for (const x of Object.values(cur.by)) if (x.team === tm) ok += x.ok;
    const w = Math.max(1, cur.w[tm]);
    out[tm] = { ok, total: w * per, acc: Math.round((ok / (w * per)) * 100), done: done[tm], need: need[tm], w };
  }
  return out;
}
/** 做完 2 題之後：已計分、現在做加分題賺星星；兩隊即時完成人數與答對率。 */
export function pvpSurgeBonusHtml(c: PvpConfig, cur: PvpSurgeRun, team: PvpTeam, seat: number): string {
  const p = pvpSurgeProgress(c, cur);
  const mine = cur.by[String(seat)];
  const per = c.surge?.per ?? 2;
  const row = (tm: PvpTeam) => `<div class="t-${tm}${tm === team ? ' mine' : ''}"><b>${PVP_TEAM_NAME[tm]}</b><span>完成 ${p[tm].done}／${p[tm].w} 人（滿 ${p[tm].need} 人結算）・答對率 ${p[tm].acc}%</span></div>`;
  return `<div class="pvp-surge-wait pvp-surge-bonus" data-testid="pvp-surge-done"><b>✓ 你的 ${per} 題已計分（答對 ${mine?.ok ?? 0} 題）</b><p>現在做<b>加分題</b>賺星星 ✨（只算你自己，不影響隊伍）${mine?.bonus ? `・已賺 ✨×${mine.bonus}` : ''}</p><div class="pvp-surge-prog" data-testid="pvp-surge-progress">${row('red')}${row('blue')}</div></div>`;
}
function myLeft(v: PvpView, s: PvpState, seat: number) {
  const cur = s.surge?.cur,
    per = v.run.config.surge?.per ?? 2;
  return cur ? Math.max(0, per - (cur.by[String(seat)]?.n || 0)) : 0;
}
/** 上方的戰況列（每 0.25 秒更新；行數固定，題目不會被推上推下）。 */
export function pvpMiniHtml(l: PvpLive, team: PvpTeam, now: number): string {
  const s = pvpNow(l, now),
    c = l.config;
  const me = s.side[team],
    foe = s.side[pvpOther(team)];
  const phaseNow = pvpPhase(l, s, now);
  const alerts = phaseNow === 'on' ? pvpAlerts(c, s, team, s.t).slice(0, 2) : [];
  const lines = [0, 1].map((i) => {
    const a = alerts[i];
    return `<span class="pvp-alert-line ${a ? a.level : 'idle'}" data-testid="pvp-alert-${i}">${a ? H.esc(a.text) : i === 0 ? `${levelOf(l, 'attack')}＝普攻・${levelOf(l, 'shield')}＝護盾・${levelOf(l, 'ultimate')}＝大招` : '&nbsp;'}</span>`;
  });
  return `<div class="pvp-mini-bars"><div class="pvp-bar hp small t-${team}"><i style="width:${pct(me.hp, c.hp)}"></i><span>我方 ${pvpHpPct(c, s, team)}%</span></div><div class="pvp-bar hp small t-${pvpOther(team)}"><i style="width:${pct(foe.hp, c.hp)}"></i><span>敵方 ${pvpHpPct(c, s, pvpOther(team))}%</span></div></div><div class="pvp-mini-info"><span>🛡 ${Math.round(me.shield / 1000)} 秒</span><span>💥 ${Math.round(Math.min(me.ult, 100))}%</span><span>敵大招 ${foe.ultAt !== null ? '⚠' : `${Math.round(Math.min(foe.ult, 100))}%`}</span><span>⏱ ${s.surge?.cur ? '暫停' : mmss(pvpLeft(l, s))}</span></div><div class="pvp-mini-alert">${lines.join('')}</div>${phaseNow === 'on' ? `<p class="pvp-explain" data-testid="pvp-explain">💡 ${H.esc(pvpExplain(c, s, team, s.t))}</p>` : ''}`;
}
/** 畫面上的題目：上一次突發事件中抽的（事件已經結算，送出也不算）就當作沒有，直接回到選招。 */
function liveQuestion(v: PvpView, s: { surge?: { done: { i: number }[] } | null }) {
  const q = v.mine?.question;
  return q && (q.sg === undefined || !s.surge?.done.some((d) => d.i === q.sg)) ? q : undefined;
}
/** 作答卡的主體會變的時候才重畫。 */
export function pvpCardKey(v: PvpView, seat: number, now: number) {
  const l = pvpLiveOf(v);
  const s = pvpNow(l, now),
    phase = pvpPhase(l, s, now);
  const m = v.mine && { ...v.mine, question: liveQuestion(v, s) };
  const lock = m?.lockUntil && m.lockUntil > now ? 'lock' : '';
  const team = m?.team;
  const choosing = !!team && !m?.question && !lock && phase === 'on';
  const effs = choosing ? PVP_KINDS.map((k) => Math.round(pvpFatigue(v.run.config, s.side[team!], k, s.t, s.side[team!].w) * 10)).join('') : '';
  const alerts = choosing ? pvpAlerts(v.run.config, s, team!, s.t).flatMap((a) => a.flash).join(',') : '';
  const order = team ? pvpOrderLive(v.run.config, s.side[team], s.t) || '' : '';
  const ready = team && m?.captain ? (pvpOrderReady(v.run.config, s.side[team]) <= s.t ? 'r' : 'w') : '';
  const roleReady = m?.roleAt && now - m.roleAt < PVP_ROLE_COOL_MS ? 'rc' : '';
  const cur = s.surge?.cur;
  // 做完 2 題（加分題畫面）：兩隊的完成人數與答對率一變就重畫
  const prog = cur && !m?.question && myLeft(v, s, seat) === 0 ? JSON.stringify([pvpSurgeProgress(v.run.config, cur), cur.by[String(seat)]?.bonus || 0]) : '';
  const surge = cur ? `${cur.i}:${myLeft(v, s, seat)}${prog}` : '';
  return [v.run.id, phase, team || '', m?.role || '', m?.question ? `${m.question.id}#${m.question.tok ?? ''}` : '', lock, flashOf(v), v.results ? 'r' : '', effs, alerts, order, m?.captain ? 'cap' : '', ready, roleReady, surge, pvpBusy(v) ? `s${pvpLocal.sending?.choice ?? ''}` : '', v.run.sign[team || 'red'] || ''].join('|');
}
export function pvpCardHtml(v: PvpView, seat: number, now: number): string {
  const l = pvpLiveOf(v);
  const s = pvpNow(l, now),
    phase = pvpPhase(l, s, now);
  const m = v.mine && { ...v.mine, question: liveQuestion(v, s) };
  if (!m) return `<section class="pvp-card" data-testid="pvp-card"><h2>⚔ 紅藍魔王對決</h2><p class="muted">選好角色就會分到隊伍。</p>${rolePicker(v, 'red')}</section>`;
  const team = m.team;
  const head = `<header class="pvp-card-head t-${team}"><span class="pvp-team-tag">${PVP_TEAM_NAME[team]}</span>${m.role ? `${pvpRoleSvg(team, m.role, 'tiny')}<b>${PVP_ROLE_NAME[team][m.role]}</b>` : ''}${m.captain && phase === 'on' ? '<span class="pvp-cap" data-testid="pvp-captain-badge">👑 隊長</span>' : ''}</header>`;
  const mini = `<div class="pvp-mini" id="pvp-mini">${pvpMiniHtml(l, team, now)}</div>`;
  let body = '';
  const cur = s.surge?.cur;
  if (phase === 'over') {
    const r = v.results?.[0];
    const mine = !v.results ? '<p class="muted" data-testid="pvp-settling">結算中…</p>' : r ? `<p>貢獻 <b>${r.score}</b> 分・答對 ${r.correct} 題（普攻 ${r.stats.ok.attack}、護盾 ${r.stats.ok.shield}、大招 ${r.stats.ok.ultimate}）${r.stats.stars ? `・★×${r.stats.stars}` : ''}${r.stats.bonus ? `・加分題 ✨×${r.stats.bonus}` : ''}${r.stats.challenge ? '・挑戰成功' : ''}</p>` : '<p class="muted">這一場你沒有作答。</p>';
    body = `<div class="pvp-end-card" data-testid="pvp-my-result"><h2>${s.result === team ? '🏆 我們贏了！' : s.result === 'draw' ? '平手！' : s.result ? '這次輸了，下次再拚！' : '對決結束'}</h2>${mine}${pvpRanksHtml(l, 'compact')}</div>`;
  } else if (!m.role) {
    body = rolePicker(v, team);
  } else if (phase === 'pre') {
    body = `<div class="pvp-wait">${pvpRoleSvg(team, m.role, 'big')}<p>你是${PVP_TEAM_NAME[team]}的<b>${PVP_ROLE_NAME[team][m.role]}</b>，<span data-pk-start="${v.run.startedAt}">${Math.max(0, Math.ceil((v.run.startedAt - now) / 1000))}</span> 秒後開戰！</p><p class="muted small-text">角色加成：${PVP_ROLE_TIP[m.role]}</p></div>${rolePicker(v, team, true)}`;
  } else if (m.lockUntil && m.lockUntil > now) {
    body = `${flashOf(v)}<div class="pvp-lock" data-testid="pvp-lock">✗ 答錯了，<b data-lock-until="${m.lockUntil}">${Math.ceil((m.lockUntil - now) / 1000)}</b> 秒後再出招。看懂解析，下一題再拚！</div>`;
  } else if (m.question) {
    const q = m.question;
    body = `<div class="pvp-q-head"><span class="pvp-kind k-${q.kind}">${levelOf(l, q.kind)}・${PVP_KIND_NAME[q.kind]}</span>${cur ? (q.sg === undefined ? `<span class="pvp-surge-tag carry" data-testid="pvp-carry">突發事件開始了！先把這題做完（照一般${PVP_KIND_NAME[q.kind]}算），再做${levelOf(l, cur.kind)}題</span>` : `<span class="pvp-surge-tag">${myLeft(v, s, seat) ? `突發事件・還有 ${myLeft(v, s, seat)} 題` : '加分題・答對只加你的星星 ✨'}</span>`) : ''}</div><div class="quiz-stem">${H.md(q.stem)}</div>${H.figure(q.figure)}<div class="quiz-options">${q.options
      .map((o, i) => {
        const on = pvpLocal.sending?.q === q.id && pvpLocal.sending.choice === i;
        return `<button type="button" class="answer-option ${on ? 'selected' : ''}" data-action="pvp-answer" data-choice="${i}" data-tok="${q.tok ?? ''}" data-testid="pvp-option-${i}" aria-pressed="${on}" ${pvpBusy(v) ? 'disabled' : ''}><span class="option-letter">${String.fromCharCode(65 + i)}</span><span>${H.md(o)}</span></button>`;
      })
      .join('')}</div>`;
  } else if (cur && myLeft(v, s, seat) === 0) {
    body = `${flashOf(v)}${pvpSurgeBonusHtml(v.run.config, cur, team, seat)}<h3 class="pvp-h">加分題</h3>${movesHtml(v, l, s, team, m.role, 'pvp-draw', true)}`;
  } else {
    body = `${flashOf(v)}${cur ? `<div class="pvp-surge-banner" data-testid="pvp-surge-banner">🌀 突發事件「${surgeName(l, cur.kind)}」：全員只做${levelOf(l, cur.kind)}題，你還有 <b>${myLeft(v, s, seat)}</b> 題</div>` : ''}<h3 class="pvp-h">選下一招</h3>${movesHtml(v, l, s, team, m.role)}${cur ? '' : rolePicker(v, team, true)}`;
  }
  const captain = m.captain && phase === 'on' ? captainHtml(v, s, team) : '';
  return `<section class="pvp-card t-${team} ${cur ? 'surge' : ''}" data-testid="pvp-card">${head}${mini}<div class="pvp-body">${body}</div>${captain}</section>`;
}
/** 選招：效果（疲乏、聽令）、號令發光、警示閃爍；突發事件中只有那一類能按。 */
export function movesHtml(v: Pick<PvpView, 'run'>, l: Pick<PvpLive, 'level'>, s: PvpState, team: PvpTeam, role: PvpRole | undefined, action = 'pvp-draw', bonus = false) {
  const c = v.run.config,
    side = s.side[team];
  const order = pvpOrderLive(c, side, s.t);
  const flash = new Set(pvpAlerts(c, s, team, s.t).flatMap((a) => a.flash));
  const cur = s.surge?.cur;
  return `<div class="pvp-moves">${PVP_KINDS.map((k) => {
    const e = cur ? 1 : pvpFatigue(c, side, k, s.t, side.w) * (order === k ? 1 + c.order.boost / 100 : 1);
    const off = !!cur && cur.kind !== k;
    const passive = role && PVP_ROLE_KIND[role] === k ? '<i class="pvp-eff passive">★ 角色加成</i>' : '';
    const tag = Math.round(e * 100) !== 100 ? `<i class="pvp-eff ${e < 1 ? 'weak' : 'up'}">威力 ${Math.round(e * 100)}%</i>` : '';
    return `<button type="button" class="pvp-move k-${k} ${order === k && !cur ? 'ordered' : ''} ${flash.has(k) && !off ? 'flash' : ''}" data-action="${action}" data-kind="${k}" data-testid="pvp-move-${k}" ${off || pvpBusyAny(v.run.id) ? 'disabled' : ''}><b>${PVP_KIND_NAME[k]}${passive}${tag}${order === k && !cur ? '<i class="pvp-eff order">📣 隊長號令</i>' : ''}</b><small>${levelOf(l, k)}題・${bonus && !off ? '加分題：答對只賺你的 ✨，不打城堡' : KIND_TIP[k]}</small></button>`;
  }).join('')}</div>`;
}
function pvpBusyAny(run: string) {
  const p = pvpLocal.sending;
  return !!p && p.run === run && p.route === H.route();
}
const KIND_TIP: Record<PvpKind, string> = { attack: '打對方城堡；對方有護盾要先磨掉護盾', shield: '存護盾：完全擋下普攻、減少大招傷害', ultimate: '蓄大招能量：滿了落下，打碎對方護盾再打城堡' };
export function rolePicker(v: PvpView, team: PvpTeam, small = false, act = 'pvp-role') {
  const m = v.mine;
  const wait = m?.roleAt ? Math.max(0, Math.ceil((m.roleAt + PVP_ROLE_COOL_MS - H.serverTime()) / 1000)) : 0;
  if (small) {
    return `<div class="pvp-role-row"><span class="muted small-text">換角色${wait ? `（${wait} 秒後）` : ''}：</span>${PVP_ROLES.filter((r) => r !== m?.role)
      .map((r) => `<button type="button" class="chip" data-action="${act}" data-role="${r}" data-testid="pvp-role-${r}" ${wait || pvpBusy(v) ? 'disabled' : ''}>${pvpRoleSvg(team, r, 'tiny')}${PVP_ROLE_NAME[team][r]}</button>`)
      .join('')}</div>`;
  }
  return `<h3 class="pvp-h">選你的角色</h3><div class="pvp-roles">${PVP_ROLES.map((r) => `<button type="button" class="pvp-role" data-action="${act}" data-role="${r}" data-testid="pvp-role-${r}" ${pvpBusy(v) ? 'disabled' : ''}>${pvpRoleSvg(team, r)}<b>${PVP_ROLE_NAME[team][r]}</b><small>擅長${PVP_KIND_NAME[PVP_ROLE_KIND[r]]}</small><em>角色加成：${PVP_ROLE_TIP[r]}</em></button>`).join('')}</div><p class="muted small-text">角色只決定加成，每一類題都可以做；開戰後換角色要等 20 秒。</p>`;
}
export function captainHtml(v: PvpView, s: PvpState, team: PvpTeam, prefix = 'pvp') {
  const c = v.run.config,
    side = s.side[team];
  const ready = pvpOrderReady(c, side);
  const wait = Math.max(0, Math.ceil((ready - s.t) / 1000));
  const cur = s.surge?.cur;
  const next = v.captainNext - Math.max(0, s.t);
  return `<section class="pvp-captain" data-testid="pvp-captain"><h3>👑 你是隊長<small>（${mmss(next)} 後換人）</small></h3><div class="pvp-orders">${PVP_KINDS.map((k) => `<button type="button" class="pvp-order-btn k-${k}" data-action="${prefix}-order" data-kind="${k}" data-testid="pvp-order-${k}" ${wait || cur || pvpBusy(v) ? 'disabled' : ''}>📣 ${PVP_ORDER_NAME[k]}</button>`).join('')}</div><p class="muted small-text">${cur ? '突發事件中不能下號令。' : wait ? `號令冷卻中：<b data-order-wait="${ready}">${wait}</b> 秒` : '隊友 20 秒內聽令答對，威力 +20%（冷卻 40 秒）。'}</p><div class="pvp-sign-form" id="pvp-sign-form"><label>隊長署名（最多 8 個字）<input id="pvp-sign-input" maxlength="16" placeholder="${H.esc(v.run.sign[team] || '例如：小火龍')}" autocomplete="off" data-testid="pvp-sign-input" /></label>${H.btn('署名', `${prefix}-sign`, 'secondary', 'pen', 'data-testid="pvp-sign-save"')}</div></section>`;
}
export interface PvpAnswerResult {
  correct: boolean;
  answer: number;
  explanation?: string;
  kind: PvpKind;
  lockUntil?: number;
}
export function pvpFlashHtml(r: PvpAnswerResult, options: string[], l?: Pick<PvpLive, 'level'>) {
  const did = { attack: '發動普攻！', shield: '護盾 +2 秒！', ultimate: '大招能量增加！' }[r.kind];
  return `<div class="pvp-flash ${r.correct ? 'ok' : 'no'}" data-testid="pvp-flash"><b>${r.correct ? `✓ 答對！${did}` : `✗ 答錯了（${levelOf(l || {}, r.kind)}題）`}</b>${r.correct ? '' : `<span>正解 ${String.fromCharCode(65 + r.answer)}. ${H.md(options[r.answer] || '')}</span>`}${!r.correct && r.explanation ? `<small>${H.md(r.explanation)}</small>` : ''}</div>`;
}
/** 學生的平板左側（手機的「教材」分頁）：大螢幕的縮小版只放雙方城堡與排行榜，不放記錄。 */
export function pvpFinalCheck(c: PvpConfig, s: PvpState) {
  return pvpFinal(c, s, s.t);
}
