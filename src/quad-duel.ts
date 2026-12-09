/**
 * 解一元二次方程式・雙人大屏對戰（八上第 4 章；老師的大觸控螢幕，兩位同學同時上台）：
 *   #/games/quad-duel?focus=factor&time=120&seed=123
 *
 * - 純前端，不連伺服器、不記名：左方（紅）、右方（藍）。殼（上方列、倒數、暫停、結果）沿用十字交乘雙人對戰的樣式。
 * - 每一邊一個方程式＋四個答案選項（解的集合），點一下就作答；兩邊各自獨立，用 pointerdown 作答，兩個人同時點互不影響。
 * - 答對：選項變綠、加 1 題，停一下換下一題。
 *   答錯：選項變紅、標出正確答案，這一邊凍結 3 秒（老師暫停時倒數也停住），之後換下一題、不得分。
 *   （四選一若答錯還能再選，亂猜就很划算；改成「錯了就看答案、換題」，亂猜的期望值比真的解題低。）
 * - 出題與判定在 shared/quad-duel.ts：兩邊第 i 題同一個題型、數字不同；同一個 seed 同一串；整局不重複。
 * - 時間內答對題數多的獲勝（一樣多＝平手）；截止時間在每次作答與計分前都核對（不靠計時器的拍子）。
 * - 測試用（?test=1）：time 可設 1～180 秒、freeze＝答錯凍結毫秒。
 */
import './cross.css';
import './quad.css';
import { escape as esc } from './api';
import { icon } from './icons';
import { tex } from './math';
import { CROSS_DUEL_COUNTDOWN, CROSS_DUEL_SIDE_LABEL, CrossDuelTimer, crossDuelClock, crossDuelResultText, crossDuelWinner } from '../shared/cross-duel';
import {
  QUAD_ADVANCE_MS,
  QUAD_DUEL_TIMES,
  QUAD_FOCUS,
  QUAD_WRONG_FREEZE_MS,
  answerSegs,
  answerText,
  quadDeck,
  quadDuelSettings,
  quadFocusById,
  type QuadAnswer,
  type QuadDeck,
  type QuadFocus,
  type QuadFocusId,
  type QuadItem,
  type QuadSide,
} from '../shared/quad-duel';

type Phase = 'setup' | 'countdown' | 'play' | 'paused' | 'over';
const SIDES: QuadSide[] = ['L', 'R'];
const minutes = (t: number) => (t % 60 === 0 ? `${t / 60} 分鐘` : `${t} 秒`);
const randomSeed = () => (Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0;
const KIND_LABEL: Record<QuadItem['kind'], string> = { factor: '因式分解法', sqrt: '平方根解法', formula: '配方法／公式解' };

export function answerHtml(a: QuadAnswer): string {
  return answerSegs(a)
    // \displaystyle：分數用正常大小（行內分數在大螢幕上太小）
    .map((s) => ('tex' in s ? tex(`\\displaystyle ${s.tex}`) : `<span class="qd-word">${esc(s.text)}</span>`))
    .join('');
}
function focusOptionHtml(f: QuadFocus): string {
  return `<span class="fx-label">${esc(f.label)}<small class="qd-unit">${esc(f.unit)}</small></span><span class="fx-example">${f.example ? tex(f.example) : ''}${f.note ? `<small class="fx-note">${esc(f.note)}</small>` : ''}</span>`;
}
function timePickerHtml(name: string, time: number): string {
  return `<div class="xd-times" role="radiogroup" aria-label="時間">${QUAD_DUEL_TIMES.map((t) => `<label class="xd-time"><input type="radio" name="${name}" value="${t}" data-testid="${name}-${t}" ${t === time ? 'checked' : ''}><span>${minutes(t)}</span></label>`).join('')}</div>`;
}

/** 遊戲活動頁的卡片：選重點（連結）＋時間 */
export function quadDuelGameCardHtml(): string {
  return `<article class="course-card cx-game-card xd-game-card" data-testid="game-quad-duel"><div class="course-thumb xd-thumb"><span>八年級 4-1、4-2</span><strong>解方程<small>式</small></strong><em>雙人大屏・左右對戰</em></div><div class="course-details"><h3>解一元二次方程式（雙人大屏對戰）</h3><p>兩位同學同時在大螢幕上解題，左右各一題、數字不同但題型一樣；點選正確的解，答錯會看到正確答案並凍結 3 秒。時間內答對題數多的獲勝。</p><div class="course-meta">${icon('users')}大觸控螢幕，兩個人可以同時點</div>${timePickerHtml('qd-card-time', 120)}<div class="fx-picker" role="group" aria-label="選擇重點">${QUAD_FOCUS.map((f, i) => `<a class="fx-option ${i === 0 ? 'primary' : ''}" href="#/games/quad-duel?focus=${f.id}&time=120" data-quad-focus="${f.id}" data-testid="open-quad-${f.id}" aria-label="${esc(f.label)}（雙人對戰）">${focusOptionHtml(f)}</a>`).join('')}</div></div></article>`;
}
if (typeof document !== 'undefined')
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.name !== 'qd-card-time') return;
    el.closest('[data-testid="game-quad-duel"]')
      ?.querySelectorAll<HTMLAnchorElement>('[data-quad-focus]')
      .forEach((a) => (a.href = `#/games/quad-duel?focus=${a.dataset.quadFocus}&time=${el.value}`));
  });

export function renderQuadDuel(app: HTMLElement, route: string): void {
  const params = new URLSearchParams(route.split('?')[1] || '');
  const settings = quadDuelSettings(params);
  const testing = params.get('test') === '1';
  const freezeMs = settings.freeze ?? QUAD_WRONG_FREEZE_MS;
  let urlSeed = settings.seed;
  let focus: QuadFocusId = settings.focus;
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
  const wrong: Record<QuadSide, number> = { L: 0, R: 0 };
  /** 這一邊目前的題目，以及是否已作答（作答後到換題前鎖住） */
  const cur: Partial<Record<QuadSide, QuadItem>> = {};
  const locked: Record<QuadSide, boolean> = { L: false, R: false };
  /** 這一邊上一題是用鍵盤作答的（換題後把焦點送回這一邊） */
  const kbSide: Record<QuadSide, boolean> = { L: false, R: false };
  const advance: Partial<Record<QuadSide, number>> = {};
  /** 答對後等著換題：還剩幾毫秒、從什麼時候開始算（暫停時停住，繼續後接著算） */
  const adv: Record<QuadSide, { left: number; since: number } | null> = { L: null, R: null };
  /** 答錯凍結：還剩幾毫秒、這一段從什麼時候開始算（暫停時停住） */
  const pen: Record<QuadSide, { left: number; since: number; timer: number } | null> = { L: null, R: null };
  const now = () => performance.now();

  const sideHtml = (s: QuadSide) =>
    `<section class="xd-side ${s === 'L' ? 'red' : 'blue'}" data-side="${s}" data-testid="qd-side-${s}" aria-label="${CROSS_DUEL_SIDE_LABEL[s]}"><header class="xd-side-head"><strong>${CROSS_DUEL_SIDE_LABEL[s]}</strong><span class="xd-count" aria-live="polite">答對 <b data-testid="qd-score-${s}">0</b> 題</span></header><div class="qd-pad" id="qd${s}-pad" data-testid="qd-pad-${s}"><div class="qd-kind" data-testid="qd-kind-${s}"></div><div class="qd-eq" data-testid="qd-eq-${s}"></div><p class="qd-ask">方程式的解是？</p><div class="qd-opts" role="group" aria-label="${CROSS_DUEL_SIDE_LABEL[s]}的選項">${[0, 1, 2, 3].map((i) => `<button type="button" class="qd-opt" data-side="${s}" data-opt="${i}" data-testid="qd-opt-${s}-${i}"><span class="qd-letter">${'ABCD'[i]}</span><span class="qd-ans"></span></button>`).join('')}</div><div class="qd-feedback" data-testid="qd-feedback-${s}" aria-live="polite"></div></div></section>`;
  const focusButtons = () =>
    QUAD_FOCUS.map((f) => `<button type="button" class="fx-option ${f.id === focus ? 'selected' : ''}" data-qd="focus" data-focus="${f.id}" data-testid="qd-focus-${f.id}" aria-pressed="${f.id === focus}" aria-label="${esc(f.label)}">${focusOptionHtml(f)}</button>`).join('');

  app.className = 'cross-app cross-duel-app quad-duel-app';
  app.innerHTML = `<div class="xd-root qd-root" id="qd-root" data-testid="quad-duel" data-phase="setup"><header class="cx-top xd-top"><a class="icon-btn" href="#/games" aria-label="返回遊戲活動" title="返回遊戲活動">${icon('back')}</a><h1>解一元二次方程式<small>雙人對戰</small></h1><span class="xd-focus-tag" id="qd-focus-tag" data-testid="qd-focus-tag"></span><div class="xd-timer" id="qd-timer" data-testid="qd-timer" role="timer" aria-label="剩下時間">${crossDuelClock(time * 1000)}</div><div class="xd-controls"><button type="button" class="btn secondary" data-qd="pause" id="qd-pause" data-testid="qd-pause" disabled>${icon('clock')}<span>暫停</span></button><button type="button" class="btn secondary" data-qd="end" id="qd-end" data-testid="qd-end" disabled>${icon('close')}<span>結束</span></button><button type="button" class="icon-btn" data-qd="fullscreen" aria-label="全螢幕" title="全螢幕">${icon('expand')}</button></div></header><main class="xd-arena">${sideHtml('L')}<div class="xd-divider" aria-hidden="true"></div>${sideHtml('R')}</main><div class="xd-overlay xd-setup" id="qd-setup" data-testid="qd-setup"><div class="xd-panel"><h2>解一元二次方程式・雙人對戰</h2><p>左右兩位同學同時解方程式，兩邊數字不同、題型一樣。點選正確的解；答錯會看到正確答案、凍結 3 秒並換題。時間內答對題數多的獲勝。</p><h3>重點</h3><div class="fx-picker xd-focus-pick" role="group" aria-label="選擇重點" id="qd-focus-pick">${focusButtons()}</div><h3>時間</h3>${timePickerHtml('qd-time', time)}<button type="button" class="btn primary xd-start" data-qd="start" data-testid="qd-start">${icon('play')}<span>開始</span></button><div class="xd-setup-links"><a class="btn quiet" href="#/games" data-testid="qd-setup-back">${icon('back')}<span>返回遊戲活動</span></a></div></div></div><div class="xd-overlay xd-countdown" id="qd-countdown" data-testid="qd-countdown" hidden><span id="qd-count-num"></span></div><div class="xd-overlay xd-paused" id="qd-paused" data-testid="qd-paused" hidden><div class="xd-panel"><h2>暫停中</h2><button type="button" class="btn primary" data-qd="resume" data-testid="qd-resume">${icon('play')}<span>繼續</span></button></div></div><div class="xd-overlay xd-result" id="qd-result" data-testid="qd-result" hidden><div class="xd-panel"><p class="xd-result-kicker" id="qd-result-kicker">時間到</p><h2 id="qd-result-title" data-testid="qd-result-title"></h2><div class="xd-result-scores"><div class="red"><span>${CROSS_DUEL_SIDE_LABEL.L}</span><b data-testid="qd-final-L">0</b><small data-testid="qd-final-wrong-L">題</small></div><div class="blue"><span>${CROSS_DUEL_SIDE_LABEL.R}</span><b data-testid="qd-final-R">0</b><small data-testid="qd-final-wrong-R">題</small></div></div><div class="xd-result-actions"><button type="button" class="btn primary" data-qd="again" data-testid="qd-again">${icon('undo')}<span>再來一局</span></button><button type="button" class="btn secondary" data-qd="menu" data-testid="qd-menu">${icon('menu')}<span>回選單</span></button></div></div></div></div>`;
  const root = app.querySelector<HTMLElement>('#qd-root')!;
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const alive = () => root.isConnected;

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
    stopTimers();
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
  }
  function syncUrl() {
    const t = testing ? `&test=1${settings.freeze !== null ? `&freeze=${settings.freeze}` : ''}` : '';
    history.replaceState(null, '', `#/games/quad-duel?focus=${focus}&time=${time}&seed=${seed}${t}`);
  }
  function clearPenalty(s: QuadSide) {
    if (pen[s]) clearTimeout(pen[s]!.timer);
    pen[s] = null;
    $(`[data-side="${s}"]`).classList.remove('qd-frozen');
  }
  function stopTimers() {
    clearInterval(tick);
    for (const s of SIDES) {
      clearTimeout(advance[s]);
      adv[s] = null;
      clearPenalty(s);
    }
  }
  function loadSide(s: QuadSide) {
    const item = deck!.item(s, index[s]);
    // 用鍵盤作答的人：焦點原本在這一邊（已停用的選項），換題後送回這一邊的第一個選項
    // （作答時選項被停用，焦點會掉到 body，所以在作答當下就記下 kbSide）
    const act = document.activeElement;
    const refocus = phase === 'play' && kbSide[s] && (!act || act === document.body || act.closest(`[data-side="${s}"]`) !== null);
    kbSide[s] = false;
    cur[s] = item;
    locked[s] = false;
    const side = $(`[data-side="${s}"]`);
    side.dataset.index = String(index[s]);
    side.dataset.correct = String(item.correct);
    side.dataset.shape = item.shape;
    $(`[data-testid="qd-kind-${s}"]`).textContent = `第 ${index[s] + 1} 題・${KIND_LABEL[item.kind]}`;
    $(`[data-testid="qd-eq-${s}"]`).innerHTML = tex(item.eq, true);
    side.querySelectorAll<HTMLButtonElement>('.qd-opt').forEach((b, i) => {
      b.className = 'qd-opt';
      b.disabled = false;
      b.querySelector('.qd-ans')!.innerHTML = answerHtml(item.options[i]);
      b.setAttribute('aria-label', `${'ABCD'[i]}：${answerText(item.options[i])}`);
    });
    $(`[data-testid="qd-feedback-${s}"]`).innerHTML = '';
    if (refocus) side.querySelector<HTMLButtonElement>('.qd-opt')?.focus();
  }
  function startRound(newSeed: number) {
    stopTimers();
    round++;
    seed = newSeed;
    syncUrl();
    deck = quadDeck(seed, focus);
    timer = new CrossDuelTimer(time * 1000);
    settled = 0;
    delete root.dataset.settled;
    for (const s of SIDES) {
      index[s] = 0;
      score[s] = 0;
      wrong[s] = 0;
      $(`[data-testid="qd-score-${s}"]`).textContent = '0';
      loadSide(s);
    }
    root.dataset.seed = String(seed);
    root.dataset.focus = focus;
    $('#qd-focus-tag').innerHTML = focusOptionHtml(quadFocusById(focus));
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
  /** 換這一邊的下一題（另一邊不動） */
  function nextQuestion(s: QuadSide) {
    // 只在對戰中換題（暫停中不換；繼續後由剩餘時間接著算）
    if (!alive() || phase !== 'play' || !inTime()) return;
    index[s]++;
    loadSide(s);
  }
  function choose(s: QuadSide, i: number) {
    if (locked[s] || pen[s] || !cur[s]) return;
    // 每次作答前核對截止時間（過了就結算，這次不算）
    if (!inTime()) return;
    const item = cur[s]!;
    locked[s] = true;
    const side = $(`[data-side="${s}"]`);
    const btns = side.querySelectorAll<HTMLButtonElement>('.qd-opt');
    btns.forEach((b) => (b.disabled = true));
    const fb = $(`[data-testid="qd-feedback-${s}"]`);
    const r = round;
    if (i === item.correct) {
      btns[i].classList.add('right');
      score[s]++;
      $(`[data-testid="qd-score-${s}"]`).textContent = String(score[s]);
      fb.innerHTML = `<span class="qd-good">答對了！</span>`;
      armAdvance(s, r, QUAD_ADVANCE_MS);
    } else {
      wrong[s]++;
      btns[i].classList.add('wrong');
      btns[item.correct].classList.add('reveal');
      fb.innerHTML = `<span class="qd-bad">答錯了！正確答案是 ${answerHtml(item.answer)}</span><span class="qd-wait" data-testid="qd-wait-${s}">${Math.ceil(freezeMs / 1000)} 秒後換下一題</span>`;
      side.classList.add('qd-frozen');
      pen[s] = { left: freezeMs, since: now(), timer: 0 };
      armPenalty(s, r);
    }
  }
  /** 答對後換題的延遲（暫停時停住，繼續後接著算剩下的） */
  function armAdvance(s: QuadSide, r: number, left: number) {
    clearTimeout(advance[s]);
    const a = { left, since: now() };
    adv[s] = a;
    advance[s] = window.setTimeout(() => {
      if (r !== round || adv[s] !== a) return;
      adv[s] = null;
      nextQuestion(s);
    }, left);
  }
  /** 凍結倒數（暫停時停住，繼續後接著算剩下的） */
  function armPenalty(s: QuadSide, r: number) {
    const p = pen[s];
    if (!p) return;
    p.since = now();
    const wait = side(s).querySelector<HTMLElement>('.qd-wait');
    const paint = () => {
      const left = Math.max(0, p.left - (now() - p.since));
      if (wait) wait.textContent = `${Math.ceil(left / 1000)} 秒後換下一題`;
    };
    paint();
    const stepMs = Math.min(250, p.left);
    p.timer = window.setTimeout(function run() {
      if (!alive() || r !== round || pen[s] !== p) return;
      if (phase === 'paused') return; // 繼續時重新 arm
      const left = p.left - (now() - p.since);
      if (left <= 0) {
        clearPenalty(s);
        nextQuestion(s);
        return;
      }
      paint();
      p.timer = window.setTimeout(run, Math.min(250, left));
    }, stepMs);
  }
  const side = (s: QuadSide) => $(`[data-side="${s}"]`);
  function finish() {
    if (phase === 'over' || phase === 'setup' || phase === 'countdown') return;
    settled++;
    root.dataset.settled = String(settled);
    stopTimers();
    paintClock();
    for (const s of SIDES) side(s).querySelectorAll<HTMLButtonElement>('.qd-opt').forEach((b) => (b.disabled = true));
    setPhase('over');
    const w = crossDuelWinner(score);
    root.dataset.winner = w;
    $('#qd-result').dataset.winner = w;
    $('#qd-result-title').textContent = crossDuelResultText(score);
    $('#qd-result-kicker').textContent = timer.over(now()) ? '時間到' : '對戰結束';
    for (const s of SIDES) {
      $(`[data-testid="qd-final-${s}"]`).textContent = String(score[s]);
      $(`[data-testid="qd-final-wrong-${s}"]`).textContent = `題（答錯 ${wrong[s]} 題）`;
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
        const p = pen[s];
        if (p) {
          clearTimeout(p.timer);
          p.left -= t - p.since;
        }
        const a = adv[s];
        if (a) {
          clearTimeout(advance[s]);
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
        if (a) armAdvance(s, round, a.left);
      }
    }
  }
  function menu() {
    stopTimers();
    round++;
    $('#qd-focus-pick').innerHTML = focusButtons();
    setPhase('setup');
  }

  // 作答用 pointerdown：兩個人同時點也各算各的（click 在多點觸控時可能被當成手勢吃掉）；
  // 鍵盤（Enter／空白鍵產生的 click，detail＝0）也能作答。
  root.addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.qd-opt');
    if (!b || b.disabled) return;
    // 滑鼠只接受左鍵（右鍵／中鍵不算作答）；觸控與觸控筆 button 為 0
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    choose(b.dataset.side as QuadSide, Number(b.dataset.opt));
  });
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const opt = t.closest<HTMLButtonElement>('.qd-opt');
    if (opt) {
      if (e.detail === 0 && !opt.disabled) {
        const s = opt.dataset.side as QuadSide;
        kbSide[s] = !locked[s] && !pen[s];
        choose(s, Number(opt.dataset.opt));
      }
      return;
    }
    const act = t.closest<HTMLElement>('[data-qd]')?.dataset.qd;
    if (act === 'focus') {
      focus = t.closest<HTMLElement>('[data-focus]')!.dataset.focus as QuadFocusId;
      root.querySelectorAll<HTMLElement>('[data-qd="focus"]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.focus === focus);
        b.setAttribute('aria-pressed', String(b.dataset.focus === focus));
      });
    } else if (act === 'start') {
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
  root.addEventListener('contextmenu', (e) => phase !== 'setup' && e.preventDefault());
  root.addEventListener('gesturestart', (e) => e.preventDefault());

  setPhase('setup');
}
