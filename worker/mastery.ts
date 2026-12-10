// 個人化線上精熟評量系統後端（worker/mastery.ts）。
// - 資料存於共享 D1（math-classroom-db 的 mastery_* 表族），不放 Durable Object 快照。
// - 憑證安全：DB 僅存 SHA-256 token_hash，絕不保存明碼；發卡／重發時僅一次性回傳。
// - 答案保密與防併發：透過 mastery_deliveries 記錄派題與伺服器端 hint_count，交卷原子鎖定防重複計分。
import type {
  MasteryAnswerMode,
  MasteryAnswerResponse,
  MasteryCardItem,
  MasteryEvidenceItem,
  MasteryIntervention,
  MasteryNextQuestion,
  MasteryPackView,
  MasteryQType,
  MasteryRenderMode,
  MasterySkillView,
  MasteryStateLevel,
  MasteryStudentDetail,
  MasteryStudentOverview,
  MasteryStudyLink,
  MasteryTeacherOverview,
  MasteryTier,
} from '../shared/types';
import {
  compareRadical,
  compile,
  isSimplestRadical,
  normalizeChars,
  parseNumberAnswer,
  sameNumber,
} from '../shared/expr';
import { checkOrigin } from './security';
import { HttpError, assert, record, str } from './validation';
import { parseSeat, type D1Like, type D1Statement, type WorkshopEnv, type WorkshopWho } from './workshop';

export interface MasteryContext {
  env: WorkshopEnv;
  whoami: () => Promise<WorkshopWho | null>;
  now?: () => number;
}

type Row = Record<string, unknown>;

const DAY_MS = 86_400_000;
const FAST_GUESS_MS = 5_000;
const RECENT_CORRECT_WINDOW_MS = 7 * DAY_MS;

function json(value: unknown, status = 200, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });
}

function db(env: WorkshopEnv): D1Like {
  assert(env.DB, '精熟評量還沒設定資料庫（D1 綁定 DB）', 503);
  return env.DB;
}

function parseJsonArr<T = string>(raw: unknown, fallback: T[] = []): T[] {
  try {
    const v = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(v) ? (v as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generatePassToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function studentKeyFor(className: string, seat: number): string {
  return `115-${className}-${String(seat).padStart(2, '0')}`;
}

function masteryImageUrl(questionId: string, token: string | null, hashValue: unknown): string {
  const qs = new URLSearchParams({ v: String(hashValue ?? '').slice(0, 12) });
  if (token) qs.set('t', token);
  return `/api/mastery/images/${encodeURIComponent(questionId)}?${qs}`;
}

/* ───────────── 0 AI 成本判題引擎（含嚴格算式字元白名單） ───────────── */
export interface GradeOutcome {
  isCorrect: boolean;
  needsSimplify: boolean;
  feedback: string;
  normalizedGiven: string;
}

function normalizeExactText(s: string): string {
  return normalizeChars(s).replace(/√\(/g, 'sqrt(').toLowerCase();
}

function sanitizeMathAnswer(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  assert(trimmed.length > 0 && trimmed.length <= 60, '請輸入 1–60 字元內的數學算式');
  // 嚴格白名單：只允許數字、運算符號、括號、根號或 sqrt，杜絕把姓名或任意文字存入作答紀錄
  const withoutSqrt = trimmed.replace(/sqrt/gi, '');
  assert(/^[0-9.+\-*/^()√,\s÷×＊／－＋²³]+$/.test(withoutSqrt), '請輸入數字、分數（例如 3/4）或根式算式');
  return normalizeChars(trimmed);
}

export function gradeMasteryAnswer(
  item: { qtype: MasteryQType; answerMode: MasteryAnswerMode; answer: string },
  givenRaw: string,
): GradeOutcome {
  const trimmed = String(givenRaw ?? '').trim();
  assert(trimmed.length > 0 && trimmed.length <= 120, '請先作答再送出');

  if (item.qtype === 'choice') {
    const norm = trimmed.toUpperCase();
    assert(/^[A-D]$/.test(norm), '請選擇 A、B、C 或 D');
    const target = item.answer.trim().toUpperCase();
    const ok = norm === target;
    return {
      isCorrect: ok,
      needsSimplify: false,
      feedback: ok ? '答對了！' : `這題答案是 (${target})，看看下面的解析再往下做。`,
      normalizedGiven: norm,
    };
  }

  if (item.answerMode === 'radical') {
    const safeGiven = sanitizeMathAnswer(trimmed);
    try {
      parseNumberAnswer(safeGiven);
    } catch {
      throw new HttpError(400, '算式格式不完整或無法計算，請檢查運算符號、括號與根號');
    }
    const cmp = compareRadical(safeGiven, item.answer);
    if (cmp === 'exact') {
      if (isSimplestRadical(safeGiven)) {
        return { isCorrect: true, needsSimplify: false, feedback: '答對了！', normalizedGiven: safeGiven };
      }
      return {
        isCorrect: false,
        needsSimplify: true,
        feedback: '數值相等，但還沒化成最簡根式，請再化簡一次！',
        normalizedGiven: safeGiven,
      };
    }
    if (cmp === 'approx') {
      return {
        isCorrect: false,
        needsSimplify: false,
        feedback: '請保留精確根號形式，不要寫成近似小數。',
        normalizedGiven: safeGiven,
      };
    }
    return {
      isCorrect: false,
      needsSimplify: false,
      feedback: '答案還不太對，先看解析整理一下做法。',
      normalizedGiven: safeGiven,
    };
  }

  if (item.answerMode === 'number') {
    const safeGiven = sanitizeMathAnswer(trimmed);
    let want: number;
    let got: number;
    try {
      want = parseNumberAnswer(item.answer);
    } catch {
      throw new HttpError(500, '題庫標準答案格式異常');
    }
    try {
      got = parseNumberAnswer(safeGiven);
    } catch {
      throw new HttpError(400, '請輸入數字、分數（例如 3/4）或算式');
    }
    const ok = sameNumber(got, want, 1e-6);
    return {
      isCorrect: ok,
      needsSimplify: false,
      feedback: ok ? '答對了！' : '數值不太對，看看解析的算式吧。',
      normalizedGiven: safeGiven,
    };
  }

  // exact: 白名單僅限代數算式字元、允許變數，且須通過算式語法剖析（compile）
  assert(/^[0-9A-Za-z.+\-*/^()√,\s÷×＊／－＋²³=]+$/.test(trimmed), '請輸入合法的數學表示式');
  const strippedGiven = trimmed.replace(/sqrt/gi, '');
  assert(!/[A-Za-z]{2,}/.test(strippedGiven), '請輸入合法的數學表示式');
  const allowedVars = new Set((item.answer.replace(/sqrt/gi, '').match(/[A-Za-z]/g) ?? []).map((v) => v.toLowerCase()));
  const givenVars = strippedGiven.match(/[A-Za-z]/g) ?? [];
  assert(
    givenVars.every((v) => allowedVars.has(v.toLowerCase())),
    '算式包含本題未使用的字母符號',
  );
  const syntaxSrc = normalizeChars(trimmed)
    .replace(/÷/g, '/')
    .replace(/[×＊]/g, '*')
    .replace(/√\(/g, 'sqrt(')
    .replace(/√([0-9]+(?:\.[0-9]+)?|[A-Za-z])/g, 'sqrt($1)');
  for (const part of syntaxSrc.split(',')) {
    const seg = part.trim();
    assert(seg.length > 0, '算式格式不完整，請檢查逗號位置');
    const eqSides = seg.split('=');
    assert(eqSides.length <= 2, '算式等號格式不正確');
    for (const side of eqSides) {
      const sideTrim = side.trim();
      assert(sideTrim.length > 0, '等號兩側皆須填入數學算式');
      try {
        compile(sideTrim);
      } catch {
        throw new HttpError(400, '算式格式不完整或無法解讀，請檢查運算符號與括號');
      }
    }
  }
  const candidates = item.answer
    .split('|')
    .map((x) => normalizeExactText(x))
    .filter(Boolean);
  const normGiven = normalizeExactText(trimmed);
  const ok = candidates.includes(normGiven);
  return {
    isCorrect: ok,
    needsSimplify: false,
    feedback: ok ? '答對了！' : '格式或答案不符，對照下面的解答再試一題。',
    normalizedGiven: normGiven,
  };
}

/* ───────────── 五級精熟狀態機 ───────────── */
export interface MasteryStateRecord {
  state: MasteryStateLevel;
  masteryScore: number;
  streak: number;
  attempts: number;
  corrects: number;
  consecWrong: number;
  nextReviewAt: number | null;
}

const DEFAULT_STATE: MasteryStateRecord = {
  state: 'unknown',
  masteryScore: 0,
  streak: 0,
  attempts: 0,
  corrects: 0,
  consecWrong: 0,
  nextReviewAt: null,
};

export function computeNextMasteryState(
  prevInput: Partial<MasteryStateRecord> | null | undefined,
  ev: {
    isCorrect: boolean;
    needsSimplify?: boolean;
    hintUsed?: boolean;
    tier?: MasteryTier;
    passRate?: number | null;
  },
  now: number,
): MasteryStateRecord {
  const prev: MasteryStateRecord = {
    state: (prevInput?.state as MasteryStateLevel) ?? DEFAULT_STATE.state,
    masteryScore: prevInput?.masteryScore ?? 0,
    streak: prevInput?.streak ?? 0,
    attempts: prevInput?.attempts ?? 0,
    corrects: prevInput?.corrects ?? 0,
    consecWrong: prevInput?.consecWrong ?? 0,
    nextReviewAt: prevInput?.nextReviewAt ?? null,
  };

  if (ev.needsSimplify) return { ...prev };

  const attempts = prev.attempts + 1;

  if (!ev.isCorrect) {
    const consecWrong = prev.consecWrong + 1;
    const masteryScore = Math.max(0, prev.masteryScore - 12);
    let state: MasteryStateLevel = prev.state;
    if (prev.state === 'proficient' || prev.state === 'mastered') {
      state = consecWrong >= 2 ? 'struggling' : 'familiar';
    } else {
      const acc = attempts > 0 ? prev.corrects / attempts : 0;
      state = consecWrong >= 2 || (attempts >= 2 && acc < 0.5) ? 'struggling' : 'familiar';
    }
    return {
      state,
      masteryScore,
      streak: 0,
      attempts,
      corrects: prev.corrects,
      consecWrong,
      nextReviewAt: null,
    };
  }

  const corrects = prev.corrects + 1;
  const consecWrong = 0;

  // 看提示答對：保留既有分數下限，不倒扣高分生，但不累積無提示連對
  if (ev.hintUsed) {
    const masteryScore = Math.max(prev.masteryScore, Math.min(75, prev.masteryScore + 8));
    const state: MasteryStateLevel =
      prev.state === 'unknown' || prev.state === 'struggling' ? 'familiar' : prev.state;
    return {
      state,
      masteryScore,
      streak: prev.streak,
      attempts,
      corrects,
      consecWrong,
      nextReviewAt: prev.nextReviewAt,
    };
  }

  // 無提示答對
  const streak = prev.streak + 1;
  const gain = ev.tier === 'adv' || ev.tier === 'challenge' ? 18 : 14;
  const masteryScore = Math.min(100, prev.masteryScore + gain);
  const isHard =
    ev.tier === 'adv' ||
    ev.tier === 'challenge' ||
    (ev.passRate !== null && ev.passRate !== undefined && ev.passRate < 0.5);
  const wasDue = prev.nextReviewAt !== null && now >= prev.nextReviewAt;

  let state: MasteryStateLevel = prev.state;
  let nextReviewAt = prev.nextReviewAt;

  if (prev.state === 'unknown' || prev.state === 'struggling') {
    state = 'familiar';
    nextReviewAt = null;
  } else if (prev.state === 'familiar') {
    if (streak >= 3) {
      state = 'proficient';
      nextReviewAt = now + 3 * DAY_MS;
    }
  } else if (prev.state === 'proficient') {
    if (streak >= 4 && (isHard || wasDue)) {
      state = 'mastered';
      nextReviewAt = now + 7 * DAY_MS;
    } else if (wasDue) {
      nextReviewAt = now + 3 * DAY_MS;
    }
  } else if (prev.state === 'mastered') {
    if (wasDue || nextReviewAt === null) {
      nextReviewAt = now + 14 * DAY_MS;
    }
  }

  return {
    state,
    masteryScore,
    streak,
    attempts,
    corrects,
    consecWrong,
    nextReviewAt,
  };
}

/* ───────────── 資料庫查詢輔助 ───────────── */
async function studentByToken(d: D1Like, rawToken: string): Promise<Row> {
  const clean = str(rawToken, '通行憑證', 128, 8).trim();
  const hash = await sha256Hex(clean);
  const row = await d
    .prepare('SELECT * FROM mastery_students WHERE token_hash = ? AND active = 1')
    .bind(hash)
    .first<Row>();
  assert(row, '這張個人精熟 QR 已失效或不存在，請向老師重新領取。', 404);
  return row;
}

async function linkedStudentFromSession(d: D1Like, who: WorkshopWho | null): Promise<{ stu: Row | null; requiresCode: boolean }> {
  assert(who, '尚未登入', 401);
  assert(who.user.role === 'student' && who.classroom && who.user.seat, '僅供課堂登入學生使用', 403);
  if (!who.classroom.requireCode) {
    return { stu: null, requiresCode: true };
  }
  const stu = await d
    .prepare("SELECT * FROM mastery_students WHERE active = 1 AND class_id != '' AND class_id = ? AND seat = ? LIMIT 1")
    .bind(who.classroom.id, who.user.seat)
    .first<Row>();
  return { stu, requiresCode: false };
}

function rowToSkillView(
  sk: Row,
  st: Row | undefined,
  itemCount: number,
  now: number,
): MasterySkillView {
  const state = (st?.state as MasteryStateLevel) ?? 'unknown';
  const nextReviewAt = st?.next_review_at === null || st?.next_review_at === undefined ? null : Number(st.next_review_at);
  return {
    id: String(sk.id),
    grade: Number(sk.grade),
    book: String(sk.book),
    chapter: String(sk.chapter),
    section: String(sk.section),
    name: String(sk.name),
    curriculumCodes: parseJsonArr<string>(sk.curriculum_codes),
    prereqIds: parseJsonArr<string>(sk.prereq_ids),
    tipMd: String(sk.tip_md ?? ''),
    studyLinks: parseJsonArr<MasteryStudyLink>(sk.study_links_json),
    sortOrder: Number(sk.sort_order ?? 0),
    state,
    masteryScore: st ? Number(st.mastery_score ?? 0) : 0,
    streak: st ? Number(st.streak ?? 0) : 0,
    attempts: st ? Number(st.attempts ?? 0) : 0,
    corrects: st ? Number(st.corrects ?? 0) : 0,
    consecWrong: st ? Number(st.consec_wrong ?? 0) : 0,
    nextReviewAt,
    lastMistakeNote: st ? String(st.last_mistake_note ?? '') : '',
    dueForReview: nextReviewAt !== null && nextReviewAt <= now && (state === 'proficient' || state === 'mastered'),
    itemCount,
  };
}

async function loadStudentSkills(d: D1Like, studentKey: string, grade: number, now: number): Promise<MasterySkillView[]> {
  const [{ results: skills }, { results: states }, { results: counts }] = await Promise.all([
    d.prepare('SELECT * FROM mastery_skills WHERE active = 1 AND grade = ? ORDER BY sort_order, id').bind(grade).all<Row>(),
    d.prepare('SELECT * FROM mastery_states WHERE student_key = ?').bind(studentKey).all<Row>(),
    d
      .prepare('SELECT mis.skill_id, COUNT(*) AS cnt FROM mastery_item_skills mis JOIN mastery_items mi ON mi.id = mis.item_id WHERE mi.active = 1 GROUP BY mis.skill_id')
      .all<Row>(),
  ]);
  const stateBySkill = new Map(states.map((s) => [String(s.skill_id), s]));
  const countBySkill = new Map(counts.map((c) => [String(c.skill_id), Number(c.cnt ?? 0)]));
  return skills.map((sk) =>
    rowToSkillView(sk, stateBySkill.get(String(sk.id)), countBySkill.get(String(sk.id)) ?? 0, now),
  );
}

async function buildIntervention(
  d: D1Like,
  skill: Row,
  stateMap: Map<string, MasteryStateLevel>,
  includeTip = true,
): Promise<MasteryIntervention> {
  const prereqIds = parseJsonArr<string>(skill.prereq_ids);
  const prereqs: { id: string; name: string; state: MasteryStateLevel }[] = [];
  if (prereqIds.length > 0) {
    const placeholders = prereqIds.map(() => '?').join(',');
    const { results } = await d
      .prepare(`SELECT id, name FROM mastery_skills WHERE id IN (${placeholders}) AND active = 1`)
      .bind(...prereqIds)
      .all<Row>();
    const byId = new Map(results.map((r) => [String(r.id), String(r.name)]));
    for (const pid of prereqIds) {
      const name = byId.get(pid);
      if (name) prereqs.push({ id: pid, name, state: stateMap.get(pid) ?? 'unknown' });
    }
  }
  return {
    tipMd: includeTip ? String(skill.tip_md ?? '') : '',
    prereqs,
    studyLinks: parseJsonArr<MasteryStudyLink>(skill.study_links_json),
  };
}

async function resolvePackScope(d: D1Like, pack: Row, studentKey: string): Promise<{
  itemIds: string[];
  targetCount: number;
  completedItemIds: string[];
}> {
  const origItemIds = parseJsonArr<string>(pack.item_ids_json);
  const skillIds = parseJsonArr<string>(pack.skill_ids_json);
  let activeItemIds: string[] = [];
  if (origItemIds.length > 0) {
    const placeholders = origItemIds.map(() => '?').join(',');
    const { results: activeRows } = await d
      .prepare(
        `SELECT DISTINCT mi.id FROM mastery_items mi
         JOIN mastery_item_skills mis ON mis.item_id = mi.id
         WHERE mi.active = 1 AND mi.id IN (${placeholders})`,
      )
      .bind(...origItemIds)
      .all<Row>();
    const activeSet = new Set(activeRows.map((r) => String(r.id)));
    activeItemIds = origItemIds.filter((id) => activeSet.has(id));
  }

  if (activeItemIds.length > 0) {
    const placeholders = activeItemIds.map(() => '?').join(',');
    const { results } = await d
      .prepare(
        `SELECT DISTINCT item_id FROM mastery_evidence
         WHERE student_key = ? AND source = 'mastery_online' AND source_ref = ? AND is_correct = 1 AND item_id IN (${placeholders})`,
      )
      .bind(studentKey, String(pack.id), ...activeItemIds)
      .all<Row>();
    const doneSet = new Set(results.map((r) => String(r.item_id)));
    return {
      itemIds: activeItemIds,
      targetCount: activeItemIds.length,
      completedItemIds: activeItemIds.filter((id) => doneSet.has(id)),
    };
  }

  // 若原指定題目已全部下架或為純技能包，派題與完成判定統一採「本包不重複正答數 vs 目標題數」
  const targetCount = origItemIds.length > 0 ? origItemIds.length : Math.max(1, skillIds.length);
  const { results } = await d
    .prepare(
      `SELECT DISTINCT item_id FROM mastery_evidence
       WHERE student_key = ? AND source = 'mastery_online' AND source_ref = ? AND is_correct = 1 AND item_id IS NOT NULL`,
    )
    .bind(studentKey, String(pack.id))
    .all<Row>();
  return {
    itemIds: [],
    targetCount,
    completedItemIds: results.map((r) => String(r.item_id)),
  };
}

function chooseRecommendedSkill(skills: MasterySkillView[]): string | null {
  const withItems = skills.filter((s) => s.itemCount > 0);
  if (!withItems.length) return null;
  const due = withItems.find((s) => s.dueForReview);
  if (due) return due.id;
  const struggling = withItems.find((s) => s.state === 'struggling');
  if (struggling) return struggling.id;
  const familiar = withItems.find((s) => s.state === 'familiar');
  if (familiar) return familiar.id;
  const unknown = withItems.find((s) => s.state === 'unknown');
  if (unknown) return unknown.id;
  return withItems[0].id;
}

const STATE_RANK: Record<MasteryStateLevel, number> = {
  struggling: 0,
  familiar: 1,
  unknown: 2,
  proficient: 3,
  mastered: 4,
};

function tierPreference(state: MasteryStateLevel): MasteryTier[] {
  if (state === 'struggling') return ['basic', 'mid', 'adv', 'challenge'];
  if (state === 'familiar' || state === 'unknown') return ['basic', 'mid', 'adv', 'challenge'];
  if (state === 'proficient') return ['mid', 'adv', 'challenge', 'basic'];
  return ['adv', 'challenge', 'mid', 'basic'];
}

async function createDeliveryAndFormat(
  d: D1Like,
  studentKey: string,
  row: Row,
  sk: MasterySkillView | undefined,
  rawToken: string | null,
  packId: string | undefined,
  now: number,
  intervention?: MasteryIntervention,
): Promise<NonNullable<MasteryNextQuestion['item']>> {
  const deliveryId = `dlv-${crypto.randomUUID()}`;
  const itemId = String(row.id);
  const skillId = String(row.skill_id);
  await d
    .prepare(
      'INSERT INTO mastery_deliveries (id, student_key, item_id, skill_id, pack_id, hint_count, served_at, answered_at) VALUES (?, ?, ?, ?, ?, 0, ?, NULL)',
    )
    .bind(deliveryId, studentKey, itemId, skillId, packId ?? '', now)
    .run();

  const renderMode = row.render_mode as MasteryRenderMode;
  const steps = parseJsonArr<string>(row.steps_json);
  const bankQid = row.bank_question_id ? String(row.bank_question_id) : '';
  return {
    deliveryId,
    itemId,
    skillId,
    skillName: sk?.name ?? skillId,
    section: sk?.section ?? '',
    qtype: row.qtype as MasteryQType,
    answerMode: row.answer_mode as MasteryAnswerMode,
    renderMode,
    tier: row.tier as MasteryTier,
    passRate: row.pass_rate === null || row.pass_rate === undefined ? null : Number(row.pass_rate),
    stem: String(row.stem ?? ''),
    options: parseJsonArr<string>(row.options_json),
    figureSvg: String(row.figure_svg ?? ''),
    ...(renderMode === 'bank_image' && bankQid
      ? { imageUrl: masteryImageUrl(bankQid, rawToken, row.bank_image_hash ?? row.content_hash) }
      : {}),
    stepCount: steps.length,
    state: sk?.state ?? 'unknown',
    streak: sk?.streak ?? 0,
    masteryScore: sk?.masteryScore ?? 0,
    lastMistakeNote: sk?.lastMistakeNote ?? '',
    ...(intervention ? { intervention } : {}),
  };
}

async function pickNextMasteryItem(
  d: D1Like,
  student: Row,
  rawToken: string | null,
  opts: { skillId?: string; packId?: string; excludeId?: string },
  now: number,
): Promise<MasteryNextQuestion> {
  const studentKey = String(student.student_key);
  const grade = Number(student.grade ?? 8);
  const skills = await loadStudentSkills(d, studentKey, grade, now);
  const skillById = new Map(skills.map((s) => [s.id, s]));
  const stateMap = new Map(skills.map((s) => [s.id, s.state]));

  let mode: 'pack' | 'skill' | 'daily' = 'daily';
  let packRow: Row | null = null;
  let packProg: { itemIds: string[]; targetCount: number; completedItemIds: string[] } | undefined;
  let candidateSkillIds: string[] = [];

  if (opts.packId) {
    mode = 'pack';
    packRow = await d
      .prepare('SELECT * FROM mastery_packs WHERE id = ? AND student_key = ?')
      .bind(opts.packId, studentKey)
      .first<Row>();
    assert(packRow, '找不到這份精熟任務包', 404);
    packProg = await resolvePackScope(d, packRow, studentKey);

    if (String(packRow.status) === 'done') {
      return {
        done: true,
        packCompleted: true,
        mode,
        packId: String(packRow.id),
        packTitle: String(packRow.title),
        packProgress: { done: packProg.completedItemIds.length, total: packProg.targetCount },
      };
    }

    if (packProg.itemIds.length > 0) {
      const doneSet = new Set(packProg.completedItemIds);
      const remaining = packProg.itemIds.filter((id) => !doneSet.has(id));
      if (remaining.length === 0) {
        await d
          .prepare("UPDATE mastery_packs SET status = 'done', completed_at = ? WHERE id = ? AND status = 'open'")
          .bind(now, String(packRow.id))
          .run();
        return {
          done: true,
          packCompleted: true,
          mode,
          packId: String(packRow.id),
          packTitle: String(packRow.title),
          packProgress: { done: packProg.targetCount, total: packProg.targetCount },
        };
      }
      const nextId = remaining.find((id) => id !== opts.excludeId) ?? remaining[0];
      const itemRow = await d
        .prepare(
          `SELECT mi.*, mis.skill_id, bq.image_hash AS bank_image_hash
           FROM mastery_items mi
           JOIN mastery_item_skills mis ON mis.item_id = mi.id
           LEFT JOIN bank_questions bq ON bq.id = mi.bank_question_id
           WHERE mi.id = ? AND mi.active = 1
           ORDER BY mis.weight DESC LIMIT 1`,
        )
        .bind(nextId)
        .first<Row>();
      if (itemRow) {
        const sk = skillById.get(String(itemRow.skill_id));
        const skRow = await d.prepare('SELECT * FROM mastery_skills WHERE id = ?').bind(String(itemRow.skill_id)).first<Row>();
        const intervention =
          sk && sk.consecWrong >= 2 && skRow ? await buildIntervention(d, skRow, stateMap, false) : undefined;
        return {
          done: false,
          mode,
          packId: String(packRow.id),
          packTitle: String(packRow.title),
          packProgress: { done: packProg.completedItemIds.length, total: packProg.targetCount },
          item: await createDeliveryAndFormat(d, studentKey, itemRow, sk, rawToken, String(packRow.id), now, intervention),
        };
      }
    } else if (packProg.completedItemIds.length >= packProg.targetCount) {
      await d
        .prepare("UPDATE mastery_packs SET status = 'done', completed_at = ? WHERE id = ? AND status = 'open'")
        .bind(now, String(packRow.id))
        .run();
      return {
        done: true,
        packCompleted: true,
        mode,
        packId: String(packRow.id),
        packTitle: String(packRow.title),
        packProgress: { done: packProg.completedItemIds.length, total: packProg.targetCount },
      };
    }
    candidateSkillIds = parseJsonArr<string>(packRow.skill_ids_json);
  } else if (opts.skillId) {
    mode = 'skill';
    assert(skillById.has(opts.skillId), '找不到這個精熟技能', 404);
    candidateSkillIds = [opts.skillId];
  } else {
    mode = 'daily';
    const sorted = [...skills]
      .filter((s) => s.itemCount > 0)
      .sort((a, b) => {
        if (a.dueForReview !== b.dueForReview) return a.dueForReview ? -1 : 1;
        const ra = STATE_RANK[a.state];
        const rb = STATE_RANK[b.state];
        if (ra !== rb) return ra - rb;
        return a.sortOrder - b.sortOrder;
      });
    candidateSkillIds = sorted.map((s) => s.id);
  }

  if (candidateSkillIds.length === 0) {
    return { done: true, mode };
  }

  const { results: recentRows } = await d
    .prepare(
      'SELECT item_id, is_correct, recorded_at FROM mastery_evidence WHERE student_key = ? AND item_id IS NOT NULL ORDER BY recorded_at DESC LIMIT 300',
    )
    .bind(studentKey)
    .all<Row>();
  const recentCorrect = new Set<string>();
  const lastSeenAt = new Map<string, number>();
  for (const r of recentRows) {
    const iid = String(r.item_id);
    const ts = Number(r.recorded_at ?? 0);
    if (!lastSeenAt.has(iid)) lastSeenAt.set(iid, ts);
    if (Number(r.is_correct) === 1 && now - ts < RECENT_CORRECT_WINDOW_MS) {
      recentCorrect.add(iid);
    }
  }

  for (const targetSkillId of candidateSkillIds) {
    const sk = skillById.get(targetSkillId);
    const { results: items } = await d
      .prepare(
        `SELECT mi.*, mis.skill_id, bq.image_hash AS bank_image_hash
         FROM mastery_items mi
         JOIN mastery_item_skills mis ON mis.item_id = mi.id
         LEFT JOIN bank_questions bq ON bq.id = mi.bank_question_id
         WHERE mis.skill_id = ? AND mi.active = 1`,
      )
      .bind(targetSkillId)
      .all<Row>();
    if (items.length === 0) continue;

    const prefs = tierPreference(sk?.state ?? 'unknown');
    const packDoneSet = packProg ? new Set(packProg.completedItemIds) : null;
    const poolPackFresh = packDoneSet
      ? items.filter((it) => !packDoneSet.has(String(it.id)) && String(it.id) !== opts.excludeId)
      : [];
    const poolFresh = items.filter((it) => !recentCorrect.has(String(it.id)) && String(it.id) !== opts.excludeId);
    const poolNoRepeat = items.filter((it) => String(it.id) !== opts.excludeId);
    const pool =
      poolPackFresh.length > 0
        ? poolPackFresh
        : poolFresh.length > 0
          ? poolFresh
          : poolNoRepeat.length > 0
            ? poolNoRepeat
            : items;

    pool.sort((a, b) => {
      const ta = prefs.indexOf(a.tier as MasteryTier);
      const tb = prefs.indexOf(b.tier as MasteryTier);
      if (ta !== tb) return (ta < 0 ? 9 : ta) - (tb < 0 ? 9 : tb);
      const sa = lastSeenAt.get(String(a.id)) ?? 0;
      const sb = lastSeenAt.get(String(b.id)) ?? 0;
      if (sa !== sb) return sa - sb;
      return String(a.id).localeCompare(String(b.id));
    });

    const picked = pool[0];
    const skRow = await d.prepare('SELECT * FROM mastery_skills WHERE id = ?').bind(targetSkillId).first<Row>();
    const intervention =
      sk && sk.consecWrong >= 2 && skRow ? await buildIntervention(d, skRow, stateMap, false) : undefined;
    return {
      done: false,
      mode,
      ...(packRow
        ? {
            packId: String(packRow.id),
            packTitle: String(packRow.title),
            ...(packProg ? { packProgress: { done: packProg.completedItemIds.length, total: packProg.targetCount } } : {}),
          }
        : {}),
      item: await createDeliveryAndFormat(d, studentKey, picked, sk, rawToken, packRow ? String(packRow.id) : undefined, now, intervention),
    };
  }

  return { done: true, mode };
}

/* ───────────── 學生共用處理（支援 Token 與經個人驗證的課堂 Cookie） ───────────── */
async function handleStudentSub(
  d: D1Like,
  stu: Row,
  rawToken: string | null,
  sub: string,
  method: string,
  url: URL,
  body: Record<string, unknown>,
  now: number,
): Promise<Response> {
  const studentKey = String(stu.student_key);
  const grade = Number(stu.grade ?? 8);

  if (sub === '/overview' && method === 'GET') {
    const skills = await loadStudentSkills(d, studentKey, grade, now);
    const { results: packRows } = await d
      .prepare("SELECT * FROM mastery_packs WHERE student_key = ? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 20")
      .bind(studentKey)
      .all<Row>();
    const packs: MasteryPackView[] = [];
    for (const p of packRows) {
      const prog = await resolvePackScope(d, p, studentKey);
      packs.push({
        id: String(p.id),
        title: String(p.title),
        originType: p.origin_type as MasteryPackView['originType'],
        skillIds: parseJsonArr<string>(p.skill_ids_json),
        itemIds: prog.itemIds,
        targetCount: prog.targetCount,
        completedItemIds: prog.completedItemIds,
        note: String(p.note ?? ''),
        status: p.status as 'open' | 'done',
        createdAt: Number(p.created_at),
        completedAt: p.completed_at === null || p.completed_at === undefined ? null : Number(p.completed_at),
      });
    }
    const { results: evRows } = await d
      .prepare(
        `SELECT ev.*, sk.name AS skill_name FROM mastery_evidence ev
         LEFT JOIN mastery_skills sk ON sk.id = ev.skill_id
         WHERE ev.student_key = ? AND (ev.is_correct = 0 OR ev.mistake_note != '')
         ORDER BY ev.recorded_at DESC LIMIT 8`,
      )
      .bind(studentKey)
      .all<Row>();
    const recentMistakes: MasteryEvidenceItem[] = evRows.map((r) => ({
      id: String(r.id),
      source: String(r.source),
      sourceRef: String(r.source_ref ?? ''),
      itemId: r.item_id === null || r.item_id === undefined ? null : String(r.item_id),
      skillId: String(r.skill_id),
      skillName: r.skill_name ? String(r.skill_name) : undefined,
      isCorrect: Number(r.is_correct) === 1,
      scoreRatio: Number(r.score_ratio ?? 0),
      studentAnswer: String(r.student_answer ?? ''),
      hintUsed: Number(r.hint_used) === 1,
      elapsedMs: Number(r.elapsed_ms ?? 0),
      mistakeNote: String(r.mistake_note ?? ''),
      recordedAt: Number(r.recorded_at),
    }));
    const summary = {
      unknown: skills.filter((s) => s.state === 'unknown').length,
      struggling: skills.filter((s) => s.state === 'struggling').length,
      familiar: skills.filter((s) => s.state === 'familiar').length,
      proficient: skills.filter((s) => s.state === 'proficient').length,
      mastered: skills.filter((s) => s.state === 'mastered').length,
      dueCount: skills.filter((s) => s.dueForReview).length,
    };
    const overview: MasteryStudentOverview = {
      student: {
        studentKey,
        className: String(stu.class_name),
        grade,
        seat: Number(stu.seat),
        level: String(stu.level ?? ''),
        tokenVersion: Number(stu.token_version ?? 1),
      },
      summary,
      recommendedSkillId: chooseRecommendedSkill(skills),
      skills,
      packs,
      recentMistakes,
    };
    return json(overview);
  }

  if (sub === '/next' && method === 'GET') {
    const skillId = url.searchParams.get('skillId') || undefined;
    const packId = url.searchParams.get('packId') || undefined;
    const excludeId = url.searchParams.get('exclude') || undefined;
    return json(await pickNextMasteryItem(d, stu, rawToken, { skillId, packId, excludeId }, now));
  }

  if (sub === '/hint' && method === 'POST') {
    const deliveryId = str(body.deliveryId, '派題編號', 80, 1);
    const itemId = str(body.itemId, '題號', 80, 1);
    const item = await d.prepare('SELECT steps_json FROM mastery_items WHERE id = ? AND active = 1').bind(itemId).first<Row>();
    assert(item, '找不到這一題', 404);
    const steps = parseJsonArr<string>(item.steps_json);
    assert(steps.length > 0, '這題沒有分步提示');

    for (let attempt = 0; attempt < 3; attempt++) {
      const dlv = await d
        .prepare('SELECT * FROM mastery_deliveries WHERE id = ? AND student_key = ? AND item_id = ?')
        .bind(deliveryId, studentKey, itemId)
        .first<Row>();
      assert(dlv, '找不到這筆派題紀錄，請按下一題重新載入', 404);
      assert(dlv.answered_at === null, '這題已經交卷完成', 409);

      const prevCount = Number(dlv.hint_count ?? 0);
      const upd = await d
        .prepare(
          'UPDATE mastery_deliveries SET hint_count = ? WHERE id = ? AND student_key = ? AND item_id = ? AND answered_at IS NULL AND hint_count = ?',
        )
        .bind(prevCount + 1, deliveryId, studentKey, itemId, prevCount)
        .run();
      if ((upd.meta.changes ?? 0) === 1) {
        const idx = Math.min(prevCount, steps.length - 1);
        return json({ stepIndex: idx, step: steps[idx], totalSteps: steps.length });
      }
    }
    throw new HttpError(409, '提示領取衝突或這題已交卷完成，請重試');
  }

  if (sub === '/answer' && method === 'POST') {
    const deliveryId = str(body.deliveryId, '派題編號', 80, 1);
    const itemId = str(body.itemId, '題號', 80, 1);
    const skillId = str(body.skillId, '技能代碼', 80, 1);
    const packId = body.packId ? str(body.packId, '任務包', 80, 1) : undefined;
    const answerRaw = str(body.answer, '答案', 120, 1);

    const item = await d.prepare('SELECT * FROM mastery_items WHERE id = ? AND active = 1').bind(itemId).first<Row>();
    assert(item, '找不到這一題', 404);
    const skRow = await d.prepare('SELECT * FROM mastery_skills WHERE id = ? AND active = 1').bind(skillId).first<Row>();
    assert(skRow, '找不到這個技能', 404);
    const linkRow = await d
      .prepare('SELECT 1 AS ok FROM mastery_item_skills WHERE item_id = ? AND skill_id = ? LIMIT 1')
      .bind(itemId, skillId)
      .first<Row>();
    assert(linkRow, '題目與技能對應關係不符', 400);

    const graded = gradeMasteryAnswer(
      {
        qtype: item.qtype as MasteryQType,
        answerMode: item.answer_mode as MasteryAnswerMode,
        answer: String(item.answer),
      },
      answerRaw,
    );

    const toStateRec = (row: Row | null): MasteryStateRecord =>
      row
        ? {
            state: row.state as MasteryStateLevel,
            masteryScore: Number(row.mastery_score ?? 0),
            streak: Number(row.streak ?? 0),
            attempts: Number(row.attempts ?? 0),
            corrects: Number(row.corrects ?? 0),
            consecWrong: Number(row.consec_wrong ?? 0),
            nextReviewAt:
              row.next_review_at === null || row.next_review_at === undefined ? null : Number(row.next_review_at),
          }
        : { ...DEFAULT_STATE };

    if (graded.needsSimplify) {
      const dlv = await d
        .prepare('SELECT * FROM mastery_deliveries WHERE id = ? AND student_key = ?')
        .bind(deliveryId, studentKey)
        .first<Row>();
      assert(dlv, '找不到這筆派題紀錄，請重新領取題目', 404);
      assert(String(dlv.item_id) === itemId && String(dlv.skill_id) === skillId, '題目或技能與派題不符', 400);
      assert(String(dlv.pack_id ?? '') === (packId ?? ''), '任務包與派題不符', 400);
      assert(dlv.answered_at === null, '這題已經作答過了，請點下一題', 409);
      if (packId) {
        const pRow = await d
          .prepare('SELECT * FROM mastery_packs WHERE id = ? AND student_key = ?')
          .bind(packId, studentKey)
          .first<Row>();
        assert(pRow, '找不到這份精熟任務包', 404);
        assert(String(pRow.status) === 'open', '這份任務包已完成，無須重複作答', 409);
      }
      const prevRow = await d
        .prepare('SELECT * FROM mastery_states WHERE student_key = ? AND skill_id = ?')
        .bind(studentKey, skillId)
        .first<Row>();
      const prevStateRec = toStateRec(prevRow);
      return json({
        isCorrect: false,
        needsSimplify: true,
        fastGuessHint: false,
        feedback: graded.feedback,
        prevState: prevStateRec.state,
        newState: prevStateRec.state,
        upgraded: false,
        streak: prevStateRec.streak,
        masteryScore: prevStateRec.masteryScore,
        nextReviewAt: prevStateRec.nextReviewAt,
      } satisfies MasteryAnswerResponse);
    }

    let finalPrevState: MasteryStateRecord | null = null;
    let finalNextState: MasteryStateRecord | null = null;
    let finalFastGuess = false;
    let packCompleted = false;
    let committed = false;

    for (let attempt = 0; attempt < 4; attempt++) {
      const dlv = await d
        .prepare('SELECT * FROM mastery_deliveries WHERE id = ? AND student_key = ?')
        .bind(deliveryId, studentKey)
        .first<Row>();
      assert(dlv, '找不到這筆派題紀錄，請重新領取題目', 404);
      assert(String(dlv.item_id) === itemId && String(dlv.skill_id) === skillId, '題目或技能與派題不符', 400);
      assert(String(dlv.pack_id ?? '') === (packId ?? ''), '任務包與派題不符', 400);
      assert(dlv.answered_at === null, '這題已經作答過了，請點下一題', 409);

      let pItems: string[] = [];
      let pTargetCount = 0;
      if (packId) {
        const pRow = await d
          .prepare('SELECT * FROM mastery_packs WHERE id = ? AND student_key = ?')
          .bind(packId, studentKey)
          .first<Row>();
        assert(pRow, '找不到這份精熟任務包', 404);
        assert(String(pRow.status) === 'open', '這份任務包已完成，無須重複作答', 409);
        const scope = await resolvePackScope(d, pRow, studentKey);
        pItems = scope.itemIds;
        pTargetCount = scope.targetCount;
        const pSkills = parseJsonArr<string>(pRow.skill_ids_json);
        assert(
          pItems.length > 0 ? pItems.includes(itemId) : pSkills.includes(skillId),
          '題目不屬於這份有效任務包',
          400,
        );
      }

      const prevRow = await d
        .prepare('SELECT * FROM mastery_states WHERE student_key = ? AND skill_id = ?')
        .bind(studentKey, skillId)
        .first<Row>();
      const prevStateRec = toStateRec(prevRow);
      const prevAttempts = prevRow ? Number(prevRow.attempts ?? 0) : 0;
      const prevUpdatedAt = prevRow ? Number(prevRow.updated_at ?? 0) : 0;
      const nextUpdatedAt = Math.max(now, prevUpdatedAt + 1);

      const expectedHintCount = Number(dlv.hint_count ?? 0);
      const hintUsed = expectedHintCount > 0;
      const elapsedMs = Math.max(0, Math.min(3_600_000, now - Number(dlv.served_at ?? now)));
      const fastGuessHint = !graded.isCorrect && item.qtype === 'choice' && elapsedMs > 0 && elapsedMs < FAST_GUESS_MS;

      const nextState = computeNextMasteryState(
        prevStateRec,
        {
          isCorrect: graded.isCorrect,
          needsSimplify: false,
          hintUsed,
          tier: item.tier as MasteryTier,
          passRate: item.pass_rate === null || item.pass_rate === undefined ? null : Number(item.pass_rate),
        },
        now,
      );

      const claimToken = crypto.randomUUID();
      const stateCondSql = prevRow
        ? 'AND EXISTS (SELECT 1 FROM mastery_states ms WHERE ms.student_key = ? AND ms.skill_id = ? AND ms.attempts = ? AND ms.updated_at = ?)'
        : 'AND NOT EXISTS (SELECT 1 FROM mastery_states ms WHERE ms.student_key = ? AND ms.skill_id = ?)';
      const stateCondArgs: unknown[] = prevRow ? [studentKey, skillId, prevAttempts, prevUpdatedAt] : [studentKey, skillId];
      const packCondSql = packId
        ? "AND EXISTS (SELECT 1 FROM mastery_packs mp WHERE mp.id = ? AND mp.student_key = ? AND mp.status = 'open')"
        : '';
      const packCondArgs: unknown[] = packId ? [packId, studentKey] : [];

      const evId = crypto.randomUUID();
      const stmts: D1Statement[] = [
        d
          .prepare(
            `UPDATE mastery_deliveries
             SET answered_at = ?, claim_token = ?
             WHERE id = ? AND student_key = ? AND answered_at IS NULL AND hint_count = ? ${stateCondSql} ${packCondSql}`,
          )
          .bind(now, claimToken, deliveryId, studentKey, expectedHintCount, ...stateCondArgs, ...packCondArgs),
        d
          .prepare(
            `INSERT INTO mastery_evidence (id, student_key, source, source_ref, item_id, skill_id, is_correct, score_ratio, student_answer, hint_used, elapsed_ms, mistake_note, recorded_at)
             SELECT ?, ?, 'mastery_online', ?, ?, ?, ?, ?, ?, ?, ?, '', ?
             WHERE EXISTS (SELECT 1 FROM mastery_deliveries WHERE id = ? AND student_key = ? AND claim_token = ?)`,
          )
          .bind(
            evId,
            studentKey,
            packId ?? deliveryId,
            itemId,
            skillId,
            graded.isCorrect ? 1 : 0,
            graded.isCorrect ? 1 : 0,
            graded.normalizedGiven,
            hintUsed ? 1 : 0,
            elapsedMs,
            now,
            deliveryId,
            studentKey,
            claimToken,
          ),
        d
          .prepare(
            `INSERT INTO mastery_states (student_key, skill_id, state, mastery_score, streak, attempts, corrects, consec_wrong, next_review_at, last_mistake_note, claim_token, updated_at)
             SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
             WHERE EXISTS (SELECT 1 FROM mastery_deliveries WHERE id = ? AND student_key = ? AND claim_token = ?)
             ON CONFLICT (student_key, skill_id) DO UPDATE SET
               state = excluded.state,
               mastery_score = excluded.mastery_score,
               streak = excluded.streak,
               attempts = excluded.attempts,
               corrects = excluded.corrects,
               consec_wrong = excluded.consec_wrong,
               next_review_at = excluded.next_review_at,
               claim_token = excluded.claim_token,
               updated_at = excluded.updated_at`,
          )
          .bind(
            studentKey,
            skillId,
            nextState.state,
            nextState.masteryScore,
            nextState.streak,
            nextState.attempts,
            nextState.corrects,
            nextState.consecWrong,
            nextState.nextReviewAt,
            prevRow ? String(prevRow.last_mistake_note ?? '') : '',
            claimToken,
            nextUpdatedAt,
            deliveryId,
            studentKey,
            claimToken,
          ),
      ];

      if (packId && graded.isCorrect && pTargetCount > 0) {
        if (pItems.length > 0) {
          const pPlaceholders = pItems.map(() => '?').join(',');
          stmts.push(
            d
              .prepare(
                `UPDATE mastery_packs
                 SET status = 'done', completed_at = ?
                 WHERE id = ? AND student_key = ? AND status = 'open'
                   AND EXISTS (SELECT 1 FROM mastery_deliveries WHERE id = ? AND student_key = ? AND claim_token = ?)
                   AND (
                     SELECT COUNT(DISTINCT item_id) FROM mastery_evidence
                     WHERE student_key = ? AND source = 'mastery_online' AND source_ref = ? AND is_correct = 1 AND item_id IN (${pPlaceholders})
                   ) >= ?`,
              )
              .bind(now, packId, studentKey, deliveryId, studentKey, claimToken, studentKey, packId, ...pItems, pItems.length),
          );
        } else {
          stmts.push(
            d
              .prepare(
                `UPDATE mastery_packs
                 SET status = 'done', completed_at = ?
                 WHERE id = ? AND student_key = ? AND status = 'open'
                   AND EXISTS (SELECT 1 FROM mastery_deliveries WHERE id = ? AND student_key = ? AND claim_token = ?)
                   AND (
                     SELECT COUNT(DISTINCT item_id) FROM mastery_evidence
                     WHERE student_key = ? AND source = 'mastery_online' AND source_ref = ? AND is_correct = 1 AND item_id IS NOT NULL
                   ) >= ?`,
              )
              .bind(now, packId, studentKey, deliveryId, studentKey, claimToken, studentKey, packId, pTargetCount),
          );
        }
      }

      const batchRes = await d.batch(stmts);
      if ((batchRes[0]?.meta.changes ?? 0) === 1) {
        finalPrevState = prevStateRec;
        finalNextState = nextState;
        finalFastGuess = fastGuessHint;
        packCompleted = stmts.length > 3 && (batchRes[3]?.meta.changes ?? 0) === 1;
        committed = true;
        break;
      }
    }

    if (!committed || !finalPrevState || !finalNextState) {
      throw new HttpError(409, '這題已作答或同時收到更新，請重試');
    }

    let intervention: MasteryIntervention | undefined;
    if (finalNextState.consecWrong >= 2) {
      const allSkills = await loadStudentSkills(d, studentKey, grade, now);
      const sMap = new Map(allSkills.map((s) => [s.id, s.state]));
      intervention = await buildIntervention(d, skRow, sMap, true);
    }

    const upgraded =
      STATE_RANK[finalNextState.state] > STATE_RANK[finalPrevState.state] ||
      (finalPrevState.state === 'unknown' && finalNextState.state !== 'unknown' && graded.isCorrect);

    const resp: MasteryAnswerResponse = {
      isCorrect: graded.isCorrect,
      needsSimplify: false,
      fastGuessHint: finalFastGuess,
      feedback: finalFastGuess
        ? '這題作答很快，建議先動筆列式再選；也可以點「逐步提示」幫忙！'
        : graded.feedback,
      correctAnswer: String(item.answer),
      solution: String(item.solution ?? ''),
      trap: String(item.trap ?? ''),
      prevState: finalPrevState.state,
      newState: finalNextState.state,
      upgraded,
      streak: finalNextState.streak,
      masteryScore: finalNextState.masteryScore,
      nextReviewAt: finalNextState.nextReviewAt,
      ...(packCompleted ? { packCompleted: true } : {}),
      ...(intervention ? { intervention } : {}),
    };
    return json(resp);
  }

  throw new HttpError(404, '找不到這個精熟功能');
}

/* ───────────── 主路由入口 ───────────── */
async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  assert(Number(request.headers.get('Content-Length') || 0) <= 524_288, '資料太大', 413);
  const text = await request.text();
  assert(text.length <= 524_288, '資料太大', 413);
  if (!text.trim()) return {};
  try {
    return record(JSON.parse(text));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'JSON 格式不正確');
  }
}

export async function handleMastery(request: Request, ctx: MasteryContext): Promise<Response> {
  try {
    return await handleMasteryInner(request, ctx);
  } catch (error) {
    return json(
      { error: error instanceof HttpError ? error.message : '精熟評量服務暫時無法處理，請稍後重試' },
      error instanceof HttpError ? error.status : 503,
    );
  }
}

async function handleMasteryInner(request: Request, ctx: MasteryContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/mastery/, '') || '/';
  const method = request.method;
  const now = ctx.now ? ctx.now() : Date.now();
  const d = db(ctx.env);

  let body: Record<string, unknown> = {};
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    checkOrigin(request);
    if (method !== 'DELETE') body = await parseJsonBody(request);
  }

  // 1. 圖片讀取（憑有效學生 token 或已登入教師／已通過個人識別碼的學生，且限已納入精熟題庫之題圖）
  const imgMatch = /^\/images\/([^/]+)$/.exec(path);
  if (imgMatch && method === 'GET') {
    const qid = decodeURIComponent(imgMatch[1]);
    const t = url.searchParams.get('t') || '';
    if (t) {
      await studentByToken(d, t);
      const allowed = await d
        .prepare('SELECT 1 AS ok FROM mastery_items WHERE bank_question_id = ? AND active = 1 LIMIT 1')
        .bind(qid)
        .first<Row>();
      assert(allowed, '這張圖片不屬於精熟練習題庫', 403);
    } else {
      const who = await ctx.whoami();
      assert(who, '需要登入或提供個人憑證', 401);
      if (who.user.role === 'student') {
        const { stu, requiresCode } = await linkedStudentFromSession(d, who);
        assert(!requiresCode && stu, '需要開啟班級個人識別碼並綁定護照才可讀取', 403);
        const allowed = await d
          .prepare('SELECT 1 AS ok FROM mastery_items WHERE bank_question_id = ? AND active = 1 LIMIT 1')
          .bind(qid)
          .first<Row>();
        assert(allowed, '這張圖片不屬於精熟練習題庫', 403);
      } else {
        assert(who.user.role === 'teacher', '需要教師權限', 403);
      }
    }
    const q = await d.prepare('SELECT image_key FROM bank_questions WHERE id = ?').bind(qid).first<Row>();
    assert(q && q.image_key, '找不到題目圖片', 404);
    assert(ctx.env.PHOTOS, '圖片空間（PHOTOS）尚未設定', 503);
    const obj = await ctx.env.PHOTOS.get(String(q.image_key));
    assert(obj, '找不到題目圖片檔', 404);
    return new Response(await obj.arrayBuffer(), {
      status: 200,
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'image/png',
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie',
      },
    });
  }

  // 2. 數感課堂登入學生：僅限已啟用 requireCode 且以 class_id + seat 綁定者才可直接從等待室進入
  if (path === '/me' && method === 'GET') {
    const who = await ctx.whoami();
    const { stu, requiresCode } = await linkedStudentFromSession(d, who);
    if (requiresCode) return json({ linked: false, requiresCode: true });
    if (!stu) return json({ linked: false });
    const skills = await loadStudentSkills(d, String(stu.student_key), Number(stu.grade ?? 8), now);
    const summary = {
      unknown: skills.filter((s) => s.state === 'unknown').length,
      struggling: skills.filter((s) => s.state === 'struggling').length,
      familiar: skills.filter((s) => s.state === 'familiar').length,
      proficient: skills.filter((s) => s.state === 'proficient').length,
      mastered: skills.filter((s) => s.state === 'mastered').length,
      dueCount: skills.filter((s) => s.dueForReview).length,
    };
    return json({
      linked: true,
      studentKey: String(stu.student_key),
      className: String(stu.class_name),
      seat: Number(stu.seat),
      summary,
    });
  }

  const meSubMatch = /^\/me(\/.*)$/.exec(path);
  if (meSubMatch) {
    const who = await ctx.whoami();
    const { stu, requiresCode } = await linkedStudentFromSession(d, who);
    assert(!requiresCode && stu, '這個班級尚未開啟個人識別碼或未綁定精熟護照，請改用個人 QR Code 進入。', 403);
    return handleStudentSub(d, stu, null, meSubMatch[1], method, url, body, now);
  }

  // 3. 學生免登入 QR 端點：/p/:token/...
  const studentMatch = /^\/p\/([^/]+)(\/.*)?$/.exec(path);
  if (studentMatch) {
    const rawToken = decodeURIComponent(studentMatch[1]);
    const sub = studentMatch[2] || '';
    const stu = await studentByToken(d, rawToken);
    return handleStudentSub(d, stu, rawToken, sub, method, url, body, now);
  }

  // 4. 教師戰情室 API（/teacher/...）
  if (path.startsWith('/teacher/')) {
    const who = await ctx.whoami();
    assert(who, '需要登入', 401);
    assert(who.user.role === 'teacher', '需要教師權限', 403);
    return handleTeacherMastery(d, who, path, method, url, body, now);
  }

  throw new HttpError(404, '找不到這個精熟 API');
}

async function handleTeacherMastery(
  d: D1Like,
  who: WorkshopWho,
  path: string,
  method: string,
  url: URL,
  body: Record<string, unknown>,
  now: number,
): Promise<Response> {
  const user = who.user;

  if (path === '/teacher/overview' && method === 'GET') {
    const { results: classRows } = await d
      .prepare(
        `SELECT class_name, MAX(grade) AS grade, COUNT(*) AS cnt,
                SUM(CASE WHEN class_id = '' THEN 1 ELSE 0 END) AS unbound_cnt
         FROM mastery_students
         WHERE active = 1 AND owner_id = ?
         GROUP BY class_name ORDER BY class_name`,
      )
      .bind(user.id)
      .all<Row>();
    const classes = classRows.map((c) => ({
      className: String(c.class_name),
      grade: Number(c.grade ?? 8),
      studentCount: Number(c.cnt ?? 0),
      unboundCount: Number(c.unbound_cnt ?? 0),
    }));
    const requestedClass = url.searchParams.get('className') || '';
    const selectedClass = classes.some((c) => c.className === requestedClass)
      ? requestedClass
      : classes[0]?.className || '';

    const selectedGrade = classes.find((c) => c.className === selectedClass)?.grade ?? 8;
    const { results: skillRows } = await d
      .prepare('SELECT id, section, name, sort_order FROM mastery_skills WHERE active = 1 AND grade = ? ORDER BY sort_order, id')
      .bind(selectedGrade)
      .all<Row>();

    if (!selectedClass) {
      const empty: MasteryTeacherOverview = {
        classes,
        selectedClass: '',
        skills: skillRows.map((s) => ({
          id: String(s.id),
          section: String(s.section),
          name: String(s.name),
          sortOrder: Number(s.sort_order ?? 0),
          strugglingCount: 0,
          masteredCount: 0,
        })),
        students: [],
      };
      return json(empty);
    }

    const [{ results: stuRows }, { results: stateRows }] = await Promise.all([
      d
        .prepare('SELECT * FROM mastery_students WHERE active = 1 AND owner_id = ? AND class_name = ? ORDER BY seat')
        .bind(user.id, selectedClass)
        .all<Row>(),
      d
        .prepare(
          `SELECT ms.* FROM mastery_states ms
           JOIN mastery_students s ON s.student_key = ms.student_key
           WHERE s.active = 1 AND s.owner_id = ? AND s.class_name = ?`,
        )
        .bind(user.id, selectedClass)
        .all<Row>(),
    ]);

    const statesByStudent = new Map<string, Map<string, Row>>();
    for (const r of stateRows) {
      const skey = String(r.student_key);
      if (!statesByStudent.has(skey)) statesByStudent.set(skey, new Map());
      statesByStudent.get(skey)!.set(String(r.skill_id), r);
    }

    const strugglingCounts = new Map<string, number>();
    const masteredCounts = new Map<string, number>();

    const students = stuRows.map((stu) => {
      const skey = String(stu.student_key);
      const map = statesByStudent.get(skey) ?? new Map();
      const summary: Record<MasteryStateLevel, number> = {
        unknown: 0,
        struggling: 0,
        familiar: 0,
        proficient: 0,
        mastered: 0,
      };
      const states: MasteryTeacherOverview['students'][number]['states'] = {};
      for (const sk of skillRows) {
        const sid = String(sk.id);
        const r = map.get(sid);
        const st = (r?.state as MasteryStateLevel) ?? 'unknown';
        summary[st]++;
        if (st === 'struggling') strugglingCounts.set(sid, (strugglingCounts.get(sid) ?? 0) + 1);
        if (st === 'proficient' || st === 'mastered') masteredCounts.set(sid, (masteredCounts.get(sid) ?? 0) + 1);
        states[sid] = {
          state: st,
          masteryScore: r ? Number(r.mastery_score ?? 0) : 0,
          streak: r ? Number(r.streak ?? 0) : 0,
          consecWrong: r ? Number(r.consec_wrong ?? 0) : 0,
        };
      }
      return {
        studentKey: skey,
        className: String(stu.class_name),
        seat: Number(stu.seat),
        level: String(stu.level ?? ''),
        tokenVersion: Number(stu.token_version ?? 1),
        summary,
        states,
      };
    });

    const out: MasteryTeacherOverview = {
      classes,
      selectedClass,
      skills: skillRows.map((s) => {
        const sid = String(s.id);
        return {
          id: sid,
          section: String(s.section),
          name: String(s.name),
          sortOrder: Number(s.sort_order ?? 0),
          strugglingCount: strugglingCounts.get(sid) ?? 0,
          masteredCount: masteredCounts.get(sid) ?? 0,
        };
      }),
      students,
    };
    return json(out);
  }

  const stuDetailMatch = /^\/teacher\/student\/([^/]+)$/.exec(path);
  if (stuDetailMatch && method === 'GET') {
    const skey = decodeURIComponent(stuDetailMatch[1]);
    const stu = await d
      .prepare('SELECT * FROM mastery_students WHERE student_key = ? AND owner_id = ? AND active = 1')
      .bind(skey, user.id)
      .first<Row>();
    assert(stu, '找不到這位學生', 404);
    const grade = Number(stu.grade ?? 8);
    const skills = await loadStudentSkills(d, skey, grade, now);
    const [{ results: packRows }, { results: evRows }] = await Promise.all([
      d.prepare('SELECT * FROM mastery_packs WHERE student_key = ? ORDER BY created_at DESC LIMIT 20').bind(skey).all<Row>(),
      d
        .prepare(
          `SELECT ev.*, sk.name AS skill_name FROM mastery_evidence ev
           LEFT JOIN mastery_skills sk ON sk.id = ev.skill_id
           WHERE ev.student_key = ?
           ORDER BY ev.recorded_at DESC LIMIT 30`,
        )
        .bind(skey)
        .all<Row>(),
    ]);
    const packs: MasteryPackView[] = [];
    for (const p of packRows) {
      const prog = await resolvePackScope(d, p, skey);
      packs.push({
        id: String(p.id),
        title: String(p.title),
        originType: p.origin_type as MasteryPackView['originType'],
        skillIds: parseJsonArr<string>(p.skill_ids_json),
        itemIds: prog.itemIds,
        targetCount: prog.targetCount,
        completedItemIds: prog.completedItemIds,
        note: String(p.note ?? ''),
        status: p.status as 'open' | 'done',
        createdAt: Number(p.created_at),
        completedAt: p.completed_at === null || p.completed_at === undefined ? null : Number(p.completed_at),
      });
    }
    const detail: MasteryStudentDetail = {
      student: {
        studentKey: skey,
        className: String(stu.class_name),
        grade,
        seat: Number(stu.seat),
        level: String(stu.level ?? ''),
        tokenVersion: Number(stu.token_version ?? 1),
      },
      skills,
      packs,
      evidence: evRows.map((r) => ({
        id: String(r.id),
        source: String(r.source),
        sourceRef: String(r.source_ref ?? ''),
        itemId: r.item_id === null || r.item_id === undefined ? null : String(r.item_id),
        skillId: String(r.skill_id),
        skillName: r.skill_name ? String(r.skill_name) : undefined,
        isCorrect: Number(r.is_correct) === 1,
        scoreRatio: Number(r.score_ratio ?? 0),
        studentAnswer: String(r.student_answer ?? ''),
        hintUsed: Number(r.hint_used) === 1,
        elapsedMs: Number(r.elapsed_ms ?? 0),
        mistakeNote: String(r.mistake_note ?? ''),
        recordedAt: Number(r.recorded_at),
      })),
    };
    return json(detail);
  }

  // 發卡並下載：因 DB 不存明碼，重發全班全新 Token 並只在本回應回傳一次供教師列印 PDF
  if (path === '/teacher/cards/issue' && method === 'POST') {
    const className = str(body.className, '班級名稱', 30, 1).trim();
    const { results } = await d
      .prepare('SELECT * FROM mastery_students WHERE active = 1 AND owner_id = ? AND class_name = ? ORDER BY seat')
      .bind(user.id, className)
      .all<Row>();
    assert(results.length > 0, '找不到該班級的學生護照', 404);

    const stmts: D1Statement[] = [];
    const cards: MasteryCardItem[] = [];
    for (const stu of results) {
      const nextToken = generatePassToken();
      const nextHash = await sha256Hex(nextToken);
      const nextVer = Number(stu.token_version ?? 1) + 1;
      stmts.push(
        d
          .prepare('UPDATE mastery_students SET token_hash = ?, token_version = ?, rotated_at = ? WHERE student_key = ? AND owner_id = ?')
          .bind(nextHash, nextVer, now, String(stu.student_key), user.id),
      );
      cards.push({
        studentKey: String(stu.student_key),
        className: String(stu.class_name),
        grade: Number(stu.grade ?? 8),
        seat: Number(stu.seat),
        level: String(stu.level ?? ''),
        tokenVersion: nextVer,
        passToken: nextToken,
        path: `/m/${nextToken}`,
      });
    }
    await d.batch(stmts);
    return json({ cards });
  }

  if (path === '/teacher/students/provision' && method === 'POST') {
    const classNameInput = body.className ? str(body.className, '班級名稱', 30, 1).trim() : '';
    const classIdInput = body.classId ? str(body.classId, '班級 ID', 60, 1).trim() : '';
    const ownedClass = classIdInput
      ? who.classes?.find((c) => c.id === classIdInput)
      : who.classes?.find((c) => c.name === classNameInput);
    assert(ownedClass, '請選擇你所屬的課堂班級（找不到對應的自有班級）', 403);
    const classId = ownedClass.id;
    const className = ownedClass.name;

    const grade = Number(body.grade ?? 8);
    assert(Number.isInteger(grade) && grade >= 7 && grade <= 9, '年級須為 7、8 或 9');
    assert(Array.isArray(body.seats) && body.seats.length > 0 && body.seats.length <= 100, '座號清單需 1–100 位');
    const seats = [...new Set(body.seats.map((s) => parseSeat(s)))].sort((a, b) => a - b);

    const { results: existing } = await d
      .prepare('SELECT student_key, owner_id, class_id FROM mastery_students WHERE class_name = ? OR class_id = ?')
      .bind(className, classId)
      .all<Row>();
    const conflictOther = existing.find((r) => String(r.owner_id) !== user.id);
    assert(!conflictOther, '此班級代號或識別碼已被其他教師使用', 403);
    const conflictBound = existing.find((r) => String(r.class_id ?? '') !== '' && String(r.class_id) !== classId);
    assert(!conflictBound, '此班級名稱已有綁定至其他課堂班級的護照，請先確認班級設定，避免覆蓋既有班級權限', 409);
    const existingByKey = new Map(existing.map((r) => [String(r.student_key), String(r.class_id ?? '')]));

    const stmts: D1Statement[] = [];
    const cards: MasteryCardItem[] = [];
    let rebound = 0;

    // 保留既有護照 Token 與學習進度，僅對尚未綁定（class_id = ''）的名冊補綁至 ownedClass.id
    for (const r of existing) {
      const skey = String(r.student_key);
      if (String(r.class_id ?? '') === '') {
        stmts.push(
          d
            .prepare("UPDATE mastery_students SET class_id = ?, class_name = ?, grade = ?, active = 1 WHERE student_key = ? AND owner_id = ? AND class_id = ''")
            .bind(classId, className, grade, skey, user.id),
        );
        rebound++;
      }
    }

    for (const seat of seats) {
      const skey = studentKeyFor(className, seat);
      if (existingByKey.has(skey)) continue;
      const token = generatePassToken();
      const thash = await sha256Hex(token);
      stmts.push(
        d
          .prepare(
            `INSERT INTO mastery_students (student_key, owner_id, class_id, class_name, grade, seat, level, token_hash, token_version, active, created_at, rotated_at)
             VALUES (?, ?, ?, ?, ?, ?, '', ?, 1, 1, ?, ?)`,
          )
          .bind(skey, user.id, classId, className, grade, seat, thash, now, now),
      );
      cards.push({
        studentKey: skey,
        className,
        grade,
        seat,
        level: '',
        tokenVersion: 1,
        passToken: token,
        path: `/m/${token}`,
      });
    }
    if (stmts.length > 0) await d.batch(stmts);
    return json({ ok: true, classId, className, created: cards.length, rebound, totalSeats: seats.length, cards });
  }

  const rotateMatch = /^\/teacher\/students\/([^/]+)\/rotate$/.exec(path);
  if (rotateMatch && method === 'POST') {
    const skey = decodeURIComponent(rotateMatch[1]);
    const stu = await d
      .prepare('SELECT * FROM mastery_students WHERE student_key = ? AND owner_id = ? AND active = 1')
      .bind(skey, user.id)
      .first<Row>();
    assert(stu, '找不到這位學生', 404);
    const nextToken = generatePassToken();
    const nextHash = await sha256Hex(nextToken);
    const nextVer = Number(stu.token_version ?? 1) + 1;
    await d
      .prepare('UPDATE mastery_students SET token_hash = ?, token_version = ?, rotated_at = ? WHERE student_key = ? AND owner_id = ?')
      .bind(nextHash, nextVer, now, skey, user.id)
      .run();
    return json({
      studentKey: skey,
      className: String(stu.class_name),
      seat: Number(stu.seat),
      tokenVersion: nextVer,
      passToken: nextToken,
      path: `/m/${nextToken}`,
    });
  }

  if (path === '/teacher/packs' && method === 'POST') {
    const title = str(body.title, '任務名稱', 80, 1).trim();
    const note = body.note ? str(body.note, '備註', 200, 0).trim() : '';
    assert(Array.isArray(body.studentKeys) && body.studentKeys.length > 0 && body.studentKeys.length <= 100, '請至少選一位學生');
    assert(Array.isArray(body.skillIds) && body.skillIds.length > 0 && body.skillIds.length <= 20, '請至少選一個技能');
    const studentKeys = body.studentKeys.map((x) => str(x, '學生編號', 40, 1));
    const skillIds = body.skillIds.map((x) => str(x, '技能代碼', 60, 1));
    const maxItems = Math.max(3, Math.min(20, Number(body.count ?? 6) || 6));

    const skillPlaceholders = skillIds.map(() => '?').join(',');
    const { results: candidateItems } = await d
      .prepare(
        `SELECT DISTINCT mi.id, mi.tier FROM mastery_items mi
         JOIN mastery_item_skills mis ON mis.item_id = mi.id
         WHERE mi.active = 1 AND mis.skill_id IN (${skillPlaceholders})
         ORDER BY CASE mi.tier WHEN 'basic' THEN 0 WHEN 'mid' THEN 1 WHEN 'adv' THEN 2 ELSE 3 END, mi.id
         LIMIT ?`,
      )
      .bind(...skillIds, maxItems)
      .all<Row>();
    const itemIds = candidateItems.map((r) => String(r.id));

    const stuPlaceholders = studentKeys.map(() => '?').join(',');
    const { results: stuRows } = await d
      .prepare(`SELECT student_key, class_name, seat FROM mastery_students WHERE active = 1 AND owner_id = ? AND student_key IN (${stuPlaceholders})`)
      .bind(user.id, ...studentKeys)
      .all<Row>();
    assert(stuRows.length === new Set(studentKeys).size, '包含非你所屬班級或不存在的學生護照', 403);

    const stmts: D1Statement[] = [];
    const createdPacks: { studentKey: string; className: string; seat: number; packId: string }[] = [];
    for (const s of stuRows) {
      const pid = `pk-${crypto.randomUUID().slice(0, 12)}`;
      stmts.push(
        d
          .prepare(
            `INSERT INTO mastery_packs (id, student_key, owner_id, title, origin_type, skill_ids_json, item_ids_json, note, status, created_at)
             VALUES (?, ?, ?, ?, 'teacher_assigned', ?, ?, ?, 'open', ?)`,
          )
          .bind(pid, String(s.student_key), user.id, title, JSON.stringify(skillIds), JSON.stringify(itemIds), note, now),
      );
      createdPacks.push({
        studentKey: String(s.student_key),
        className: String(s.class_name),
        seat: Number(s.seat),
        packId: pid,
      });
    }
    await d.batch(stmts);
    return json({ ok: true, packs: createdPacks });
  }

  if (path === '/teacher/import-evidence' && method === 'POST') {
    assert(Array.isArray(body.records) && body.records.length > 0 && body.records.length <= 500, '請提供 1–500 筆紀錄');
    type EvEntry = { studentKey: string; skillId: string; source: string; sourceRef: string; scoreRatio: number; mistakeNote: string; isCorrect: boolean; recordedAt: number };
    const parsedEntries: EvEntry[] = [];
    const targetStudentKeys = new Set<string>();
    const targetSkillIds = new Set<string>();
    const intraBatchKeys = new Set<string>();
    let skippedDuplicates = 0;

    for (const raw of body.records) {
      const r = record(raw);
      const studentKey = str(String(r.studentKey ?? '').trim(), '學生編號', 40, 1);
      const skillId = str(String(r.skillId ?? '').trim(), '技能代碼', 60, 1);
      const source = str(String(r.source ?? 'paper_exam').trim() || 'paper_exam', '來源', 40, 1);
      const sourceRef = str(String(r.sourceRef ?? '').trim(), '來源紀錄鍵 (sourceRef)', 80, 1);
      const isCorrect = r.isCorrect === true || Number(r.isCorrect) === 1;
      const scoreRatio = Math.max(0, Math.min(1, Number(r.scoreRatio ?? (isCorrect ? 1 : 0)) || 0));
      const mistakeNote = str(r.mistakeNote || '', '錯因說明', 300, 0);
      const recordedAt = Number(r.recordedAt ?? now) || now;

      const batchDedupKey = `${studentKey}\0${source}\0${sourceRef}\0${skillId}`;
      if (intraBatchKeys.has(batchDedupKey)) {
        skippedDuplicates++;
        continue;
      }
      intraBatchKeys.add(batchDedupKey);
      targetStudentKeys.add(studentKey);
      targetSkillIds.add(skillId);
      parsedEntries.push({ studentKey, skillId, source, sourceRef, scoreRatio, mistakeNote, isCorrect, recordedAt });
    }

    // 嚴格驗證所有匯入學生皆屬於目前教師，且所有技能代碼存在
    const stuKeys = [...targetStudentKeys];
    const stuPlaceholders = stuKeys.map(() => '?').join(',');
    const { results: ownedRows } = await d
      .prepare(`SELECT student_key FROM mastery_students WHERE active = 1 AND owner_id = ? AND student_key IN (${stuPlaceholders})`)
      .bind(user.id, ...stuKeys)
      .all<Row>();
    assert(ownedRows.length === stuKeys.length, '包含非你所屬班級或不存在的學生', 403);

    const skIds = [...targetSkillIds];
    const skPlaceholders = skIds.map(() => '?').join(',');
    const { results: validSkRows } = await d
      .prepare(`SELECT id FROM mastery_skills WHERE active = 1 AND id IN (${skPlaceholders})`)
      .bind(...skIds)
      .all<Row>();
    assert(validSkRows.length === skIds.length, '包含不存在的技能代碼', 400);

    const grouped = new Map<string, EvEntry[]>();
    for (const ev of parsedEntries) {
      const k = `${ev.studentKey}\0${ev.skillId}`;
      const list = grouped.get(k) ?? [];
      list.push(ev);
      grouped.set(k, list);
    }

    let insertedCount = 0;
    let updatedStates = 0;

    // 依 (studentKey, skillId) 以單一原子交易同步提交證據與快照（含 CAS 與 UNIQUE 衝突重試）
    for (const list of grouped.values()) {
      list.sort((a, b) => a.recordedAt - b.recordedAt);
      const { studentKey, skillId } = list[0];
      let groupDone = false;

      for (let attempt = 0; attempt < 4; attempt++) {
        const { results: existRows } = await d
          .prepare(
            "SELECT source, source_ref FROM mastery_evidence WHERE student_key = ? AND skill_id = ? AND item_id IS NULL AND source_ref != ''",
          )
          .bind(studentKey, skillId)
          .all<Row>();
        const existingSet = new Set(existRows.map((x) => `${String(x.source)}\0${String(x.source_ref)}`));
        const newEntries = list.filter((ev) => !existingSet.has(`${ev.source}\0${ev.sourceRef}`));
        const dbDupes = list.length - newEntries.length;

        if (newEntries.length === 0) {
          skippedDuplicates += dbDupes;
          groupDone = true;
          break;
        }

        const prevRow = await d
          .prepare('SELECT * FROM mastery_states WHERE student_key = ? AND skill_id = ?')
          .bind(studentKey, skillId)
          .first<Row>();
        const prevAttempts = prevRow ? Number(prevRow.attempts ?? 0) : 0;
        const prevUpdatedAt = prevRow ? Number(prevRow.updated_at ?? 0) : 0;
        const nextUpdatedAt = Math.max(now, prevUpdatedAt + 1);
        const attemptToken = crypto.randomUUID();

        let cur: MasteryStateRecord | null = prevRow
          ? {
              state: prevRow.state as MasteryStateLevel,
              masteryScore: Number(prevRow.mastery_score ?? 0),
              streak: Number(prevRow.streak ?? 0),
              attempts: Number(prevRow.attempts ?? 0),
              corrects: Number(prevRow.corrects ?? 0),
              consecWrong: Number(prevRow.consec_wrong ?? 0),
              nextReviewAt: prevRow.next_review_at === null ? null : Number(prevRow.next_review_at),
            }
          : null;
        let lastMistake = prevRow ? String(prevRow.last_mistake_note ?? '') : '';
        for (const ev of newEntries) {
          cur = computeNextMasteryState(cur, { isCorrect: ev.isCorrect }, ev.recordedAt);
          if (ev.mistakeNote) lastMistake = ev.mistakeNote;
        }
        if (!cur) {
          groupDone = true;
          break;
        }

        const batchStmts: D1Statement[] = [
          prevRow
            ? d
                .prepare(
                  `UPDATE mastery_states
                   SET state = ?, mastery_score = ?, streak = ?, attempts = ?, corrects = ?, consec_wrong = ?,
                       next_review_at = ?, last_mistake_note = ?, claim_token = ?, updated_at = ?
                   WHERE student_key = ? AND skill_id = ? AND attempts = ? AND updated_at = ?`,
                )
                .bind(
                  cur.state,
                  cur.masteryScore,
                  cur.streak,
                  cur.attempts,
                  cur.corrects,
                  cur.consecWrong,
                  cur.nextReviewAt,
                  lastMistake,
                  attemptToken,
                  nextUpdatedAt,
                  studentKey,
                  skillId,
                  prevAttempts,
                  prevUpdatedAt,
                )
            : d
                .prepare(
                  `INSERT INTO mastery_states (student_key, skill_id, state, mastery_score, streak, attempts, corrects, consec_wrong, next_review_at, last_mistake_note, claim_token, updated_at)
                   SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                   WHERE NOT EXISTS (SELECT 1 FROM mastery_states WHERE student_key = ? AND skill_id = ?)`,
                )
                .bind(
                  studentKey,
                  skillId,
                  cur.state,
                  cur.masteryScore,
                  cur.streak,
                  cur.attempts,
                  cur.corrects,
                  cur.consecWrong,
                  cur.nextReviewAt,
                  lastMistake,
                  attemptToken,
                  nextUpdatedAt,
                  studentKey,
                  skillId,
                ),
        ];

        for (const ev of newEntries) {
          batchStmts.push(
            d
              .prepare(
                `INSERT INTO mastery_evidence (id, student_key, source, source_ref, item_id, skill_id, is_correct, score_ratio, student_answer, hint_used, elapsed_ms, mistake_note, recorded_at)
                 SELECT ?, ?, ?, ?, NULL, ?, ?, ?, '', 0, 0, ?, ?
                 WHERE EXISTS (SELECT 1 FROM mastery_states WHERE student_key = ? AND skill_id = ? AND claim_token = ?)`,
              )
              .bind(
                crypto.randomUUID(),
                ev.studentKey,
                ev.source,
                ev.sourceRef,
                ev.skillId,
                ev.isCorrect ? 1 : 0,
                ev.scoreRatio,
                ev.mistakeNote,
                ev.recordedAt,
                studentKey,
                skillId,
                attemptToken,
              ),
          );
        }

        try {
          const res = await d.batch(batchStmts);
          if ((res[0]?.meta.changes ?? 0) === 1) {
            insertedCount += newEntries.length;
            skippedDuplicates += dbDupes;
            updatedStates++;
            groupDone = true;
            break;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/UNIQUE/i.test(msg)) continue;
          throw err;
        }
      }

      if (!groupDone) {
        throw new HttpError(409, '匯入證據時遇到併發衝突，請重新送出');
      }
    }

    return json({ ok: true, imported: insertedCount, skippedDuplicates, updatedStates });
  }

  throw new HttpError(404, '找不到這個教師精熟功能');
}
