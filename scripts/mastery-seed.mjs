#!/usr/bin/env node
// 個人化線上精熟評量：匯入技能樹、三合一題庫（quizzes + homework 數值/根式填空 + 個人化複習卷母題庫 + 809 B3），
// 並從八年級 815、806 二段與 12/04 複習卷實測資料庫冷啟動 60 位學生（嚴格零姓名）。
//
// 用法：
//   node scripts/mastery-seed.mjs --check
//   node scripts/mastery-seed.mjs --local [--persist-to <dir>] [--export-cards <dir>] [--base-url <url>]
//   node scripts/mastery-seed.mjs --remote --yes   （需老師明確同意才可執行遠端）
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { build } from 'esbuild';
import QRCode from 'qrcode';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectRoot = path.resolve(root, '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback = '') => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const mode = flag('--remote') ? 'remote' : flag('--local') ? 'local' : 'check';
if (mode === 'remote' && !flag('--yes')) {
  console.error('匯入雲端要加 --yes（請先取得老師同意）。');
  process.exit(2);
}
const persist = opt('--persist-to', '');
const exportCardsDir = opt('--export-cards', '');
const baseUrl = opt('--base-url', 'http://127.0.0.1:8787').replace(/\/+$/, '');
const ownerId = opt('--owner', 'teacher').trim() || 'teacher';
const classIdMap = new Map(
  opt('--class-id', '')
    .split(',')
    .map((p) => p.trim().split('='))
    .filter(([k, v]) => k && v)
    .map(([k, v]) => [k.trim(), v.trim()]),
);
const fixtureOnly = flag('--fixture');
const DB_NAME = 'math-classroom-db';

const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};
const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');

/* ───────────── 載入與 production 共用的判題／狀態機 ───────────── */
const buildDir = mkdtempSync(path.join(tmpdir(), 'mastery-seed-'));
let exprMod, masteryMod;
try {
  await build({
    entryPoints: [path.join(root, 'shared/expr.ts'), path.join(root, 'worker/mastery.ts')],
    outdir: buildDir,
    bundle: true,
    platform: 'node',
    format: 'esm',
    outExtension: { '.js': '.mjs' },
    logLevel: 'silent',
  });
  exprMod = await import(pathToFileURL(path.join(buildDir, 'shared', 'expr.mjs')).href);
  masteryMod = await import(pathToFileURL(path.join(buildDir, 'worker', 'mastery.mjs')).href);
} finally {
  // 留給最後 finally 清理或立即清理（模組已載入記憶體）
  rmSync(buildDir, { recursive: true, force: true });
}
const { isExactRadical, isSimplestRadical, parseNumberAnswer } = exprMod;
const { computeNextMasteryState, generatePassToken, sha256Hex } = masteryMod;

/* ───────────── 1. 讀取技能樹 ───────────── */
const skillsPath = path.join(root, 'content/mastery/skills-g8.json');
if (!existsSync(skillsPath)) fail(`找不到技能樹：${skillsPath}`);
const skills = JSON.parse(readFileSync(skillsPath, 'utf8'));
const skillSet = new Set(skills.map((s) => s.id));
const skillById = new Map(skills.map((s) => [s.id, s]));
if (skillSet.size !== skills.length) fail('skills-g8.json 有重複技能 id');
function hintStepsFor(skillId, topic) {
  const tip = skillById.get(skillId)?.tip_md || '';
  return [
    `先圈出題目給的已知條件與要求的目標量（考點：${topic}）。`,
    ...(tip ? [tip] : []),
  ];
}

/* ───────────── 2. HTML → LaTeX 清洗與題型→技能映射 ───────────── */
function findMatchingClose(str, openEnd, tagName) {
  let depth = 1;
  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  const closeRe = new RegExp(`</${tagName}>`, 'gi');
  let pos = openEnd;
  while (pos < str.length && depth > 0) {
    openRe.lastIndex = pos;
    closeRe.lastIndex = pos;
    const om = openRe.exec(str);
    const cm = closeRe.exec(str);
    if (!cm) return -1;
    if (om && om.index < cm.index) {
      depth++;
      pos = om.index + om[0].length;
    } else {
      depth--;
      if (depth === 0) return cm.index;
      pos = cm.index + cm[0].length;
    }
  }
  return -1;
}

function replaceBalancedSpan(str, cls, replacer) {
  let out = str;
  for (let guard = 0; guard < 120; guard++) {
    const m = new RegExp(`<span\\s+class="${cls}"[^>]*>`, 'i').exec(out);
    if (!m) break;
    const start = m.index;
    const bodyStart = start + m[0].length;
    const end = findMatchingClose(out, bodyStart, 'span');
    if (end < 0) break;
    const inner = out.slice(bodyStart, end);
    const rep = replacer(inner);
    out = out.slice(0, start) + rep + out.slice(end + '</span>'.length);
  }
  return out;
}

function extractBalancedChild(str, cls) {
  const m = new RegExp(`<span\\s+class="${cls}"[^>]*>`, 'i').exec(str);
  if (!m) return null;
  const bodyStart = m.index + m[0].length;
  const end = findMatchingClose(str, bodyStart, 'span');
  if (end < 0) return null;
  return str.slice(bodyStart, end);
}

function cleanCustomHtmlToLatex(raw) {
  let s = String(raw ?? '').trim();
  // 先去掉內嵌 SVG（例如 brad 內畫根號線）
  s = s.replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '');
  // 常見變數與上標先轉成純符號，方便後續分數／根號包覆
  s = s.replace(/<var\s+class="mv"[^>]*>([\s\S]*?)<\/var>/gi, '$1');
  s = s.replace(/<sup(?:\s+class="ms")?[^>]*>([\s\S]*?)<\/sup>/gi, '^{$1}');
  s = s.replace(/<\/?b>/gi, '');
  // 巢狀由內而外處理，子標籤一律用 balanced span 擷取，避免遇到內層 </span> 提早截斷
  for (let pass = 0; pass < 6; pass++) {
    s = replaceBalancedSpan(s, 'ov', (inner) => `\\overline{${inner.trim()}}`);
    s = replaceBalancedSpan(s, 'rad', (inner) => {
      const rb = extractBalancedChild(inner, 'rb');
      return `\\sqrt{${(rb ?? inner).trim()}}`;
    });
    s = replaceBalancedSpan(s, 'brad', (inner) => {
      const brb = extractBalancedChild(inner, 'brb');
      return `\\sqrt{${(brb ?? inner).trim()}}`;
    });
    s = replaceBalancedSpan(s, 'frac', (inner) => {
      const fn = extractBalancedChild(inner, 'fnum');
      const fd = extractBalancedChild(inner, 'fden');
      if (fn !== null && fd !== null) return `\\dfrac{${fn.trim()}}{${fd.trim()}}`;
      return inner;
    });
  }
  // 解碼 HTML entities 與數學符號
  s = s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/−/g, '-')
    .replace(/×/g, '\\times ')
    .replace(/÷/g, '\\div ')
    .replace(/√(\d+|[A-Za-z])/g, '\\sqrt{$1}')
    .replace(/°/g, '^\\circ');

  // 嚴格驗證不能殘留任何 HTML tag
  if (/<(?:var|sup|span|svg|path|b|div|p|\/(?:var|sup|span|svg|path|b|div|p))\b/i.test(s)) {
    throw new Error(`HTML 標籤清除不完全：${s}`);
  }

  // 把含 LaTeX 指令或數學運算式片段整理為 KaTeX 可讀格式：
  // 1) 純選項若整行偏向數學式，整段包成 $...$；題幹則精準包住數學片段
  return wrapMathInline(s);
}

function wrapMathInline(s) {
  if (s.includes('$')) return s;
  if (!/[\u4e00-\u9fff]/.test(s)) {
    return s ? `$${s}$` : '';
  }
  // 把連續數學片段（允許中間有空白，遇中文字或全形標點即切開）整段包成 $...$
  return s.replace(/([^\u4e00-\u9fff\uff00-\uffef\u3000-\u303f△∠°，；：！？、（）「」『』]+)/g, (seg) => {
    const t = seg.trim();
    if (!t) return seg;
    const isMath = /\\|\^|\b[xyabcmnpq]\b|\d\s*[-+=<>≤≥]/.test(t);
    if (!isMath) return seg;
    const lead = seg.match(/^\s*/)?.[0] ?? '';
    const trail = seg.match(/\s*$/)?.[0] ?? '';
    return `${lead}$${t}$${trail}`;
  });
}

/** 把 homework 的 LaTeX 單一答案轉成 expr.ts 可判定的純表達式。 */
function latexAnswerToExpr(raw) {
  let s = String(raw ?? '').trim();
  if (!s.startsWith('$') || !s.endsWith('$')) return null;
  s = s.slice(1, -1).trim();
  // 跳過多答案（含逗號、或、聯立、不等式、多項式字母 x/y/a/b 等）
  if (/[、,或]/.test(s) || /\\text/.test(s)) return null;
  // 把 \dfrac{a}{b} / \frac{a}{b} 由內而外轉為 (a)/(b)
  for (let i = 0; i < 6; i++) {
    const next = s.replace(/\\d?frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)');
    if (next === s) break;
    s = next;
  }
  s = s
    .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
    .replace(/\\left|\\right/g, '')
    .replace(/\\cdot/g, '*')
    .replace(/\\times/g, '*')
    .replace(/\\div/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '');
  if (!s || /[\\{}A-Za-z]/.test(s.replace(/sqrt/gi, ''))) return null;
  return s;
}

/** 依照單元與主題把題目或錯題映射到技能樹 ID。 */
function mapToSkillId(unitOrFile, topic = '', solution = '') {
  const u = String(unitOrFile ?? '');
  const t = String(topic ?? '');
  const sol = String(solution ?? '');
  if (u.includes('2-2')) {
    if (/有理化|平方差|共軛|裂項|小數部分|分式對稱/.test(t)) return 'G8-2-2-03';
    if (/加減|同類|合併/.test(t)) return 'G8-2-2-02';
    if (/比較|大小|不等式|雙重根式|完全平方|估算|混合|進階/.test(t)) return 'G8-2-2-04';
    return 'G8-2-2-01';
  }
  if (u.includes('2-3')) {
    if (/斜邊上的高|雙直角|雙子|共用斜邊|面積/.test(t)) return 'G8-2-3-02';
    if (/坐標|距離|直線代入|中點/.test(t)) return 'G8-2-3-03';
    if (/摺疊|展開|最短路徑|梯子|等腰梯形|生活|應用|拼合/.test(t)) return 'G8-2-3-04';
    return 'G8-2-3-01';
  }
  if (u.includes('3-1')) {
    if (/因式與倍式|公因式|找兩多項式/.test(t) && !/提公因式/.test(t)) return 'G8-3-1-01';
    if (/平方差/.test(t) && !/三一|四項|完全平方/.test(t)) return 'G8-3-1-03';
    if (/完全平方|三一|四項|變號代換|分組|高次/.test(t)) return 'G8-3-1-04';
    return 'G8-3-1-02';
  }
  if (u.includes('3-2')) {
    if (/整體代換|雙二次|拼圖面積|長方形面積|整除|極值|雙重根式構造/.test(t)) return 'G8-3-2-04';
    if (/提負|先提公因|負號/.test(t)) return 'G8-3-2-03';
    if (
      /a≠1|係數不為\s*1|交叉|係數與象限/.test(t) ||
      u.includes('3-2c') ||
      /(?:^|[^\d.])([2-9]|\d{2,})\s*[a-zA-Z]\s*(?:²|\^2|\^\{2\})/.test(sol)
    ) {
      return 'G8-3-2-02';
    }
    return 'G8-3-2-01';
  }
  if (u.includes('4-1')) {
    if (/意義|判別|代入|整理成|長方形面積列方程式|情境列方程式/.test(t) || u.includes('4-1a')) return 'G8-4-1-01';
    if (/提公因式|提共同因式|A×B＝0|\(ax＋b\)\(cx＋d\)|解 0|同除/.test(t) || u.includes('4-1b')) return 'G8-4-1-02';
    if (/化簡|同乘|同除|已知一解|已知兩解|代入方程式求值|應用|面積|幾何|獲利|時間/.test(t) || u.includes('4-1d')) return 'G8-4-1-04';
    return 'G8-4-1-03';
  }
  return null;
}

/* ───────────── 3. 收集三合一題庫 ───────────── */
const items = [];
const itemSkills = [];
const LABELS = ['A', 'B', 'C', 'D'];

// (A) 數感課堂 quizzes: g8-2-2..4-1
const quizDir = path.join(root, 'content/quizzes');
let quizCount = 0;
for (const file of readdirSync(quizDir).sort()) {
  if (!/^g8-(2-2|2-3|3-1|3-2|4-1)[a-z]?\.json$/.test(file)) continue;
  const data = JSON.parse(readFileSync(path.join(quizDir, file), 'utf8'));
  const lessonId = String(data.lessonId || file.replace('.json', ''));
  for (const slot of data.slots || []) {
    const skillId = mapToSkillId(lessonId, slot.topic);
    if (!skillId || !skillSet.has(skillId)) fail(`quizzes 無法映射技能：${lessonId} / ${slot.topic}`);
    slot.variants.forEach((v, idx) => {
      const ansIdx = Number(v.answer);
      const ansLabel = LABELS[ansIdx];
      if (!ansLabel || !Array.isArray(v.options) || v.options.length !== 4) return;
      const id = `qz-${lessonId}-${slot.id}-${idx + 1}`;
      const tier = idx === 0 ? 'basic' : idx === 1 ? 'mid' : 'mid';
      const payload = {
        id,
        source: 'quiz',
        source_ref: `${lessonId}:${slot.id}`,
        bank_question_id: null,
        render_mode: 'latex',
        qtype: 'choice',
        answer_mode: 'choice',
        tier,
        pass_rate: null,
        stem: String(v.stem),
        options_json: JSON.stringify(v.options.map(String)),
        figure_svg: String(v.figure || ''),
        answer: ansLabel,
        solution: String(v.explanation || ''),
        steps_json: JSON.stringify(hintStepsFor(skillId, slot.topic)),
        trap: '',
      };
      payload.content_hash = sha256(JSON.stringify(payload));
      items.push(payload);
      itemSkills.push({ item_id: id, skill_id: skillId, weight: 1.0 });
      quizCount++;
    });
  }
}

// (B) 數感課堂 homework: 嚴格轉為 numeric / radical 填空
const hwDir = path.join(root, 'content/homework');
let hwConverted = 0;
let hwSkipped = 0;
for (const file of readdirSync(hwDir).sort()) {
  if (!/^g8-(2-2|2-3|3-1|3-2|4-1)[a-z]?\.json$/.test(file)) continue;
  const data = JSON.parse(readFileSync(path.join(hwDir, file), 'utf8'));
  const lessonId = String(data.lessonId || file.replace('.json', ''));
  for (const slot of data.slots || []) {
    const skillId = mapToSkillId(lessonId, slot.topic);
    if (!skillId || !skillSet.has(skillId)) fail(`homework 無法映射技能：${lessonId} / ${slot.topic}`);
    slot.variants.forEach((v, idx) => {
      const expr = latexAnswerToExpr(v.answer);
      if (!expr) {
        hwSkipped++;
        return;
      }
      let answerMode = null;
      if (/[√]/.test(expr)) {
        if (isExactRadical(expr) && isSimplestRadical(expr)) answerMode = 'radical';
      } else {
        try {
          parseNumberAnswer(expr);
          answerMode = 'number';
        } catch {
          answerMode = null;
        }
      }
      if (!answerMode) {
        hwSkipped++;
        return;
      }
      const id = `hw-${lessonId}-${slot.id}-${idx + 1}`;
      const payload = {
        id,
        source: 'homework',
        source_ref: `${lessonId}:${slot.id}`,
        bank_question_id: null,
        render_mode: 'latex',
        qtype: 'numeric',
        answer_mode: answerMode,
        tier: idx < 2 ? 'basic' : 'mid',
        pass_rate: null,
        stem: String(v.stem),
        options_json: '[]',
        figure_svg: String(v.figure || ''),
        answer: expr,
        solution: String(v.solution || ''),
        steps_json: JSON.stringify(hintStepsFor(skillId, slot.topic)),
        trap: answerMode === 'radical' ? '提醒：請務必化成最簡根式（分母不可留根號）。' : '',
      };
      payload.content_hash = sha256(JSON.stringify(payload));
      items.push(payload);
      itemSkills.push({ item_id: id, skill_id: skillId, weight: 1.0 });
      hwConverted++;
    });
  }
}

// (C) 個人化複習卷母題庫（62 題選擇題，清洗自訂 HTML 為 $LaTeX$；--fixture 模式跳過外部考卷目錄）
let ibcCount = 0;
const ibcPath = path.join(projectRoot, '考卷/20261204_八年級二段個人化複習卷/data/item_bank_choice.json');
if (!fixtureOnly) {
  if (!existsSync(ibcPath)) fail(`找不到母題庫：${ibcPath}`);
  const ibcList = JSON.parse(readFileSync(ibcPath, 'utf8'));
  for (const q of ibcList) {
    const skillId = mapToSkillId(q.unit, q.topic);
    if (!skillId || !skillSet.has(skillId)) fail(`item_bank_choice 無法映射技能：${q.id} (${q.unit}/${q.topic})`);
    const stem = cleanCustomHtmlToLatex(q.stem_html);
    const origChoices = (q.choices || []).map((c) => cleanCustomHtmlToLatex(c));
    if (origChoices.length !== 4) fail(`母題庫 ${q.id} 選項數不為 4`);
    // 原本 choices[0] 固定是正解：用確定性雜湊把選項輪替，避免每題正解都是 A！
    const shift = parseInt(sha256(q.id).slice(0, 2), 16) % 4;
    const rotated = origChoices.map((_, i) => origChoices[(i + 4 - shift) % 4]);
    const ansLabel = LABELS[shift];
    const sol = cleanCustomHtmlToLatex(q.solution || '');
    const id = `cr-${q.id}`;
    const payload = {
      id,
      source: 'custom_review',
      source_ref: String(q.id),
      bank_question_id: null,
      render_mode: 'latex',
      qtype: 'choice',
      answer_mode: 'choice',
      tier: ['basic', 'mid', 'adv', 'challenge'].includes(q.tier) ? q.tier : 'mid',
      pass_rate: null,
      stem,
      options_json: JSON.stringify(rotated),
      figure_svg: String(q.svg || ''),
      answer: ansLabel,
      solution: sol,
      steps_json: JSON.stringify(hintStepsFor(skillId, q.topic)),
      trap: '',
    };
    payload.content_hash = sha256(JSON.stringify(payload));
    items.push(payload);
    itemSkills.push({ item_id: id, skill_id: skillId, weight: 1.0 });
    ibcCount++;
  }
}

/* ───────────── 4. 匯入冷啟動學生資料（--fixture 用合成資料；否則匯入 815、806 真實 60 人） ───────────── */
const TS_MIDTERM = Date.UTC(2026, 10, 26, 4, 0, 0);
const TS_REVIEW = Date.UTC(2026, 11, 4, 4, 0, 0);
const students = [];
const evidence = [];
const states = [];
const packs = [];

if (fixtureOnly) {
  const fixRadItems = [
    {
      id: 'fix-rad-1',
      stem: '化簡 $\\sqrt{12}$ 為最簡根式。',
      answer: '2√3',
      solution: '$\\sqrt{12}=\\sqrt{4\\times 3}=2\\sqrt{3}$',
      topic: '最簡根式化簡',
    },
    {
      id: 'fix-rad-2',
      stem: '化簡 $\\sqrt{18}$ 為最簡根式。',
      answer: '3√2',
      solution: '$\\sqrt{18}=\\sqrt{9\\times 2}=3\\sqrt{2}$',
      topic: '最簡根式化簡',
    },
  ];
  for (const fx of fixRadItems) {
    items.push({
      id: fx.id,
      source: 'homework',
      source_ref: fx.id,
      bank_question_id: null,
      render_mode: 'latex',
      qtype: 'numeric',
      answer_mode: 'radical',
      tier: 'basic',
      pass_rate: null,
      stem: fx.stem,
      options_json: '[]',
      figure_svg: '',
      answer: fx.answer,
      solution: fx.solution,
      steps_json: JSON.stringify(hintStepsFor('G8-2-2-01', fx.topic)),
      trap: '請化成最簡根式，根號內不可再有完全平方因數。',
      content_hash: sha256(JSON.stringify(fx)),
    });
    itemSkills.push({ item_id: fx.id, skill_id: 'G8-2-2-01', weight: 1.0 });
  }

  for (const seat of [1, 2, 3]) {
    const skey = `115-E2EM801-${String(seat).padStart(2, '0')}`;
    students.push({ student_key: skey, class_name: 'E2EM801', grade: 8, seat, level: seat === 1 ? 'L1' : 'L3' });
    if (seat === 1) {
      evidence.push({
        id: `seed-${skey}-1`,
        student_key: skey,
        source: 'paper_exam',
        sourceRef: 'fixture-Q1',
        itemId: null,
        skillId: 'G8-2-2-01',
        isCorrect: 0,
        scoreRatio: 0,
        studentAnswer: 'A',
        mistakeNote: '測試錯因：根式乘法尚未化簡',
        recordedAt: TS_REVIEW,
      });
      states.push({
        student_key: skey,
        skill_id: 'G8-2-2-01',
        state: 'struggling',
        mastery_score: 20,
        streak: 0,
        attempts: 2,
        corrects: 0,
        consec_wrong: 2,
        next_review_at: null,
        last_mistake_note: '測試錯因：根式乘法尚未化簡',
        updated_at: TS_REVIEW,
      });
      packs.push({
        id: `pk-fix-${skey}`,
        student_key: skey,
        title: '合成根式填空補救包',
        origin_type: 'paper_followup',
        skill_ids_json: JSON.stringify(['G8-2-2-01']),
        item_ids_json: JSON.stringify(fixRadItems.map((x) => x.id)),
        note: 'E2E 合成測試包',
        status: 'open',
        created_at: TS_REVIEW,
      });
    }
  }
} else {
  const midtermPath = path.join(projectRoot, '考卷/20261126八年級段考答案卷/段考數據與分析/115-1八上二段_完整數據庫.json');
  const reviewPath = path.join(projectRoot, '考卷/20261204_八年級二段個人化複習卷/掃描與批改結果/全體作答與錯題分析資料庫.json');
  if (!existsSync(midtermPath)) fail(`找不到二段完整數據庫：${midtermPath}`);
  if (!existsSync(reviewPath)) fail(`找不到 12/04 分析資料庫：${reviewPath}`);

  const midtermDb = JSON.parse(readFileSync(midtermPath, 'utf8'));
  const reviewDb = JSON.parse(readFileSync(reviewPath, 'utf8'));
  const midtermQMeta = new Map((midtermDb.questions || []).map((q) => [String(q.q), q]));
  const midtermNcMeta = new Map((midtermDb.non_choice || []).map((q) => [String(q.id), q]));

  const reviewBySeat = new Map();
  for (const cls of ['815', '806']) {
    for (const s of reviewDb[cls] || []) {
      reviewBySeat.set(s.seat, s);
    }
  }

  const midClasses = [
    ['815', Object.values(midtermDb.class_815 || {})],
    ['806', Object.values(midtermDb.class_806 || {})],
  ];

  for (const [className, list] of midClasses) {
    for (const stu of list) {
      const seatNo = Number(stu.seat_no);
      const seatCode = String(stu.seat);
      const studentKey = `115-${className}-${String(seatNo).padStart(2, '0')}`;
      const rev = reviewBySeat.get(seatCode);
      const level = rev?.level || (stu.total_score >= 85 ? 'L4' : stu.total_score >= 75 ? 'L3' : stu.total_score >= 60 ? 'L2' : 'L1');
      students.push({
        student_key: studentKey,
        class_name: className,
        grade: 8,
        seat: seatNo,
        level,
      });

      const timeline = [];
      for (const [qNum, qRes] of Object.entries(stu.questions || {})) {
        const qm = midtermQMeta.get(qNum);
        if (!qm) continue;
        const skillId = mapToSkillId(qm.unit, qm.topic);
        if (!skillId) fail(`二段選擇題無法映射：${qNum} ${qm.unit}/${qm.topic}`);
        timeline.push({
          source: 'paper_exam',
          sourceRef: `115-1-2nd-Q${qNum}`,
          itemId: null,
          skillId,
          isCorrect: qRes.correct ? 1 : 0,
          scoreRatio: qRes.correct ? 1 : 0,
          studentAnswer: String(qRes.chosen || ''),
          mistakeNote: qRes.correct ? '' : `二段第 ${qNum} 題（${qm.topic}）錯選 ${qRes.chosen}（正解 ${qm.answer}）`,
          recordedAt: TS_MIDTERM + Number(qNum) * 1000,
        });
      }

      for (const [nid, nm] of midtermNcMeta.entries()) {
        const skillId = mapToSkillId(nm.unit, nm.topic);
        if (!skillId) fail(`二段非選無法映射：${nid} ${nm.unit}/${nm.topic}`);
        const got = Number(stu.nc?.[nid] ?? 0);
        const full = Number(nm.pts || 1);
        const ok = got >= full * 0.8 ? 1 : 0;
        const ncErrText = !ok && stu.nc?.nc_errors ? String(stu.nc.nc_errors).slice(0, 180) : '';
        timeline.push({
          source: 'paper_exam',
          sourceRef: `115-1-2nd-NC-${nid}`,
          itemId: null,
          skillId,
          isCorrect: ok,
          scoreRatio: full > 0 ? Math.min(1, got / full) : 0,
          studentAnswer: `${got}/${full}`,
          mistakeNote: ok ? '' : `二段非選 ${nid}（${nm.topic}）：${got}/${full} 分${ncErrText ? `；${ncErrText}` : ''}`,
          recordedAt: TS_MIDTERM + 40_000 + nid.charCodeAt(0) * 100,
        });
      }

      const packSkillSet = new Set();
      const packItemIds = [];
      if (rev) {
        let step = 0;
        for (const wc of rev.wrong_choices || []) {
          const skillId = mapToSkillId(wc.unit, wc.topic);
          if (!skillId) fail(`12/04 選擇錯題無法映射：${wc.unit}/${wc.topic}`);
          packSkillSet.add(skillId);
          const mappedItemId = wc.item_id ? `cr-${wc.item_id}` : null;
          if (mappedItemId && items.some((it) => it.id === mappedItemId)) packItemIds.push(mappedItemId);
          timeline.push({
            source: 'custom_review',
            sourceRef: `1204-Q${wc.q}`,
            itemId: null,
            skillId,
            isCorrect: 0,
            scoreRatio: 0,
            studentAnswer: String(wc.chosen || ''),
            mistakeNote: `12/04 複習卷第 ${wc.q} 題（${wc.topic}）：${wc.mistake || '答錯'}`,
            recordedAt: TS_REVIEW + ++step * 1000,
          });
        }
        for (const ncs of rev.nc_summary || []) {
          const skillId = mapToSkillId(ncs.unit, ncs.topic);
          if (!skillId) fail(`12/04 非選無法映射：${ncs.unit}/${ncs.topic}`);
          const max = Number(ncs.max || 1);
          const score = Number(ncs.score ?? 0);
          const ok = score >= max * 0.8 ? 1 : 0;
          if (!ok) packSkillSet.add(skillId);
          timeline.push({
            source: 'custom_review',
            sourceRef: `1204-NC-${ncs.pid}`,
            itemId: null,
            skillId,
            isCorrect: ok,
            scoreRatio: max > 0 ? Math.min(1, score / max) : 0,
            studentAnswer: `${score}/${max}`,
            mistakeNote: ok ? '' : `12/04 非選 ${ncs.pid}（${ncs.topic}）：${ncs.reason || `${score}/${max} 分`}`,
            recordedAt: TS_REVIEW + ++step * 1000,
          });
        }
        for (const u of rev.solid_units || []) {
          const unitSkills = skills.filter((s) => s.section === u).slice(0, 2);
          for (const sk of unitSkills) {
            timeline.push({
              source: 'custom_review',
              sourceRef: `1204-solid-${u}-${sk.id}`,
              itemId: null,
              skillId: sk.id,
              isCorrect: 1,
              scoreRatio: 1,
              studentAnswer: '達標',
              mistakeNote: '',
              recordedAt: TS_REVIEW + ++step * 1000,
            });
          }
        }
      } else {
        const weakU = stu.diag?.weakest_unit || '2-2';
        skills.filter((s) => s.section === weakU).forEach((s) => packSkillSet.add(s.id));
      }

      timeline.sort((a, b) => a.recordedAt - b.recordedAt);
      const bySkill = new Map();
      for (const ev of timeline) {
        const evId = `seed-${studentKey}-${evidence.length + 1}`;
        evidence.push({ id: evId, student_key: studentKey, ...ev });
        const prev = bySkill.get(ev.skillId) ?? null;
        const next = computeNextMasteryState(prev, { isCorrect: ev.isCorrect === 1 }, ev.recordedAt);
        next.lastMistakeNote = ev.mistakeNote || prev?.lastMistakeNote || '';
        bySkill.set(ev.skillId, next);
      }
      for (const [skillId, st] of bySkill.entries()) {
        states.push({
          student_key: studentKey,
          skill_id: skillId,
          state: st.state,
          mastery_score: st.masteryScore,
          streak: st.streak,
          attempts: st.attempts,
          corrects: st.corrects,
          consec_wrong: st.consecWrong,
          next_review_at: st.nextReviewAt,
          last_mistake_note: st.lastMistakeNote,
          updated_at: TS_REVIEW,
        });
      }

      const targetSkills = [...packSkillSet];
      if (targetSkills.length === 0) {
        targetSkills.push('G8-3-2-04', 'G8-4-1-03');
      }
      const pickedItems = [...new Set(packItemIds)];
      for (const sid of targetSkills) {
        const matchIds = itemSkills
          .filter((l) => l.skill_id === sid)
          .map((l) => l.item_id)
          .filter((id) => !pickedItems.includes(id));
        if (matchIds.length > 0) pickedItems.push(matchIds[0]);
        if (pickedItems.length >= 6) break;
      }
      packs.push({
        id: `pk-1204-${studentKey}`,
        student_key: studentKey,
        title: rev ? '12/04 二段複習卷錯題精熟包' : '二段弱點補救任務包',
        origin_type: 'paper_followup',
        skill_ids_json: JSON.stringify(targetSkills.slice(0, 6)),
        item_ids_json: JSON.stringify(pickedItems.slice(0, 6)),
        note: rev ? `個人分層 ${level}｜已針對本次錯題配對補強` : '補考前請先完成本任務包基礎題',
        status: 'open',
        created_at: TS_REVIEW,
      });
    }
  }
  if (students.length !== 60) fail(`預期 60 位學生（815+806），實際為 ${students.length}`);
}
console.log(
  `✓ 資料盤點完成：技能 ${skills.length} 個｜題目 ${items.length} 題（課後檢核 ${quizCount}、作業數值填空 ${hwConverted} 跳過 ${hwSkipped}、個人化母題庫 ${ibcCount}）｜學生 ${students.length} 人｜證據 ${evidence.length} 筆｜初始狀態 ${states.length} 筆｜任務包 ${packs.length} 份`,
);

if (mode === 'check') {
  process.exit(0);
}

/* ───────────── 5. 寫入 D1（local / remote） ───────────── */
function runWrangler(argv) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'node_modules/wrangler/bin/wrangler.js'), ...argv], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '', err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('exit', (code) => (code === 0 ? resolve(out) : reject(new Error(`wrangler 失敗：${(err || out).slice(-1200)}`))));
  });
}

const lit = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const inlineSql = (sqlText, params) => {
  let i = 0;
  return sqlText.replace(/\?/g, () => lit(params[i++]));
};

let target;
if (mode === 'local') {
  const { getPlatformProxy } = await import('wrangler');
  const proxy = await getPlatformProxy({
    configPath: path.join(root, 'wrangler.jsonc'),
    persist: { path: path.join(persist ? path.resolve(persist) : path.join(root, '.wrangler/state'), 'v3') },
  });
  const { DB } = proxy.env;
  target = {
    query: async (q, p = []) => (await DB.prepare(q).bind(...p).all()).results,
    exec: async (stmts) => {
      for (let i = 0; i < stmts.length; i += 80) {
        await DB.batch(stmts.slice(i, i + 80).map(([q, p]) => DB.prepare(q).bind(...p)));
      }
    },
    close: () => proxy.dispose(),
  };
} else {
  target = {
    query: async (q) => {
      const out = await runWrangler(['d1', 'execute', DB_NAME, '--remote', '--json', '--command', q]);
      return JSON.parse(out.slice(out.indexOf('[')))[0]?.results || [];
    },
    exec: async (stmts) => {
      const dir = mkdtempSync(path.join(tmpdir(), 'mastery-seed-sql-'));
      try {
        for (let i = 0; i < stmts.length; i += 250) {
          const f = path.join(dir, `part-${i}.sql`);
          writeFileSync(f, stmts.slice(i, i + 250).map(([q, p]) => `${inlineSql(q, p)};`).join('\n'), 'utf8');
          await runWrangler(['d1', 'execute', DB_NAME, '--remote', '--file', f, '--yes']);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    close: async () => {},
  };
}

try {
  const now = Date.now();
  // 若 D1 已有 809 B3 題庫（bank_questions），一併掛進 mastery_items（render_mode='bank_image'）
  let bankLinkedCount = 0;
  const bankLinkedIds = [];
  if (!fixtureOnly) {
    try {
      const bankB3 = await target.query(
        "SELECT id, chapter, section, topic, codes, difficulty, pass_rate, answer, solution, trap, content_hash FROM bank_questions WHERE active = 1 AND qtype = 'choice' AND book = 'B3'",
      );
      for (const bq of bankB3) {
        const chapText = String(bq.chapter || '');
        const secText = String(bq.section || '');
        const topicText = String(bq.topic || '');
        const codesText = String(bq.codes || '');
        let sec = null;
        if (chapText.includes('第4章')) {
          if (/平方根法|平方根型|配方法|公式解|判別式|整數根/.test(topicText)) continue;
          sec = '4-1';
        } else if (chapText.includes('第3章')) {
          sec = /3-2/.test(secText) || /十字交乘/.test(topicText) ? '3-2' : '3-1';
        } else if (chapText.includes('第2章')) {
          if (/2-1/.test(secText) || /估值|近似值|數線/.test(topicText) || (codesText.includes('N-8-2') && !/根式|有理化/.test(topicText))) {
            continue;
          }
          // 優先判斷 2-3（畢氏定理與距離應用常同時夾帶 N-8-1）
          if (/2-3/.test(secText) || /畢氏|直角三角形|斜邊|距離|最短路徑/.test(topicText) || /S-8-6|G-8-1/.test(codesText)) {
            sec = '2-3';
          } else if (/2-2/.test(secText) || /根式|根號|有理化/.test(topicText) || codesText.includes('N-8-1')) {
            sec = '2-2';
          }
        }
        if (!sec) continue;
        const sid = mapToSkillId(sec, topicText, String(bq.solution || ''));
        if (!sid) continue;
        const tier = bq.difficulty === '難' ? 'adv' : bq.difficulty === '中' ? 'mid' : 'basic';
        const mid = `bq-${bq.id}`;
        bankLinkedIds.push(mid);
        items.push({
          id: mid,
          source: 'bank_809',
          source_ref: String(bq.id),
          bank_question_id: String(bq.id),
          render_mode: 'bank_image',
          qtype: 'choice',
          answer_mode: 'choice',
          tier,
          pass_rate: bq.pass_rate === null || bq.pass_rate === undefined ? null : Number(bq.pass_rate),
          stem: '',
          options_json: JSON.stringify(LABELS),
          figure_svg: '',
          answer: String(bq.answer),
          solution: String(bq.solution || ''),
          steps_json: JSON.stringify(hintStepsFor(sid, topicText || '會考歷屆題')),
          trap: String(bq.trap || ''),
          content_hash: String(bq.content_hash || sha256(mid)),
        });
        itemSkills.push({ item_id: mid, skill_id: sid, weight: 1.0 });
        bankLinkedCount++;
      }
    } catch {
      // 尚無 bank_questions 資料不影響
    }
  }

  const stmts = [];
  // 1) skills
  for (const sk of skills) {
    stmts.push([
      `INSERT INTO mastery_skills (id, grade, book, chapter, section, name, curriculum_codes, prereq_ids, tip_md, study_links_json, sort_order, active, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT (id) DO UPDATE SET
         grade=excluded.grade, book=excluded.book, chapter=excluded.chapter, section=excluded.section,
         name=excluded.name, curriculum_codes=excluded.curriculum_codes, prereq_ids=excluded.prereq_ids,
         tip_md=excluded.tip_md, study_links_json=excluded.study_links_json, sort_order=excluded.sort_order,
         active=1, updated_at=excluded.updated_at`,
      [
        sk.id,
        sk.grade,
        sk.book,
        sk.chapter,
        sk.section,
        sk.name,
        JSON.stringify(sk.curriculum_codes || []),
        JSON.stringify(sk.prereq_ids || []),
        sk.tip_md || '',
        JSON.stringify(sk.study_links || []),
        sk.sort_order || 0,
        now,
      ],
    ]);
  }

  // 2) items & item_skills
  for (const it of items) {
    stmts.push([
      `INSERT INTO mastery_items (id, source, source_ref, bank_question_id, render_mode, qtype, answer_mode, tier, pass_rate, stem, options_json, figure_svg, answer, solution, steps_json, trap, content_hash, active, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT (id) DO UPDATE SET
         source=excluded.source, source_ref=excluded.source_ref, bank_question_id=excluded.bank_question_id,
         render_mode=excluded.render_mode, qtype=excluded.qtype, answer_mode=excluded.answer_mode,
         tier=excluded.tier, pass_rate=excluded.pass_rate, stem=excluded.stem, options_json=excluded.options_json,
         figure_svg=excluded.figure_svg, answer=excluded.answer, solution=excluded.solution,
         steps_json=excluded.steps_json, trap=excluded.trap, content_hash=excluded.content_hash,
         active=1, updated_at=excluded.updated_at`,
      [
        it.id,
        it.source,
        it.source_ref,
        it.bank_question_id,
        it.render_mode,
        it.qtype,
        it.answer_mode,
        it.tier,
        it.pass_rate,
        it.stem,
        it.options_json,
        it.figure_svg,
        it.answer,
        it.solution,
        it.steps_json,
        it.trap,
        it.content_hash,
        now,
      ],
    ]);
    stmts.push(['DELETE FROM mastery_item_skills WHERE item_id = ?', [it.id]]);
  }
  if (!fixtureOnly && bankLinkedIds.length > 0) {
    const ph = bankLinkedIds.map(() => '?').join(',');
    stmts.push([
      `UPDATE mastery_items SET active = 0, updated_at = ? WHERE source = 'bank_809' AND id NOT IN (${ph})`,
      [now, ...bankLinkedIds],
    ]);
    stmts.push([
      `DELETE FROM mastery_item_skills WHERE item_id IN (SELECT id FROM mastery_items WHERE source = 'bank_809' AND active = 0)`,
      [],
    ]);
  }
  for (const link of itemSkills) {
    stmts.push([
      `INSERT INTO mastery_item_skills (item_id, skill_id, weight) VALUES (?, ?, ?)
       ON CONFLICT (item_id, skill_id) DO UPDATE SET weight=excluded.weight`,
      [link.item_id, link.skill_id, link.weight],
    ]);
  }

  // 3) students（DB 絕不存明碼 token；既有人員不重發除非 --rotate-all）
  const existingStudents = new Map(
    (await target.query('SELECT student_key, token_hash, token_version FROM mastery_students')).map((r) => [
      String(r.student_key),
      r,
    ]),
  );
  if (exportCardsDir && existingStudents.size > 0 && !flag('--rotate-all')) {
    fail('既有學生在 DB 不保存明碼，重新產卡請加上 --rotate-all（將會使舊 QR 失效）');
  }
  const studentCards = [];
  for (const stu of students) {
    const old = existingStudents.get(stu.student_key);
    const keepOld = old && !flag('--rotate-all');
    const passToken = keepOld ? '' : generatePassToken();
    const tokenHash = keepOld ? String(old.token_hash) : await sha256Hex(passToken);
    const ver = old ? (keepOld ? Number(old.token_version) : Number(old.token_version) + 1) : 1;

    const mappedClassId = classIdMap.get(stu.class_name) ?? '';
    stmts.push([
      `INSERT INTO mastery_students (student_key, owner_id, class_id, class_name, grade, seat, level, token_hash, token_version, active, created_at, rotated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT (student_key) DO UPDATE SET
         owner_id=excluded.owner_id,
         class_id=CASE WHEN excluded.class_id != '' THEN excluded.class_id ELSE mastery_students.class_id END,
         level=excluded.level, token_hash=excluded.token_hash,
         token_version=excluded.token_version, active=1, rotated_at=excluded.rotated_at`,
      [stu.student_key, ownerId, mappedClassId, stu.class_name, stu.grade, stu.seat, stu.level, tokenHash, ver, now, now],
    ]);
    if (passToken) studentCards.push({ ...stu, passToken, tokenVersion: ver });
  }

  // 4) evidence（冪等 INSERT OR IGNORE 以 seed ID 為鍵）
  for (const ev of evidence) {
    stmts.push([
      `INSERT OR IGNORE INTO mastery_evidence (id, student_key, source, source_ref, item_id, skill_id, is_correct, score_ratio, student_answer, hint_used, elapsed_ms, mistake_note, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      [
        ev.id,
        ev.student_key,
        ev.source,
        ev.sourceRef,
        ev.itemId,
        ev.skillId,
        ev.isCorrect,
        ev.scoreRatio,
        ev.studentAnswer,
        ev.mistakeNote,
        ev.recordedAt,
      ],
    ]);
  }

  // 5) states（僅寫入還沒有線上新紀錄的狀態，避免覆寫學生已練習的成果）
  for (const st of states) {
    stmts.push([
      `INSERT INTO mastery_states (student_key, skill_id, state, mastery_score, streak, attempts, corrects, consec_wrong, next_review_at, last_mistake_note, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (student_key, skill_id) DO NOTHING`,
      [
        st.student_key,
        st.skill_id,
        st.state,
        st.mastery_score,
        st.streak,
        st.attempts,
        st.corrects,
        st.consec_wrong,
        st.next_review_at,
        st.last_mistake_note,
        st.updated_at,
      ],
    ]);
  }

  // 6) packs
  for (const pk of packs) {
    stmts.push([
      `INSERT INTO mastery_packs (id, student_key, owner_id, title, origin_type, skill_ids_json, item_ids_json, note, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO NOTHING`,
      [pk.id, pk.student_key, ownerId, pk.title, pk.origin_type, pk.skill_ids_json, pk.item_ids_json, pk.note, pk.status, pk.created_at],
    ]);
  }

  await target.exec(stmts);
  console.log(`✓ 已寫入 D1（${mode}）：SQL ${stmts.length} 筆（含關聯 809 B3 題圖 ${bankLinkedCount} 題）`);

  if (exportCardsDir) {
    const outDir = path.resolve(root, exportCardsDir);
    mkdirSync(outDir, { recursive: true });
    // 無姓名 CSV 對照表
    const csvLines = ['\uFEFF班級,座號,學生編號,分層,版本,個人護照網址,任務包直達網址'];
    for (const c of studentCards) {
      const pkId = `pk-1204-${c.student_key}`;
      csvLines.push(
        `${c.class_name},${c.seat},${c.student_key},${c.level},v${c.tokenVersion},${baseUrl}/m/${c.passToken},${baseUrl}/m/${c.passToken}/pack/${pkId}`,
      );
    }
    writeFileSync(path.join(outDir, '護照連結對照表_無姓名.csv'), csvLines.join('\n'), 'utf8');

    // 分班產出 A4 可列印 HTML 護照卡（每頁 8 張名片大小，零姓名）
    for (const cls of [...new Set(studentCards.map((c) => c.class_name))]) {
      const list = studentCards.filter((c) => c.class_name === cls).sort((a, b) => a.seat - b.seat);
      const cardsHtml = [];
      for (const c of list) {
        const url = `${baseUrl}/m/${c.passToken}`;
        const qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 132 });
        cardsHtml.push(`<div class="card">
  <div class="meta">
    <span class="badge">${cls} 班</span>
    <span class="seat">${String(c.seat).padStart(2, '0')} 號</span>
    <span class="ver">v${c.tokenVersion}</span>
  </div>
  <div class="qr">${qrSvg}</div>
  <div class="desc">
    <strong>個人數學精熟護照</strong>
    <p>手機 / iPad 掃碼直達：看我的弱點紅綠燈、做變題練功、直接連視覺化複習！</p>
    <small>貼在課本封面，遺失請向老師補發作廢舊卡</small>
  </div>
</div>`);
      }
      const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${cls}班 個人精熟護照卡（零姓名）</title>
<style>
@page { size: A4 portrait; margin: 10mm; }
body { font-family: "Microsoft JhengHei", "PingFang TC", sans-serif; margin: 0; color: #16243b; }
.sheet { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6mm; }
.card { border: 1.5px dashed #94a3b8; border-radius: 10px; padding: 10px 12px; display: grid; grid-template-columns: 112px 1fr; grid-template-rows: auto 1fr; gap: 6px 10px; break-inside: avoid; height: 58mm; box-sizing: border-box; }
.meta { grid-column: 1 / -1; display: flex; align-items: baseline; gap: 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
.badge { background: #1e3a8a; color: #fff; font-weight: 700; padding: 2px 8px; border-radius: 999px; font-size: 13px; }
.seat { font-size: 20px; font-weight: 800; color: #0f172a; }
.ver { margin-left: auto; font-size: 11px; color: #64748b; }
.qr svg { width: 108px; height: 108px; display: block; }
.desc strong { font-size: 14px; display: block; margin-bottom: 4px; color: #0f766e; }
.desc p { margin: 0 0 6px; font-size: 11.5px; line-height: 1.45; color: #334155; }
.desc small { font-size: 10px; color: #64748b; }
@media print { .no-print { display: none; } }
</style></head><body>
<p class="no-print" style="margin:0 0 10px;font-size:13px;color:#475569;">${cls} 班個人精熟護照卡（共 ${list.length} 張，零姓名，請用 A4 直式列印並沿虛線裁切）｜目標網址：${baseUrl}</p>
<div class="sheet">${cardsHtml.join('\n')}</div></body></html>`;
      writeFileSync(path.join(outDir, `${cls}班_個人精熟護照卡.html`), html, 'utf8');
    }
    console.log(`✓ 已輸出無姓名護照卡與對照 CSV 至：${outDir}`);
  }
} finally {
  await target.close();
}
