// 紅藍魔王對決：大螢幕的攻擊動畫（紅隊火焰系、藍隊冰霜系）。
// 動畫層 .pvp-fx-layer 放在大螢幕（pvp-board）的「旁邊」（同一個 host 裡、蓋在大螢幕上面），
// 因為大螢幕每 0.25 秒用 patchHtml 比對子節點，放在大螢幕裡面的東西會被刪掉。
// 效果只畫在城堡圖的範圍（血量、護盾、大招條、時鐘、排行榜都不蓋）；pointer-events: none。
// 節流：同時最多 6 發飛行中的普攻，其餘略過；動畫層的暫時效果最多 40 個；每個效果 animationend 後移除（另有計時器保險）。
// prefers-reduced-motion: reduce：不飛行、不震動，只在目標閃一下。
import './raid-pvp-fx.css';
import { pvpOther, type PvpConfig, type PvpEvent, type PvpState, type PvpTeam } from '../shared/raid-pvp';

const MAX_PROJ = 6;
const MAX_NODES = 40;
/** 一次最多處理幾個新事件（斷線重連一次湧進很多時，只演最後幾個）。 */
const MAX_EVENTS = 12;
const FLY_MS = 560;
const TEAMS: PvpTeam[] = ['red', 'blue'];
const THEME: Record<PvpTeam, 'fire' | 'ice'> = { red: 'fire', blue: 'ice' };

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function layerOf(host: HTMLElement): HTMLElement {
  let layer = host.querySelector<HTMLElement>(':scope > .pvp-fx-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'pvp-fx-layer';
    layer.dataset.testid = 'pvp-fx-layer';
    layer.setAttribute('aria-hidden', 'true');
    host.appendChild(layer);
  }
  return layer;
}
/** 元素相對動畫層的位置。 */
function rel(layer: HTMLElement, el: Element | null): Box | null {
  if (!el) return null;
  const r = el.getBoundingClientRect(),
    L = layer.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return { x: r.left - L.left, y: r.top - L.top, w: r.width, h: r.height };
}
const castleEl = (board: HTMLElement, team: PvpTeam) => board.querySelector(`#pvp-castle-${team}`);
const castleBox = (layer: HTMLElement, board: HTMLElement, team: PvpTeam) => rel(layer, castleEl(board, team));
const domeBox = (layer: HTMLElement, board: HTMLElement, team: PvpTeam) => rel(layer, castleEl(board, team)?.querySelector('.pvp-shield-dome') ?? null);
const heroBox = (layer: HTMLElement, board: HTMLElement, team: PvpTeam) => rel(layer, castleEl(board, team)?.querySelector('.pvp-heroes') ?? null);

function place(el: HTMLElement, b: Box) {
  el.style.left = `${b.x}px`;
  el.style.top = `${b.y}px`;
  el.style.width = `${b.w}px`;
  el.style.height = `${b.h}px`;
}
const transientCount = (layer: HTMLElement) => layer.querySelectorAll(':scope > .pvp-fx:not(.pvp-fx-keep)').length;
/** 放一個暫時效果：自己的動畫結束就移除，ms＋0.5 秒後也一定移除。超過上限就不放。 */
function spawn(layer: HTMLElement, cls: string, b: Box, ms: number, html = '', delay = 0): HTMLElement | null {
  if (transientCount(layer) >= MAX_NODES) return null;
  const el = document.createElement('div');
  el.className = `pvp-fx ${cls}`;
  place(el, b);
  if (delay) el.style.animationDelay = `${delay}ms`;
  el.innerHTML = html;
  el.addEventListener('animationend', (e) => {
    if (e.target === el) el.remove();
  });
  setTimeout(() => el.remove(), ms + delay + 500);
  layer.appendChild(el);
  return el;
}
/** 以某點為中心、邊長 size 的方框。 */
const around = (x: number, y: number, size: number): Box => ({ x: x - size / 2, y: y - size / 2, w: size, h: size });
const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const sparks = (n: number) => Array.from({ length: n }, (_, i) => `<i style="--a:${Math.round((360 / n) * i + Math.random() * 20)}deg"></i>`).join('');

/* ───────── 普攻：從攻方英雄飛到敵方城堡 ───────── */
function attack(layer: HTMLElement, board: HTMLElement, e: PvpEvent, team: PvpTeam) {
  const foe = pvpOther(team);
  const from = heroBox(layer, board, team) || castleBox(layer, board, team);
  const to = domeBox(layer, board, foe) || castleBox(layer, board, foe);
  if (!from || !to) return;
  const blocked = e.k === 'block' || !!e.blocked;
  const hitHp = e.k === 'atk';
  const tgt = center(to);
  const theme = THEME[team];
  const size = Math.max(36, Math.min(90, to.w * 0.28));
  const land = () => {
    if (blocked) dome(layer, board, foe, 'pvp-fx-block');
    if (hitHp) spawn(layer, `pvp-fx-atk pvp-fx-hit ${theme}`, around(tgt.x, tgt.y + to.h * 0.12, size), 520, sparks(6));
    else spawn(layer, `pvp-fx-atk pvp-fx-hit small ${theme}`, around(tgt.x, tgt.y, size * 0.7), 520, sparks(4));
  };
  if (reduced()) {
    land();
    return;
  }
  if (layer.querySelectorAll(':scope > .pvp-fx-proj').length >= MAX_PROJ) return;
  const x0 = from.x + from.w / 2,
    y0 = from.y + from.h * 0.3;
  const x1 = tgt.x,
    y1 = tgt.y;
  const arc = Math.min(120, Math.abs(x1 - x0) * 0.18) + Math.random() * 30;
  const xm = (x0 + x1) / 2,
    ym = Math.min(y0, y1) - arc;
  const deg = (dy: number, dx: number) => `${Math.round((Math.atan2(dy, dx) * 180) / Math.PI)}deg`;
  const el = spawn(layer, `pvp-fx-atk pvp-fx-proj ${theme} t-${team}`, { x: 0, y: 0, w: 0, h: 0 }, FLY_MS, '<b></b>');
  if (!el) return;
  el.removeAttribute('style');
  el.style.cssText = `--x0:${x0}px;--y0:${y0}px;--xm:${xm}px;--ym:${ym}px;--x1:${x1}px;--y1:${y1}px;--r0:${deg(ym - y0, xm - x0)};--rm:${deg(y1 - y0, x1 - x0)};--r1:${deg(y1 - ym, x1 - xm)};animation-duration:${FLY_MS}ms`;
  setTimeout(() => {
    // 飛行中被清掉（對決結束、畫面換掉）：不補落點
    if (el.isConnected) land();
  }, FLY_MS - 40);
}
/** 護盾罩閃一下（擋下普攻、存護盾、大招被擋）。 */
function dome(layer: HTMLElement, board: HTMLElement, team: PvpTeam, cls: string) {
  const b = domeBox(layer, board, team);
  if (b) spawn(layer, `pvp-fx-dome ${cls} t-${team}`, b, 700, '<i></i>');
}

/* ───────── 大招落下 ───────── */
function ult(layer: HTMLElement, board: HTMLElement, e: PvpEvent, team: PvpTeam) {
  const foe = pvpOther(team);
  const b = castleBox(layer, board, foe);
  if (!b) return;
  const theme = THEME[team];
  const inner =
    theme === 'fire'
      ? `<span class="meteor"></span><span class="boom"></span>${sparks(10)}`
      : `<span class="frost"></span>${[12, 28, 44, 60, 76, 90].map((x, i) => `<span class="spike" style="left:${x}%;--d:${i * 70}ms;--s:${0.6 + ((i * 37) % 5) / 10}"></span>`).join('')}${Array.from({ length: 10 }, (_, i) => `<em style="left:${(i * 11 + 3) % 100}%;--d:${(i * 90) % 600}ms"></em>`).join('')}`;
  spawn(layer, `pvp-fx-ult ${theme} t-${team}`, b, 1400, inner);
  if (e.broke) {
    const d = domeBox(layer, board, foe) || b;
    const shards = Array.from({ length: 10 }, (_, i) => {
      const a = (Math.PI * 2 * i) / 10 + Math.random() * 0.4;
      const r = 0.5 + Math.random() * 0.5;
      return `<i style="--dx:${Math.round(Math.cos(a) * d.w * 0.6 * r)}px;--dy:${Math.round(Math.sin(a) * d.h * 0.6 * r - 20)}px;--rot:${Math.round(Math.random() * 540 - 270)}deg"></i>`;
    }).join('');
    spawn(layer, `pvp-fx-shatter t-${foe}`, d, 1100, shards, 250);
  } else if (e.blockPct) dome(layer, board, foe, 'pvp-fx-block');
}

/* ───────── 突發事件 ───────── */
function banner(layer: HTMLElement, cls: string, text: string) {
  const L = layer.getBoundingClientRect();
  spawn(layer, cls, { x: 0, y: 0, w: L.width, h: L.height }, 1700, `<span class="swirl"></span><b>${text}</b>`);
}
function surgeEnd(layer: HTMLElement, board: HTMLElement, e: PvpEvent) {
  for (const t of TEAMS) {
    const b = castleBox(layer, board, t);
    if (b) spawn(layer, `pvp-fx-heal t-${t}`, b, 1600, Array.from({ length: 8 }, (_, i) => `<i style="left:${8 + i * 12}%;--d:${(i * 130) % 700}ms">+</i>`).join(''));
  }
  const win = e.sg?.win;
  if (!win) return;
  const wb = castleBox(layer, board, win);
  if (wb) spawn(layer, `pvp-fx-bonus t-${win}`, wb, 1500, sparks(12), 350);
  if (e.sg?.kind === 'attack') {
    const lb = castleBox(layer, board, pvpOther(win));
    if (lb) {
      const c = center(lb);
      spawn(layer, `pvp-fx-atk pvp-fx-hit big ${THEME[win]}`, around(c.x, c.y, Math.min(lb.w, lb.h) * 0.8), 700, sparks(10), 450);
    }
  } else if (e.sg?.kind === 'shield') {
    const d = domeBox(layer, board, win);
    if (d) spawn(layer, `pvp-fx-shield t-${win}`, d, 900, '<i></i>', 450);
  }
}

/* ───────── 持續的效果：大招預告光環＋倒數、背水一戰 ───────── */
function keep(layer: HTMLElement, cls: string, team: PvpTeam, b: Box | null, on: boolean, html = ''): HTMLElement | null {
  let el = layer.querySelector<HTMLElement>(`:scope > .${cls}.t-${team}`);
  if (!on || !b) {
    el?.remove();
    return null;
  }
  if (!el) {
    el = document.createElement('div');
    el.className = `pvp-fx pvp-fx-keep ${cls} t-${team} ${THEME[team]}`;
    el.innerHTML = html;
    layer.appendChild(el);
  }
  place(el, b);
  return el;
}
function persistent(layer: HTMLElement, board: HTMLElement, s: PvpState, c: PvpConfig, over: boolean) {
  const t = s.surge?.cur ? s.surge.cur.at : s.t;
  for (const team of TEAMS) {
    const side = s.side[team];
    const b = castleBox(layer, board, team);
    const warn = keep(layer, 'pvp-fx-warn', team, b, !over && side.ultAt !== null, '<span class="aura"></span><span class="ring"></span><b class="pvp-fx-count"></b>');
    if (warn && b && side.ultAt !== null) {
      const sec = String(Math.max(0, Math.ceil((side.ultAt - t) / 1000)));
      const n = warn.querySelector<HTMLElement>('.pvp-fx-count')!;
      if (n.textContent !== sec) n.textContent = sec;
      n.style.fontSize = `${Math.round(Math.max(28, Math.min(110, b.h * 0.42)))}px`;
    }
    keep(layer, 'pvp-fx-low', team, b, !over && side.low && side.hp < (c.hp * c.low) / 100, `<span class="glow"></span>${Array.from({ length: 9 }, (_, i) => `<i style="left:${6 + i * 11}%;--d:${(i * 260) % 1800}ms;--x:${(i % 3) * 8 - 8}px"></i>`).join('')}`);
  }
}

/**
 * 每 0.25 秒由 updatePvpBoard 呼叫：fresh＝這次新出現的事件（第一次畫面時是空的，不會重播舊事件）。
 * host：大螢幕的外框（#raid-board-host／#cross-live-host），動畫層放在大螢幕後面一個。
 */
export function pvpFx(host: HTMLElement, board: HTMLElement, s: PvpState, c: PvpConfig, fresh: PvpEvent[]) {
  const layer = layerOf(host);
  const over = !!s.result || !!board.querySelector('[data-testid="pvp-result"]');
  if (over) {
    // 結束：常駐效果、飛行中的普攻收掉；已經在演的落點、大招讓它演完（各自到時間自己移除）
    layer.querySelectorAll(':scope > .pvp-fx-keep, :scope > .pvp-fx-proj, :scope > .pvp-fx-banner').forEach((x) => x.remove());
    // 致勝的那一擊：直接演出落點（不飛行），每一場只演一次。
    // 看整份戰況紀錄（本機預測和伺服器的事件序號可能重疊，這次新出現的事件裡不一定有造成傷害的那一筆）
    // 只在「這一次更新剛打倒城堡」時演（重新整理、時間到、老師手動結束都不演）；擊倒那一刻勝隊造成的傷害才算
    const ko = fresh.find((e) => e.k === 'win');
    if (layer.dataset.final || !ko || s.result === 'draw' || !s.result) return;
    layer.dataset.final = '1';
    const win = s.result;
    const last = s.log.filter((e) => e.t === ko.t && e.team === win && (e.k === 'ult' || e.k === 'atk' || (e.k === 'surgeEnd' && e.sg?.kind === 'attack'))).at(-1);
    if (last?.k === 'ult') ult(layer, board, last, last.team!);
    else if (last?.k === 'atk') {
      const to = castleBox(layer, board, pvpOther(last.team!));
      if (to) spawn(layer, `pvp-fx-atk pvp-fx-hit big ${THEME[last.team!]}`, around(to.x + to.w / 2, to.y + to.h / 2, Math.max(60, Math.min(160, to.w * 0.5))), 900, sparks(10));
    } else if (last?.k === 'surgeEnd' && last.team) {
      const to = castleBox(layer, board, pvpOther(last.team));
      if (to) spawn(layer, `pvp-fx-atk pvp-fx-hit big ${THEME[last.team]}`, around(to.x + to.w / 2, to.y + to.h / 2, Math.max(60, Math.min(160, to.w * 0.5))), 900, sparks(10));
    }
    return;
  }
  delete layer.dataset.final;
  persistent(layer, board, s, c, over);
  for (const e of fresh.slice(-MAX_EVENTS)) {
    const team = e.team;
    switch (e.k) {
      case 'atk':
      case 'block':
        if (team) attack(layer, board, e, team);
        break;
      case 'shield':
        if (team) dome(layer, board, team, 'pvp-fx-shield');
        break;
      case 'ult':
        if (team) ult(layer, board, e, team);
        break;
      case 'surge':
        banner(layer, 'pvp-fx-banner pvp-fx-surge', '🌀 突發事件！');
        break;
      case 'surgeEnd':
        surgeEnd(layer, board, e);
        break;
      case 'final':
        banner(layer, 'pvp-fx-banner pvp-fx-final', '⏳ 決戰時刻');
        break;
    }
  }
}
