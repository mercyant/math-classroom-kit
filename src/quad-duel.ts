/**
 * 解一元二次方程式・雙人大屏對戰（八上第 4 章；老師的大觸控螢幕，兩位同學同時上台）：
 *   #/games/quad-duel?types=gcf,special,cross,complete,qf&time=300&seed=123（舊網址 ?focus=factor｜formula｜mix 仍可用）
 *
 * - 題型（老師 2026-12-11）：提公因式、乘法公式、十字交乘、配方法、公式解五個按鈕可以複選，至少選一個；題型＝這題的最佳做法。
 *
 * - 純前端，不連伺服器、不記名：左方（紅）、右方（藍）。殼（上方列、倒數、暫停、結果）沿用十字交乘雙人對戰的樣式。
 * - 每一題分三段（老師 2026-12-10）：
 *   1. 選方法：提公因式、乘法公式、十字交乘、配方法、公式解（題目是 (ax＋b)²＝c、ax²＝b 時另有開平方）。
 *      選了做不下去的方法 → 「這題用○○做不下去」、這一邊凍結 3 秒，回到選方法。最佳做法要等答對才揭曉。
 *   2. 拖拉計算過程：每個方法一套模板（shared/quad-steps.ts）；把數字磚拖進格子（或點磚再點格子；點已放的格子收回）。
 *      格子填滿就判定：錯了把錯的格子標紅、凍結 2.5 秒，之後可以修改（不換題）。十字交乘直接用十字交乘對戰的作答區（src/cross-pad.ts）。
 *   3. 把答案卡拖進答案框（四個解集合）：錯了凍結 3 秒、那張卡停用，可以再拖。
 * - 計分：答對 1 題；用最佳做法答對另得 1 顆 ★。勝負先比題數，一樣再比 ★，都一樣才平手。
 * - 兩邊各自獨立：每一邊自己的指標事件（pointerId 追蹤，同一邊同時只接受一個拖曳），兩個人同時拖互不影響。
 * - 截止時間在每個輸入前核對（不靠計時器的拍子）；暫停時凍結倒數與換題延遲一起停住。
 * - 測試用（?test=1）：time 可設 1～420 秒、freeze＝所有凍結的毫秒；畫面上帶 data-ans（格子的正解）、data-best。
 */
import './cross.css';
import './quad.css';
import { escape as esc } from './api';
import { icon } from './icons';
import { tex } from './math';
import { createCrossPad, type CrossPad } from './cross-pad';
import { crossAnswer } from '../shared/cross';
import { CROSS_DUEL_COUNTDOWN, CROSS_DUEL_SIDE_LABEL, CrossDuelTimer, crossDuelClock } from '../shared/cross-duel';
import {
  QUAD_ADVANCE_MS,
  QUAD_DUEL_TIMES,
  QUAD_METHOD_LABEL,
  QUAD_TYPES,
  QUAD_TYPE_INFO,
  QUAD_TYPE_LABEL,
  QUAD_STEP_FREEZE_MS,
  QUAD_WRONG_FREEZE_MS,
  answerSegs,
  answerText,
  quadDeck,
  quadDuelSettings,
  quadMethods,
  type QuadAnswer,
  type QuadDeck,
  type QuadItem,
  type QuadMethod,
  type QuadMethods,
  type QuadSide,
  type QuadType,
} from '../shared/quad-duel';
import { answerStep, judgeStep, quadPlan, type QuadPlan, type QuadStep, type QuadTile, type StepSeg } from '../shared/quad-steps';
import { createDuelMatcher } from './duel-match-ui';
import { recommendedQuadTypes } from '../shared/duel-match';

type Phase = 'setup' | 'countdown' | 'play' | 'paused' | 'over';
const SIDES: QuadSide[] = ['L', 'R'];
const minutes = (t: number) => (t % 60 === 0 ? `${t / 60} 分鐘` : `${t} 秒`);
const randomSeed = () => (Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0;
const DRAG_START_PX = 8;
/** 讀屏用：公式解各格的用途 */
const SLOT_ROLE: Record<string, string> = {
  b1: '分子的一次項係數 b',
  b2: '根號裡的一次項係數 b',
  a1: '4ac 的 a',
  c1: '4ac 的 c',
  a2: '分母的二次項係數 a',
  d: '判別式的值',
  nb: '分子的整數部分',
  den: '分母',
};

export function answerHtml(a: QuadAnswer): string {
  return answerSegs(a)
    // \displaystyle：分數用正常大小（行內分數在大螢幕上太小）
    .map((s) => ('tex' in s ? tex(`\\displaystyle ${s.tex}`) : `<span class="qd-word">${esc(s.text)}</span>`))
    .join('');
}
function typeOptionHtml(t: QuadType): string {
  const info = QUAD_TYPE_INFO[t];
  return `<span class="fx-label">${esc(QUAD_TYPE_LABEL[t])}</span><span class="fx-example">${tex(info.example)}<small class="fx-note">${esc(info.note)}</small></span>`;
}
const typesParam = (types: readonly QuadType[]) => types.join(',');
const NO_TYPE_HINT = '至少要選一種題型';
function timePickerHtml(name: string, time: number): string {
  return `<div class="xd-times" role="radiogroup" aria-label="時間">${QUAD_DUEL_TIMES.map((t) => `<label class="xd-time"><input type="radio" name="${name}" value="${t}" data-testid="${name}-${t}" ${t === time ? 'checked' : ''}><span>${minutes(t)}</span></label>`).join('')}</div>`;
}

/** 遊戲活動頁的卡片：題型（複選）＋時間＋開始連結 */
export function quadDuelGameCardHtml(): string {
  const t0 = 300;
  const boxes = QUAD_TYPES.map((t) => `<label class="fx-option qd-type-box selected" data-testid="card-quad-type-${t}"><input type="checkbox" class="qd-type-check" name="qd-card-type" value="${t}" checked aria-label="${esc(QUAD_TYPE_LABEL[t])}">${typeOptionHtml(t)}</label>`).join('');
  return `<article class="course-card cx-game-card xd-game-card" data-testid="game-quad-duel"><div class="course-thumb xd-thumb"><span>八年級 4-1、4-2</span><strong>解方程<small>式</small></strong><em>雙人大屏・左右對戰</em></div><div class="course-details"><h3>解一元二次方程式（雙人大屏對戰）</h3><p>兩位同學同時在大螢幕上解題，左右各一題、數字不同但題型一樣：先選方法（提公因式、乘法公式、十字交乘、配方法、公式解、開平方），再用拖拉做出計算過程，最後把答案卡拖進答案框。用最佳做法答對多得 1 顆 ★。</p><div class="course-meta">${icon('users')}大觸控螢幕，兩個人可以同時拖拉</div>${timePickerHtml('qd-card-time', t0)}<fieldset class="qd-types qd-card-types"><legend>題型（可複選）</legend><div class="fx-picker qd-type-pick">${boxes}</div></fieldset><p class="qd-types-hint" data-testid="card-quad-types-hint" role="status" aria-live="polite"></p><a class="btn primary qd-card-open" href="#/games/quad-duel?types=${typesParam(QUAD_TYPES)}&time=${t0}" data-testid="open-quad-duel">${icon('play')}<span>開始對戰</span></a></div></article>`;
}
/** 卡片：勾選題型或換時間 → 更新開始連結；一個都沒勾就不能開始 */
function syncQuadCard(card: HTMLElement) {
  const types = [...card.querySelectorAll<HTMLInputElement>('input[name="qd-card-type"]')].filter((c) => c.checked).map((c) => c.value);
  card.querySelectorAll<HTMLInputElement>('input[name="qd-card-type"]').forEach((c) => c.closest('label')!.classList.toggle('selected', c.checked));
  const time = card.querySelector<HTMLInputElement>('input[name="qd-card-time"]:checked')?.value ?? '300';
  const a = card.querySelector<HTMLAnchorElement>('[data-testid="open-quad-duel"]')!;
  const none = types.length === 0;
  if (none) a.removeAttribute('href');
  else a.href = `#/games/quad-duel?types=${types.join(',')}&time=${time}`;
  a.classList.toggle('disabled', none);
  a.setAttribute('aria-disabled', String(none));
  card.querySelector('[data-testid="card-quad-types-hint"]')!.textContent = none ? NO_TYPE_HINT : '';
}
if (typeof document !== 'undefined')
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.name !== 'qd-card-time' && el.name !== 'qd-card-type') return;
    const card = el.closest<HTMLElement>('[data-testid="game-quad-duel"]');
    if (card) syncQuadCard(card);
  });

/** 一邊的狀態 */
interface SideState {
  item: QuadItem | null;
  methods: QuadMethods | null;
  stage: 'method' | 'cross' | 'work' | 'done';
  method: QuadMethod | null;
  plan: QuadPlan | null;
  /** 方法的步驟＋最後的答案步驟 */
  steps: QuadStep[];
  stepIdx: number;
  /** 目前這一步：格子 → 磚的 key */
  fill: Record<string, string | null>;
  selected: string | null;
  wrong: Set<string>;
  /** 選錯過的方法、拖錯過的答案卡 */
  triedMethods: Set<QuadMethod>;
  triedAnswers: Set<string>;
  /** 已經寫好的式子（整理、做對的步驟） */
  lines: string[];
  cross: CrossPad | null;
  /** 這一題用鍵盤作答（換畫面後把焦點送回這一邊） */
  kb: boolean;
}
const freshSide = (): SideState => ({ item: null, methods: null, stage: 'method', method: null, plan: null, steps: [], stepIdx: 0, fill: {}, selected: null, wrong: new Set(), triedMethods: new Set(), triedAnswers: new Set(), lines: [], cross: null, kb: false });

/** 結果：先比題數，一樣再比 ★ */
export function quadWinner(score: Record<QuadSide, number>, stars: Record<QuadSide, number>): QuadSide | 'tie' {
  if (score.L !== score.R) return score.L > score.R ? 'L' : 'R';
  if (stars.L !== stars.R) return stars.L > stars.R ? 'L' : 'R';
  return 'tie';
}

export function renderQuadDuel(app: HTMLElement, route: string): void {
  const params = new URLSearchParams(route.split('?')[1] || '');
  const settings = quadDuelSettings(params);
  const testing = params.get('test') === '1';
  const freezeOf = (ms: number) => settings.freeze ?? ms;
  let urlSeed = settings.seed;
  let types: QuadType[] = [...settings.types];
  let time = settings.time;
  let seed = 0;
  let phase: Phase = 'setup';
  let round = 0;
  let deck: QuadDeck | null = null;
  let timer = new CrossDuelTimer(time * 1000);
  let tick = 0;
  let settled = 0;
  const index: Record<QuadSide, number> = { L: 0, R: 0 };
  const score: Record<QuadSide, number> = { L: 0, R: 0 };
  const stars: Record<QuadSide, number> = { L: 0, R: 0 };
  /**
   * 兩邊同一題號拿到同題型、同組最佳做法的題。一邊答對時，若對手還沒對這一題選方法（停在選方法、或還在前面的題），
   * 揭曉題型／最佳做法／★ 就等於把答案告訴對手（Codex 2026-12-11）。所以 ★ 先記在 starAt，等對手也選好這題的方法再算進畫面上的 ★。
   */
  const starAt: Record<QuadSide, number[]> = { L: [], R: [] };
  const other = (s: QuadSide): QuadSide => (s === 'L' ? 'R' : 'L');
  /** 這一邊已經「鎖定方法」的最後一題題號（停在選方法時算前一題） */
  const reach = (s: QuadSide) => (st[s].stage === 'method' ? index[s] - 1 : index[s]);
  const revealed = (s: QuadSide, i: number) => phase === 'over' || reach(other(s)) >= i;
  /** 答對畫面還在、揭曉被延後的那一題（對手選好方法時補上揭曉） */
  const waitReveal: Record<QuadSide, number> = { L: -1, R: -1 };
  function paintStars() {
    for (const s of SIDES) {
      $(`[data-testid="qd-stars-${s}"]`).textContent = String(starAt[s].filter((i) => revealed(s, i)).length);
      if (waitReveal[s] >= 0 && revealed(s, waitReveal[s])) {
        if (st[s].stage === 'done' && index[s] === waitReveal[s]) revealFeedback(s);
        waitReveal[s] = -1;
      }
    }
  }
  function revealFeedback(s: QuadSide) {
    const S = st[s];
    const best = S.methods!.best;
    const star = best.includes(S.method!);
    feedback(
      s,
      `<span class="qd-good">答對了！</span><span class="qd-best" data-testid="qd-best-${s}">題型：${esc(QUAD_TYPE_LABEL[S.item!.type])}　最佳做法 ★：${best.map((m) => esc(QUAD_METHOD_LABEL[m])).join('、')}${star ? '　<b data-testid="qd-star-got-' + s + '">＋1 ★</b>' : ''}</span>`,
      'good',
    );
  }
  const misses: Record<QuadSide, number> = { L: 0, R: 0 };
  const st: Record<QuadSide, SideState> = { L: freshSide(), R: freshSide() };
  /** 凍結（選錯方法、步驟填錯、答案拖錯）：還剩幾毫秒、從什麼時候開始算、結束後做什麼（暫停時停住） */
  const pen: Record<QuadSide, { left: number; since: number; timer: number; then: () => void } | null> = { L: null, R: null };
  /** 等著換畫面（答對後換題、十字交乘做完換答案卡；暫停時停住） */
  const adv: Record<QuadSide, { left: number; since: number; timer: number; fn: () => void } | null> = { L: null, R: null };
  const now = () => performance.now();

  const sideHtml = (s: QuadSide) =>
    `<section class="xd-side qd-side ${s === 'L' ? 'red' : 'blue'}" data-side="${s}" data-testid="qd-side-${s}" aria-label="${CROSS_DUEL_SIDE_LABEL[s]}"><header class="xd-side-head"><strong id="qd-side-label-${s}" data-testid="qd-side-label-${s}">${CROSS_DUEL_SIDE_LABEL[s]}</strong><span class="xd-count" aria-live="polite">答對 <b data-testid="qd-score-${s}">0</b> 題　<span class="qd-star-count">★ <b data-testid="qd-stars-${s}">0</b></span></span></header><div class="qd-pad" id="qd${s}-pad" data-testid="qd-pad-${s}"><div class="qd-top"><div class="qd-kind" data-testid="qd-kind-${s}"></div><div class="qd-eq" data-testid="qd-eq-${s}"></div></div><div class="qd-body" data-testid="qd-body-${s}"></div><div class="qd-feedback" data-testid="qd-feedback-${s}" role="status" aria-live="polite"></div></div></section>`;
  const typeButtons = () =>
    QUAD_TYPES.map((t) => {
      const on = types.includes(t);
      return `<button type="button" class="fx-option ${on ? 'selected' : ''}" data-qd="type" data-type="${t}" data-testid="qd-type-${t}" aria-pressed="${on}" aria-label="${esc(QUAD_TYPE_LABEL[t])}">${typeOptionHtml(t)}</button>`;
    }).join('');

  const matcher = createDuelMatcher({
    prefix: 'qd',
    onSuggestDifficulty(avgScore) {
      types = recommendedQuadTypes(avgScore);
      root.querySelectorAll<HTMLElement>('[data-qd="type"]').forEach((b) => {
        const on = types.includes(b.dataset.type as QuadType);
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', String(on));
      });
      syncStart();
    },
    onStartNextPair() {
      if (!types.length) return;
      startRound(randomSeed());
    },
  });

  app.className = 'cross-app cross-duel-app quad-duel-app';
  app.innerHTML = `<div class="xd-root qd-root" id="qd-root" data-testid="quad-duel" data-phase="setup"><header class="cx-top xd-top"><a class="icon-btn" href="#/games" aria-label="返回遊戲活動" title="返回遊戲活動">${icon('back')}</a><h1>解一元二次方程式<small>雙人對戰</small></h1><span class="xd-focus-tag" id="qd-focus-tag" data-testid="qd-focus-tag"></span><div class="xd-timer" id="qd-timer" data-testid="qd-timer" role="timer" aria-label="剩下時間">${crossDuelClock(time * 1000)}</div><div class="xd-controls"><button type="button" class="btn secondary" data-qd="pause" id="qd-pause" data-testid="qd-pause" disabled>${icon('clock')}<span>暫停</span></button><button type="button" class="btn secondary" data-qd="end" id="qd-end" data-testid="qd-end" disabled>${icon('close')}<span>結束</span></button><button type="button" class="icon-btn" data-qd="fullscreen" aria-label="全螢幕" title="全螢幕">${icon('expand')}</button></div></header><main class="xd-arena">${sideHtml('L')}<div class="xd-divider" aria-hidden="true"></div>${sideHtml('R')}</main><div class="xd-overlay xd-setup" id="qd-setup" data-testid="qd-setup"><div class="xd-panel"><h2>解一元二次方程式・雙人對戰</h2><p>左右兩位同學同時解方程式，兩邊數字不同、題型一樣。先選方法，再用拖拉做出計算過程，最後把答案卡拖進答案框；選錯方法、填錯會凍結幾秒。答對多的獲勝，題數一樣比 ★（用最佳做法答對才有 ★）。</p>${matcher.panelHtml()}<h3>題型<small>（可複選，題型＝這題的最佳做法）</small></h3><div class="fx-picker xd-focus-pick qd-type-pick" role="group" aria-label="選擇題型（可複選）" id="qd-type-pick">${typeButtons()}</div><p class="qd-types-hint" id="qd-types-hint" data-testid="qd-types-hint" role="status" aria-live="polite"></p><h3>時間</h3>${timePickerHtml('qd-time', time)}<button type="button" class="btn primary xd-start" data-qd="start" data-testid="qd-start" id="qd-start">${icon('play')}<span>開始</span></button><div class="xd-setup-links"><a class="btn quiet" href="#/games" data-testid="qd-setup-back">${icon('back')}<span>返回遊戲活動</span></a></div></div></div><div class="xd-overlay xd-countdown" id="qd-countdown" data-testid="qd-countdown" hidden><span id="qd-count-num"></span></div><div class="xd-overlay xd-paused" id="qd-paused" data-testid="qd-paused" hidden><div class="xd-panel"><h2>暫停中</h2><button type="button" class="btn primary" data-qd="resume" data-testid="qd-resume">${icon('play')}<span>繼續</span></button></div></div><div class="xd-overlay xd-result" id="qd-result" data-testid="qd-result" hidden><div class="xd-panel"><p class="xd-result-kicker" id="qd-result-kicker">時間到</p><h2 id="qd-result-title" data-testid="qd-result-title"></h2><div class="xd-result-scores"><div class="red"><span id="qd-result-name-L">${CROSS_DUEL_SIDE_LABEL.L}</span><b data-testid="qd-final-L">0</b><small data-testid="qd-final-detail-L">題</small></div><div class="blue"><span id="qd-result-name-R">${CROSS_DUEL_SIDE_LABEL.R}</span><b data-testid="qd-final-R">0</b><small data-testid="qd-final-detail-R">題</small></div></div><div class="xd-result-actions"><button type="button" class="btn primary" data-qd="again" data-testid="qd-again">${icon('undo')}<span>再來一局</span></button><button type="button" class="btn secondary" id="qd-next-pair" data-dm-act="next-pair" data-testid="qd-next-pair" hidden>${icon('users')}<span>換下一組同級對手</span></button><button type="button" class="btn secondary" data-qd="menu" data-testid="qd-menu">${icon('menu')}<span>回選單</span></button></div></div></div></div>`;
  const root = app.querySelector<HTMLElement>('#qd-root')!;
  matcher.bind(root);
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const alive = () => root.isConnected;
  const side = (s: QuadSide) => $(`[data-side="${s}"]`);
  const body = (s: QuadSide) => $(`[data-testid="qd-body-${s}"]`);
  const feedback = (s: QuadSide, html: string, cls = '') => {
    const el = $(`[data-testid="qd-feedback-${s}"]`);
    el.className = `qd-feedback ${cls}`;
    el.innerHTML = html;
  };

  function inTime(): boolean {
    if (phase !== 'play') return false;
    if (!timer.over(now())) return true;
    finish();
    return false;
  }
  const recheck = () => {
    if (!alive()) return teardown();
    if (phase === 'play') {
      paintClock();
      inTime();
    }
  };
  const teardown = () => {
    document.removeEventListener('visibilitychange', recheck);
    window.removeEventListener('focus', recheck);
    window.removeEventListener('pageshow', recheck);
    window.removeEventListener('hashchange', teardown);
    window.removeEventListener('pointerup', releaseCross, true);
    window.removeEventListener('pointercancel', releaseCross, true);
    window.removeEventListener('resize', refit);
    document.removeEventListener('fullscreenchange', refit);
    cancelAnimationFrame(fitRaf);
    stopTimers();
    matcher.teardown();
  };
  window.addEventListener('hashchange', teardown);
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('focus', recheck);
  window.addEventListener('pageshow', recheck);

  function setPhase(p: Phase) {
    phase = p;
    root.dataset.phase = p;
    $('#qd-setup').hidden = p !== 'setup';
    $('#qd-countdown').hidden = p !== 'countdown';
    $('#qd-paused').hidden = p !== 'paused';
    $('#qd-result').hidden = p !== 'over';
    // 遮罩出現時（設定、倒數、暫停、結算）底下的題區不能用 Tab 進去
    $('.xd-arena').inert = p !== 'play';
    const playing = p === 'play' || p === 'paused';
    $<HTMLButtonElement>('#qd-pause').disabled = !playing;
    $<HTMLButtonElement>('#qd-end').disabled = !playing;
    $('#qd-pause').querySelector('span')!.textContent = p === 'paused' ? '繼續' : '暫停';
    for (const s of SIDES) st[s].cross?.freeze(p !== 'play');
  }
  /** 一個題型都沒選：開始鈕不能按、顯示提示 */
  function syncStart() {
    const none = types.length === 0;
    $<HTMLButtonElement>('#qd-start').disabled = none;
    $('#qd-types-hint').textContent = none ? NO_TYPE_HINT : '';
  }
  function syncUrl() {
    const t = testing ? `&test=1${settings.freeze !== null ? `&freeze=${settings.freeze}` : ''}` : '';
    history.replaceState(null, '', `#/games/quad-duel?types=${typesParam(types)}&time=${time}&seed=${seed}${t}`);
  }
  function clearPenalty(s: QuadSide) {
    if (pen[s]) clearTimeout(pen[s]!.timer);
    pen[s] = null;
    side(s).classList.remove('qd-frozen');
  }
  function stopTimers() {
    clearInterval(tick);
    for (const s of SIDES) {
      if (adv[s]) clearTimeout(adv[s]!.timer);
      adv[s] = null;
      clearPenalty(s);
      cancelDrag(s);
    }
  }

  /* ───────── 畫面：一邊 ───────── */
  const segHtml = (s: QuadSide, segs: StepSeg[], step: QuadStep): string =>
    segs
      .map((g) => {
        if ('tex' in g) return `<span class="qd-tx">${tex(g.tex)}</span>`;
        if ('text' in g) return `<span class="qd-txt">${esc(g.text)}</span>`;
        if ('frac' in g) return `<span class="qd-frac"><span class="qd-num">${segHtml(s, g.frac[0], step)}</span><span class="qd-den">${segHtml(s, g.frac[1], step)}</span></span>`;
        if ('sqrt' in g) return `<span class="qd-sqrt"><span class="qd-rad" aria-hidden="true">√</span><span class="qd-radicand">${segHtml(s, g.sqrt, step)}</span></span>`;
        const key = st[s].fill[g.slot];
        const tile = key ? step.tiles.find((t) => t.key === key) : null;
        const inner = tile ? tileFace(s, tile, g.paren && tile.neg) : '<span class="qd-slot-empty">?</span>';
        const ans = testing ? ` data-ans="${esc(step.answers[0][g.slot])}"` : '';
        const bad = st[s].wrong.has(g.slot);
        const name = step.final ? '答案框' : `第 ${step.slots.indexOf(g.slot) + 1} 格（共 ${step.slots.length} 格${SLOT_ROLE[g.slot] ? `，${SLOT_ROLE[g.slot]}` : ''}）`;
        return `<span class="qd-slot ${tile ? 'filled' : ''} ${bad ? 'bad' : ''} ${step.final ? 'ans' : ''}" data-slot="${g.slot}" data-testid="qd-slot-${s}-${g.slot}" role="button" tabindex="0" aria-label="${name}${tile ? `：${esc(tileLabel(s, tile))}` : '：空的'}${bad ? '，不對' : ''}"${ans}>${inner}</span>`;
      })
      .join('');
  function tileFace(s: QuadSide, t: QuadTile, paren = false): string {
    if (t.answer !== undefined) return `<span class="qd-ans-face">${answerHtml(st[s].item!.options[t.answer])}</span>`;
    if (t.text) return `<span class="qd-word">${esc(t.text)}</span>`;
    return tex(paren ? `(${t.tex})` : t.tex!);
  }
  function tileLabel(s: QuadSide, t: QuadTile): string {
    if (t.answer !== undefined) return answerText(st[s].item!.options[t.answer]);
    if (t.text) return t.text;
    return t.tex!.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2').replace(/\\sqrt\{(\d+)\}/g, '√$1').replace(/-/g, '−');
  }
  const curStep = (s: QuadSide) => st[s].steps[st[s].stepIdx] || null;

  function renderSide(s: QuadSide) {
    const S = st[s];
    const el = side(s);
    el.dataset.stage = S.stage;
    el.dataset.method = S.method || '';
    const step = S.stage === 'work' ? curStep(s) : null;
    el.dataset.step = step?.id || '';
    if (testing && S.methods) {
      el.dataset.best = S.methods.best.join(',');
      el.dataset.valid = S.methods.valid.join(',');
      el.dataset.type = S.item?.type ?? '';
    }
    const lines = S.lines.length ? `<div class="qd-lines" data-testid="qd-lines-${s}">${S.lines.map((l) => `<div class="qd-line">${tex(l)}</div>`).join('')}</div>` : '';
    let html = '';
    if (S.stage === 'method') {
      html = `<p class="qd-ask">要用哪個方法？</p><div class="qd-methods" role="group" aria-label="選方法" data-testid="qd-methods-${s}">${S.methods!.shown
        .map((m) => `<button type="button" class="qd-method ${S.triedMethods.has(m) ? 'tried' : ''}" data-method="${m}" data-testid="qd-method-${s}-${m}" ${S.triedMethods.has(m) ? 'disabled' : ''}>${esc(QUAD_METHOD_LABEL[m])}</button>`)
        .join('')}</div>`;
    } else if (S.stage === 'cross') {
      html = `<div class="qd-method-tag">${esc(QUAD_METHOD_LABEL.cross)}</div>${lines}<div class="xd-pad cx-pad qd-crosshost" data-testid="qd-cross-${s}"></div>`;
    } else if (S.stage === 'work' && step) {
      html = `<div class="qd-method-tag">${esc(QUAD_METHOD_LABEL[S.method!])}</div>${lines}<div class="qd-step ${step.final ? 'final' : ''}" data-testid="qd-step-${s}" data-step="${step.id}"><p class="qd-step-title">${esc(step.title)}</p><div class="qd-tpl">${step.final ? '<span class="qd-txt">解：</span>' : ''}${segHtml(s, step.segs, step)}</div></div><div class="qd-tray ${step.final ? 'answers' : ''}" data-testid="qd-tray-${s}" aria-label="數字磚">${step.tiles
        .map((t) => {
          const off = S.triedAnswers.has(t.key);
          return `<button type="button" class="qd-tile ${S.selected === t.key ? 'selected' : ''} ${t.answer !== undefined ? 'answer' : ''} ${t.text ? 'word' : ''}" data-tile="${esc(t.key)}" data-testid="qd-tile-${s}-${t.id}" ${off ? 'disabled' : ''} aria-pressed="${S.selected === t.key}" aria-label="${esc(tileLabel(s, t))}">${tileFace(s, t)}</button>`;
        })
        .join('')}</div>`;
    } else if (S.stage === 'done') {
      html = `<div class="qd-method-tag">${esc(QUAD_METHOD_LABEL[S.method!])}</div>${lines}`;
    }
    const act = document.activeElement as HTMLElement | null;
    const mine = !act || act === document.body || side(s).contains(act);
    const keep = act && body(s).contains(act) ? (act.dataset.tile ? `[data-tile="${CSS.escape(act.dataset.tile)}"]` : act.dataset.slot ? `[data-slot="${CSS.escape(act.dataset.slot)}"]` : act.dataset.method ? `[data-method="${act.dataset.method}"]` : null) : null;
    body(s).innerHTML = html;
    fitStep(s);
    if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => refit());
    if (S.kb && mine) {
      const same = keep ? body(s).querySelector<HTMLElement>(`${keep}:not([disabled])`) : null;
      (same || body(s).querySelector<HTMLElement>('.qd-method:not([disabled]), .qd-tile:not([disabled])'))?.focus();
    }
  }

  /**
   * 計算過程的模板放不下半邊時自動縮小（老師 2026-12-11：1920×1080 大屏上公式解代入那一步右邊的 c 格子被截到）。
   * 量模板的實際寬度 → 用 --qd-k 同比例縮小字與格子（不是 transform，格子的熱區跟著變、拖放照常）；
   * 格子最小 44px（觸控熱區），縮到底還放不下就讓分子／根號內換行（qd-tight）再量一次。每次重畫與視窗大小改變都重算。
   */
  function fitStep(s: QuadSide) {
    const stepEl = body(s).querySelector<HTMLElement>('.qd-step');
    const tpl = stepEl?.querySelector<HTMLElement>('.qd-tpl');
    if (!stepEl || !tpl) return fitHeight(s);
    // 看不見（寬度 0）時不量，等看得見再量
    if (!stepEl.clientWidth) return;
    stepEl.classList.remove('qd-tight');
    const avail = () => {
      const cs = getComputedStyle(stepEl);
      // 留 2% 不貼邊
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
    stepEl.dataset.k = getComputedStyle(stepEl).getPropertyValue('--qd-k').trim() || '1';
    fitHeight(s);
  }
  /**
   * 高度不夠（例如 1280×720、有瀏覽器工具列的 1920×960，答案卡在最下面被切掉）：
   * 先只留最後一行算式 → 答案卡縮小 → 再收起算式與步驟標題、答案卡再縮（卡片至少 44px 高）。
   */
  function fitHeight(s: QuadSide) {
    const b = body(s);
    b.classList.remove('qd-short1', 'qd-short2', 'qd-scroll');
    b.style.setProperty('--qd-ak', '1');
    const over = () => b.scrollHeight > b.clientHeight + 1;
    if (!b.clientHeight || !over()) return;
    b.classList.add('qd-short1');
    if (!over()) return;
    for (const k of [0.9, 0.85, 0.8, 0.75, 0.7, 0.65]) if (over()) b.style.setProperty('--qd-ak', String(k));
    if (!over()) return;
    b.classList.add('qd-short2');
    for (const k of [0.6, 0.55, 0.5, 0.45, 0.4]) if (over()) b.style.setProperty('--qd-ak', String(k));
    // 還是放不下（極矮的視窗）：讓這一邊可以上下捲動，答案卡一定點得到
    if (over()) b.classList.add('qd-scroll');
  }
  let fitRaf = 0;
  const refit = () => {
    if (!alive()) return window.removeEventListener('resize', refit);
    cancelAnimationFrame(fitRaf);
    fitRaf = requestAnimationFrame(() => (alive() ? SIDES.forEach(fitStep) : teardown()));
  };
  // KaTeX 字型晚載入時字寬會變：載完再量一次
  document.fonts?.ready.then(refit);
  window.addEventListener('resize', refit);
  document.addEventListener('fullscreenchange', refit);

  function dropCross(s: QuadSide) {
    const c = st[s].cross;
    st[s].cross = null;
    crossPtr[s] = null;
    if (!c) return;
    c.cancelDrag();
    c.endPenalty();
  }
  function loadSide(s: QuadSide) {
    const item = deck!.item(s, index[s]);
    const S = st[s];
    dropCross(s);
    Object.assign(S, freshSide(), { kb: S.kb });
    S.item = item;
    S.methods = quadMethods(item);
    const el = side(s);
    el.dataset.index = String(index[s]);
    queueMicrotask(paintStars);
    // 題型、形狀只在測試模式掛（老師 2026-12-11：不能在畫面或 DOM 透露這題該用哪個方法）
    if (testing) el.dataset.shape = item.shape;
    else delete el.dataset.shape;
    $(`[data-testid="qd-kind-${s}"]`).textContent = `第 ${index[s] + 1} 題`;
    $(`[data-testid="qd-eq-${s}"]`).innerHTML = tex(item.eq, true);
    feedback(s, '');
    renderSide(s);
  }

  /* ───────── 作答 ───────── */
  const canAct = (s: QuadSide) => !pen[s] && !adv[s] && st[s].stage !== 'done' && inTime();

  function chooseMethod(s: QuadSide, m: QuadMethod) {
    const S = st[s];
    if (S.stage !== 'method' || S.triedMethods.has(m) || !canAct(s)) return;
    if (!S.methods!.valid.includes(m)) {
      S.triedMethods.add(m);
      misses[s]++;
      renderSide(s);
      penalty(s, freezeOf(QUAD_WRONG_FREEZE_MS), `<span class="qd-bad">這題用${esc(QUAD_METHOD_LABEL[m])}做不下去：${esc(S.methods!.why[m] || '')}</span>`, () => {
        feedback(s, '<span class="qd-hint">再選一個方法</span>');
      });
      return;
    }
    S.method = m;
    S.plan = quadPlan(S.item!, m);
    queueMicrotask(paintStars);
    S.lines = [...S.plan.prelude];
    feedback(s, '');
    if (S.plan.cross) {
      S.stage = 'cross';
      renderSide(s);
      const host = body(s).querySelector<HTMLElement>('.qd-crosshost')!;
      const r = round;
      const pad = createCrossPad({
        host,
        prefix: `qc${s}`,
        cardPrefix: `${s}${index[s]}`,
        guard: () => phase === 'play' && !pen[s] && !adv[s] && inTime(),
        // 十字圖填錯：和其他步驟一樣凍結 2.5 秒、算一次錯
        onWrong: () => {
          if (r === round) misses[s]++;
        },
        onSolved: () => {
          if (r !== round || S.stage !== 'cross') return;
          S.lines.push(S.plan!.crossDone!);
          // 轉場也用換題的延遲（暫停時停住、結算或離開時取消）
          armAdvance(s, r, 600, () => {
            if (S.stage !== 'cross') return;
            dropCross(s);
            startSteps(s, [answerStep(S.item!)]);
          });
        },
        freezeMs: settings.freeze ?? QUAD_STEP_FREEZE_MS,
      });
      S.cross = pad;
      pad.load(S.plan.cross);
      if (S.kb) (host.querySelector<HTMLElement>('.cx-card:not([disabled]), .cx-kbtn:not([disabled])') || host.querySelector<HTMLElement>('.cx-slot'))?.focus();
      if (testing) host.dataset.crossAns = Object.entries(crossAnswer(S.plan.cross)).map(([k, v]) => `${k}:${v}`).join(',');
    } else startSteps(s, [...S.plan.steps, answerStep(S.item!)]);
  }
  function startSteps(s: QuadSide, steps: QuadStep[]) {
    const S = st[s];
    S.stage = 'work';
    S.steps = steps;
    S.stepIdx = 0;
    resetStep(s);
    renderSide(s);
  }
  function resetStep(s: QuadSide) {
    const S = st[s];
    const step = curStep(s)!;
    S.fill = Object.fromEntries(step.slots.map((x) => [x, null]));
    S.selected = null;
    S.wrong = new Set();
  }
  /** 把磚放進格子（覆蓋原本的） */
  function place(s: QuadSide, key: string, slot: string) {
    const S = st[s];
    const step = curStep(s);
    if (S.stage !== 'work' || !step || !step.slots.includes(slot) || !step.tiles.some((t) => t.key === key) || S.triedAnswers.has(key) || !canAct(s)) return;
    S.fill[slot] = key;
    S.wrong.delete(slot);
    S.selected = null;
    if (step.slots.every((x) => S.fill[x])) return judge(s);
    renderSide(s);
  }
  function clearSlot(s: QuadSide, slot: string) {
    const S = st[s];
    if (S.stage !== 'work' || !S.fill[slot] || !canAct(s)) return;
    S.fill[slot] = null;
    S.wrong.delete(slot);
    renderSide(s);
  }
  function selectTile(s: QuadSide, key: string) {
    const S = st[s];
    if (S.stage !== 'work' || S.triedAnswers.has(key) || !canAct(s)) return;
    S.selected = S.selected === key ? null : key;
    renderSide(s);
  }
  function tapSlot(s: QuadSide, slot: string) {
    const S = st[s];
    if (S.selected) place(s, S.selected, slot);
    else clearSlot(s, slot);
  }
  function judge(s: QuadSide) {
    const S = st[s];
    const step = curStep(s)!;
    const j = judgeStep(step, S.fill);
    if (j.ok) {
      // 上一步已經寫出 x＝…（公式解、開平方）時，答案卡那一行不再重複寫
      const last = S.lines[S.lines.length - 1] || '';
      if (!(step.final && last.startsWith('x='))) S.lines.push(step.done);
      if (step.final) return solved(s);
      S.stepIdx++;
      resetStep(s);
      feedback(s, '<span class="qd-good">對了！</span>');
      renderSide(s);
      return;
    }
    misses[s]++;
    S.wrong = new Set(j.wrong);
    renderSide(s);
    if (step.final) {
      const key = S.fill.ans!;
      penalty(s, freezeOf(QUAD_WRONG_FREEZE_MS), '<span class="qd-bad">答案不對</span>', () => {
        S.triedAnswers.add(key);
        S.fill.ans = null;
        S.wrong = new Set();
        feedback(s, '<span class="qd-hint">再拖一張答案卡</span>');
        renderSide(s);
      });
    } else
      penalty(s, freezeOf(QUAD_STEP_FREEZE_MS), '<span class="qd-bad">紅色的格子不對</span>', () => {
        feedback(s, '<span class="qd-hint">把紅色的格子改一改</span>');
      });
  }
  function solved(s: QuadSide) {
    const S = st[s];
    if (!inTime()) return;
    const best = S.methods!.best;
    const star = best.includes(S.method!);
    score[s]++;
    if (star) (stars[s]++, starAt[s].push(index[s]));
    $(`[data-testid="qd-score-${s}"]`).textContent = String(score[s]);
    S.stage = 'done';
    S.selected = null;
    renderSide(s);
    paintStars();
    if (!revealed(s, index[s])) {
      waitReveal[s] = index[s];
      feedback(s, `<span class="qd-good">答對了！</span><span class="qd-best" data-testid="qd-best-${s}">對手也選好方法後，再公布題型和 ★</span>`, 'good');
    } else revealFeedback(s);
    armAdvance(s, round, QUAD_ADVANCE_MS);
  }
  /** 這一邊凍結 ms 毫秒（暫停時停住），結束後執行 then */
  function penalty(s: QuadSide, ms: number, html: string, then: () => void) {
    cancelDrag(s);
    clearPenalty(s);
    feedback(s, `${html}<span class="qd-wait" data-testid="qd-wait-${s}"></span>`, 'bad');
    side(s).classList.add('qd-frozen');
    pen[s] = { left: ms, since: now(), timer: 0, then };
    armPenalty(s, round);
  }
  function armPenalty(s: QuadSide, r: number) {
    const p = pen[s];
    if (!p) return;
    p.since = now();
    const paint = () => {
      const w = side(s).querySelector<HTMLElement>('.qd-wait');
      if (w) w.textContent = `${Math.ceil(Math.max(0, p.left - (now() - p.since)) / 1000)} 秒`;
    };
    paint();
    p.timer = window.setTimeout(function run() {
      if (!alive() || r !== round || pen[s] !== p) return;
      if (phase === 'paused') return; // 繼續時重新 arm
      const left = p.left - (now() - p.since);
      if (left <= 0) {
        clearPenalty(s);
        if (phase === 'play' && inTime()) p.then();
        return;
      }
      paint();
      p.timer = window.setTimeout(run, Math.min(250, left));
    }, Math.min(250, p.left));
  }
  function armAdvance(s: QuadSide, r: number, left: number, fn: () => void = () => nextQuestion(s)) {
    if (adv[s]) clearTimeout(adv[s]!.timer);
    const a = { left, since: now(), timer: 0, fn };
    adv[s] = a;
    a.timer = window.setTimeout(() => {
      // 截止時間到了就結算（不等計時器的拍子），不換畫面
      if (!alive() || r !== round || adv[s] !== a || !inTime()) return;
      adv[s] = null;
      fn();
    }, left);
  }
  function nextQuestion(s: QuadSide) {
    // 只在對戰中換題（暫停中不換；繼續後由剩餘時間接著算）
    if (!alive() || phase !== 'play' || !inTime()) return;
    index[s]++;
    loadSide(s);
  }

  /* ───────── 一局 ───────── */
  function startRound(newSeed: number) {
    matcher.markCurrentPlayed();
    stopTimers();
    round++;
    seed = newSeed;
    syncUrl();
    deck = quadDeck(seed, types);
    timer = new CrossDuelTimer(time * 1000);
    settled = 0;
    delete root.dataset.settled;
    for (const s of SIDES) {
      index[s] = 0;
      score[s] = 0;
      stars[s] = 0;
      starAt[s] = [];
      waitReveal[s] = -1;
      misses[s] = 0;
      $(`[data-testid="qd-score-${s}"]`).textContent = '0';
      $(`[data-testid="qd-stars-${s}"]`).textContent = '0';
      st[s].kb = false;
      loadSide(s);
    }
    root.dataset.seed = String(seed);
    root.dataset.types = typesParam(types);
    $('#qd-focus-tag').innerHTML = `<span class="fx-label">題型</span><span>${types.map((t) => esc(QUAD_TYPE_LABEL[t])).join('、')}</span>`;
    $('#qd-timer').textContent = crossDuelClock(time * 1000);
    $('#qd-timer').classList.remove('low');
    setPhase('countdown');
    const r = round;
    let n = CROSS_DUEL_COUNTDOWN;
    const step = () => {
      if (!alive() || r !== round || phase !== 'countdown') return;
      if (n > 0) {
        $('#qd-count-num').textContent = String(n--);
        window.setTimeout(step, 1000);
      } else play();
    };
    step();
  }
  function play() {
    timer.start(now());
    setPhase('play');
    const r = round;
    tick = window.setInterval(() => {
      if (!alive() || r !== round) return clearInterval(tick);
      paintClock();
      inTime();
    }, 100);
  }
  function paintClock() {
    const left = timer.remaining(now());
    const txt = crossDuelClock(left);
    const el = $('#qd-timer');
    if (el.textContent !== txt) el.textContent = txt;
    el.classList.toggle('low', left <= 10_000);
  }
  function finish() {
    if (phase === 'over' || phase === 'setup' || phase === 'countdown') return;
    settled++;
    root.dataset.settled = String(settled);
    stopTimers();
    paintClock();
    setPhase('over');
    paintStars();
    const w = quadWinner(score, stars);
    root.dataset.winner = w;
    $('#qd-result').dataset.winner = w;
    const tieBreak = w !== 'tie' && score.L === score.R;
    const lb = matcher.labels();
    const winLabel = w === 'tie' ? '' : matcher.hasActivePair() ? lb[w] : CROSS_DUEL_SIDE_LABEL[w];
    $('#qd-result-title').textContent =
      w === 'tie' ? `平手！${score.L} 比 ${score.R}，★ ${stars.L} 比 ${stars.R}` : `${winLabel}獲勝！${tieBreak ? `題數一樣（${score.L} 題），★ ${Math.max(stars.L, stars.R)} 比 ${Math.min(stars.L, stars.R)}` : `${Math.max(score.L, score.R)} 比 ${Math.min(score.L, score.R)}`}`;
    matcher.syncResultActions(root);
    $('#qd-result-kicker').textContent = timer.over(now()) ? '時間到' : '對戰結束';
    for (const s of SIDES) {
      $(`[data-testid="qd-final-${s}"]`).textContent = String(score[s]);
      $(`[data-testid="qd-final-detail-${s}"]`).textContent = `題　★ ${stars[s]}（錯 ${misses[s]} 次）`;
    }
    $('[data-qd="again"]').focus();
  }
  function pause(on: boolean) {
    if (on && phase === 'play') {
      // 用同一個時間點判斷截止與暫停：截止那一刻按暫停就直接結算，不會卡在 0:00
      const t = now();
      if (timer.over(t)) return finish();
      timer.pause(t);
      for (const s of SIDES) {
        cancelDrag(s);
        const p = pen[s];
        if (p) {
          clearTimeout(p.timer);
          p.left -= t - p.since;
        }
        const a = adv[s];
        if (a) {
          clearTimeout(a.timer);
          a.left = Math.max(0, a.left - (t - a.since));
        }
      }
      setPhase('paused');
      $<HTMLButtonElement>('[data-qd="resume"]').focus();
    } else if (!on && phase === 'paused') {
      timer.resume(now());
      setPhase('play');
      $<HTMLButtonElement>('#qd-pause').focus();
      for (const s of SIDES) {
        if (pen[s]) armPenalty(s, round);
        const a = adv[s];
        if (a) armAdvance(s, round, a.left, a.fn);
      }
    }
  }
  function menu() {
    stopTimers();
    round++;
    $('#qd-type-pick').innerHTML = typeButtons();
    syncStart();
    setPhase('setup');
  }

  /* ───────── 指標事件：每一邊自己的拖曳與點選（pointerId 追蹤） ───────── */
  type Drag = { key: string; el: HTMLElement; pointerId: number; x0: number; y0: number; moved: boolean; ghost: HTMLElement | null; over: HTMLElement | null };
  type Tap = { kind: 'slot'; slot: string } | { kind: 'method'; m: QuadMethod };
  const drags: Record<QuadSide, Drag | null> = { L: null, R: null };
  /** 十字交乘作答區正在操作的那根手指（一邊一次一根） */
  const crossPtr: Record<QuadSide, number | null> = { L: null, R: null };
  const taps: Record<QuadSide, Map<number, Tap & { x0: number; y0: number }>> = { L: new Map(), R: new Map() };
  const capture = (el: Element, id: number) => {
    try {
      el.setPointerCapture(id);
    } catch {
      /* 合成事件沒有可擷取的指標 */
    }
  };
  function endDrag(s: QuadSide) {
    const d = drags[s];
    if (!d) return;
    drags[s] = null;
    d.ghost?.remove();
    d.el.classList.remove('lifting');
    d.over?.classList.remove('over');
    try {
      if (d.el.hasPointerCapture?.(d.pointerId)) d.el.releasePointerCapture(d.pointerId);
    } catch {
      /* 指標已經不在 */
    }
  }
  function cancelDrag(s: QuadSide) {
    endDrag(s);
    taps[s].clear();
    crossPtr[s] = null;
  }
  for (const s of SIDES) {
    const host = $(`[data-testid="qd-pad-${s}"]`);
    const inCross = (t: EventTarget | null) => !!(t as HTMLElement)?.closest?.('.qd-crosshost');
    // 十字交乘作答區：同一邊同時只讓一根手指操作（第二根在捕獲階段就擋掉，傳不到作答區）。
    // 只在作答區能作答時上鎖；那根手指在任何地方放開／取消（掛在 window）、或凍結、暫停、換題、結算時解鎖。
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (!inCross(e.target)) return;
        const held = crossPtr[s];
        if (held !== null && held !== e.pointerId) {
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        if (st[s].stage === 'cross' && st[s].cross && phase === 'play' && !pen[s] && !adv[s] && !st[s].cross.state.penalty) crossPtr[s] = e.pointerId;
      },
      true,
    );
    // 第二根手指的移動、放開也不讓作答區看到
    for (const t of ['pointermove', 'pointerup', 'pointercancel'] as const)
      host.addEventListener(
        t,
        (e) => {
          const held = crossPtr[s];
          if (inCross(e.target) && held !== null && e.pointerId !== held) e.stopPropagation();
        },
        true,
      );
    /** 放下的目標：只找這一邊裡的格子 */
    const dropAt = (x: number, y: number): HTMLElement | null => {
      const el = document.elementFromPoint(x, y) as HTMLElement | null;
      const hit = (el?.closest('[data-slot]') as HTMLElement) || null;
      return hit && host.contains(hit) && !inCross(hit) ? hit : null;
    };
    host.addEventListener('pointerdown', (e) => {
      if (inCross(e.target)) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (phase !== 'play' || pen[s]) return;
      // 同一邊同時只接受一個指標操作（拖曳或點選）；其他手指一律不理
      if (drags[s] || taps[s].size) return;
      const t = e.target as HTMLElement;
      const tile = t.closest<HTMLButtonElement>('.qd-tile');
      if (tile) {
        if (tile.disabled || !canAct(s)) return;
        e.preventDefault();
        drags[s] = { key: tile.dataset.tile!, el: tile, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, over: null };
        capture(tile, e.pointerId);
        return;
      }
      const slot = t.closest<HTMLElement>('[data-slot]');
      const mb = t.closest<HTMLButtonElement>('.qd-method');
      const tap: Tap | null = mb ? (mb.disabled ? null : { kind: 'method', m: mb.dataset.method as QuadMethod }) : slot ? { kind: 'slot', slot: slot.dataset.slot! } : null;
      if (!tap) return;
      e.preventDefault();
      taps[s].set(e.pointerId, { ...tap, x0: e.clientX, y0: e.clientY });
      capture((mb || slot)!, e.pointerId);
    });
    host.addEventListener('pointermove', (e) => {
      const tp = taps[s].get(e.pointerId);
      if (tp && Math.hypot(e.clientX - tp.x0, e.clientY - tp.y0) >= DRAG_START_PX * 2) taps[s].delete(e.pointerId);
      const d = drags[s];
      if (!d || e.pointerId !== d.pointerId) return;
      const dx = e.clientX - d.x0,
        dy = e.clientY - d.y0;
      if (!d.moved) {
        if (Math.hypot(dx, dy) < DRAG_START_PX) return;
        d.moved = true;
        const r = d.el.getBoundingClientRect();
        const g = d.el.cloneNode(true) as HTMLElement;
        g.className = `${d.el.className} qd-ghost`;
        g.removeAttribute('data-testid');
        g.removeAttribute('data-tile');
        g.setAttribute('aria-hidden', 'true');
        g.tabIndex = -1;
        Object.assign(g.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, fontSize: getComputedStyle(d.el).fontSize, minWidth: '0', minHeight: '0' });
        root.append(g);
        d.ghost = g;
        d.el.classList.add('lifting');
      }
      e.preventDefault();
      d.ghost!.style.transform = `translate(${dx}px, ${dy}px)`;
      const over = dropAt(e.clientX, e.clientY);
      if (over !== d.over) {
        d.over?.classList.remove('over');
        over?.classList.add('over');
        d.over = over;
      }
    });
    host.addEventListener('pointerup', (e) => {
      const tp = taps[s].get(e.pointerId);
      if (tp) {
        taps[s].delete(e.pointerId);
        st[s].kb = false;
        if (tp.kind === 'method') chooseMethod(s, tp.m);
        else tapSlot(s, tp.slot);
        return;
      }
      const d = drags[s];
      if (!d || e.pointerId !== d.pointerId) return;
      const target = d.moved ? dropAt(e.clientX, e.clientY) : null;
      endDrag(s);
      st[s].kb = false;
      if (!host.contains(d.el)) return; // 拖曳中換過畫面
      if (!d.moved) selectTile(s, d.key);
      else if (target?.dataset.slot) place(s, d.key, target.dataset.slot);
    });
    // 系統取消或擷取被搶走：只取消這一根手指
    const onCancel = (e: PointerEvent) => {
      taps[s].delete(e.pointerId);
      if (drags[s] && e.pointerId === drags[s]!.pointerId) endDrag(s);
    };
    host.addEventListener('pointercancel', onCancel);
    host.addEventListener('lostpointercapture', onCancel);
    // 鍵盤：Enter／空白鍵觸發的 click（detail＝0）；滑鼠、觸控已在 pointerup 處理
    host.addEventListener('click', (e) => {
      if (e.detail !== 0 || inCross(e.target)) return;
      const t = e.target as HTMLElement;
      const tile = t.closest<HTMLButtonElement>('.qd-tile');
      const mb = t.closest<HTMLButtonElement>('.qd-method');
      if (tile || mb) st[s].kb = true;
      if (tile && !tile.disabled) return selectTile(s, tile.dataset.tile!);
      if (mb && !mb.disabled) return chooseMethod(s, mb.dataset.method as QuadMethod);
    });
    host.addEventListener('keydown', (e) => {
      if (inCross(e.target)) return;
      const slot = (e.target as HTMLElement).closest<HTMLElement>('[data-slot]');
      if (slot && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        st[s].kb = true;
        tapSlot(s, slot.dataset.slot!);
      }
    });
  }

  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('.qd-pad')) return;
    const act = t.closest<HTMLElement>('[data-qd]')?.dataset.qd;
    if (act === 'type') {
      const ty = t.closest<HTMLElement>('[data-type]')!.dataset.type as QuadType;
      types = QUAD_TYPES.filter((x) => (x === ty ? !types.includes(x) : types.includes(x)));
      root.querySelectorAll<HTMLElement>('[data-qd="type"]').forEach((b) => {
        const on = types.includes(b.dataset.type as QuadType);
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', String(on));
      });
      syncStart();
    } else if (act === 'start') {
      if (!types.length) return;
      const picked = Number(root.querySelector<HTMLInputElement>('input[name="qd-time"]:checked')?.value);
      if ((QUAD_DUEL_TIMES as readonly number[]).includes(picked)) time = picked;
      startRound(urlSeed ?? randomSeed());
      urlSeed = null;
    } else if (act === 'pause') pause(phase === 'play');
    else if (act === 'resume') pause(false);
    else if (act === 'end') finish();
    else if (act === 'again') startRound(randomSeed());
    else if (act === 'menu') menu();
    else if (act === 'fullscreen') {
      const req = document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen?.();
      req?.catch(() => {});
    }
  });
  // 十字交乘的那根手指在哪裡放開都解鎖（包括移到另一邊、移出視窗）
  const releaseCross = (e: PointerEvent) => {
    if (!alive()) return window.removeEventListener('pointerup', releaseCross, true);
    for (const s of SIDES) if (crossPtr[s] === e.pointerId) crossPtr[s] = null;
  };
  window.addEventListener('pointerup', releaseCross, true);
  window.addEventListener('pointercancel', releaseCross, true);
  root.addEventListener('contextmenu', (e) => phase !== 'setup' && e.preventDefault());
  root.addEventListener('gesturestart', (e) => e.preventDefault());

  setPhase('setup');
}
