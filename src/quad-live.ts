/**
 * 解一元二次方程式・全班連線對戰（課堂裡的畫面；伺服器在 worker/quad-live.ts）：
 * - 學生 iPad：每個人各自一題（題目不同），流程和大屏雙人對戰一樣：選方法 → 把數字磚放進計算過程的格子 → 把答案卡放進答案框。
 *   十字交乘選了之後是十字圖（四格放卡片）。磚可以拖進格子，也可以點磚再點格子；點已放的格子收回。格子填滿就送出。
 *   每一步都由伺服器判定（學生端拿不到答案、正確的格子、可行／最佳做法、題型）；錯了伺服器給冷卻時間（本機不能縮短），
 *   答錯的格子標紅；答對整題後才公布題型、最佳做法與 ★。重新整理、斷線重連都從伺服器的狀態接回去。
 * - 老師大螢幕：排行（答對題數＋★）、全班答對題數、最近答對；可開紅藍分隊（比兩隊答對題數，一樣再比 ★）。
 * - 老師控制區：題型（五種複選）、限時、紅藍分隊；暫停／繼續、結束、重新開始。
 * 回應的防護（同 src/cross-live.ts）：範圍（路由＋課堂＋場次）一變就重設、世代加一，舊世代的回應丟掉；
 * revision 比本機舊的回應、推送不蓋掉本機的題目狀態；被 409／429 拒絕時和伺服器重新同步。
 */
import './quad.css';
import './quad-live.css';
import type { QuadLiveItem, QuadLiveMine, QuadLiveStep, QuadLiveView, Session, SessionView } from '../shared/types';
import type { StepSeg } from '../shared/quad-steps';
import { QUAD_METHOD_LABEL, QUAD_TYPES, QUAD_TYPE_INFO, QUAD_TYPE_LABEL, answerKey, answerSegs, type QuadAnswer, type QuadMethod, type QuadType } from '../shared/quad-duel';
import { DUEL_TEAM_NAME } from '../shared/duel';
import { leadText, polyTex, signed, type CrossSlot } from '../shared/cross';

export interface QuadLiveHelpers {
  esc(s: string): string;
  btn(label: string, action: string, cls?: string, icon?: string, attrs?: string): string;
  icon(name: string): string;
  tex(src: string, display?: boolean): string;
  serverTime(): number;
  api<T>(path: string, method: string, body?: unknown): Promise<T>;
  view(): SessionView | null;
  route(): number;
  toast(message: string, error?: boolean): void;
  resync(): void;
  playCorrect(): void;
}
let H: QuadLiveHelpers;
export function initQuadLive(h: QuadLiveHelpers) {
  H = h;
}

const CROSS_SLOTS: CrossSlot[] = ['lead0', 'lead1', 'const0', 'const1'];
type Flash = { text: string; tone: 'good' | 'bad' | 'hint' | '' };
/** 學生本機的狀態：這一步放了哪些磚、選了哪一塊、送出中、上一次的判定訊息。 */
export const quadLocal = {
  scope: '',
  gen: 0,
  /** 目前這一步（題目 ID:階段:步驟 ID）；換了就清空格子。 */
  key: '',
  fill: {} as Record<string, string | null>,
  sel: null as string | null,
  /** 伺服器說填錯的格子（改了那一格就拿掉紅框）。 */
  bad: new Set<string>(),
  sending: false,
  fetching: null as object | null,
  revision: 0,
  flash: { text: '', tone: '' } as Flash,
  settle: { run: '', at: 0 },
};
function ensureScope(v: SessionView | null) {
  const scope = v?.quad ? `${H.route()}:${v.session.id}:${v.quad.run.id}` : '';
  if (scope !== quadLocal.scope) resetQuadLocal(scope);
}
export function quadEnsureScope(v: SessionView | null) {
  ensureScope(v);
}
export function resetQuadLocal(scope = '') {
  quadLocal.scope = scope;
  quadLocal.gen++;
  quadLocal.key = '';
  quadLocal.fill = {};
  quadLocal.sel = null;
  quadLocal.bad = new Set();
  quadLocal.sending = false;
  quadLocal.fetching = null;
  quadLocal.revision = 0;
  quadLocal.flash = { text: '', tone: '' };
}

const clock = (ms: number) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const seatLabel = (n: number) => `${String(n).padStart(2, '0')} 號`;
function leftNow(v: QuadLiveView, now: number) {
  const r = v.run;
  if (!r.deadline) return null;
  return Math.max(0, r.deadline - (r.endedAt ?? r.pausedAt ?? now));
}
export function quadPhase(v: QuadLiveView, now: number): 'on' | 'paused' | 'over' {
  if (v.run.endedAt) return 'over';
  if (v.run.pausedAt) return 'paused';
  if (v.run.deadline && now >= v.run.deadline) return 'over';
  return 'on';
}
function winnerText(v: QuadLiveView) {
  const w = v.run.winner;
  if (!v.run.team) return '這一場結束';
  if (w === 'draw') return '平手！';
  if (w) return `${DUEL_TEAM_NAME[w]}獲勝！`;
  return '這一場結束';
}
const typesText = (types: QuadType[]) => (types.length === QUAD_TYPES.length ? '五種題型混合' : types.map((t) => QUAD_TYPE_LABEL[t]).join('、'));
const coolLeft = (mine: QuadLiveMine | undefined, now: number) => (mine?.cool ? Math.ceil((mine.cool - now) / 1000) : 0);

/* ───────── 老師大螢幕 ───────── */
const ROWS = 10;
export function quadBoardHtml(): string {
  return `<div class="xl-board ql-board" data-testid="ql-board"><header class="xl-board-head"><strong>∑ 解方程式連線對戰</strong><span class="xl-pill" data-ql="status" data-testid="ql-status"></span><span class="ql-types" data-ql="types"></span><span class="xl-clock" data-ql="clock" data-testid="ql-clock"></span></header><div class="xl-totals"><div><small>參加</small><b data-ql="players" data-testid="ql-players">0</b></div><div><small>全班答對</small><b data-ql="solved" data-testid="ql-solved">0</b></div><div><small>★ 最佳做法</small><b data-ql="stars" data-testid="ql-stars">0</b></div></div><div class="ql-teams-host" data-ql="teams"></div><div class="xl-board-main"><ol class="xl-rows ql-rows" data-ql="rows" data-testid="ql-rows">${Array.from({ length: ROWS }, () => '<li class="xl-row empty"></li>').join('')}</ol><section class="xl-recent ql-recent"><h3>最近答對</h3><ol data-ql="recent" data-testid="ql-recent"></ol></section></div><div class="xl-banner" data-ql="banner" data-testid="ql-banner"></div></div>`;
}
let boardKey = '';
export function updateQuadBoard(root: HTMLElement, v: QuadLiveView, now: number) {
  const $ = (k: string) => root.querySelector<HTMLElement>(`[data-ql="${k}"]`);
  const phase = quadPhase(v, now);
  const status = $('status');
  if (status) {
    status.textContent = phase === 'on' ? '進行中' : phase === 'paused' ? '暫停中' : '已結束';
    status.dataset.phase = phase;
  }
  const left = leftNow(v, now);
  const c = $('clock');
  if (c) c.textContent = left === null ? '不限時' : clock(left);
  const key = JSON.stringify([v.rows, v.totals, v.recent, v.teams, v.run.team, v.run.endedAt, v.run.winner, v.run.types]);
  if (key === boardKey && root.dataset.run === v.run.id) return;
  boardKey = key;
  root.dataset.run = v.run.id;
  const t = v.totals || { players: 0, solved: 0, stars: 0, misses: 0 };
  $('types')!.textContent = typesText(v.run.types);
  $('players')!.textContent = String(t.players);
  $('solved')!.textContent = `${t.solved} 題`;
  $('stars')!.textContent = `★ ${t.stars}`;
  const teams = $('teams')!;
  teams.innerHTML =
    v.run.team && v.teams
      ? `<div class="ql-teams" data-testid="ql-teams">${(['red', 'blue'] as const).map((k) => `<div class="ql-team ${k}" data-testid="ql-team-${k}"><b>${DUEL_TEAM_NAME[k]}</b><span><strong data-testid="ql-team-${k}-solved">${v.teams!.solved[k]}</strong> 題</span><span>★ <strong data-testid="ql-team-${k}-stars">${v.teams!.stars[k]}</strong></span><small>${v.teams!.size[k]} 人</small></div>`).join('<span class="ql-vs">VS</span>')}</div>`
      : '';
  const rows = v.rows || [];
  const list = $('rows')!;
  [...list.children].forEach((li, i) => {
    const r = rows[i];
    const html = r
      ? `<span class="xl-rank">${i + 1}</span><span class="xl-seat">${r.team ? `<i class="xl-dot ${r.team}"></i>` : ''}${seatLabel(r.seat)}</span><span class="ql-solved"><b>${r.solved}</b> 題</span><span class="ql-star">★ ${r.stars}</span><span class="xl-streak">${r.streak >= 2 ? `🔥${r.streak}` : ''}</span>`
      : '';
    if (li.innerHTML !== html) li.innerHTML = html;
    li.className = `xl-row ql-row ${r ? '' : 'empty'} ${i < 3 && r ? `top${i + 1}` : ''}`;
    if (r) (li as HTMLElement).dataset.seat = String(r.seat);
    else delete (li as HTMLElement).dataset.seat;
  });
  $('recent')!.innerHTML =
    (v.recent || []).map((x) => `<li class="ok" data-item="${H.esc(x.id)}"><span>${seatLabel(x.seat)}</span><span class="xl-rpoly">${H.tex(x.eq)}</span><b>${H.esc(QUAD_METHOD_LABEL[x.method])}${x.star ? ' ★' : ''}</b></li>`).join('') || '<li class="muted">還沒有人答對</li>';
  const banner = $('banner')!;
  banner.textContent = v.run.endedAt ? winnerText(v) : '';
  banner.classList.toggle('on', !!v.run.endedAt);
  if (v.run.winner && v.run.winner !== 'draw') banner.dataset.team = v.run.winner;
  else delete banner.dataset.team;
}

/* ───────── 老師控制區、遊戲區卡片 ───────── */
export const QUAD_LIVE_TIME_OPTIONS: [number, string][] = [
  [0, '不限時'],
  [180, '3 分鐘'],
  [300, '5 分鐘'],
  [420, '7 分鐘'],
  [600, '10 分鐘'],
];
function typePickerHtml(name: string, types: readonly QuadType[]) {
  return `<fieldset class="qd-types ql-types-pick" data-testid="${name}"><legend>題型（可複選）</legend><div class="fx-picker qd-type-pick">${QUAD_TYPES.map((t) => `<label class="fx-option qd-type-box ${types.includes(t) ? 'selected' : ''}" data-testid="${name}-${t}"><input type="checkbox" class="qd-type-check" name="${name}" value="${t}" ${types.includes(t) ? 'checked' : ''} aria-label="${H.esc(QUAD_TYPE_LABEL[t])}"><span class="fx-label">${H.esc(QUAD_TYPE_LABEL[t])}</span><span class="fx-example">${H.tex(QUAD_TYPE_INFO[t].example)}<small class="fx-note">${H.esc(QUAD_TYPE_INFO[t].note)}</small></span></label>`).join('')}</div></fieldset>`;
}
const timeSelectHtml = (id: string, cur: number) => `<label>限時<select id="${id}" data-testid="${id}">${QUAD_LIVE_TIME_OPTIONS.map(([x, l]) => `<option value="${x}" ${x === cur ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
/** 表單上勾的題型、限時、分隊。 */
export function quadFormValue(prefix: string): { types: QuadType[]; seconds: number; team: boolean } {
  const types = [...document.querySelectorAll<HTMLInputElement>(`input[name="${prefix}-types"]:checked`)].map((x) => x.value as QuadType);
  return { types, seconds: Number(document.querySelector<HTMLSelectElement>(`#${prefix}-seconds`)?.value || 0), team: !!document.querySelector<HTMLInputElement>(`#${prefix}-team`)?.checked };
}
/** 題型勾選換了：標出勾的那幾個。 */
export function quadTypeChanged(el: HTMLInputElement) {
  if (!/^ql-(panel|game)-types$/.test(el.name)) return false;
  el.closest('label')?.classList.toggle('selected', el.checked);
  return true;
}
export function quadPanelHtml(v: QuadLiveView | undefined, prefs: { types: QuadType[]; seconds: number; team: boolean }): string {
  const head = `<header><strong>${H.icon('grid')}解方程式連線對戰</strong></header>`;
  if (!v) {
    return `${head}<p class="muted small-text">每位同學在 iPad 上各自一題（題目都不一樣）：先選方法，再把數字磚放進計算過程，最後放答案卡。伺服器逐步判定；答錯要等幾秒才能再試。用最佳做法答對多 1 顆 ★。</p><div class="xl-form">${typePickerHtml('ql-panel-types', prefs.types)}${timeSelectHtml('ql-panel-seconds', prefs.seconds)}<label class="xl-check"><input type="checkbox" id="ql-panel-team" data-testid="ql-panel-team" ${prefs.team ? 'checked' : ''}>紅藍分隊（比兩隊答對題數，一樣再比 ★）</label></div><div class="tool-row">${H.btn('開始對戰', 'ql-start', 'primary', 'bolt', 'data-testid="ql-start"')}</div>`;
  }
  const now = H.serverTime();
  const phase = quadPhase(v, now);
  const status = `<p class="quiz-status" data-testid="ql-panel-status">${phase === 'on' ? '進行中' : phase === 'paused' ? '暫停中' : winnerText(v)}｜${H.esc(typesText(v.run.types))}${v.run.team && v.teams ? `｜紅隊 ${v.teams.size.red} 人・藍隊 ${v.teams.size.blue} 人` : ''}</p>`;
  if (phase === 'over') return `${head}${status}<div class="tool-row">${H.btn('重新開始', 'ql-reset', 'primary', 'dice', 'data-testid="ql-reset"')}${H.btn('關閉', 'ql-close', 'quiet', 'x', 'data-testid="ql-close"')}</div>`;
  return `${head}${status}<div class="tool-row">${phase === 'paused' ? H.btn('繼續', 'ql-resume', 'primary', 'play', 'data-testid="ql-resume"') : H.btn('暫停', 'ql-pause', 'secondary', 'clock', 'data-testid="ql-pause"')}${H.btn(v.run.team ? '關閉紅藍分隊' : '開啟紅藍分隊', 'ql-team', 'secondary', 'users', `data-value="${v.run.team ? '0' : '1'}" data-testid="ql-team-toggle"`)}</div><div class="tool-row">${H.btn('重新開始', 'ql-reset', 'quiet', 'dice', 'data-testid="ql-reset"')}${H.btn('結束這一場', 'ql-end', 'quiet danger', 'x', 'data-testid="ql-end"')}</div>`;
}
export function quadPanelKey(v: QuadLiveView | undefined, now: number) {
  return v ? `${v.run.id}:${quadPhase(v, now)}:${v.run.team}:${v.teams?.size.red ?? ''}:${v.teams?.size.blue ?? ''}:${v.run.winner}` : 'none';
}
/** 遊戲區：選一堂上課中的課、題型、限時、分隊，開始對戰（學生從平常的課堂畫面加入）。 */
export function quadLiveGameCardHtml(sessions: Session[]): string {
  const live = sessions.filter((s) => !s.ended);
  const pick = live.length
    ? `<label class="xl-game-pick">上課中的課堂<select id="ql-game-session" data-testid="ql-game-session">${live.map((s) => `<option value="${H.esc(s.id)}">${H.esc(s.className)}・${H.esc(s.title)}</option>`).join('')}</select></label>${typePickerHtml('ql-game-types', QUAD_TYPES)}${timeSelectHtml('ql-game-seconds', 300)}<label class="xl-check"><input type="checkbox" id="ql-game-team" data-testid="ql-game-team">紅藍分隊</label><p class="qd-types-hint" data-testid="ql-game-hint" role="status" aria-live="polite"></p><div class="course-actions">${H.btn('開始對戰', 'ql-game-start', 'primary', 'bolt', 'data-testid="ql-game-start"')}</div>`
    : `<p class="muted small-text">目前沒有上課中的課堂。先到「我的課程」按「開始上課」，學生登入後再回來開對戰。</p>`;
  return `<article class="course-card cx-game-card xd-game-card ql-game-card" data-testid="game-quad-live"><div class="course-thumb xd-thumb ql-thumb"><span>八年級 4-1、4-2</span><strong>解方程<small>式</small></strong><em>全班連線・每人一題</em></div><div class="course-details"><h3>解一元二次方程式（全班連線對戰）</h3><p>每位同學在自己的 iPad 上解不同的題目：選方法、拖拉做出計算過程、放答案卡；伺服器逐步判定，大螢幕顯示即時排行（答對題數＋★）、全班答對數和最近答對。可開紅藍分隊。</p><div class="course-meta">${H.icon('users')}學生用平常的課堂登入加入（班級代碼＋座號）</div>${pick}</div></article>`;
}

/* ───────── 學生 iPad ───────── */
type Mode = 'over' | 'paused' | 'wait' | 'done' | 'item';
function mode(v: QuadLiveView, now: number): Mode {
  const phase = quadPhase(v, now);
  if (phase === 'over') return 'over';
  if (phase === 'paused') return 'paused';
  if (v.mine?.item) return 'item';
  return v.mine?.last ? 'done' : 'wait';
}
const stepKey = (it: QuadLiveItem) => `${it.id}:${it.stage}:${it.step?.id ?? ''}`;
/** 換題、換步驟：本機的格子歸零。 */
function syncLocal(it: QuadLiveItem | undefined) {
  if (!it) return;
  const k = stepKey(it);
  if (k === quadLocal.key) return;
  quadLocal.key = k;
  quadLocal.fill = {};
  quadLocal.sel = null;
  quadLocal.bad = new Set();
}
/** 作答卡什麼時候要整個重畫：換場、換題、換步驟、試過的方法／答案卡、冷卻開始與結束、送出中。 */
export function quadCardKey(v: QuadLiveView, now: number) {
  ensureScope(H.view());
  const it = v.mine?.item;
  return JSON.stringify([v.run.id, mode(v, now), it ? stepKey(it) : '', it?.tried, it?.step?.tried, coolLeft(v.mine, now) > 0, v.mine?.last?.itemId, v.run.team ? v.mine?.team || '?' : '', quadLocal.sending]);
}
export function quadCardHtml(v: QuadLiveView, now: number): string {
  ensureScope(H.view());
  const m = mode(v, now);
  const mine = v.mine;
  const team = mine?.team;
  const tag = team ? `<span class="xl-team-tag ${team}" data-testid="ql-team">你是${DUEL_TEAM_NAME[team]}</span>` : '';
  const head = `<div class="xl-card-head"><h2>∑ 解方程式對戰</h2>${tag}<span class="xl-clock small" data-ql="clock"></span></div><div class="xl-stats" data-testid="ql-stats"><span>答對 <b data-ql="solved" data-testid="ql-mine-solved">0</b> 題</span><span>★ <b data-ql="stars" data-testid="ql-mine-stars">0</b></span><span>連對 <b data-ql="streak">0</b></span><span>名次 <b data-ql="rank" data-testid="ql-rank">—</b></span></div>`;
  let body = '';
  if (m === 'over') body = `<div class="xl-over" data-testid="ql-over"><h3>${H.esc(winnerText(v))}</h3><p>你答對 <b>${mine?.solved || 0}</b> 題，★ <b>${mine?.stars || 0}</b> 顆。</p></div>`;
  else if (m === 'paused') body = `<div class="xl-over" data-testid="ql-paused"><h3>老師暫停中</h3><p>等老師按「繼續」。</p></div>`;
  else if (m === 'wait') body = `<div class="xl-over" data-testid="ql-wait"><p>拿題目中…</p>${nextBtnHtml('拿題目')}</div>`;
  else if (m === 'done') body = revealHtml(v);
  else if (mine?.item) {
    syncLocal(mine.item);
    body = itemHtml(mine.item, mine, now);
  }
  return `<div class="xl-card ql-card ${m}" data-testid="ql-card" data-mode="${m}">${head}${body}</div>`;
}
function nextBtnHtml(label: string) {
  return `<button type="button" class="btn primary xl-big" data-action="ql-next" data-testid="ql-next" ${quadLocal.sending ? 'disabled' : ''}>${H.icon('next')}<span>${label}</span></button>`;
}
function revealHtml(v: QuadLiveView) {
  const r = v.mine!.last!;
  return `<div class="ql-reveal" data-testid="ql-reveal"><p class="ql-good">✓ 第 ${r.n} 題答對了！</p><div class="ql-eq">${H.tex(r.eq, true)}</div>${r.lines.length ? `<div class="qd-lines ql-reveal-lines">${r.lines.map((l) => `<div class="qd-line">${H.tex(l)}</div>`).join('')}</div>` : ''}<p class="ql-answer" data-testid="ql-reveal-answer">解：${answerFace(r.answer)}</p><p class="ql-reveal-type" data-testid="ql-reveal-type">題型：<b>${H.esc(QUAD_TYPE_LABEL[r.type])}</b>　最佳做法 ★：<b>${H.esc(r.best.map((x) => QUAD_METHOD_LABEL[x]).join('／'))}</b></p><p class="ql-reveal-star ${r.star ? 'star' : ''}" data-testid="ql-reveal-star">你用「${H.esc(QUAD_METHOD_LABEL[r.method])}」${r.star ? '，是最佳做法，＋1 ★' : '，答對了；下次試試最佳做法拿 ★'}</p>${nextBtnHtml('下一題')}</div>`;
}
function itemHtml(it: QuadLiveItem, mine: QuadLiveMine, now: number) {
  const cooling = coolLeft(mine, now) > 0;
  const lock = cooling || quadLocal.sending;
  const lines = it.lines.length ? `<div class="qd-lines" data-testid="ql-lines">${it.lines.map((l) => `<div class="qd-line">${H.tex(l)}</div>`).join('')}</div>` : '';
  let work = '';
  if (it.stage === 'method') {
    work = `<p class="qd-ask">要用哪個方法？</p><div class="qd-methods" role="group" aria-label="選方法" data-testid="ql-methods">${it.shown.map((m) => `<button type="button" class="qd-method ${it.tried.includes(m) ? 'tried' : ''}" data-action="ql-method" data-method="${m}" data-testid="ql-method-${m}" ${it.tried.includes(m) || lock ? 'disabled' : ''}>${H.esc(QUAD_METHOD_LABEL[m])}</button>`).join('')}</div>`;
  } else if (it.stage === 'cross' && it.cross) {
    work = `<div class="qd-method-tag">${H.esc(QUAD_METHOD_LABEL.cross)}</div>${lines}${crossHtml(it, lock)}`;
  } else if (it.step) {
    work = `<div class="qd-method-tag" data-testid="ql-method-tag">${H.esc(QUAD_METHOD_LABEL[it.method!])}</div>${lines}${stepHtml(it.step, lock)}`;
  }
  const f = quadLocal.flash;
  const flash = `<p class="ql-flash ${f.tone}" data-testid="ql-flash" role="status">${f.text}</p>`;
  const cool = `<p class="xl-cool" data-ql="cool" data-testid="ql-cool" role="status" ${cooling ? '' : 'hidden'}>答錯了，<b data-ql="cool-n" data-testid="ql-cool-n">${Math.max(1, coolLeft(mine, now))}</b> 秒後再試</p>`;
  return `<div class="ql-q" data-testid="ql-question" data-item="${H.esc(it.id)}" data-stage="${it.stage}" data-step="${H.esc(it.step?.id || '')}"><span class="ql-n" data-testid="ql-n">第 ${it.n} 題</span><div class="ql-eq" data-testid="ql-eq" data-eq="${H.esc(it.eq)}">${H.tex(it.eq, true)}</div></div><div class="qd-body ql-body ${lock ? 'locked' : ''}" data-ql="body">${work}</div>${cool}${flash}`;
}
function tileFace(step: QuadLiveStep, t: QuadLiveStep['tiles'][number], paren = false) {
  if (t.opt !== undefined) return `<span class="qd-ans-face">${answerFace(step.options![t.opt])}</span>`;
  if (t.text) return `<span class="qd-word">${H.esc(t.text)}</span>`;
  return H.tex(paren ? `(${t.tex})` : t.tex!);
}
function answerFace(a: QuadAnswer) {
  return answerSegs(a)
    .map((s) => ('tex' in s ? H.tex(`\\displaystyle ${s.tex}`) : `<span class="qd-word">${H.esc(s.text)}</span>`))
    .join('');
}
function segHtml(segs: StepSeg[], step: QuadLiveStep, lock: boolean): string {
  return segs
    .map((g) => {
      if ('tex' in g) return `<span class="qd-tx">${H.tex(g.tex)}</span>`;
      if ('text' in g) return `<span class="qd-txt">${H.esc(g.text)}</span>`;
      if ('frac' in g) return `<span class="qd-frac"><span class="qd-num">${segHtml(g.frac[0], step, lock)}</span><span class="qd-den">${segHtml(g.frac[1], step, lock)}</span></span>`;
      if ('sqrt' in g) return `<span class="qd-sqrt"><span class="qd-rad" aria-hidden="true">√</span><span class="qd-radicand">${segHtml(g.sqrt, step, lock)}</span></span>`;
      const id = quadLocal.fill[g.slot];
      const tile = id ? step.tiles.find((t) => t.id === id) : null;
      const bad = quadLocal.bad.has(g.slot);
      const name = step.final ? '答案框' : `第 ${step.slots.indexOf(g.slot) + 1} 格（共 ${step.slots.length} 格）`;
      return `<button type="button" class="qd-slot ${tile ? 'filled' : ''} ${bad ? 'bad' : ''} ${step.final ? 'ans' : ''}" data-action="ql-slot" data-slot="${H.esc(g.slot)}" data-testid="ql-slot-${H.esc(g.slot)}" aria-label="${name}${tile ? '：已放' : '：空的'}${bad ? '，不對' : ''}" ${lock ? 'disabled' : ''}>${tile ? tileFace(step, tile, g.paren && tile.neg) : '<span class="qd-slot-empty">?</span>'}</button>`;
    })
    .join('');
}
function stepHtml(step: QuadLiveStep, lock: boolean) {
  const tried = new Set(step.tried || []);
  return `<div class="qd-step ${step.final ? 'final' : ''}" data-testid="ql-step" data-step="${H.esc(step.id)}"><p class="qd-step-title">${H.esc(step.title)}</p><div class="qd-tpl">${step.final ? '<span class="qd-txt">解：</span>' : ''}${segHtml(step.segs, step, lock)}</div></div><div class="qd-tray ${step.final ? 'answers' : ''}" data-testid="ql-tray" aria-label="數字磚">${step.tiles
    .map((t) => {
      const off = tried.has(t.id) || lock;
      return `<button type="button" class="qd-tile ${quadLocal.sel === t.id ? 'selected' : ''} ${t.opt !== undefined ? 'answer' : ''} ${t.text ? 'word' : ''}" data-action="ql-tile" data-tile="${H.esc(t.id)}" data-face="${H.esc(t.tex ?? t.text ?? '')}" ${t.opt !== undefined ? `data-opt-key="${H.esc(answerKey(step.options![t.opt]))}"` : ''} data-testid="ql-tile-${H.esc(t.id)}" aria-pressed="${quadLocal.sel === t.id}" ${off ? 'disabled' : ''}>${tileFace(step, t)}</button>`;
    })
    .join('')}</div>`;
}
/** 十字圖：左欄 x 係數、右欄常數；左欄固定時不用放卡。卡片可以重複用在不同格嗎？不行（同一張卡只能放一格）。 */
function crossHtml(it: QuadLiveItem, lock: boolean) {
  const c = it.cross!;
  const text = (kind: 'lead' | 'const', v: number) => (kind === 'lead' ? leadText(v) : signed(v));
  const used = new Set(Object.values(quadLocal.fill).filter(Boolean) as string[]);
  const slot = (s: CrossSlot) => {
    const lead = s.startsWith('lead');
    if (lead && c.leadLocked) return `<div class="xl-slot lead fixed" data-testid="ql-xslot-${s}"><span>x</span></div>`;
    const id = quadLocal.fill[s];
    const card = id ? c.cards.find((x) => x.id === id) : undefined;
    return `<button type="button" class="xl-slot ${lead ? 'lead' : 'const'} ${card ? 'filled' : ''} ${quadLocal.bad.has(s) ? 'no' : ''}" data-action="ql-xslot" data-slot="${s}" data-testid="ql-xslot-${s}" ${lock ? 'disabled' : ''}>${card ? H.esc(text(card.kind, card.value)) : `<span class="xl-empty">${lead ? '?x' : '?'}</span>`}</button>`;
  };
  return `<div class="ql-xpoly">${H.tex(`${polyTex(c.poly)}`)}</div><div class="xl-work"><div class="xl-cross" data-testid="ql-cross"><div class="xl-colhead">x 係數</div><div></div><div class="xl-colhead">常數</div>${slot('lead0')}<svg class="xl-x" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="6" y1="10" x2="94" y2="90"/><line x1="6" y1="90" x2="94" y2="10"/></svg>${slot('const0')}${slot('lead1')}${slot('const1')}</div></div><div class="xl-tray" data-testid="ql-xtray">${c.cards
    .map((x) => `<span class="xl-home"><button type="button" class="xl-card-btn ${x.kind} ${quadLocal.sel === x.id ? 'sel' : ''} ${used.has(x.id) ? 'used' : ''}" data-action="ql-xcard" data-card="${H.esc(x.id)}" data-kind="${x.kind}" data-value="${x.value}" data-testid="ql-xcard-${H.esc(x.id)}" ${lock || used.has(x.id) ? 'disabled' : ''}>${H.esc(text(x.kind, x.value))}</button></span>`)
    .join('')}</div>`;
}
/** 同學得分、時間、冷卻倒數：只更新這幾個小元素，不重畫題目。 */
export function updateQuadCard(root: HTMLElement, v: QuadLiveView, now: number) {
  const set = (k: string, text: string) => {
    const el = root.querySelector<HTMLElement>(`[data-ql="${k}"]`);
    if (el && el.textContent !== text) el.textContent = text;
  };
  const mine = v.mine;
  set('solved', String(mine?.solved ?? 0));
  set('stars', String(mine?.stars ?? 0));
  set('streak', String(mine?.streak ?? 0));
  set('rank', mine?.rank ? `${mine.rank} / ${mine.players}` : '—');
  const left = leftNow(v, now);
  set('clock', left === null ? '' : clock(left));
  const cool = root.querySelector<HTMLElement>('[data-ql="cool"]');
  if (cool) {
    const wait = coolLeft(mine, now);
    if (cool.hidden !== wait <= 0) cool.hidden = wait <= 0;
    if (wait > 0) set('cool-n', String(wait));
  }
  fitQuadCard(root);
}
/** 計算過程的模板放不下 iPad 的寬度時同比例縮小（格子至少 44px；同大屏的 fitStep）。 */
export function fitQuadCard(root: HTMLElement) {
  const stepEl = root.querySelector<HTMLElement>('.qd-step');
  const tpl = stepEl?.querySelector<HTMLElement>('.qd-tpl');
  if (!stepEl || !tpl || !stepEl.clientWidth || stepEl.dataset.fit === quadLocal.key + ':' + stepEl.clientWidth) return;
  stepEl.classList.remove('qd-tight');
  const avail = () => {
    const cs = getComputedStyle(stepEl);
    return (stepEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) * 0.98;
  };
  const shrink = () => {
    let k = 1;
    stepEl.style.setProperty('--qd-k', '1');
    for (let i = 0; i < 5; i++) {
      const need = tpl.scrollWidth,
        room = avail();
      if (need <= room) return true;
      k = Math.max(0.25, (k * room) / need - 0.01);
      stepEl.style.setProperty('--qd-k', k.toFixed(3));
    }
    return tpl.scrollWidth <= avail();
  };
  if (!shrink()) {
    stepEl.classList.add('qd-tight');
    shrink();
  }
  stepEl.dataset.fit = quadLocal.key + ':' + stepEl.clientWidth;
}
/** 學生要求結算前多等一點（每台 iPad 不同）。 */
const settleJitter = Math.floor(Math.random() * 2000);
export function maybeSettleQuad(v: SessionView | null, teacher: boolean) {
  const qv = v?.quad && v.session.quad ? v.quad : undefined;
  // 畫面上的「已結束」可能只是伺服器先當作結束（pending）：那樣仍要送 settle 寫進紀錄
  if (!v || !qv || (qv.run.endedAt && !qv.pending) || qv.run.pausedAt || !qv.run.deadline) return;
  const now = H.serverTime();
  if (now < qv.run.deadline + (teacher ? 300 : 800 + settleJitter)) return;
  if (quadLocal.settle.run === qv.run.id && Date.now() - quadLocal.settle.at < 3000) return;
  quadLocal.settle = { run: qv.run.id, at: Date.now() };
  void H.api(`/sessions/${v.session.id}/quad`, 'POST', { runId: qv.run.id, op: 'settle' })
    .then(() => H.resync())
    .catch(() => {});
}

/* ───────── 學生操作 ───────── */
function liveQuad() {
  const v = H.view();
  ensureScope(v);
  return v?.quad && v.session.quad ? v : null;
}
type Resp = { mine: QuadLiveMine; revision: number; ok?: boolean; why?: string; wrong?: string[]; reason?: string; solved?: unknown; serverNow?: number };
/** 送一個操作；回應的 mine 是伺服器的完整狀態（比本機新才裝上）。回傳 null＝送不出去或已經離開這個範圍。 */
let lastSentAt = 0;
/** 這個操作和目前這一題的階段還對得上嗎（選方法／十字圖／某一步）。 */
function sameStage(it: QuadLiveItem, body: Record<string, unknown>) {
  if (body.op === 'method') return it.stage === 'method';
  if (body.op === 'cross') return it.stage === 'cross';
  if (body.op === 'step') return it.stage === 'work' && it.step?.id === body.stepId;
  return true;
}
async function send(body: Record<string, unknown>, renderCard: () => void, auto = false): Promise<Resp | null> {
  const v = liveQuad();
  if (!v || quadLocal.sending) return null;
  const gen = quadLocal.gen,
    session = v.session.id,
    run = v.quad!.run.id;
  quadLocal.sending = true;
  if (!auto) renderCard();
  try {
    // 伺服器規定兩次送出至少隔 0.3 秒：手快的時候在本機等一下再送，不要被擋掉（等的時候仍算送出中）
    const wait = lastSentAt + 330 - Date.now();
    if (wait > 0) {
      await new Promise((ok) => setTimeout(ok, wait));
      // 等的時候可能換了頁、換了場次、題目或這一步被別的裝置做完了：重新核對，不對就不送
      const again = H.view();
      ensureScope(again);
      const it = again?.quad?.mine?.item;
      if (gen !== quadLocal.gen || again?.session.id !== session || again.quad?.run.id !== run) return null;
      if (body.itemId !== undefined && (it?.id !== body.itemId || !sameStage(it, body))) return null;
    }
    lastSentAt = Date.now();
    // nonce：同一份請求被網路重送時，伺服器只判一次
    const nonce = Math.random().toString(36).slice(2, 12);
    const r = await H.api<Resp>(`/sessions/${session}/quad`, 'POST', { runId: run, nonce, ...body });
    const now = H.view();
    ensureScope(now);
    if (gen !== quadLocal.gen || now?.session.id !== session || now.quad?.run.id !== run) return null;
    // 比本機舊的回應（另一台裝置、推送已經更新過）：不裝、也不拿來顯示判定
    if (r.revision < quadLocal.revision) return null;
    quadLocal.revision = r.revision;
    now.quad.mine = r.mine;
    return r;
  } catch (e) {
    // 晚到的錯誤回應：已經換頁、換課堂或換場次就不提示、不重新同步
    const now = H.view();
    ensureScope(now);
    if (gen !== quadLocal.gen || now?.session.id !== session || now?.quad?.run.id !== run) return null;
    // 同一場、但這一題或這一步已經在別的裝置（或推送）往前了：舊的錯誤不提示
    const it = now.quad.mine?.item;
    if (body.itemId !== undefined && (it?.id !== body.itemId || !sameStage(it, body))) return null;
    const status = (e as { status?: number }).status;
    if (!(auto && status === 429)) H.toast((e as Error).message, status !== 429);
    // 409（這一題／這一步已經做完）、429（冷卻中、太快）：和伺服器重新同步
    if (status === 409 || status === 429) H.resync();
    return null;
  } finally {
    if (gen === quadLocal.gen) {
      quadLocal.sending = false;
      renderCard();
    }
  }
}
/** 拿題目（沒有題目時自動呼叫；同一時間只送一次）。 */
export async function fetchQuadNext(renderCard: () => void, auto = false) {
  const v = liveQuad();
  if (!v || quadLocal.fetching) return;
  const tok = {};
  quadLocal.fetching = tok;
  try {
    quadLocal.flash = { text: '', tone: '' };
    await send({ op: 'next' }, renderCard, auto);
  } finally {
    if (quadLocal.fetching === tok) quadLocal.fetching = null;
  }
}
function canAct(v: SessionView) {
  const qv = v.quad!;
  return !quadLocal.sending && mode(qv, H.serverTime()) === 'item' && coolLeft(qv.mine, H.serverTime()) <= 0;
}
const WHY_CROSS: Record<string, string> = { sign: '左欄要是正的', lead: '左欄相乘不等於 x² 係數', const: '右欄相乘不等於常數項', sum: '交叉相乘的和不對', card: '卡片放錯了', incomplete: '四格還沒放滿', invalid: '卡片不正確' };
/** 格子都填好了：送出這一步（或十字圖）。 */
async function submitWork(it: QuadLiveItem, renderCard: () => void) {
  const cross = it.stage === 'cross';
  const slots = cross ? CROSS_SLOTS.filter((s) => !(it.cross!.leadLocked && s.startsWith('lead'))) : it.step!.slots;
  if (slots.some((s) => !quadLocal.fill[s])) return;
  const fill = Object.fromEntries(slots.map((s) => [s, quadLocal.fill[s]]));
  const final = !!it.step?.final;
  const r = await send(cross ? { op: 'cross', itemId: it.id, cards: fill } : { op: 'step', itemId: it.id, stepId: it.step!.id, fill }, renderCard);
  if (!r) return;
  if (r.ok) {
    if (r.solved) {
      H.playCorrect();
      quadLocal.flash = { text: '', tone: '' };
    } else quadLocal.flash = { text: '對了！', tone: 'good' };
  } else if (final) {
    quadLocal.flash = { text: '答案不對，換一張答案卡', tone: 'bad' };
    quadLocal.fill = {};
  } else {
    quadLocal.bad = new Set(cross ? slots : r.wrong || []);
    quadLocal.flash = { text: cross ? `✗ ${WHY_CROSS[r.reason || ''] || '不對'}` : '紅色的格子不對，改一改', tone: 'bad' };
  }
  renderCard();
}
/** 回傳 true：這個 data-action 是解方程式連線對戰（學生端）的。 */
export async function quadAct(act: string, el: HTMLElement, renderCard: () => void): Promise<boolean> {
  if (!['ql-next', 'ql-method', 'ql-tile', 'ql-slot', 'ql-xcard', 'ql-xslot'].includes(act)) return false;
  const v = liveQuad();
  if (!v) return true;
  const qv = v.quad!;
  if (act === 'ql-next') {
    if (coolLeft(qv.mine, H.serverTime()) > 0) return true;
    await fetchQuadNext(renderCard);
    return true;
  }
  const it = qv.mine?.item;
  if (!it || !canAct(v)) return true;
  if (act === 'ql-method') {
    const m = el.dataset.method as QuadMethod;
    if (it.stage !== 'method' || it.tried.includes(m)) return true;
    quadLocal.flash = { text: '', tone: '' };
    const r = await send({ op: 'method', itemId: it.id, method: m }, renderCard);
    if (r && !r.ok) quadLocal.flash = { text: `這題用${H.esc(QUAD_METHOD_LABEL[m])}做不下去：${H.esc(r.why || '')}`, tone: 'bad' };
    renderCard();
    return true;
  }
  if (act === 'ql-tile' || act === 'ql-xcard') {
    const id = act === 'ql-tile' ? el.dataset.tile! : el.dataset.card!;
    quadLocal.sel = quadLocal.sel === id ? null : id;
    // 答案那一步只有一格：點答案卡就直接放進答案框
    if (act === 'ql-tile' && it.step?.final && quadLocal.sel) return place(it, it.step.slots[0], renderCard), true;
    renderCard();
    return true;
  }
  if (act === 'ql-slot' || act === 'ql-xslot') {
    const slot = el.dataset.slot!;
    if (quadLocal.sel) {
      if (act === 'ql-xslot') {
        const card = it.cross?.cards.find((c) => c.id === quadLocal.sel);
        if (card && card.kind !== (slot.startsWith('lead') ? 'lead' : 'const')) {
          H.toast(card.kind === 'lead' ? 'x 係數卡要放在左欄' : '常數卡要放在右欄');
          return true;
        }
      }
      place(it, slot, renderCard);
    } else {
      quadLocal.fill[slot] = null;
      quadLocal.bad.delete(slot);
      renderCard();
    }
    return true;
  }
  return true;
}
/**
 * 把選的磚（卡）放進格子。計算過程的數字磚可以重複用（例如公式解的 b 要放兩次，和大屏一樣）；
 * 十字圖的卡片一張只能放一格（放到別格就從原來的格子拿走）。格子都滿了就送出。
 */
export function place(it: QuadLiveItem, slot: string, renderCard: () => void, id = quadLocal.sel) {
  if (!id) return;
  if (it.stage === 'cross') for (const s of Object.keys(quadLocal.fill)) if (quadLocal.fill[s] === id) quadLocal.fill[s] = null;
  quadLocal.fill[slot] = id;
  quadLocal.bad.delete(slot);
  quadLocal.sel = null;
  quadLocal.flash = { text: '', tone: '' };
  renderCard();
  void submitWork(it, renderCard);
}
/**
 * 拖拉：按住磚（卡）拖到格子放開。移動超過 8px 才算拖（點一下照樣是選取）。
 * 在作答卡的根元素上掛一次（重畫不影響）。
 */
export function bindQuadDrag(host: HTMLElement, renderCard: () => void) {
  if (host.dataset.qlDrag) return;
  host.dataset.qlDrag = '1';
  // 舊的作答卡已經不在畫面上：它的收尾函式先收尾（拖到一半被重畫掉）再拿掉
  dragDrops.forEach((f) => f());
  dragEnds.clear();
  dragDrops.clear();
  let drag: null | { id: string; x: number; y: number; moved: boolean; ghost: HTMLElement | null; src: HTMLElement; pid: number; cross: boolean } = null;
  // 拖過之後瀏覽器可能緊接著補一個 click（放開的位置）：同一個事件迴圈內的 click 不算點選
  // （不用 once 監聽：瀏覽器沒補 click 時會吃掉下一次真的點選）
  let suppress = false;
  host.addEventListener(
    'click',
    (ev) => {
      if (suppress) {
        ev.stopPropagation();
        ev.preventDefault();
      }
    },
    { capture: true },
  );
  host.addEventListener('pointerdown', (e) => {
    // 一次只拖一塊：拖拉中第二根手指按下不理
    if (drag) return;
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action="ql-tile"], [data-action="ql-xcard"]');
    if (!t || (t as HTMLButtonElement).disabled) return;
    drag = { id: t.dataset.tile || t.dataset.card!, x: e.clientX, y: e.clientY, moved: false, ghost: null, src: t, pid: e.pointerId, cross: t.dataset.action === 'ql-xcard' };
  });
  host.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    // 和全域的觸控補點擊（12px 以內算點一下）同一個門檻：短距離算點選，不算拖拉
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 12) return;
    if (!drag.moved) {
      drag.moved = true;
      const g = drag.src.cloneNode(true) as HTMLElement;
      g.classList.add('ql-ghost');
      g.style.width = `${drag.src.offsetWidth}px`;
      document.body.append(g);
      drag.ghost = g;
      drag.src.classList.add('lifting');
    }
    drag.ghost!.style.transform = `translate(${e.clientX - drag.src.offsetWidth / 2}px, ${e.clientY - drag.src.offsetHeight / 2}px)`;
    e.preventDefault();
  });
  const end = (e: PointerEvent, drop: boolean) => {
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag;
    drag = null;
    d.ghost?.remove();
    d.src.classList.remove('lifting');
    if (!d.moved || !drop) return;
    suppress = true;
    setTimeout(() => (suppress = false), 0);
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(d.cross ? '[data-action="ql-xslot"]' : '[data-action="ql-slot"]');
    const v = liveQuad();
    const it = v?.quad?.mine?.item;
    if (!target || !it || !v || !canAct(v) || (target as HTMLButtonElement).disabled) return;
    // 拖的時候換了題或換了步（推送、重畫）：這塊磚已經不是現在這一步的，不放
    if (d.cross ? !it.cross?.cards.some((c) => c.id === d.id) : !it.step?.tiles.some((t) => t.id === d.id)) return;
    if (d.cross) {
      const card = it.cross?.cards.find((c) => c.id === d.id);
      if (card && card.kind !== (target.dataset.slot!.startsWith('lead') ? 'lead' : 'const')) return H.toast(card.kind === 'lead' ? 'x 係數卡要放在左欄' : '常數卡要放在右欄');
    }
    place(it, target.dataset.slot!, renderCard, d.id);
  };
  dragEnds.add(end);
  dragDrops.add(() => {
    if (!drag) return;
    drag.ghost?.remove();
    drag.src.classList.remove('lifting');
    drag = null;
  });
  // 放手的位置可能在作答卡外面（或作答卡被重畫掉）：掛在 window（整個頁面只掛一次），一定收得到
  if (!windowDrag) {
    windowDrag = true;
    window.addEventListener('pointerup', (e) => dragEnds.forEach((f) => f(e, true)));
    window.addEventListener('pointercancel', (e) => dragEnds.forEach((f) => f(e, false)));
    window.addEventListener('blur', () => dragDrops.forEach((f) => f()));
  }
}
/** 每個作答卡元素的收尾函式（元素被換掉之後，下一次綁定時清掉舊的）。 */
const dragEnds = new Set<(e: PointerEvent, drop: boolean) => void>();
const dragDrops = new Set<() => void>();
let windowDrag = false;
/**
 * 推送進來時（同一個範圍）：比本機已知的 revision 新就照推送；舊的（或一樣的）推送，學生自己的題目與統計以本機為準
 * （名次、人數、分隊照推送）。
 */
export function mergeQuadPush(next: SessionView, prev: SessionView | null) {
  ensureScope(next);
  if (!next.quad || !prev?.quad || next.quad.run.id !== prev.quad.run.id || next.session.id !== prev.session.id) return;
  if (next.session.revision > quadLocal.revision) quadLocal.revision = next.session.revision;
  else if (prev.quad.mine && next.quad.mine) {
    const { rank, players, team } = next.quad.mine;
    next.quad.mine = { ...prev.quad.mine, players };
    if (rank) next.quad.mine.rank = rank;
    if (team) next.quad.mine.team = team;
  }
}
