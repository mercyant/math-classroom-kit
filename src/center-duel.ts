/**
 * 三角形的三心・雙人大屏對戰（九年級）：#/games/center-duel?focus=mix&time=120&seed=123
 *
 * - 純前端，不連伺服器、不記名：左方（紅）、右方（藍）。版面沿用十字交乘雙人對戰（src/cross.css 的 xd-*）。
 * - 左右各一題（shared/center-duel.ts：同一種題型、數字或敘述不同），點選作答。
 * - 答對：+1，停一下換下一題。答錯：那一邊凍結 3 秒、標出正確答案，然後換題（不得分）；另一邊照常。
 * - 時間內答對題數多的獲勝；老師可以暫停／結束。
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
  CROSS_DUEL_SIDE_LABEL as SIDE_LABEL,
  CROSS_DUEL_TIMES as TIMES,
  CrossDuelTimer,
  crossDuelClock,
  crossDuelResultText,
  crossDuelWinner,
} from '../shared/cross-duel';

type Phase = 'setup' | 'countdown' | 'play' | 'paused' | 'over';
const SIDES: CenterDuelSide[] = ['L', 'R'];
const ADVANCE_MS = 700;
const minutes = (t: number) => (t % 60 === 0 ? `${t / 60} 分鐘` : `${t} 秒`);
const randomSeed = () => (Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0;

function timePickerHtml(name: string, time: number): string {
  return `<div class="xd-times" role="radiogroup" aria-label="時間">${TIMES.map((t) => `<label class="xd-time"><input type="radio" name="${name}" value="${t}" data-testid="${name}-${t}" ${t === time ? 'checked' : ''}><span>${minutes(t)}</span></label>`).join('')}</div>`;
}
const focusHtml = (f: (typeof CENTER_FOCUS)[number]) =>
  `<span class="fx-label">${esc(f.label)}</span><span class="fx-example"><small class="fx-note">${esc(f.note)}</small></span>`;

/** 遊戲活動頁的卡片 */
export function centerDuelGameCardHtml(): string {
  return `<article class="course-card cx-game-card xd-game-card" data-testid="game-center-duel"><div class="course-thumb xd-thumb"><span>九年級</span><strong>三<small>心</small></strong><em>雙人大屏・快問快答</em></div><div class="course-details"><h3>三角形的三心（快問快答・四選一）</h3><p>內心、外心、重心：定義、位置判斷、重心 2:1、內切圓與外接圓半徑、角度。左右各一題、同題型不同數字，點選作答；答錯凍結 3 秒並換題。</p><div class="course-meta">${icon('users')}大觸控螢幕，兩個人同時作答</div>${timePickerHtml('cd-card-time', 120)}<div class="fx-picker" role="group" aria-label="選擇重點">${CENTER_FOCUS.map((f, i) => `<a class="fx-option ${i === 0 ? 'primary' : ''}" href="#/games/center-duel?focus=${f.id}&time=120" data-center-focus="${f.id}" data-testid="open-center-${f.id}">${focusHtml(f)}</a>`).join('')}</div></div></article>`;
}
if (typeof document !== 'undefined')
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.name !== 'cd-card-time') return;
    el.closest('[data-testid="game-center-duel"]')
      ?.querySelectorAll<HTMLAnchorElement>('[data-center-focus]')
      .forEach(
        (a) => (a.href = `#/games/center-duel?focus=${a.dataset.centerFocus}&time=${el.value}`),
      );
  });

export function renderCenterDuel(app: HTMLElement, route: string): void {
  const params = new URLSearchParams(route.split('?')[1] || '');
  const f0 = params.get('focus');
  let focus: CenterFocusId = isCenterFocus(f0) ? f0 : 'mix';
  const t0 = Number(params.get('time'));
  const testing = params.get('test') === '1';
  let time = (TIMES as readonly number[]).includes(t0)
    ? t0
    : testing && Number.isInteger(t0) && t0 >= 1 && t0 <= 600
      ? t0
      : 120;
  const fz = Number(params.get('freeze'));
  const FREEZE_MS = testing && params.has('freeze') && Number.isInteger(fz) && fz >= 0 ? fz : 3000;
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
  /** 這一邊正在等（答對後換題、答錯凍結中）：不接受作答 */
  const busy: Record<CenterDuelSide, boolean> = { L: false, R: false };
  const waits: Partial<Record<CenterDuelSide, number>> = {};
  const freezeEnd: Record<CenterDuelSide, number> = { L: 0, R: 0 };
  const current: Partial<Record<CenterDuelSide, CenterItem>> = {};

  const sideHtml = (s: CenterDuelSide) =>
    `<section class="xd-side ${s === 'L' ? 'red' : 'blue'}" data-side="${s}" data-testid="cd-side-${s}" aria-label="${SIDE_LABEL[s]}"><header class="xd-side-head"><strong>${SIDE_LABEL[s]}</strong><span class="xd-count" aria-live="polite">答對 <b data-testid="cd-score-${s}">0</b> 題</span></header><div class="cd-pad" id="cd${s}-pad" data-testid="cd-pad-${s}"></div></section>`;
  const focusButtons = () =>
    CENTER_FOCUS.map(
      (f) =>
        `<button type="button" class="fx-option ${f.id === focus ? 'selected' : ''}" data-cd="focus" data-focus="${f.id}" data-testid="cd-focus-${f.id}" aria-pressed="${f.id === focus}">${focusHtml(f)}</button>`,
    ).join('');

  app.className = 'cross-app cross-duel-app center-duel-app';
  app.innerHTML = `<div class="xd-root cd-root" id="cd-root" data-testid="center-duel" data-phase="setup"><header class="cx-top xd-top"><a class="icon-btn" href="#/games" aria-label="返回遊戲活動" title="返回遊戲活動">${icon('back')}</a><h1>三角形的三心<small>雙人對戰</small></h1><span class="xd-focus-tag" id="cd-focus-tag"></span><div class="xd-timer" id="cd-timer" data-testid="cd-timer" role="timer" aria-label="剩下時間">${crossDuelClock(time * 1000)}</div><div class="xd-controls"><button type="button" class="btn secondary" data-cd="pause" id="cd-pause" data-testid="cd-pause" disabled>${icon('clock')}<span>暫停</span></button><button type="button" class="btn secondary" data-cd="end" id="cd-end" data-testid="cd-end" disabled>${icon('close')}<span>結束</span></button><button type="button" class="icon-btn" data-cd="fullscreen" aria-label="全螢幕" title="全螢幕">${icon('expand')}</button></div></header><main class="xd-arena">${sideHtml('L')}<div class="xd-divider" aria-hidden="true"></div>${sideHtml('R')}</main><div class="xd-overlay xd-setup" id="cd-setup" data-testid="cd-setup"><div class="xd-panel"><h2>三角形的三心・雙人大屏對戰</h2><p>左右兩位同學同時作答，兩邊同一種題型、數字不同。點選答案：答對得 1 分；答錯凍結 3 秒並換題（不得分）。時間內答對題數多的獲勝。</p><h3>重點</h3><div class="fx-picker xd-focus-pick cd-focus-pick" role="group" aria-label="選擇重點" id="cd-focus-pick">${focusButtons()}</div><h3>時間</h3>${timePickerHtml('cd-time', time)}<button type="button" class="btn primary xd-start" data-cd="start" data-testid="cd-start">${icon('play')}<span>開始</span></button><div class="xd-setup-links"><a class="btn quiet" href="#/games" data-testid="cd-setup-back">${icon('back')}<span>返回遊戲活動</span></a></div></div></div><div class="xd-overlay xd-countdown" id="cd-countdown" data-testid="cd-countdown" hidden><span id="cd-count-num"></span></div><div class="xd-overlay xd-paused" id="cd-paused" data-testid="cd-paused" hidden><div class="xd-panel"><h2>暫停中</h2><button type="button" class="btn primary" data-cd="resume" data-testid="cd-resume">${icon('play')}<span>繼續</span></button><button type="button" class="btn secondary" data-cd="end" data-testid="cd-paused-end">${icon('close')}<span>結束這一局</span></button></div></div><div class="xd-overlay xd-result" id="cd-result" data-testid="cd-result" hidden><div class="xd-panel"><p class="xd-result-kicker" id="cd-kicker">時間到</p><h2 id="cd-result-title" data-testid="cd-result-title"></h2><div class="xd-result-scores"><div class="red"><span>${SIDE_LABEL.L}</span><b data-testid="cd-final-L">0</b><small>題</small></div><div class="blue"><span>${SIDE_LABEL.R}</span><b data-testid="cd-final-R">0</b><small>題</small></div></div><div class="xd-result-actions"><button type="button" class="btn primary" data-cd="again" data-testid="cd-again">${icon('undo')}<span>再來一局</span></button><button type="button" class="btn secondary" data-cd="menu" data-testid="cd-menu">${icon('menu')}<span>回選單</span></button></div></div></div></div>`;
  const root = app.querySelector<HTMLElement>('#cd-root')!;
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const alive = () => root.isConnected;
  const now = () => performance.now();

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
    stopTimers();
    // 開場倒數也停掉（step 會核對 round）
    round++;
  };
  window.addEventListener('hashchange', teardown);
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('focus', recheck);

  function setPhase(p: Phase) {
    phase = p;
    root.dataset.phase = p;
    $('#cd-setup').hidden = p !== 'setup';
    $('#cd-countdown').hidden = p !== 'countdown';
    $('#cd-paused').hidden = p !== 'paused';
    $('#cd-result').hidden = p !== 'over';
    const playing = p === 'play' || p === 'paused';
    $<HTMLButtonElement>('#cd-pause').disabled = !playing;
    $<HTMLButtonElement>('#cd-end').disabled = !playing;
    $('#cd-pause').querySelector('span')!.textContent = p === 'paused' ? '繼續' : '暫停';
  }
  function syncUrl() {
    const t = testing ? `&test=1${params.has('freeze') ? `&freeze=${FREEZE_MS}` : ''}` : '';
    history.replaceState(
      null,
      '',
      `#/games/center-duel?focus=${focus}&time=${time}&seed=${seed}${t}`,
    );
  }
  function stopTimers() {
    clearInterval(tick);
    for (const s of SIDES) clearTimeout(waits[s]);
  }
  function loadSide(s: CenterDuelSide) {
    const item = deck!.item(s, index[s]);
    current[s] = item;
    busy[s] = false;
    const pad = $(`#cd${s}-pad`);
    pad.dataset.index = String(index[s]);
    pad.dataset.type = item.type;
    pad.classList.remove('frozen', 'right');
    pad.innerHTML = `<div class="cd-q" data-testid="cd-q-${s}">${esc(item.prompt)}</div>${item.figure ? `<div class="cd-figure">${item.figure}</div>` : ''}<div class="cd-choices n${item.choices.length}">${item.choices.map((c, i) => `<button type="button" class="cd-choice" data-cd="choice" data-side="${s}" data-i="${i}" data-testid="cd-choice-${s}-${i}"><span class="cd-letter">${'ABCD'[i]}</span><span>${esc(c)}</span></button>`).join('')}</div><div class="cd-freeze" hidden><b></b><span>答錯！凍結中</span></div>`;
  }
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
      $(`[data-testid="cd-score-${s}"]`).textContent = '0';
      loadSide(s);
    }
    root.dataset.seed = String(seed);
    root.dataset.focus = focus;
    $('#cd-focus-tag').innerHTML = focusHtml(CENTER_FOCUS.find((f) => f.id === focus)!);
    $('#cd-timer').textContent = crossDuelClock(time * 1000);
    $('#cd-timer').classList.remove('low');
    setPhase('countdown');
    const r = round;
    let n = 3;
    const step = () => {
      if (!alive() || r !== round || phase !== 'countdown') return;
      if (n > 0) {
        $('#cd-count-num').textContent = String(n--);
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
      paintFreeze();
    }, 100);
  }
  function paintClock() {
    const left = timer.remaining(now());
    const txt = crossDuelClock(left);
    const el = $('#cd-timer');
    if (el.textContent !== txt) el.textContent = txt;
    el.classList.toggle('low', left <= 10_000);
  }
  function paintFreeze() {
    for (const s of SIDES) {
      const box = $(`#cd${s}-pad`).querySelector<HTMLElement>('.cd-freeze');
      if (!box || box.hidden) continue;
      box.querySelector('b')!.textContent = String(
        Math.max(0, Math.ceil((freezeEnd[s] - gameNow()) / 1000)),
      );
    }
  }
  /** 對戰時間（暫停的時間不算）：凍結與換題都用它，所以暫停時凍結也停住 */
  const gameNow = () => timer.elapsed(now());
  function next(s: CenterDuelSide, ms: number) {
    const r = round;
    const target = gameNow() + ms;
    clearTimeout(waits[s]);
    const check = () => {
      if (!alive() || r !== round || phase === 'over' || phase === 'setup') return;
      if (phase === 'paused' || gameNow() < target)
        return void (waits[s] = window.setTimeout(check, 50));
      index[s]++;
      loadSide(s);
    };
    waits[s] = window.setTimeout(check, Math.min(ms, 50));
  }
  function answer(s: CenterDuelSide, i: number) {
    if (busy[s] || !inTime()) return;
    const item = current[s]!;
    busy[s] = true;
    const pad = $(`#cd${s}-pad`);
    const btns = pad.querySelectorAll<HTMLButtonElement>('.cd-choice');
    if (i === item.answer) {
      score[s]++;
      $(`[data-testid="cd-score-${s}"]`).textContent = String(score[s]);
      btns[i].classList.add('correct');
      pad.classList.add('right');
      next(s, ADVANCE_MS);
    } else {
      btns[i].classList.add('wrong');
      btns[item.answer].classList.add('correct');
      pad.classList.add('frozen');
      freezeEnd[s] = gameNow() + FREEZE_MS;
      const box = pad.querySelector<HTMLElement>('.cd-freeze')!;
      box.hidden = false;
      paintFreeze();
      next(s, FREEZE_MS);
    }
  }
  function finish() {
    if (phase !== 'play' && phase !== 'paused') return;
    stopTimers();
    paintClock();
    setPhase('over');
    const w = crossDuelWinner(score);
    root.dataset.winner = w;
    $('#cd-result').dataset.winner = w;
    $('#cd-result-title').textContent = crossDuelResultText(score);
    $('#cd-kicker').textContent = timer.over(now()) ? '時間到' : '對戰結束';
    for (const s of SIDES) $(`[data-testid="cd-final-${s}"]`).textContent = String(score[s]);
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

  // 作答用 pointerdown（兩個人同時點互不影響，不必等 click）
  root.addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cd="choice"]');
    if (!b) return;
    e.preventDefault();
    answer(b.dataset.side as CenterDuelSide, Number(b.dataset.i));
  });
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>('[data-cd]')?.dataset.cd;
    if (act === 'focus') {
      focus = t.closest<HTMLElement>('[data-focus]')!.dataset.focus as CenterFocusId;
      $('#cd-focus-pick').innerHTML = focusButtons();
    } else if (act === 'start') {
      const picked = Number(
        root.querySelector<HTMLInputElement>('input[name="cd-time"]:checked')?.value,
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
      $('#cd-focus-pick').innerHTML = focusButtons();
      setPhase('setup');
    } else if (act === 'fullscreen') {
      const req = document.fullscreenElement
        ? document.exitFullscreen()
        : root.requestFullscreen?.();
      req?.catch(() => {});
    }
  });
  root.addEventListener('contextmenu', (e) => phase !== 'setup' && e.preventDefault());
  setPhase('setup');
}
