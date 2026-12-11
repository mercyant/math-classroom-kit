import { api, escape as esc } from './api';
import {
  DUEL_CLASSES,
  DUEL_TIERS,
  DUEL_TIER_META,
  pickMatchedPair,
  pickSimilarOpponent,
  type DuelClass,
  type DuelTier,
} from '../shared/duel-match';
import { DUEL_ROSTER, type DuelStudentBase } from '../shared/duel-roster';

export interface DuelMatchCallbacks {
  prefix: 'xd' | 'qd';
  onSuggestDifficulty?: (avgScore: number, pair: [DuelStudentBase, DuelStudentBase]) => void;
  onStartNextPair?: () => void;
}

export interface DuelMatchController {
  panelHtml(): string;
  bind(root: HTMLElement): void;
  labels(): { L: string; R: string };
  markCurrentPlayed(): void;
  hasActivePair(): boolean;
  pickNextPair(): boolean;
  syncResultActions(root: HTMLElement): void;
  teardown(): void;
}

function cloneDefaultRoster(): Record<DuelClass, DuelStudentBase[]> {
  return {
    '806': DUEL_ROSTER['806'].map((x) => ({ ...x })),
    '815': DUEL_ROSTER['815'].map((x) => ({ ...x })),
    '909': DUEL_ROSTER['909'].map((x) => ({ ...x })),
  };
}

export function createDuelMatcher(cb: DuelMatchCallbacks): DuelMatchController {
  const { prefix } = cb;
  const roster: Record<DuelClass, DuelStudentBase[]> = cloneDefaultRoster();
  let liveSynced: DuelClass[] = [];
  let activeClass: DuelClass | 'free' = 'free';
  let tierFilter: DuelTier | 'all' = 'all';
  let leftSeat: number | null = null;
  let rightSeat: number | null = null;
  const usedByClass: Record<DuelClass, Set<number>> = {
    '806': new Set(),
    '815': new Set(),
    '909': new Set(),
  };
  let statusNote = '';
  let rootEl: HTMLElement | null = null;
  let destroyed = false;

  const listFor = (cls: DuelClass) => roster[cls] || [];
  const findStu = (cls: DuelClass | 'free', seat: number | null) =>
    cls === 'free' || seat === null ? null : listFor(cls).find((s) => s.seat === seat) || null;

  function labels() {
    const l = findStu(activeClass, leftSeat);
    const r = findStu(activeClass, rightSeat);
    return {
      L: l ? `紅方・${l.key}（${DUEL_TIER_META[l.tier].label}）` : '左方（紅）',
      R: r ? `藍方・${r.key}（${DUEL_TIER_META[r.tier].label}）` : '右方（藍）',
    };
  }

  function syncLabels() {
    if (!rootEl) return;
    const lb = labels();
    const hl = rootEl.querySelector<HTMLElement>(`#${prefix}-side-label-L`);
    const hr = rootEl.querySelector<HTMLElement>(`#${prefix}-side-label-R`);
    const rl = rootEl.querySelector<HTMLElement>(`#${prefix}-result-name-L`);
    const rr = rootEl.querySelector<HTMLElement>(`#${prefix}-result-name-R`);
    if (hl) hl.textContent = lb.L;
    if (hr) hr.textContent = lb.R;
    if (rl) rl.textContent = lb.L;
    if (rr) rr.textContent = lb.R;
  }

  function seatOptionsHtml(cls: DuelClass, selectedSeat: number | null): string {
    const list = listFor(cls);
    const filtered = tierFilter === 'all' ? list : list.filter((s) => s.tier === tierFilter);
    const shown = filtered.length >= 2 ? filtered : list;
    return [
      `<option value="">-- 選擇座號 --</option>`,
      ...shown.map((s) => {
        const usedTag = usedByClass[cls].has(s.seat) ? ' ✓已比過' : '';
        return `<option value="${s.seat}" ${s.seat === selectedSeat ? 'selected' : ''}>${s.seat}號 · ${DUEL_TIER_META[s.tier].label} (${s.score}分)${usedTag}</option>`;
      }),
    ].join('');
  }

  function refreshBox() {
    if (!rootEl) return;
    const box = rootEl.querySelector<HTMLElement>(`#${prefix}-match-box`);
    if (!box) return;
    box.innerHTML = innerControlsHtml();
    syncLabels();
  }

  function innerControlsHtml(): string {
    const clsBtns = [
      `<button type="button" class="dm-chip ${activeClass === 'free' ? 'selected' : ''}" data-dm-class="free" data-testid="${prefix}-match-class-free">自由對戰</button>`,
      ...DUEL_CLASSES.map(
        (c) =>
          `<button type="button" class="dm-chip ${activeClass === c ? 'selected' : ''}" data-dm-class="${c}" data-testid="${prefix}-match-class-${c}">${c} 班</button>`,
      ),
    ].join('');

    if (activeClass === 'free') {
      return `<div class="dm-row"><span class="dm-lbl">班級配對</span><div class="dm-chips">${clsBtns}</div></div><p class="dm-hint">不指定座號直接開戰；選班級後可依段考、掃描卷與數位測驗分級匹配相近對手。</p>`;
    }

    const list = listFor(activeClass);
    const counts = Object.fromEntries(DUEL_TIERS.map((t) => [t, list.filter((s) => s.tier === t).length])) as Record<DuelTier, number>;
    const tierBtns = [
      `<button type="button" class="dm-chip ${tierFilter === 'all' ? 'selected' : ''}" data-dm-tier="all" data-testid="${prefix}-match-tier-all">全班 (${list.length})</button>`,
      ...DUEL_TIERS.map(
        (t) =>
          `<button type="button" class="dm-chip dm-tier-${t} ${tierFilter === t ? 'selected' : ''}" data-dm-tier="${t}" data-testid="${prefix}-match-tier-${t}">${DUEL_TIER_META[t].label} (${counts[t]})</button>`,
      ),
    ].join('');

    const syncTag = liveSynced.includes(activeClass) ? '已同步課堂數位測驗' : '依段考＋掃描卷分級';
    return `
      <div class="dm-row"><span class="dm-lbl">班級（${esc(syncTag)}）</span><div class="dm-chips">${clsBtns}</div></div>
      <div class="dm-row"><span class="dm-lbl">程度篩選</span><div class="dm-chips">${tierBtns}</div></div>
      <div class="dm-pick-grid">
        <label class="dm-side dm-red"><span>紅方座號</span><select data-dm-side="L" data-testid="${prefix}-match-select-L">${seatOptionsHtml(activeClass, leftSeat)}</select></label>
        <div class="dm-mid-actions">
          <button type="button" class="btn secondary dm-btn" data-dm-act="draw" data-testid="${prefix}-match-draw">🎲 抽同級對手</button>
          <button type="button" class="btn quiet dm-btn" data-dm-act="match-right" data-testid="${prefix}-match-right">配相近藍方</button>
        </div>
        <label class="dm-side dm-blue"><span>藍方座號</span><select data-dm-side="R" data-testid="${prefix}-match-select-R">${seatOptionsHtml(activeClass, rightSeat)}</select></label>
      </div>
      ${statusNote ? `<p class="dm-status" data-testid="${prefix}-match-status">${esc(statusNote)}</p>` : ''}
    `;
  }

  function applyPair(pair: [DuelStudentBase, DuelStudentBase]) {
    leftSeat = pair[0].seat;
    rightSeat = pair[1].seat;
    const gap = Math.abs(pair[0].score - pair[1].score).toFixed(1);
    const avg = (pair[0].score + pair[1].score) / 2;
    statusNote = `已配對 ${pair[0].key}（${DUEL_TIER_META[pair[0].tier].label} ${pair[0].score}）vs ${pair[1].key}（${DUEL_TIER_META[pair[1].tier].label} ${pair[1].score}），綜合分差 ${gap}`;
    cb.onSuggestDifficulty?.(avg, pair);
    refreshBox();
  }

  function pickNextPair(): boolean {
    if (activeClass === 'free') return false;
    const list = listFor(activeClass);
    const used = usedByClass[activeClass];
    if (used.size >= list.length - 1) used.clear();
    const pair = pickMatchedPair(list, tierFilter, used);
    if (!pair) return false;
    applyPair(pair);
    return true;
  }

  async function hydrateLive() {
    try {
      const me = await api<{ user: { role?: string } | null }>('/me');
      if (destroyed || me?.user?.role !== 'teacher') return;
      const res = await api<{ roster: Record<DuelClass, DuelStudentBase[]>; liveSyncedClasses: DuelClass[] }>('/games/duel-roster');
      if (destroyed || !res?.roster) return;
      for (const c of DUEL_CLASSES) if (Array.isArray(res.roster[c])) roster[c] = res.roster[c];
      liveSynced = Array.isArray(res.liveSyncedClasses) ? res.liveSyncedClasses : [];
      if (activeClass !== 'free') refreshBox();
    } catch {
      /* 單機／未登入或測試環境靜默沿用靜態基準表 */
    }
  }

  return {
    panelHtml() {
      return `<section class="dm-box" id="${prefix}-match-box" data-testid="${prefix}-match-box">${innerControlsHtml()}</section>`;
    },
    bind(root: HTMLElement) {
      rootEl = root;
      syncLabels();
      void hydrateLive();

      root.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        const clsBtn = t.closest<HTMLElement>('[data-dm-class]');
        if (clsBtn) {
          const next = clsBtn.dataset.dmClass as DuelClass | 'free';
          activeClass = next;
          tierFilter = 'all';
          leftSeat = null;
          rightSeat = null;
          statusNote = '';
          if (next !== 'free') pickNextPair();
          else refreshBox();
          return;
        }
        const tierBtn = t.closest<HTMLElement>('[data-dm-tier]');
        if (tierBtn && activeClass !== 'free') {
          tierFilter = tierBtn.dataset.dmTier as DuelTier | 'all';
          pickNextPair();
          return;
        }
        const actBtn = t.closest<HTMLElement>('[data-dm-act]');
        if (!actBtn) return;
        const act = actBtn.dataset.dmAct;
        if (act === 'draw') pickNextPair();
        else if (act === 'match-right' && activeClass !== 'free') {
          const list = listFor(activeClass);
          const l = findStu(activeClass, leftSeat) || list[0];
          if (!l) return;
          const opp = pickSimilarOpponent(list, l.seat, usedByClass[activeClass]);
          if (opp) applyPair([l, opp]);
        } else if (act === 'next-pair') {
          if (pickNextPair()) cb.onStartNextPair?.();
        }
      });

      root.addEventListener('change', (e) => {
        const sel = e.target as HTMLSelectElement;
        const side = sel.dataset.dmSide as 'L' | 'R' | undefined;
        if (!side || activeClass === 'free') return;
        const val = sel.value ? Number(sel.value) : null;
        if (side === 'L') {
          leftSeat = val;
          if (leftSeat !== null && rightSeat === leftSeat) rightSeat = null;
        } else {
          rightSeat = val;
          if (rightSeat !== null && leftSeat === rightSeat) leftSeat = null;
        }
        const l = findStu(activeClass, leftSeat);
        const r = findStu(activeClass, rightSeat);
        if (l && r) applyPair([l, r]);
        else {
          statusNote = l ? `已選紅方 ${l.key}（${l.score}分），可點「配相近藍方」自動配對` : '';
          refreshBox();
        }
      });
    },
    labels,
    markCurrentPlayed() {
      if (activeClass === 'free') return;
      if (leftSeat !== null) usedByClass[activeClass].add(leftSeat);
      if (rightSeat !== null) usedByClass[activeClass].add(rightSeat);
    },
    hasActivePair() {
      return activeClass !== 'free' && leftSeat !== null && rightSeat !== null;
    },
    pickNextPair,
    syncResultActions(root: HTMLElement) {
      const btn = root.querySelector<HTMLButtonElement>(`#${prefix}-next-pair`);
      if (btn) btn.hidden = activeClass === 'free';
      syncLabels();
    },
    teardown() {
      destroyed = true;
      rootEl = null;
    },
  };
}
