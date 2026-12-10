// 個人化線上精熟評量系統前端（src/mastery.ts）：
// 1. 學生個人精熟館（/m/<token>、/m/<token>/pack/<packId> 或經個人識別碼登入後之 #/mastery/me）。
// 2. 教師精熟戰情室（#/mastery）：全班×技能熱力矩陣、個人明細、一次性發卡／重發 QR（DB 零明碼）、指派任務包。
import QRCode from 'qrcode';
import type {
  Classroom,
  MasteryAnswerResponse,
  MasteryCardItem,
  MasteryNextQuestion,
  MasterySkillView,
  MasteryStateLevel,
  MasteryStudentDetail,
  MasteryStudentOverview,
  MasteryStudyLink,
  MasteryTeacherOverview,
} from '../shared/types';
import { api, escape as esc } from './api';
import { icon } from './icons';
import { answerHtml, md } from './math';

interface Helpers {
  toast(message: string, error?: boolean): void;
  modal(title: string, body: string, size?: '' | 'wide' | 'full'): void;
  closeModal(): void;
  navigate(path: string): void;
  shell(active: string, title: string, body: string, actions?: string): void;
  classes(): Classroom[];
  userId(): string;
  playCorrect(): void;
  onLeaveToLogin(): void;
}
let H: Helpers;
export function initMasteryUi(h: Helpers) {
  H = h;
}

const btn = (label: string, action: string, style = 'primary', glyph = '', attrs = '') =>
  `<button type="button" class="btn ${style}" data-action="${action}" ${attrs}>${glyph ? icon(glyph) : ''}<span>${label}</span></button>`;

const STATE_META: Record<MasteryStateLevel, { label: string; badge: string; cls: string }> = {
  unknown: { label: '未探測', badge: '⚪', cls: 'st-unknown' },
  struggling: { label: '待補強', badge: '🔴', cls: 'st-struggling' },
  familiar: { label: '練習中', badge: '🟡', cls: 'st-familiar' },
  proficient: { label: '已精熟', badge: '🟢', cls: 'st-proficient' },
  mastered: { label: '精通保鮮', badge: '🏆', cls: 'st-mastered' },
};

const TIER_LABEL: Record<string, string> = {
  basic: '基礎',
  mid: '中階',
  adv: '進階',
  challenge: '挑戰',
};

function safeUrl(raw: string): string {
  try {
    const u = new URL(raw, location.origin);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
  } catch {}
  return '#';
}

function studyLinksHtml(links: MasteryStudyLink[]) {
  if (!links.length) return '';
  return `<div class="ms-study-links">${links
    .map(
      (l) =>
        `<a class="btn quiet ms-study-btn" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">${icon('book')}<span>${esc(l.label)}</span></a>`,
    )
    .join('')}</div>`;
}

function figureImg(svg: string) {
  if (!svg) return '';
  return `<div class="ms-fig-wrap"><img class="ms-fig" alt="題目附圖" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}"></div>`;
}

/* ═════════════ 學生端狀態 ═════════════ */
interface StudentSession {
  token: string | null;
  packId?: string;
  overview: MasteryStudentOverview | null;
  mode: 'overview' | 'practice';
  targetSkillId?: string;
  current: MasteryNextQuestion | null;
  hints: string[];
  hintUsed: boolean;
  numericDraft: string;
  lastFeedback: MasteryAnswerResponse | null;
  busy: boolean;
}

let stuSeq = 0;
let stuState: StudentSession | null = null;
let teacherSeq = 0;
let teacherOverview: MasteryTeacherOverview | null = null;
let selectedClassName = '';
let selectedPackStudents = new Set<string>();

function apiBase(token: string | null): string {
  return token ? `/mastery/p/${encodeURIComponent(token)}` : '/mastery/me';
}

export function leaveMastery() {
  stuSeq++;
  stuState = null;
}

export function resetMastery() {
  leaveMastery();
  teacherSeq++;
  teacherOverview = null;
  selectedClassName = '';
  selectedPackStudents.clear();
}

function parseMasteryRoute(route: string): { token: string | null; packId?: string } | null {
  const clean = route.split('?')[0].replace(/\/+$/, '');
  if (clean === '/mastery/me') return { token: null };
  const m = /^\/m\/([^/]+)(?:\/pack\/([^/]+))?$/.exec(clean);
  if (!m) return null;
  return {
    token: decodeURIComponent(m[1]),
    packId: m[2] ? decodeURIComponent(m[2]) : undefined,
  };
}

export async function renderStudentMastery(app: HTMLElement, route: string) {
  const parsed = parseMasteryRoute(route);
  const mySeq = ++stuSeq;
  if (!parsed) {
    app.className = 'ms-student';
    app.innerHTML = `<main class="ms-main"><section class="panel ms-error"><h2>網址格式不正確</h2><p>請重新掃描個人精熟 QR Code。</p>${btn('回到登入頁', 'ms-leave', 'primary', 'back')}</section></main>`;
    return;
  }

  stuState = {
    token: parsed.token,
    packId: parsed.packId,
    overview: null,
    mode: parsed.packId ? 'practice' : 'overview',
    current: null,
    hints: [],
    hintUsed: false,
    numericDraft: '',
    lastFeedback: null,
    busy: false,
  };

  app.className = 'ms-student';
  app.innerHTML = `<header class="ms-bar"><span class="ms-brand">${icon('target')}<strong>個人精熟館</strong></span><span>載入中…</span></header><main class="ms-main"><section class="panel"><p class="muted">正在載入個人精熟紀錄…</p></section></main>`;

  try {
    const overview = await api<MasteryStudentOverview>(`${apiBase(parsed.token)}/overview`);
    if (mySeq !== stuSeq || !stuState) return;
    stuState.overview = overview;
    if (parsed.packId) {
      await loadNextQuestion(mySeq, { packId: parsed.packId });
    } else {
      drawStudentMastery(app);
    }
  } catch (e) {
    if (mySeq !== stuSeq) return;
    app.innerHTML = `<header class="ms-bar"><span class="ms-brand">${icon('target')}<strong>個人精熟館</strong></span>${btn('離開', 'ms-leave', 'quiet', 'logout')}</header><main class="ms-main"><section class="panel ms-error" data-testid="ms-error"><h2>無法開啟個人護照</h2><p>${esc((e as Error).message)}</p>${btn('換人 / 回到登入頁', 'ms-leave', 'primary', 'back')}</section></main>`;
  }
}

async function loadNextQuestion(
  mySeq: number,
  opts: { skillId?: string; packId?: string; excludeId?: string },
) {
  if (!stuState || mySeq !== stuSeq) return;
  const s = stuState;
  s.busy = true;
  s.mode = 'practice';
  s.targetSkillId = opts.skillId;
  s.packId = opts.packId;
  if (!opts.packId && s.token && location.pathname.includes('/pack/')) {
    history.replaceState(null, '', `/m/${encodeURIComponent(s.token)}`);
  }
  s.hints = [];
  s.hintUsed = false;
  s.numericDraft = '';
  s.lastFeedback = null;

  const qs = new URLSearchParams();
  if (opts.skillId) qs.set('skillId', opts.skillId);
  if (opts.packId) qs.set('packId', opts.packId);
  if (opts.excludeId) qs.set('exclude', opts.excludeId);
  const query = qs.toString() ? `?${qs}` : '';

  const app = document.querySelector<HTMLElement>('#app')!;
  drawStudentMastery(app);

  try {
    const next = await api<MasteryNextQuestion>(`${apiBase(s.token)}/next${query}`);
    if (mySeq !== stuSeq || !stuState) return;
    s.current = next;
    s.packId = next.mode === 'pack' ? next.packId : undefined;
    s.targetSkillId = next.mode === 'skill' ? (opts.skillId ?? next.item?.skillId) : undefined;
    s.busy = false;
    drawStudentMastery(app);
  } catch (e) {
    if (mySeq !== stuSeq) return;
    s.busy = false;
    H.toast((e as Error).message, true);
    s.mode = 'overview';
    drawStudentMastery(app);
  }
}

function drawStudentMastery(app: HTMLElement) {
  const s = stuState;
  if (!s || !s.overview) return;
  const ov = s.overview;
  const stu = ov.student;

  const topBar = `<header class="ms-bar">
    <div class="ms-id-group" data-testid="ms-identity">
      <span class="ms-seat-badge">${esc(stu.className)} 班 ${String(stu.seat).padStart(2, '0')} 號</span>
      ${stu.level ? `<span class="tag">${esc(stu.level)}</span>` : ''}
    </div>
    <div class="ms-bar-actions">
      ${s.mode === 'practice' ? btn('回技能地圖', 'ms-map', 'quiet', 'grid') : ''}
      ${btn('換人 / 離開', 'ms-leave', 'quiet', 'logout', 'data-testid="ms-leave"')}
    </div>
  </header>`;

  if (s.mode === 'overview') {
    app.innerHTML = `${topBar}<main class="ms-main">${renderOverviewBody(ov)}</main>`;
    return;
  }

  app.innerHTML = `${topBar}<main class="ms-main">${renderPracticeBody(s)}</main>`;
  if (s.current?.item?.qtype === 'numeric' && !s.lastFeedback) {
    updateNumericPreview();
  }
}

function renderOverviewBody(ov: MasteryStudentOverview): string {
  const sum = ov.summary;
  const openPacks = ov.packs.filter((p) => p.status === 'open');
  const sections = new Map<string, MasterySkillView[]>();
  for (const sk of ov.skills) {
    const list = sections.get(sk.section) ?? [];
    list.push(sk);
    sections.set(sk.section, list);
  }

  const heroCta = `<section class="panel ms-hero">
    <div class="ms-hero-text">
      <h2>今日精熟建議</h2>
      <p>系統會自動優先安排「到期保鮮複習 → 🔴 待補強 → 🟡 練習中」，每題附逐步提示與視覺化自學連結。</p>
      <div class="ms-lights-summary" data-testid="ms-summary-lights">
        <span class="ms-pill st-struggling">🔴 待補強 <b>${sum.struggling}</b></span>
        <span class="ms-pill st-familiar">🟡 練習中 <b>${sum.familiar}</b></span>
        <span class="ms-pill st-proficient">🟢 已精熟 <b>${sum.proficient}</b></span>
        <span class="ms-pill st-mastered">🏆 精通保鮮 <b>${sum.mastered}</b></span>
        ${sum.dueCount > 0 ? `<span class="ms-pill st-due">⏰ 待保鮮 <b>${sum.dueCount}</b></span>` : ''}
      </div>
    </div>
    <div class="ms-hero-cta">
      ${btn('開始今日精熟任務', 'ms-start-daily', 'primary', 'play', 'data-testid="ms-start-daily"')}
    </div>
  </section>`;

  const packsHtml = openPacks.length
    ? `<section class="panel ms-packs">
        <div class="ms-sec-head"><h3>專屬任務包（對應紙本錯題）</h3></div>
        <div class="ms-pack-grid">
          ${openPacks
            .map((pk) => {
              const total = pk.targetCount ?? (pk.itemIds.length || pk.skillIds.length || 1);
              const done = pk.completedItemIds.length;
              return `<article class="ms-pack-card">
                <div>
                  <strong>${esc(pk.title)}</strong>
                  <p class="muted small-text">${esc(pk.note || `含 ${pk.skillIds.length} 個加強技能`)}</p>
                  <div class="ms-prog-text">進度 ${done} / ${total}</div>
                </div>
                ${btn('開始任務', 'ms-open-pack', 'primary', 'arrow', `data-pack-id="${esc(pk.id)}" data-testid="ms-open-pack"`)}
              </article>`;
            })
            .join('')}
        </div>
      </section>`
    : '';

  const mistakesHtml = ov.recentMistakes.length
    ? `<section class="panel ms-mistakes" data-testid="ms-mistakes">
        <div class="ms-sec-head"><h3>最近錯因診斷紀錄</h3><small class="muted">來自段考／複習卷／線上作答</small></div>
        <ul class="ms-mistake-list">
          ${ov.recentMistakes
            .slice(0, 5)
            .map(
              (m) =>
                `<li><span class="tag">${esc(m.skillName || m.skillId)}</span><span>${esc(m.mistakeNote || m.sourceRef)}</span></li>`,
            )
            .join('')}
        </ul>
      </section>`
    : '';

  const mapHtml = [...sections.entries()]
    .map(
      ([sec, list]) => `<section class="panel ms-section-group">
        <h3>${esc(sec)} ${esc(list[0]?.chapter || '')}</h3>
        <div class="ms-skill-grid">
          ${list
            .map((sk) => {
              const meta = STATE_META[sk.state];
              const acc = sk.attempts > 0 ? `${Math.round((sk.corrects / sk.attempts) * 100)}%` : '—';
              return `<article class="ms-skill-card ${meta.cls}" data-testid="ms-skill-${esc(sk.id)}">
                <div class="ms-skill-top">
                  <span class="ms-pill ${meta.cls}">${meta.badge} ${meta.label}</span>
                  ${sk.dueForReview ? '<span class="tag amber">待複習</span>' : ''}
                  <small class="muted">連對 ${sk.streak}/3｜${acc}</small>
                </div>
                <h4>${esc(sk.name)}</h4>
                ${sk.lastMistakeNote ? `<p class="ms-last-mistake">${esc(sk.lastMistakeNote)}</p>` : ''}
                <div class="ms-skill-actions">
                  ${studyLinksHtml(sk.studyLinks)}
                  ${btn('練這項', 'ms-start-skill', 'secondary', 'play', `data-skill-id="${esc(sk.id)}" ${sk.itemCount === 0 ? 'disabled' : ''}`)}
                </div>
              </article>`;
            })
            .join('')}
        </div>
      </section>`,
    )
    .join('');

  return `${heroCta}${packsHtml}${mistakesHtml}${mapHtml}`;
}

function renderPracticeBody(s: StudentSession): string {
  if (s.busy && !s.current) {
    return `<section class="panel"><p class="muted">正在為你挑選最適合的題目…</p></section>`;
  }
  const cur = s.current;
  if (!cur || cur.done || !cur.item) {
    return `<section class="panel ms-done-card" data-testid="ms-done">
      <h2>${cur?.packCompleted ? '恭喜！這份任務包全部完成！' : '太棒了，目前沒有待練習題目'}</h2>
      <p class="muted">系統已同步更新你的技能紅綠燈，可以回技能地圖挑選其他單元挑戰。</p>
      ${btn('回到技能地圖', 'ms-map', 'primary', 'grid')}
    </section>`;
  }

  const it = cur.item;
  const meta = STATE_META[it.state];
  const fb = s.lastFeedback;
  const showEditMode = !fb || fb.needsSimplify;

  const headHtml = `<div class="ms-q-head">
    <div>
      ${cur.packTitle ? `<span class="tag">${esc(cur.packTitle)}${cur.packProgress ? ` (${cur.packProgress.done}/${cur.packProgress.total})` : ''}</span>` : ''}
      <strong>${esc(it.section)}・${esc(it.skillName)}</strong>
    </div>
    <div class="ms-q-badges">
      <span class="ms-pill ${meta.cls}" data-testid="ms-q-state">${meta.badge} ${meta.label}（連對 ${it.streak}）</span>
      <span class="tag">${esc(TIER_LABEL[it.tier] || it.tier)}</span>
      ${it.passRate !== null ? `<span class="tag">會考通過率 ${Math.round(it.passRate * 100)}%</span>` : ''}
    </div>
  </div>`;

  const intervention = fb?.intervention || it.intervention;
  const interventionHtml = intervention
    ? `<aside class="ms-intervention" data-testid="ms-intervention">
        <strong>💡 觀念救急站（建議先看過再作答）</strong>
        ${intervention.tipMd ? `<div class="ms-tip-body">${md(intervention.tipMd)}</div>` : ''}
        ${
          intervention.prereqs.length
            ? `<div class="ms-prereq-row"><span>先備技能：</span>${intervention.prereqs
                .map(
                  (p) =>
                    `<button type="button" class="btn quiet" data-action="ms-start-skill" data-skill-id="${esc(p.id)}">${STATE_META[p.state].badge} ${esc(p.name)}</button>`,
                )
                .join('')}</div>`
            : ''
        }
        ${studyLinksHtml(intervention.studyLinks)}
      </aside>`
    : '';

  const stemHtml =
    it.renderMode === 'bank_image' && it.imageUrl
      ? `<div class="ms-img-box"><img src="${esc(it.imageUrl)}" alt="精熟練習題目" data-testid="ms-qimg"></div>`
      : `<div class="ms-stem-box" data-testid="ms-qstem">${md(it.stem)}</div>${figureImg(it.figureSvg)}`;

  const hintsHtml =
    s.hints.length || (it.stepCount > 0 && showEditMode)
      ? `<div class="ms-hints-box">
          ${s.hints.map((h, i) => `<div class="ms-hint-item" data-testid="ms-hint-step"><b>提示 ${i + 1}：</b>${md(h)}</div>`).join('')}
          ${
            showEditMode && s.hints.length < it.stepCount
              ? btn(
                  s.hints.length === 0 ? `看第一步提示（共 ${it.stepCount} 步）` : `看下一步提示 (${s.hints.length}/${it.stepCount})`,
                  'ms-hint',
                  'quiet',
                  'wand',
                  'data-testid="ms-hint"',
                )
              : ''
          }
          ${s.hintUsed ? '<small class="muted">本題已使用提示：答對可先穩定在「練習中」，無提示連對會升級為「已精熟」。</small>' : ''}
        </div>`
      : '';

  let answerBoxHtml = '';
  if (showEditMode) {
    if (it.qtype === 'choice') {
      const labels = ['A', 'B', 'C', 'D'];
      answerBoxHtml = `<div class="ms-choices" role="group" aria-label="選項">
        ${it.options
          .map(
            (optText, idx) =>
              `<button type="button" class="ms-choice-btn" data-action="ms-pick-choice" data-choice="${labels[idx]}" data-testid="ms-choice-${labels[idx]}" ${s.busy ? 'disabled' : ''}>
                <span class="ms-choice-lbl">${labels[idx]}</span>
                <span class="ms-choice-txt">${md(optText)}</span>
              </button>`,
          )
          .join('')}
      </div>`;
    } else {
      const keys = ['√', '/', '-', '(', ')', '²'];
      answerBoxHtml = `<div class="ms-numeric-box">
        <label class="ms-num-label">輸入你的答案（支援分數如 <code>3/4</code>、根號如 <code>2√3</code>）：
          <input id="ms-num-input" class="numeric-input ms-num-input" data-testid="ms-num-input" value="${esc(s.numericDraft)}" placeholder="例如：-10√3 或 3/4" autocomplete="off" ${s.busy ? 'disabled' : ''}>
        </label>
        <div class="ms-num-preview" id="ms-num-preview" aria-live="polite"></div>
        <div class="ms-keypad" role="group" aria-label="數學符號鍵盤">
          ${keys.map((k) => `<button type="button" class="btn secondary ms-key" data-action="ms-key" data-key="${esc(k)}" data-testid="ms-key-${esc(k)}">${esc(k)}</button>`).join('')}
          <button type="button" class="btn quiet ms-key" data-action="ms-key" data-key="clear">清除</button>
        </div>
        <div class="ms-submit-row">
          ${btn('送出答案', 'ms-submit-num', 'primary', 'check', `data-testid="ms-submit-num" ${s.busy ? 'disabled' : ''}`)}
        </div>
      </div>`;
    }
  }

  let feedbackHtml = '';
  if (fb) {
    if (fb.needsSimplify) {
      feedbackHtml = `<div class="ms-feedback warn" data-testid="ms-feedback">
        <strong>⚡ 還差一步化簡</strong>
        <p>${esc(fb.feedback)}</p>
      </div>`;
    } else {
      const nMeta = STATE_META[fb.newState];
      feedbackHtml = `<div class="ms-feedback ${fb.isCorrect ? 'ok' : 'bad'}" data-testid="ms-feedback">
        <div class="ms-fb-head">
          <strong>${fb.isCorrect ? '✔ 答對了！' : '✘ 這題再調整一下'}</strong>
          <span class="ms-pill ${nMeta.cls}">${nMeta.badge} ${nMeta.label}（連對 ${fb.streak}｜分數 ${Math.round(fb.masteryScore)}）</span>
          ${fb.upgraded ? '<span class="tag green">🎉 技能升級！</span>' : ''}
        </div>
        <p>${esc(fb.feedback)}</p>
        ${fb.correctAnswer ? `<p class="ms-ans-line"><strong>標準答案：</strong>${it.qtype === 'numeric' ? answerHtml(fb.correctAnswer) : esc(fb.correctAnswer)}</p>` : ''}
        ${fb.solution ? `<div class="ms-sol-box"><strong>解析：</strong><div>${md(fb.solution)}</div></div>` : ''}
        ${fb.trap ? `<p class="ms-trap">⚠ ${md(fb.trap)}</p>` : ''}
        <div class="ms-fb-actions">
          ${btn(fb.packCompleted ? '查看完成狀態' : '下一題', 'ms-next', 'primary', 'next', 'data-testid="ms-next"')}
          ${btn('回技能地圖', 'ms-map', 'secondary', 'grid')}
        </div>
      </div>`;
    }
  }

  return `<section class="panel ms-practice" data-testid="ms-practice">
    ${headHtml}
    ${it.lastMistakeNote ? `<div class="ms-prev-note">上次紙本紀錄：${esc(it.lastMistakeNote)}</div>` : ''}
    ${stemHtml}
    ${hintsHtml}
    ${answerBoxHtml}
    ${feedbackHtml}
    ${interventionHtml}
  </section>`;
}

function updateNumericPreview() {
  const input = document.querySelector<HTMLInputElement>('#ms-num-input');
  const box = document.querySelector<HTMLElement>('#ms-num-preview');
  if (!input || !box) return;
  const val = input.value.trim();
  box.innerHTML = val ? `預覽：${answerHtml(val)}` : '<span class="muted small-text">輸入後會即時顯示數學樣式預覽</span>';
}

document.addEventListener('input', (e) => {
  const target = e.target as HTMLInputElement;
  if (target?.id === 'ms-num-input' && stuState) {
    stuState.numericDraft = target.value;
    updateNumericPreview();
  }
});

document.addEventListener('keydown', (e) => {
  const target = e.target as HTMLInputElement;
  if (target?.id === 'ms-num-input' && e.key === 'Enter' && stuState && !stuState.busy) {
    e.preventDefault();
    void submitAnswer(target.value);
  }
});

async function submitAnswer(answer: string) {
  const s = stuState;
  const it = s?.current?.item;
  if (!s || !it || s.busy) return;
  const clean = answer.trim();
  if (!clean) {
    H.toast('請先作答再送出', true);
    return;
  }
  const mySeq = stuSeq;
  s.busy = true;
  const app = document.querySelector<HTMLElement>('#app')!;
  drawStudentMastery(app);

  try {
    const res = await api<MasteryAnswerResponse>(`${apiBase(s.token)}/answer`, 'POST', {
      deliveryId: it.deliveryId,
      itemId: it.itemId,
      skillId: it.skillId,
      packId: s.packId,
      answer: clean,
    });
    if (mySeq !== stuSeq || !stuState) return;
    s.busy = false;
    s.lastFeedback = res;
    if (res.isCorrect) H.playCorrect();
    if (!res.needsSimplify && s.overview) {
      const sk = s.overview.skills.find((x) => x.id === it.skillId);
      if (sk) {
        sk.state = res.newState;
        sk.streak = res.streak;
        sk.masteryScore = res.masteryScore;
        sk.nextReviewAt = res.nextReviewAt;
        sk.attempts++;
        if (res.isCorrect) sk.corrects++;
      }
    }
    drawStudentMastery(app);
  } catch (e) {
    if (mySeq !== stuSeq || !stuState) return;
    s.busy = false;
    H.toast((e as Error).message, true);
    drawStudentMastery(app);
  }
}

/* ═════════════ 學生登入數感課堂後：等待室個人精熟入口 ═════════════ */
export async function studentMasteryEntryHtml(): Promise<string> {
  try {
    const res = await api<{
      linked: boolean;
      className?: string;
      seat?: number;
      summary?: MasteryStudentOverview['summary'];
    }>('/mastery/me');
    if (!res.linked || !res.summary) return '';
    const s = res.summary;
    return `<section class="panel ms-waiting-card" data-testid="ms-waiting-card">
      <div>
        <strong>🎯 我的個人精熟館（${esc(res.className)} ${res.seat} 號）</strong>
        <p class="muted small-text">🔴 待補強 ${s.struggling}・🟡 練習中 ${s.familiar}・🟢 已精熟 ${s.proficient + s.mastered}</p>
      </div>
      <a class="btn primary" href="#/mastery/me">${icon('target')}<span>進入個人精熟練習</span></a>
    </section>`;
  } catch {
    return '';
  }
}

/* ═════════════ 教師端：精熟戰情室（#/mastery） ═════════════ */
export async function renderTeacherMastery(_route: string, className = selectedClassName) {
  const mySeq = ++teacherSeq;
  const uid = H.userId();
  const qs = className ? `?className=${encodeURIComponent(className)}` : '';
  const ov = await api<MasteryTeacherOverview>(`/mastery/teacher/overview${qs}`);
  if (mySeq !== teacherSeq || uid !== H.userId()) return;
  teacherOverview = ov;
  selectedClassName = ov.selectedClass;
  drawTeacherMastery(ov);
}

function drawTeacherMastery(ov: MasteryTeacherOverview) {
  const classTabs = ov.classes
    .map(
      (c) =>
        `<button type="button" class="ws-tab ${c.className === ov.selectedClass ? 'selected' : ''}" data-action="ms-teacher-class" data-class="${esc(c.className)}">${esc(c.className)} 班 (${c.studentCount})</button>`,
    )
    .join('');

  const mcByName = new Map(ov.classes.map((mc) => [mc.className, mc]));
  const unprovisioned = H.classes().filter((c) => !mcByName.has(c.name));
  const unboundOwned = H.classes().filter((c) => (mcByName.get(c.name)?.unboundCount ?? 0) > 0);
  const provisionBtns =
    unprovisioned.length || unboundOwned.length
      ? `<div class="ms-provision-bar">
          ${unprovisioned.length ? `<span>為現有課堂班級建立精熟護照：</span>${unprovisioned.map((c) => btn(`${c.name} (${c.seats}人)`, 'ms-provision-class', 'quiet', 'plus', `data-class-id="${esc(c.id)}" data-class-name="${esc(c.name)}" data-seats="${c.seats}"`)).join('')}` : ''}
          ${unboundOwned.length ? `<span>綁定既有護照至課堂等待室（保留原 QR 與進度）：</span>${unboundOwned.map((c) => btn(`綁定 ${c.name} (${mcByName.get(c.name)?.unboundCount} 位)`, 'ms-provision-class', 'secondary', 'check', `data-testid="ms-rebind-${esc(c.name)}" data-class-id="${esc(c.id)}" data-class-name="${esc(c.name)}" data-seats="${c.seats}"`)).join('')}` : ''}
        </div>`
      : '';

  const tableHtml = ov.students.length
    ? `<div class="table-wrap ms-matrix-wrap">
        <table class="ms-matrix" data-testid="ms-matrix">
          <thead>
            <tr>
              <th>座號</th>
              <th>分層</th>
              <th>🔴/🟡/🟢</th>
              ${ov.skills
                .map((sk) => `<th title="${esc(sk.section)} ${esc(sk.name)}"><small>${esc(sk.section)}</small><br>${esc(sk.name.slice(0, 6))}</th>`)
                .join('')}
            </tr>
          </thead>
          <tbody>
            ${ov.students
              .map(
                (stu) => `<tr data-testid="ms-stu-row" data-student-key="${esc(stu.studentKey)}">
                  <th><button type="button" class="ms-stu-link" data-action="ms-stu-detail" data-student-key="${esc(stu.studentKey)}">${String(stu.seat).padStart(2, '0')} 號</button></th>
                  <td>${esc(stu.level || '—')}</td>
                  <td class="ms-sum-cell">${stu.summary.struggling}/${stu.summary.familiar}/${stu.summary.proficient + stu.summary.mastered}</td>
                  ${ov.skills
                    .map((sk) => {
                      const st = stu.states[sk.id]?.state ?? 'unknown';
                      const m = STATE_META[st];
                      return `<td class="ms-cell ${m.cls}" title="${esc(sk.name)}：${m.label}">${m.badge}</td>`;
                    })
                    .join('')}
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>`
    : `<p class="muted">目前尚未建立任何班級精熟護照，可於上方點選班級建立或執行 <code>mastery-seed.mjs</code> 匯入段考資料。</p>`;

  const body = `<nav class="ws-tabs" aria-label="精熟班級">${classTabs || '<span class="muted">尚無班級資料</span>'}</nav>
    ${provisionBtns}
    <section class="panel">
      <div class="ms-sec-head">
        <h2>${ov.selectedClass ? `${esc(ov.selectedClass)} 班技能精熟熱力圖` : '精熟熱力圖'}</h2>
        <div class="ms-legend"><span>⚪未探測</span><span>🔴待補強</span><span>🟡練習中</span><span>🟢已精熟</span><span>🏆精通保鮮</span></div>
      </div>
      ${tableHtml}
    </section>`;

  const actions = ov.selectedClass
    ? `${btn('指派弱項任務包', 'ms-open-pack-modal', 'secondary', 'plus')}${btn('重發並下載護照卡 PDF', 'ms-export-pdf-confirm', 'primary', 'download', 'data-testid="ms-export-pdf"')}`
    : '';

  H.shell('mastery', '個人精熟館（教師戰情室）', body, actions);
}

async function openStudentDetailModal(studentKey: string, issued?: { path: string; tokenVersion: number }) {
  const d = await api<MasteryStudentDetail>(`/mastery/teacher/student/${encodeURIComponent(studentKey)}`);
  const weakSkills = d.skills.filter((s) => s.state === 'struggling' || s.state === 'familiar');
  let issuedBlock = '<p class="small-text muted">基於安全原則，資料庫僅保存雜湊，不保存明碼個人網址；若學生遺失卡片請按下方按鈕重發。</p>';
  if (issued) {
    const fullUrl = `${location.origin}${issued.path}`;
    const qr = await QRCode.toDataURL(fullUrl, { width: 160, margin: 1 });
    issuedBlock = `<div class="ms-stu-modal-top" data-testid="ms-rotated-box">
      <img src="${qr}" width="130" height="130" alt="新發行個人護照 QR">
      <div>
        <p class="tag green">已發行新卡 v${issued.tokenVersion}（舊卡已作廢，請立即列印或交給學生）</p>
        <p class="small-text"><a href="${esc(issued.path)}" target="_blank" rel="noopener noreferrer" data-testid="ms-issued-link">${esc(fullUrl)}</a></p>
      </div>
    </div>`;
  }
  const html = `<div class="ms-stu-modal" data-testid="ms-stu-modal">
    <div>
      <p><strong>${esc(d.student.className)} 班 ${d.student.seat} 號</strong>（${esc(d.student.level || '未分層')}・目前版本 v${d.student.tokenVersion}）</p>
      ${issuedBlock}
      ${btn('重發個人 QR（作廢舊卡）', 'ms-rotate-token', 'danger-fill', 'key', `data-student-key="${esc(d.student.studentKey)}" data-testid="ms-rotate-token"`)}
    </div>
    <h4>待加強／練習中技能（${weakSkills.length}）</h4>
    <ul class="ms-mistake-list">
      ${weakSkills.length ? weakSkills.map((s) => `<li><span class="ms-pill ${STATE_META[s.state].cls}">${STATE_META[s.state].badge} ${esc(s.name)}</span><span>${esc(s.lastMistakeNote || `連對 ${s.streak}/3`)}</span></li>`).join('') : '<li class="muted">目前無紅／黃燈技能！</li>'}
    </ul>
    <h4>最近作答證據</h4>
    <ul class="ms-mistake-list">
      ${d.evidence.slice(0, 8).map((ev) => `<li><span class="tag">${ev.isCorrect ? '✔' : '✘'} ${esc(ev.source)}</span><span>${esc(ev.skillName || ev.skillId)}：${esc(ev.mistakeNote || ev.studentAnswer || ev.sourceRef)}</span></li>`).join('') || '<li class="muted">尚無紀錄</li>'}
    </ul>
  </div>`;
  H.modal(`${d.student.className} 班 ${d.student.seat} 號 精熟檔案`, html, 'wide');
}

async function cardsToPdf(className: string, cards: MasteryCardItem[]) {
  if (!cards.length) return H.toast('沒有可匯出的學生護照卡', true);
  H.toast(`正在排版 ${className} 班護照卡 PDF（共 ${cards.length} 張）…`);

  const PAGE_W = 794;
  const PAGE_H = 1123;
  const host = document.createElement('div');
  host.className = 'ms-print-host';
  host.setAttribute('aria-hidden', 'true');
  document.body.append(host);

  try {
    const pages: HTMLElement[] = [];
    for (let i = 0; i < cards.length; i += 8) {
      const slice = cards.slice(i, i + 8);
      const page = document.createElement('div');
      page.className = 'ms-card-page';
      const itemsHtml: string[] = [];
      for (const c of slice) {
        const url = `${location.origin}${c.path}`;
        const qr = await QRCode.toDataURL(url, { width: 150, margin: 1 });
        itemsHtml.push(`<div class="ms-pcard">
          <div class="ms-pcard-top"><b>${esc(c.className)} 班</b><strong>${String(c.seat).padStart(2, '0')} 號</strong><small>v${c.tokenVersion}</small></div>
          <div class="ms-pcard-body">
            <img src="${qr}" width="102" height="102" alt="">
            <div><strong>個人數學精熟護照</strong><p>掃碼免登入直達：查看個人紅綠燈、做變題練功、直接連視覺化複習！</p><small>遺失請向老師補發作廢舊卡</small></div>
          </div>
        </div>`);
      }
      page.innerHTML = `<div class="ms-pcard-grid">${itemsHtml.join('')}</div>`;
      host.append(page);
      pages.push(page);
    }

    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
    const pdf = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4', compress: true });
    for (const [idx, page] of pages.entries()) {
      const canvas = await html2canvas(page, {
        scale: 2,
        backgroundColor: '#ffffff',
        logging: false,
        width: PAGE_W,
        height: PAGE_H,
        windowWidth: PAGE_W,
      });
      const jpeg = canvas.toDataURL('image/jpeg', 0.88);
      canvas.width = canvas.height = 0;
      if (idx > 0) pdf.addPage('a4', 'p');
      pdf.addImage(jpeg, 'JPEG', 0, 0, 595.28, 841.89);
    }
    const blob = pdf.output('blob');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${className}班_個人精熟護照卡_零姓名.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    H.toast(`已下載 ${className} 班護照卡 PDF（共 ${cards.length} 張）`);
  } finally {
    host.remove();
  }
}

function openPackModal() {
  const ov = teacherOverview;
  if (!ov || !ov.students.length) return;
  selectedPackStudents = new Set(ov.students.filter((s) => s.summary.struggling > 0).map((s) => s.studentKey));
  if (!selectedPackStudents.size) selectedPackStudents.add(ov.students[0].studentKey);

  const stuChecks = ov.students
    .map(
      (s) =>
        `<label class="check ms-chk"><input type="checkbox" name="ms-pack-stu" value="${esc(s.studentKey)}" ${selectedPackStudents.has(s.studentKey) ? 'checked' : ''}><span>${String(s.seat).padStart(2, '0')}號 (🔴${s.summary.struggling})</span></label>`,
    )
    .join('');
  const skChecks = ov.skills
    .map(
      (sk) =>
        `<label class="check ms-chk"><input type="checkbox" name="ms-pack-sk" value="${esc(sk.id)}"><span>${esc(sk.section)} ${esc(sk.name)}</span></label>`,
    )
    .join('');

  H.modal(
    '指派個人弱項任務包',
    `<div class="ms-pack-modal">
      <label>任務名稱<input id="ms-pack-title" value="弱項單點精熟加強包"></label>
      <div><strong>選擇學生（預設勾選有 🔴 待補強學生）</strong><div class="ms-chk-grid">${stuChecks}</div></div>
      <div><strong>選擇加強技能</strong><div class="ms-chk-grid">${skChecks}</div></div>
      ${btn('建立任務包（學生掃護照即可看到）', 'ms-create-pack', 'primary full', 'check')}
      <div id="ms-pack-result"></div>
    </div>`,
    'wide',
  );
}

/* ═════════════ 事件分派（ms-*） ═════════════ */
export async function masteryAction(el: HTMLElement): Promise<boolean> {
  const act = el.dataset.action || '';
  if (!act.startsWith('ms-')) return false;

  switch (act) {
    case 'ms-leave':
      leaveMastery();
      H.onLeaveToLogin();
      return true;

    case 'ms-map': {
      if (!stuState) return true;
      const mySeq = stuSeq;
      stuState.mode = 'overview';
      stuState.packId = undefined;
      stuState.targetSkillId = undefined;
      stuState.current = null;
      stuState.lastFeedback = null;
      if (stuState.token && location.pathname.startsWith('/m/')) {
        history.replaceState(null, '', `/m/${encodeURIComponent(stuState.token)}`);
      }
      const app = document.querySelector<HTMLElement>('#app')!;
      try {
        const fresh = await api<MasteryStudentOverview>(`${apiBase(stuState.token)}/overview`);
        if (mySeq !== stuSeq || !stuState) return true;
        stuState.overview = fresh;
      } catch {
        // 離線或暫時錯誤仍切回總覽顯示快取狀態
      }
      drawStudentMastery(app);
      return true;
    }

    case 'ms-start-daily':
      if (stuState) await loadNextQuestion(stuSeq, { packId: undefined, skillId: undefined });
      return true;

    case 'ms-start-skill':
      if (stuState && el.dataset.skillId) {
        await loadNextQuestion(stuSeq, { skillId: el.dataset.skillId, packId: undefined });
      }
      return true;

    case 'ms-open-pack':
      if (stuState && el.dataset.packId) {
        await loadNextQuestion(stuSeq, { packId: el.dataset.packId, skillId: undefined });
      }
      return true;

    case 'ms-pick-choice':
      if (el.dataset.choice) await submitAnswer(el.dataset.choice);
      return true;

    case 'ms-key': {
      const input = document.querySelector<HTMLInputElement>('#ms-num-input');
      if (!input || !stuState) return true;
      const k = el.dataset.key || '';
      if (k === 'clear') {
        input.value = '';
      } else {
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        input.value = input.value.slice(0, start) + k + input.value.slice(end);
        const pos = start + k.length;
        input.focus();
        input.setSelectionRange(pos, pos);
      }
      stuState.numericDraft = input.value;
      updateNumericPreview();
      return true;
    }

    case 'ms-submit-num': {
      const input = document.querySelector<HTMLInputElement>('#ms-num-input');
      await submitAnswer(input?.value || stuState?.numericDraft || '');
      return true;
    }

    case 'ms-hint': {
      const s = stuState;
      const it = s?.current?.item;
      if (!s || !it || s.busy) return true;
      const mySeq = stuSeq;
      try {
        const r = await api<{ step: string; stepIndex: number }>(`${apiBase(s.token)}/hint`, 'POST', {
          deliveryId: it.deliveryId,
          itemId: it.itemId,
        });
        if (mySeq !== stuSeq || !stuState) return true;
        s.hints.push(r.step);
        s.hintUsed = true;
        drawStudentMastery(document.querySelector<HTMLElement>('#app')!);
      } catch (e) {
        H.toast((e as Error).message, true);
      }
      return true;
    }

    case 'ms-next':
      if (stuState) {
        await loadNextQuestion(stuSeq, {
          skillId: stuState.targetSkillId,
          packId: stuState.packId,
          excludeId: stuState.current?.item?.itemId,
        });
      }
      return true;

    case 'ms-teacher-class':
      if (el.dataset.class) await renderTeacherMastery('/mastery', el.dataset.class);
      return true;

    case 'ms-provision-class': {
      const className = el.dataset.className || '';
      const classId = el.dataset.classId || '';
      const seatsCount = Math.max(1, Math.min(100, Number(el.dataset.seats || 30)));
      const seats = Array.from({ length: seatsCount }, (_, i) => i + 1);
      const res = await api<{ created: number; rebound?: number; cards: MasteryCardItem[] }>('/mastery/teacher/students/provision', 'POST', {
        classId,
        className,
        grade: 8,
        seats,
      });
      H.toast(
        res.rebound
          ? `已將 ${className} 班 ${res.rebound} 位既有護照綁定至課堂班級${res.created ? `，並新建 ${res.created} 張` : ''}`
          : `已為 ${className} 班建立 ${res.created} 張個人護照`,
      );
      await renderTeacherMastery('/mastery', className);
      if (res.cards.length) await cardsToPdf(className, res.cards);
      return true;
    }

    case 'ms-stu-detail':
      if (el.dataset.studentKey) await openStudentDetailModal(el.dataset.studentKey);
      return true;

    case 'ms-rotate-token': {
      const skey = el.dataset.studentKey || '';
      if (!skey) return true;
      const r = await api<{ path: string; tokenVersion: number }>(
        `/mastery/teacher/students/${encodeURIComponent(skey)}/rotate`,
        'POST',
        {},
      );
      H.toast(`已重發個人 QR（v${r.tokenVersion}），舊卡已失效`);
      await openStudentDetailModal(skey, r);
      if (selectedClassName) await renderTeacherMastery('/mastery', selectedClassName);
      return true;
    }

    case 'ms-export-pdf-confirm':
      if (!selectedClassName) return true;
      H.modal(
        `重發並下載 ${selectedClassName} 班護照卡`,
        `<p>基於安全考量，資料庫只保存雜湊不存明碼網址。按確認將會為 <b>${esc(selectedClassName)} 班全體學生</b> 發行新版本護照卡並產生 PDF，<b>舊的 QR Code 會立即作廢</b>。</p>${btn('確認重發並下載 PDF', 'ms-export-pdf-go', 'primary full', 'download')}`,
      );
      return true;

    case 'ms-export-pdf-go': {
      if (!selectedClassName) return true;
      H.closeModal();
      const { cards } = await api<{ cards: MasteryCardItem[] }>('/mastery/teacher/cards/issue', 'POST', {
        className: selectedClassName,
      });
      await cardsToPdf(selectedClassName, cards);
      await renderTeacherMastery('/mastery', selectedClassName);
      return true;
    }

    case 'ms-open-pack-modal':
      openPackModal();
      return true;

    case 'ms-create-pack': {
      const title = document.querySelector<HTMLInputElement>('#ms-pack-title')?.value.trim() || '弱項加強任務包';
      const studentKeys = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="ms-pack-stu"]:checked')).map((x) => x.value);
      const skillIds = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="ms-pack-sk"]:checked')).map((x) => x.value);
      if (!studentKeys.length || !skillIds.length) {
        H.toast('請至少勾選一位學生與一個技能', true);
        return true;
      }
      const r = await api<{ packs: { className: string; seat: number; packId: string }[] }>('/mastery/teacher/packs', 'POST', {
        title,
        studentKeys,
        skillIds,
      });
      const out = document.querySelector('#ms-pack-result');
      if (out) {
        out.innerHTML = `<p class="tag green">已建立 ${r.packs.length} 份任務包（學生掃護照卡即可直接開始）</p>`;
      }
      H.toast(`已建立 ${r.packs.length} 份任務包`);
      return true;
    }

    default:
      return false;
  }
}
