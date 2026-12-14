/**
 * 三角形的三心・雙人大屏對戰（引導式解題版，老師 2026-12-14）：#/games/center-steps?focus=mix&time=180&seed=123
 *
 * 和第 4 章「解一元二次方程式」對戰一樣分三段（shared/center-steps.ts）：
 *   1. 選性質：選錯 → 凍結 3 秒、那個性質停用，再選。
 *   2. 拖數字磚做計算（或點磚再點格子；點已放的格子收回）：格子填滿就判定；錯的格子標紅、凍結 2.5 秒後退回。
 *   3. 把答案卡拖進答案框：錯了凍結 3 秒、那張卡停用，可以再拖。
 * - 答對 1 題得 1 分，停一下換下一題。兩邊各自獨立：每一邊追蹤自己的 pointerId，兩人同時拖互不影響。
 * - 凍結、換題都用對戰時間（暫停不算）。殼沿用十字交乘雙人對戰的樣式（cross.css 的 xd-*）。
 */
import './cross.css';
import './center.css';
import { escape as esc } from './api';
import { icon } from './icons';
import {
  CENTER_FOCUS,
  centerDuelDeck,
  isCenterFocus,
  type CenterDuelDeck,
  type CenterDuelSide,
  type CenterFocusId,
  type CenterItem,
} from '../shared/center-duel';
import {
  centerPlan,
  judgeCenterStep,
  stepLine,
  type CenterPlan,
  type CenterStep,
} from '../shared/center-steps';
import {
  CROSS_DUEL_SIDE_LABEL as SIDE_LABEL,
  CROSS_DUEL_TIMES as TIMES,
  CrossDuelTimer,
  crossDuelClock,
  crossDuelResultText,
  crossDuelWinner,
} from '../shared/cross-duel';

type Phase = 'setup' | 'countdown' | 'play' | 'paused' | 'over';
type Stage = 'prop' | 'work' | 'final' | 'done';
const SIDES: CenterDuelSide[] = ['L', 'R'];
const ADVANCE_MS = 1000;
const DRAG_PX = 8;
const minutes = (t: number) => (t % 60 === 0 ? `${t / 60} 分鐘` : `${t} 秒`);
const randomSeed = () => (Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0;

function timePickerHtml(name: string, time: number): string {
  return `<div class="xd-times" role="radiogroup" aria-label="時間">${TIMES.map((t) => `<label class="xd-time"><input type="radio" name="${name}" value="${t}" data-testid="${name}-${t}" ${t === time ? 'checked' : ''}><span>${minutes(t)}</span></label>`).join('')}</div>`;
}
const focusHtml = (f: (typeof CENTER_FOCUS)[number]) =>
  `<span class="fx-label">${esc(f.label)}</span><span class="fx-example"><small class="fx-note">${esc(f.note)}</small></span>`;

/** 遊戲活動頁的卡片 */
export function centerStepsGameCardHtml(): string {
  return `<article class="course-card cx-game-card xd-game-card" data-testid="game-center-steps"><div class="course-thumb xd-thumb"><span>九年級</span><strong>三<small>心</small></strong><em>雙人大屏・引導式解題</em></div><div class="course-details"><h3>三角形的三心（雙人大屏對戰・引導式解題）</h3><p>先選要用的性質，再把數字磚拖進算式一步一步算，最後把答案卡拖進答案框。左右各一題、同題型不同數字；選錯或算錯會凍結。</p><div class="course-meta">${icon('users')}大觸控螢幕，兩個人可以同時拖曳</div>${timePickerHtml('cs-card-time', 180)}<div class="fx-picker" role="group" aria-label="選擇重點">${CENTER_FOCUS.map((f, i) => `<a class="fx-option ${i === 0 ? 'primary' : ''}" href="#/games/center-steps?focus=${f.id}&time=180" data-cs-focus="${f.id}" data-testid="open-center-steps-${f.id}">${focusHtml(f)}</a>`).join('')}</div></div></article>`;
}
if (typeof document !== 'undefined')
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.name !== 'cs-card-time') return;
    el.closest('[data-testid="game-center-steps"]')
      ?.querySelectorAll<HTMLAnchorElement>('[data-cs-focus]')
      .forEach(
        (a) => (a.href = `#/games/center-steps?focus=${a.dataset.csFocus}&time=${el.value}`),
      );
  });

interface SideState {
  item: CenterItem | null;
  plan: CenterPlan | null;
  stage: Stage;
  triedProps: Set<number>;
  stepIdx: number;
  /** 格子 → 磚的索引 */
  placed: Record<string, number>;
  wrong: Set<string>;
  selected: number | null;
  triedAnswers: Set<number>;
  lines: string[];
  /** 凍結到（對戰時間，毫秒）；0＝沒有凍結 */
  frozenUntil: number;
  freezeMsg: string;
}
const fresh = (): SideState => ({
  item: null,
  plan: null,
  stage: 'prop',
  triedProps: new Set(),
  stepIdx: 0,
  placed: {},
  wrong: new Set(),
  selected: null,
  triedAnswers: new Set(),
  lines: [],
  frozenUntil: 0,
  freezeMsg: '',
});

export function renderCenterSteps(app: HTMLElement, route: string): void {
  const params = new URLSearchParams(route.split('?')[1] || '');
  const f0 = params.get('focus');
  let focus: CenterFocusId = isCenterFocus(f0) ? f0 : 'mix';
  const t0 = Number(params.get('time'));
  const testing = params.get('test') === '1';
  let time = (TIMES as readonly number[]).includes(t0)
    ? t0
    : testing && Number.isInteger(t0) && t0 >= 1 && t0 <= 600
      ? t0
      : 180;
  const fz = Number(params.get('freeze'));
  const testFreeze = testing && params.has('freeze') && Number.isInteger(fz) && fz >= 0 ? fz : null;
  const WRONG_MS = testFreeze ?? 3000;
  const STEP_MS = testFreeze ?? 2500;
  const s0 = params.get('seed');
  let urlSeed: number | null =
    s0 !== null && s0 !== '' && Number.isFinite(Number(s0)) ? Number(s0) >>> 0 : null;
  let seed = 0;
  let phase: Phase = 'setup';
  let round = 0;
  let deck: CenterDuelDeck | null = null;
  let timer = new CrossDuelTimer(time * 1000);
  let tick = 0;
  const index: Record<CenterDuelSide, number> = { L: 0, R: 0 };
  const score: Record<CenterDuelSide, number> = { L: 0, R: 0 };
  const st: Record<CenterDuelSide, SideState> = { L: fresh(), R: fresh() };
  const waits: Partial<Record<CenterDuelSide, number>> = {};

  const sideHtml = (s: CenterDuelSide) =>
    `<section class="xd-side ${s === 'L' ? 'red' : 'blue'}" data-side="${s}" data-testid="cs-side-${s}" aria-label="${SIDE_LABEL[s]}"><header class="xd-side-head"><strong>${SIDE_LABEL[s]}</strong><span class="xd-count" aria-live="polite">答對 <b data-testid="cs-score-${s}">0</b> 題</span></header><div class="cd-pad cs-pad" id="cs${s}-pad" data-side="${s}" data-testid="cs-pad-${s}"><div class="cs-head"></div><div class="cs-body"></div><div class="cd-freeze" hidden><b></b><span></span></div></div></section>`;
  const focusButtons = () =>
    CENTER_FOCUS.map(
      (f) =>
        `<button type="button" class="fx-option ${f.id === focus ? 'selected' : ''}" data-cs="focus" data-focus="${f.id}" data-testid="cs-focus-${f.id}" aria-pressed="${f.id === focus}">${focusHtml(f)}</button>`,
    ).join('');

  app.className = 'cross-app cross-duel-app center-duel-app';
  app.innerHTML = `<div class="xd-root cd-root cs-root" id="cs-root" data-testid="center-steps" data-phase="setup"><header class="cx-top xd-top"><a class="icon-btn" href="#/games" aria-label="返回遊戲活動" title="返回遊戲活動">${icon('back')}</a><h1>三角形的三心<small>引導式對戰</small></h1><span class="xd-focus-tag" id="cs-focus-tag"></span><div class="xd-timer" id="cs-timer" data-testid="cs-timer" role="timer" aria-label="剩下時間">${crossDuelClock(time * 1000)}</div><div class="xd-controls"><button type="button" class="btn secondary" data-cs="pause" id="cs-pause" data-testid="cs-pause" disabled>${icon('clock')}<span>暫停</span></button><button type="button" class="btn secondary" data-cs="end" id="cs-end" data-testid="cs-end" disabled>${icon('close')}<span>結束</span></button><button type="button" class="icon-btn" data-cs="fullscreen" aria-label="全螢幕" title="全螢幕">${icon('expand')}</button></div></header><main class="xd-arena">${sideHtml('L')}<div class="xd-divider" aria-hidden="true"></div>${sideHtml('R')}</main><div class="xd-overlay xd-setup" id="cs-setup" data-testid="cs-setup"><div class="xd-panel"><h2>三角形的三心・引導式雙人對戰</h2><p>左右兩位同學同時作答，兩邊同一種題型、數字不同。① 選要用的性質 ② 把數字磚拖進算式 ③ 把答案卡拖進答案框。選錯、算錯、答錯都會凍結幾秒。時間內答對題數多的獲勝。</p><h3>重點</h3><div class="fx-picker xd-focus-pick cd-focus-pick" role="group" aria-label="選擇重點" id="cs-focus-pick">${focusButtons()}</div><h3>時間</h3>${timePickerHtml('cs-time', time)}<button type="button" class="btn primary xd-start" data-cs="start" data-testid="cs-start">${icon('play')}<span>開始</span></button><div class="xd-setup-links"><a class="btn quiet" href="#/games" data-testid="cs-setup-back">${icon('back')}<span>返回遊戲活動</span></a><a class="btn quiet" href="#/games/center-duel?focus=${focus}" data-testid="cs-setup-quick">${icon('bolt')}<span>改用快問快答（四選一）</span></a></div></div></div><div class="xd-overlay xd-countdown" id="cs-countdown" hidden><span id="cs-count-num"></span></div><div class="xd-overlay xd-paused" id="cs-paused" data-testid="cs-paused" hidden><div class="xd-panel"><h2>暫停中</h2><button type="button" class="btn primary" data-cs="resume" data-testid="cs-resume">${icon('play')}<span>繼續</span></button><button type="button" class="btn secondary" data-cs="end" data-testid="cs-paused-end">${icon('close')}<span>結束這一局</span></button></div></div><div class="xd-overlay xd-result" id="cs-result" data-testid="cs-result" hidden><div class="xd-panel"><p class="xd-result-kicker" id="cs-kicker">時間到</p><h2 id="cs-result-title" data-testid="cs-result-title"></h2><div class="xd-result-scores"><div class="red"><span>${SIDE_LABEL.L}</span><b data-testid="cs-final-L">0</b><small>題</small></div><div class="blue"><span>${SIDE_LABEL.R}</span><b data-testid="cs-final-R">0</b><small>題</small></div></div><div class="xd-result-actions"><button type="button" class="btn primary" data-cs="again" data-testid="cs-again">${icon('undo')}<span>再來一局</span></button><button type="button" class="btn secondary" data-cs="menu" data-testid="cs-menu">${icon('menu')}<span>回選單</span></button></div></div></div><div class="cs-ghost" id="cs-ghost-L" hidden></div><div class="cs-ghost" id="cs-ghost-R" hidden></div></div>`;
  const root = app.querySelector<HTMLElement>('#cs-root')!;
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const pad = (s: CenterDuelSide) => $(`#cs${s}-pad`);
  const alive = () => root.isConnected;
  const now = () => performance.now();
  const gameNow = () => timer.elapsed(now());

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
    window.removeEventListener('hashchange', teardown);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    stopTimers();
    round++;
  };
  window.addEventListener('hashchange', teardown);
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('focus', recheck);

  function setPhase(p: Phase) {
    phase = p;
    root.dataset.phase = p;
    $('#cs-setup').hidden = p !== 'setup';
    $('#cs-countdown').hidden = p !== 'countdown';
    $('#cs-paused').hidden = p !== 'paused';
    $('#cs-result').hidden = p !== 'over';
    const playing = p === 'play' || p === 'paused';
    $<HTMLButtonElement>('#cs-pause').disabled = !playing;
    $<HTMLButtonElement>('#cs-end').disabled = !playing;
    $('#cs-pause').querySelector('span')!.textContent = p === 'paused' ? '繼續' : '暫停';
    if (p !== 'play') for (const s of SIDES) cancelDrag(s);
  }
  function syncUrl() {
    const t = testing ? `&test=1${testFreeze !== null ? `&freeze=${testFreeze}` : ''}` : '';
    history.replaceState(
      null,
      '',
      `#/games/center-steps?focus=${focus}&time=${time}&seed=${seed}${t}`,
    );
  }
  function stopTimers() {
    clearInterval(tick);
    for (const s of SIDES) clearTimeout(waits[s]);
  }

  /* ── 畫面 ── */
  const curStep = (s: CenterDuelSide): CenterStep | null =>
    st[s].stage === 'work' ? (st[s].plan!.steps[st[s].stepIdx] ?? null) : null;
  const frozen = (s: CenterDuelSide) => st[s].frozenUntil > 0;
  function headHtml(item: CenterItem) {
    return `<div class="cd-q" data-testid="cs-q">${esc(item.prompt)}</div>${item.figure ? `<div class="cd-figure">${item.figure}</div>` : ''}`;
  }
  function tileHtml(s: CenterDuelSide, text: string, i: number, off = false) {
    const S = st[s];
    const used = off || Object.values(S.placed).includes(i);
    return `<button type="button" class="cs-tile ${S.selected === i ? 'selected' : ''} ${off ? 'tried' : ''}" data-tile="${i}" data-testid="cs-tile-${s}-${i}" ${used ? 'disabled' : ''}>${esc(text)}</button>`;
  }
  function renderBody(s: CenterDuelSide) {
    const S = st[s];
    const el = pad(s);
    el.dataset.stage = S.stage;
    el.dataset.step = String(S.stepIdx);
    const body = el.querySelector<HTMLElement>('.cs-body')!;
    const lines = S.lines.length
      ? `<div class="cs-lines">${S.lines.map((l) => `<div class="cs-line">${esc(l)}</div>`).join('')}</div>`
      : '';
    const plan = S.plan!;
    let html = '';
    if (S.stage === 'prop') {
      html = `<p class="cs-ask">① ${esc(plan.ask)}</p><div class="cs-props n${plan.props.length}">${plan.props.map((p, i) => `<button type="button" class="cs-prop" data-prop="${i}" data-testid="cs-prop-${s}-${i}" ${S.triedProps.has(i) ? 'disabled' : ''}${testing && i === plan.prop ? ' data-ok="1"' : ''}>${esc(p)}</button>`).join('')}</div>`;
    } else {
      const tag = `<div class="cs-tag">${esc(plan.props[plan.prop])}</div>`;
      if (S.stage === 'work') {
        const step = curStep(s)!;
        const tpl = step.segs
          .map((g) => {
            if (typeof g === 'string') return `<span class="cs-txt">${esc(g)}</span>`;
            const ti = S.placed[g.slot];
            const filled = ti !== undefined;
            return `<span class="cs-slot ${filled ? 'filled' : ''} ${S.wrong.has(g.slot) ? 'bad' : ''}" data-slot="${g.slot}" data-testid="cs-slot-${s}-${g.slot}" role="button" tabindex="0"${testing ? ` data-ans="${esc(step.answers[0][g.slot])}"` : ''}>${filled ? esc(step.tiles[ti]) : '?'}</span>`;
          })
          .join('');
        html = `${tag}${lines}<div class="cs-step"><p class="cs-step-title">② 第 ${S.stepIdx + 1} 步：${esc(step.title)}</p><div class="cs-tpl">${tpl}</div></div><div class="cs-tray">${step.tiles.map((t, i) => tileHtml(s, t, i)).join('')}</div>`;
      } else if (S.stage === 'final' || S.stage === 'done') {
        const item = S.item!;
        const ti = S.placed.ans;
        const box = `<span class="cs-slot ans ${ti !== undefined ? 'filled' : ''} ${S.stage === 'done' ? 'good' : ''}" data-slot="ans" data-testid="cs-slot-${s}-ans" role="button" tabindex="0"${testing ? ` data-ans="${item.answer}"` : ''}>${ti !== undefined ? esc(item.choices[ti]) : '拖答案卡到這裡'}</span>`;
        html = `${tag}${lines}<div class="cs-step final"><p class="cs-step-title">③ 把答案卡拖進答案框</p><div class="cs-tpl"><span class="cs-txt">答：</span>${box}</div></div>${S.stage === 'final' ? `<div class="cs-tray answers">${item.choices.map((c, i) => tileHtml(s, c, i, S.triedAnswers.has(i))).join('')}</div>` : '<p class="cs-good">答對了！</p>'}`;
      }
    }
    body.innerHTML = html;
  }
  function paintFreeze(s: CenterDuelSide) {
    const S = st[s];
    const box = pad(s).querySelector<HTMLElement>('.cd-freeze')!;
    const on = S.frozenUntil > 0;
    box.hidden = !on;
    pad(s).classList.toggle('frozen', on);
    if (!on) return;
    box.querySelector('b')!.textContent = String(
      Math.max(0, Math.ceil((S.frozenUntil - gameNow()) / 1000)),
    );
    box.querySelector('span')!.textContent = S.freezeMsg;
  }
  function loadSide(s: CenterDuelSide) {
    const item = deck!.item(s, index[s]);
    cancelDrag(s);
    st[s] = { ...fresh(), item, plan: centerPlan(item) };
    const el = pad(s);
    el.classList.remove('right', 'frozen');
    el.dataset.index = String(index[s]);
    el.dataset.type = item.type;
    el.querySelector<HTMLElement>('.cs-head')!.innerHTML = headHtml(item);
    renderBody(s);
    paintFreeze(s);
  }

  /* ── 凍結與換題（對戰時間；暫停時停住） ── */
  function after(s: CenterDuelSide, ms: number, fn: () => void) {
    const r = round;
    const target = gameNow() + ms;
    clearTimeout(waits[s]);
    const check = () => {
      if (!alive() || r !== round || phase === 'over' || phase === 'setup') return;
      if (phase === 'paused' || gameNow() < target) {
        if (st[s].frozenUntil) paintFreeze(s);
        return void (waits[s] = window.setTimeout(check, 50));
      }
      fn();
    };
    waits[s] = window.setTimeout(check, Math.min(ms, 50));
  }
  function freeze(s: CenterDuelSide, ms: number, msg: string, then: () => void) {
    const S = st[s];
    cancelDrag(s);
    S.selected = null;
    S.frozenUntil = gameNow() + ms;
    S.freezeMsg = msg;
    paintFreeze(s);
    after(s, ms, () => {
      S.frozenUntil = 0;
      then();
      renderBody(s);
      paintFreeze(s);
    });
  }

  /* ── 作答 ── */
  const canAct = (s: CenterDuelSide) => !frozen(s) && st[s].stage !== 'done' && inTime();
  function chooseProp(s: CenterDuelSide, i: number) {
    if (!canAct(s)) return;
    const S = st[s];
    if (S.stage !== 'prop' || S.triedProps.has(i)) return;
    if (i === S.plan!.prop) {
      S.stage = S.plan!.steps.length ? 'work' : 'final';
      S.stepIdx = 0;
      S.placed = {};
      renderBody(s);
    } else {
      S.triedProps.add(i);
      renderBody(s);
      freeze(s, WRONG_MS, '這個性質用不上！', () => {});
    }
  }
  function place(s: CenterDuelSide, tile: number, slot: string) {
    if (!canAct(s)) return;
    const S = st[s];
    if (S.stage === 'final') {
      if (slot !== 'ans' || S.triedAnswers.has(tile)) return;
      S.placed = { ans: tile };
      S.selected = null;
      if (tile === S.item!.answer) return solved(s);
      S.triedAnswers.add(tile);
      renderBody(s);
      freeze(s, WRONG_MS, '答案不對！', () => (S.placed = {}));
      return;
    }
    const step = curStep(s);
    if (!step || !(slot in step.answers[0])) return;
    for (const [k, v] of Object.entries(S.placed)) if (v === tile) delete S.placed[k];
    S.placed[slot] = tile;
    S.selected = null;
    S.wrong.delete(slot);
    const strs = Object.fromEntries(Object.entries(S.placed).map(([k, v]) => [k, step.tiles[v]]));
    const wrong = judgeCenterStep(step, strs);
    if (wrong === null) return renderBody(s);
    if (wrong.size === 0) {
      S.lines.push(stepLine(step, strs));
      S.stepIdx++;
      S.placed = {};
      S.wrong = new Set();
      if (S.stepIdx >= S.plan!.steps.length) S.stage = 'final';
      return renderBody(s);
    }
    S.wrong = wrong;
    renderBody(s);
    freeze(s, STEP_MS, '算式有錯，紅色格子再想想！', () => {
      for (const w of wrong) delete S.placed[w];
      S.wrong = new Set();
    });
  }
  function solved(s: CenterDuelSide) {
    const S = st[s];
    S.stage = 'done';
    score[s]++;
    $(`[data-testid="cs-score-${s}"]`).textContent = String(score[s]);
    pad(s).classList.add('right');
    renderBody(s);
    after(s, ADVANCE_MS, () => {
      index[s]++;
      loadSide(s);
    });
  }
  function tapTile(s: CenterDuelSide, i: number) {
    if (!canAct(s)) return;
    const S = st[s];
    S.selected = S.selected === i ? null : i;
    renderBody(s);
  }
  function tapSlot(s: CenterDuelSide, slot: string) {
    if (!canAct(s)) return;
    const S = st[s];
    if (S.selected !== null) return place(s, S.selected, slot);
    if (S.placed[slot] !== undefined && S.stage === 'work') {
      delete S.placed[slot];
      renderBody(s);
    }
  }

  /* ── 拖曳（每一邊一個指標） ── */
  const drag: Record<
    CenterDuelSide,
    {
      id: number;
      tile: number;
      x0: number;
      y0: number;
      moving: boolean;
      text: string;
      /** 拿起時的題目、階段、步驟：換了就作廢（磚的索引只在同一步有效） */
      S: SideState;
      stage: Stage;
      stepIdx: number;
    } | null
  > = { L: null, R: null };
  function cancelDrag(s: CenterDuelSide) {
    drag[s] = null;
    const g = $(`#cs-ghost-${s}`);
    g.hidden = true;
    pad(s)
      .querySelectorAll('.cs-slot.hover')
      .forEach((x) => x.classList.remove('hover'));
  }
  const slotAt = (s: CenterDuelSide, x: number, y: number) => {
    const g = $(`#cs-ghost-${s}`);
    g.hidden = true;
    const hit = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>(
      '[data-slot]',
    );
    if (drag[s]?.moving) g.hidden = false;
    return hit && pad(s).contains(hit) ? hit : null;
  };
  root.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    const p = t.closest<HTMLElement>('.cs-pad');
    if (!p || phase !== 'play') return;
    const s = p.dataset.side as CenterDuelSide;
    e.preventDefault();
    const prop = t.closest<HTMLButtonElement>('[data-prop]');
    if (prop) return void (!prop.disabled && chooseProp(s, Number(prop.dataset.prop)));
    const tile = t.closest<HTMLButtonElement>('[data-tile]');
    if (tile && !tile.disabled) {
      if (drag[s] || !canAct(s)) return;
      drag[s] = {
        id: e.pointerId,
        tile: Number(tile.dataset.tile),
        x0: e.clientX,
        y0: e.clientY,
        moving: false,
        text: tile.textContent || '',
        S: st[s],
        stage: st[s].stage,
        stepIdx: st[s].stepIdx,
      };
      return;
    }
    const slot = t.closest<HTMLElement>('[data-slot]');
    if (slot) tapSlot(s, slot.dataset.slot!);
  });
  const dragValid = (s: CenterDuelSide) => {
    const d = drag[s];
    return !!d && d.S === st[s] && d.stage === st[s].stage && d.stepIdx === st[s].stepIdx;
  };
  const move = (e: PointerEvent) => {
    if (!alive()) return teardown();
    for (const s of SIDES) {
      const d = drag[s];
      if (!d || d.id !== e.pointerId) continue;
      if (!d.moving && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < DRAG_PX) continue;
      if (!canAct(s) || !dragValid(s)) {
        cancelDrag(s);
        continue;
      }
      d.moving = true;
      const g = $(`#cs-ghost-${s}`);
      g.textContent = d.text;
      g.hidden = false;
      g.style.left = `${e.clientX}px`;
      g.style.top = `${e.clientY}px`;
      const hit = slotAt(s, e.clientX, e.clientY);
      pad(s)
        .querySelectorAll('.cs-slot.hover')
        .forEach((x) => x !== hit && x.classList.remove('hover'));
      hit?.classList.add('hover');
    }
  };
  const up = (e: PointerEvent) => {
    for (const s of SIDES) {
      const d = drag[s];
      if (!d || d.id !== e.pointerId) continue;
      const hit = d.moving && e.type === 'pointerup' ? slotAt(s, e.clientX, e.clientY) : null;
      const wasTap = !d.moving && e.type === 'pointerup';
      const ok = dragValid(s);
      cancelDrag(s);
      if (!ok) continue;
      if (hit) place(s, d.tile, hit.dataset.slot!);
      else if (wasTap) tapTile(s, d.tile);
    }
  };
  // 掛在 window：手指拖出遊戲區或視窗外放開也收得到
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);

  /* ── 一局 ── */
  function startRound(newSeed: number) {
    stopTimers();
    round++;
    seed = newSeed;
    syncUrl();
    deck = centerDuelDeck(seed, focus);
    timer = new CrossDuelTimer(time * 1000);
    for (const s of SIDES) {
      index[s] = 0;
      score[s] = 0;
      $(`[data-testid="cs-score-${s}"]`).textContent = '0';
      cancelDrag(s);
      loadSide(s);
    }
    root.dataset.seed = String(seed);
    $('#cs-focus-tag').innerHTML = focusHtml(CENTER_FOCUS.find((f) => f.id === focus)!);
    $('#cs-timer').textContent = crossDuelClock(time * 1000);
    $('#cs-timer').classList.remove('low');
    setPhase('countdown');
    const r = round;
    let n = 3;
    const step = () => {
      if (!alive() || r !== round || phase !== 'countdown') return;
      if (n > 0) {
        $('#cs-count-num').textContent = String(n--);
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
      for (const s of SIDES) if (st[s].frozenUntil) paintFreeze(s);
    }, 100);
  }
  function paintClock() {
    const left = timer.remaining(now());
    const txt = crossDuelClock(left);
    const el = $('#cs-timer');
    if (el.textContent !== txt) el.textContent = txt;
    el.classList.toggle('low', left <= 10_000);
  }
  function finish() {
    if (phase !== 'play' && phase !== 'paused') return;
    stopTimers();
    paintClock();
    setPhase('over');
    const w = crossDuelWinner(score);
    root.dataset.winner = w;
    $('#cs-result').dataset.winner = w;
    $('#cs-result-title').textContent = crossDuelResultText(score);
    $('#cs-kicker').textContent = timer.over(now()) ? '時間到' : '對戰結束';
    for (const s of SIDES) $(`[data-testid="cs-final-${s}"]`).textContent = String(score[s]);
  }
  function pause(on: boolean) {
    if (on && phase === 'play') {
      if (!inTime()) return;
      timer.pause(now());
      setPhase('paused');
    } else if (!on && phase === 'paused') {
      timer.resume(now());
      setPhase('play');
    }
  }

  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>('[data-cs]')?.dataset.cs;
    if (act === 'focus') {
      focus = t.closest<HTMLElement>('[data-focus]')!.dataset.focus as CenterFocusId;
      $('#cs-focus-pick').innerHTML = focusButtons();
    } else if (act === 'start') {
      const picked = Number(
        root.querySelector<HTMLInputElement>('input[name="cs-time"]:checked')?.value,
      );
      if ((TIMES as readonly number[]).includes(picked)) time = picked;
      startRound(urlSeed ?? randomSeed());
      urlSeed = null;
    } else if (act === 'pause') pause(phase === 'play');
    else if (act === 'resume') pause(false);
    else if (act === 'end') finish();
    else if (act === 'again') startRound(randomSeed());
    else if (act === 'menu') {
      stopTimers();
      round++;
      $('#cs-focus-pick').innerHTML = focusButtons();
      setPhase('setup');
    } else if (act === 'fullscreen') {
      const req = document.fullscreenElement
        ? document.exitFullscreen()
        : root.requestFullscreen?.();
      req?.catch(() => {});
    }
  });
  // 鍵盤（Enter／空白鍵）：格子與磚
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target as HTMLElement;
    const p = t.closest<HTMLElement>('.cs-pad');
    if (!p || phase !== 'play') return;
    const s = p.dataset.side as CenterDuelSide;
    if (t.dataset.slot) {
      e.preventDefault();
      tapSlot(s, t.dataset.slot);
    } else if (t.dataset.tile) {
      e.preventDefault();
      tapTile(s, Number(t.dataset.tile));
    } else if (t.dataset.prop) {
      e.preventDefault();
      chooseProp(s, Number(t.dataset.prop));
    }
  });
  root.addEventListener('contextmenu', (e) => phase !== 'setup' && e.preventDefault());
  setPhase('setup');
}
