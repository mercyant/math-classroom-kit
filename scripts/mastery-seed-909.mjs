#!/usr/bin/env node
// 九年級 909 班 B1–B4 個人化精熟護照增量匯入腳本（嚴格不動既有 806/815 與 G8 資料）
//
// 用法：
//   node scripts/mastery-seed-909.mjs --check
//   node scripts/mastery-seed-909.mjs --local [--persist-to <dir>] [--export-cards <dir>] [--base-url <url>]
//   node scripts/mastery-seed-909.mjs --remote --yes --base-url https://math-classroom-kit.mathruffian-teaching.workers.dev --export-cards "../考卷/20261210_九年級_B1-B4早自習診斷卷/個人精熟護照卡"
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
};
const persist = opt('--persist-to', '');
const exportCardsDir = opt('--export-cards', '');
const baseUrl = opt('--base-url', 'http://127.0.0.1:8787').replace(/\/+$/, '');
const ownerId = opt('--owner', 'teacher').trim() || 'teacher';
const classId = opt('--class-id', '').trim();
const DB_NAME = 'math-classroom-db';

const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};
const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');

/* ───────────── 載入與 production 共用的狀態機 ───────────── */
const buildDir = mkdtempSync(path.join(tmpdir(), 'mastery-seed-909-'));
let masteryMod;
try {
  await build({
    entryPoints: [path.join(root, 'worker/mastery.ts')],
    outdir: buildDir,
    bundle: true,
    platform: 'node',
    format: 'esm',
    outExtension: { '.js': '.mjs' },
    logLevel: 'silent',
  });
  masteryMod = await import(pathToFileURL(path.join(buildDir, 'mastery.mjs')).href);
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
const { computeNextMasteryState, generatePassToken, sha256Hex } = masteryMod;

/* ───────────── 1. 讀取 9 年級 B1–B4 技能樹 ───────────── */
const skillsPath = path.join(root, 'content/mastery/skills-g9-b1b4.json');
if (!existsSync(skillsPath)) fail(`找不到技能樹：${skillsPath}`);
const skills = JSON.parse(readFileSync(skillsPath, 'utf8'));
const skillSet = new Set(skills.map((s) => s.id));
const skillById = new Map(skills.map((s) => [s.id, s]));
if (skillSet.size !== skills.length || skills.length !== 20) fail(`skills-g9-b1b4.json 應有 20 個不重複技能，實為 ${skills.length}`);

function hintStepsFor(skillId, topic) {
  const tip = skillById.get(skillId)?.tip_md || '';
  return [
    `先圈出題目給的已知條件與要求的目標量（考點：${topic || 'B1–B4 複習'}）。`,
    ...(tip ? [tip] : []),
  ];
}

/* ───────────── 2. Q1–Q20 對應技能與 809 題庫映射規則 ───────────── */
const Q_TO_SKILL = {
  1: 'G9-B1-01',
  2: 'G9-B3-01',
  3: 'G9-B1-03',
  4: 'G9-B3-02',
  5: 'G9-B2-01',
  6: 'G9-B4-01',
  7: 'G9-B1-02',
  8: 'G9-B3-03',
  9: 'G9-B2-02',
  10: 'G9-B2-03',
  11: 'G9-B1-04',
  12: 'G9-B4-02',
  13: 'G9-B4-03',
  14: 'G9-B2-04',
  15: 'G9-B3-04',
  16: 'G9-B4-04',
  17: 'G9-B3-05',
  18: 'G9-B2-05',
  19: 'G9-B1-05',
  20: 'G9-B4-05',
};

function mapBankToG9Skill(book, chapter, section, topic, codes) {
  const b = String(book || '');
  const ch = String(chapter || '');
  const sec = String(section || '');
  const t = String(topic || '');
  const c = Array.isArray(codes) ? codes.join(',') : String(codes || '');

  if (b === 'B1') {
    if (ch.includes('第1章') || ch.includes('第2章')) {
      if (/科學記號|指數|乘方|10\^|微米|奈米/.test(t) || c.includes('N-7-7') || c.includes('N-7-8')) return 'G9-B1-02';
      if (/餘|不足|剩|分裝|週期|幾天|同餘|倍數應用|公倍數應用/.test(t) || (c.includes('N-7-2') && /應用|週期|同時|分|幾/.test(t))) return 'G9-B1-05';
      if (/質因數|標準分解|公因|公倍|因數|倍數/.test(t) || c.includes('N-7-2')) return 'G9-B1-03';
      return 'G9-B1-01';
    }
    if (ch.includes('第3章')) return 'G9-B1-04';
  }
  if (b === 'B2') {
    if (ch.includes('第1章')) return 'G9-B2-01';
    if (ch.includes('第2章')) return 'G9-B2-05';
    if (ch.includes('第3章')) return 'G9-B2-03';
    if (ch.includes('第4章')) return 'G9-B2-04';
    if (ch.includes('第5章') || c.includes('D-7')) return 'G9-B2-02';
  }
  if (b === 'B3') {
    if (ch.includes('第1章')) return 'G9-B3-02';
    if (ch.includes('第2章')) {
      if (/畢氏|直角三角形|斜邊|距離|摺疊|最短/.test(t) || c.includes('S-8-6') || c.includes('G-8-1')) return 'G9-B3-04';
      return 'G9-B3-01';
    }
    if (ch.includes('第3章')) return 'G9-B3-03';
    if (ch.includes('第4章')) return 'G9-B3-05';
    if (ch.includes('第5章')) return 'G9-B2-02';
  }
  if (b === 'B4') {
    if (ch.includes('第1章')) return 'G9-B4-01';
    if (ch.includes('第2章')) return 'G9-B4-03';
    if (ch.includes('第3章')) {
      if (/尺規|角平分|中垂線|作圖|全等|SAS|ASA|SSS|RHS|AAS/.test(t) || c.includes('S-8-12') || c.includes('S-8-5')) return 'G9-B4-04';
      return 'G9-B4-02';
    }
    if (ch.includes('第4章')) {
      if (/梯形|平行四邊形|菱形|正方形|長方形|箏形|面積/.test(t) || c.includes('S-8-9') || c.includes('S-8-10')) return 'G9-B4-05';
      return 'G9-B4-02';
    }
  }
  return null;
}

/* ───────────── 3. 讀取 909 班 12/10 紙本診斷實測資料 ───────────── */
const diagPath = path.join(projectRoot, '考卷/20261210_九年級_B1-B4早自習診斷卷/掃描與批改結果/909_1210/909_1210_作答與錯因資料庫.json');
const examMetaPath = path.join(projectRoot, '考卷/20261210_九年級_B1-B4早自習診斷卷/data/exam_data.json');
if (!existsSync(diagPath)) fail(`找不到 909 診斷資料庫：${diagPath}`);
if (!existsSync(examMetaPath)) fail(`找不到試卷結構：${examMetaPath}`);

const diagDb = JSON.parse(readFileSync(diagPath, 'utf8'));
const examMeta = JSON.parse(readFileSync(examMetaPath, 'utf8'));
const metaByQ = new Map(examMeta.items.map((it) => [Number(it.q), it]));
const TS_DIAG = Date.UTC(2026, 11, 10, 0, 30, 0);

const students = [];
const evidence = [];
const states = [];

for (const stu of diagDb.students) {
  const seatNo = Number(stu.seat_no);
  const studentKey = `115-909-${String(seatNo).padStart(2, '0')}`;
  const score = Number(stu.total_score);
  const level = score >= 80 ? 'L4' : score >= 60 ? 'L3' : score >= 40 ? 'L2' : 'L1';
  students.push({
    student_key: studentKey,
    class_name: '909',
    grade: 9,
    seat: seatNo,
    level,
    score,
    wrong_skills: [],
  });

  for (const qr of stu.questions) {
    const qn = Number(qr.q);
    const skillId = Q_TO_SKILL[qn];
    if (!skillId || !skillSet.has(skillId)) fail(`Q${qn} 無法映射技能`);
    const qm = metaByQ.get(qn);
    const isCorrect = qr.correct ? 1 : 0;
    const mistakeNote = isCorrect
      ? ''
      : `12/10 診斷卷第 ${qn} 題（${qm.topic}）選 ${qr.chosen || '空白'}（正解 ${qr.answer}）：${qr.mistake || '需補強'}`;
    const recordedAt = TS_DIAG + qn * 1000;
    evidence.push({
      id: `seed-${studentKey}-${evidence.length + 1}`,
      student_key: studentKey,
      source: 'paper_exam',
      sourceRef: `1210-B1B4-Q${qn}`,
      itemId: null,
      skillId,
      isCorrect,
      scoreRatio: isCorrect,
      studentAnswer: String(qr.chosen || ''),
      mistakeNote,
      recordedAt,
    });
    const st = computeNextMasteryState(null, { isCorrect: isCorrect === 1 }, recordedAt);
    st.lastMistakeNote = mistakeNote;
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
      updated_at: TS_DIAG + 30_000,
    });
    if (!isCorrect) {
      students[students.length - 1].wrong_skills.push({ q: qn, skillId, book: qr.book });
    }
  }
}

/* ───────────── 4. 離線／連線盤點 809 B1–B4 題庫 ───────────── */
const LABELS = ['A', 'B', 'C', 'D'];
function buildBankItems(bankRows) {
  const items = [];
  const itemSkills = [];
  const countBySkill = new Map(skills.map((s) => [s.id, 0]));

  for (const bq of bankRows) {
    if (String(bq.qtype || 'choice') !== 'choice') continue;
    const sid = mapBankToG9Skill(bq.book, bq.chapter, bq.section, bq.topic, bq.codes);
    if (!sid || !skillSet.has(sid)) continue;
    const tier = bq.difficulty === '難' ? 'adv' : bq.difficulty === '中' ? 'mid' : 'basic';
    const mid = `bq9-${bq.id}`;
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
      steps_json: JSON.stringify(hintStepsFor(sid, bq.topic || '會考 B1–B4 複習')),
      trap: String(bq.trap || ''),
      content_hash: String(bq.content_hash || sha256(mid)),
    });
    itemSkills.push({ item_id: mid, skill_id: sid, weight: 1.0, tier, pass_rate: bq.pass_rate });
    countBySkill.set(sid, (countBySkill.get(sid) || 0) + 1);
  }
  return { items, itemSkills, countBySkill };
}

function loadOfflineBankPreview() {
  const bankDir = path.join(projectRoot, '2026數學809/會考題庫/data');
  const rows = [];
  for (const fn of readdirSync(bankDir).sort()) {
    if (!/^questions_.*\.json$/.test(fn)) continue;
    const rawJson = JSON.parse(readFileSync(path.join(bankDir, fn), 'utf8'));
    const arr = Array.isArray(rawJson) ? rawJson : rawJson.questions || [];
    for (const q of arr) {
      const qt = q.qtype || q.type;
      if (['B1', 'B2', 'B3', 'B4'].includes(q.book) && qt === 'choice') {
        rows.push({
          id: q.id,
          book: q.book,
          chapter: q.chapter,
          section: q.section,
          topic: q.topic,
          codes: q.codes,
          difficulty: q.difficulty,
          pass_rate: q.pass_rate,
          answer: q.answer,
          solution: q.solution,
          trap: q.trap,
          qtype: qt,
        });
      }
    }
  }
  return rows;
}

if (mode === 'check') {
  const { items, countBySkill } = buildBankItems(loadOfflineBankPreview());
  const emptySkills = [...countBySkill.entries()].filter(([, cnt]) => cnt === 0).map(([id]) => id);
  console.log(`✓ 909 離線盤點完成：技能 ${skills.length} 個｜對應 B1–B4 會考題 ${items.length} 題｜學生 ${students.length} 人｜證據 ${evidence.length} 筆｜初始狀態 ${states.length} 筆`);
  console.log('各技能題數分布：', Object.fromEntries(countBySkill));
  if (emptySkills.length > 0) fail(`以下技能題數為 0：${emptySkills.join(', ')}`);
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
      const dir = mkdtempSync(path.join(tmpdir(), 'mastery-seed-909-sql-'));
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
  const bankRows = await target.query(
    "SELECT id, book, chapter, section, topic, codes, difficulty, pass_rate, answer, solution, trap, content_hash FROM bank_questions WHERE active = 1 AND qtype = 'choice' AND book IN ('B1','B2','B3','B4')",
  );
  const { items, itemSkills, countBySkill } = buildBankItems(bankRows);
  const emptySkills = [...countBySkill.entries()].filter(([, cnt]) => cnt === 0).map(([id]) => id);
  if (emptySkills.length > 0) fail(`遠端 D1 映射後仍有 0 題技能：${emptySkills.join(', ')}`);

  // 為 909 班 25 人建立專屬任務包 pk-1210-<student_key>
  const packs = [];
  for (const stu of students) {
    // B3/B2 錯題優先排在前面，每生挑 5~8 題
    const priorityBook = { B3: 0, B2: 1, B1: 2, B4: 3 };
    const sortedWrongs = [...stu.wrong_skills].sort((a, b) => (priorityBook[a.book] ?? 9) - (priorityBook[b.book] ?? 9));
    let targetSkillIds = [...new Set(sortedWrongs.map((w) => w.skillId))];
    if (targetSkillIds.length === 0) {
      targetSkillIds = ['G9-B3-05', 'G9-B4-05', 'G9-B2-05'];
    }
    const targetCount = stu.level === 'L1' ? 5 : stu.level === 'L4' ? 6 : 6;
    const pickedItems = [];
    for (const sid of targetSkillIds) {
      const cands = itemSkills
        .filter((l) => l.skill_id === sid && !pickedItems.includes(l.item_id))
        .sort((a, b) => {
          if (stu.level === 'L4') return (a.tier === 'adv' ? 0 : 1) - (b.tier === 'adv' ? 0 : 1);
          if (stu.level === 'L1') return (a.tier === 'basic' ? 0 : 1) - (b.tier === 'basic' ? 0 : 1);
          return (a.tier === 'mid' ? 0 : 1) - (b.tier === 'mid' ? 0 : 1);
        });
      if (cands.length > 0) pickedItems.push(cands[0].item_id);
      if (pickedItems.length >= targetCount) break;
    }
    // 若錯題少於 5 題，從弱項技能再補第 2 題不同會考題
    if (pickedItems.length < targetCount) {
      for (const sid of targetSkillIds) {
        const cands = itemSkills.filter((l) => l.skill_id === sid && !pickedItems.includes(l.item_id));
        for (const c of cands) {
          pickedItems.push(c.item_id);
          if (pickedItems.length >= targetCount) break;
        }
        if (pickedItems.length >= targetCount) break;
      }
    }

    packs.push({
      id: `pk-1210-${stu.student_key}`,
      student_key: stu.student_key,
      title: '12/10 B1–B4 早自習診斷補強任務包',
      origin_type: 'paper_followup',
      skill_ids_json: JSON.stringify(targetSkillIds.slice(0, 6)),
      item_ids_json: JSON.stringify(pickedItems),
      note: `12/10 診斷 ${stu.score} 分（${stu.level}）｜已依個人 B1–B4 錯題配對會考類題`,
      status: 'open',
      created_at: TS_DIAG + 60_000,
    });
  }

  const stmts = [];
  // 1) skills (grade=9)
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

  // 2) bq9-* items & item_skills（僅處理 bq9-*，絕不動 8 年級 bq-*）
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
  for (const link of itemSkills) {
    stmts.push([
      `INSERT INTO mastery_item_skills (item_id, skill_id, weight) VALUES (?, ?, ?)
       ON CONFLICT (item_id, skill_id) DO UPDATE SET weight=excluded.weight`,
      [link.item_id, link.skill_id, link.weight],
    ]);
  }

  // 3) 909 班學生（僅檢查 class_name = '909'）
  const existing909 = new Map(
    (await target.query("SELECT student_key, token_hash, token_version FROM mastery_students WHERE class_name = '909'")).map((r) => [
      String(r.student_key),
      r,
    ]),
  );
  if (exportCardsDir && existing909.size > 0 && !flag('--rotate-all')) {
    fail('909 班已有學生資料且 DB 不存明碼 token；若要重發護照卡請加 --rotate-all');
  }
  const studentCards = [];
  for (const stu of students) {
    const old = existing909.get(stu.student_key);
    const keepOld = old && !flag('--rotate-all');
    const passToken = keepOld ? '' : generatePassToken();
    const tokenHash = keepOld ? String(old.token_hash) : await sha256Hex(passToken);
    const ver = old ? (keepOld ? Number(old.token_version) : Number(old.token_version) + 1) : 1;

    stmts.push([
      `INSERT INTO mastery_students (student_key, owner_id, class_id, class_name, grade, seat, level, token_hash, token_version, active, created_at, rotated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT (student_key) DO UPDATE SET
         owner_id=excluded.owner_id,
         class_id=CASE WHEN excluded.class_id != '' THEN excluded.class_id ELSE mastery_students.class_id END,
         grade=excluded.grade,
         level=excluded.level, token_hash=excluded.token_hash,
         token_version=excluded.token_version, active=1, rotated_at=excluded.rotated_at`,
      [stu.student_key, ownerId, classId, stu.class_name, stu.grade, stu.seat, stu.level, tokenHash, ver, now, now],
    ]);
    if (passToken) studentCards.push({ ...stu, passToken, tokenVersion: ver });
  }

  // 4) evidence（冪等 INSERT OR IGNORE）
  for (const ev of evidence) {
    stmts.push([
      `INSERT OR IGNORE INTO mastery_evidence (id, student_key, source, source_ref, item_id, skill_id, is_correct, score_ratio, student_answer, hint_used, elapsed_ms, mistake_note, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      [ev.id, ev.student_key, ev.source, ev.sourceRef, ev.itemId, ev.skillId, ev.isCorrect, ev.scoreRatio, ev.studentAnswer, ev.mistakeNote, ev.recordedAt],
    ]);
  }

  // 5) states
  for (const st of states) {
    stmts.push([
      `INSERT INTO mastery_states (student_key, skill_id, state, mastery_score, streak, attempts, corrects, consec_wrong, next_review_at, last_mistake_note, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (student_key, skill_id) DO NOTHING`,
      [st.student_key, st.skill_id, st.state, st.mastery_score, st.streak, st.attempts, st.corrects, st.consec_wrong, st.next_review_at, st.last_mistake_note, st.updated_at],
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
  console.log(`✓ 已增量寫入 D1（${mode}）：SQL ${stmts.length} 筆（909 技能 20 個、B1–B4 會考題 ${items.length} 題、學生 ${students.length} 人、證據 ${evidence.length} 筆、任務包 ${packs.length} 份）`);

  if (exportCardsDir && studentCards.length > 0) {
    const outDir = path.resolve(root, exportCardsDir);
    mkdirSync(outDir, { recursive: true });
    const csvLines = ['\uFEFF班級,座號,學生編號,分層,診斷卷得分,版本,個人護照網址,任務包直達網址'];
    const sortedCards = [...studentCards].sort((a, b) => a.seat - b.seat);
    for (const c of sortedCards) {
      const pkId = `pk-1210-${c.student_key}`;
      csvLines.push(
        `${c.class_name},${c.seat},${c.student_key},${c.level},${c.score},v${c.tokenVersion},${baseUrl}/m/${c.passToken},${baseUrl}/m/${c.passToken}/pack/${pkId}`,
      );
    }
    writeFileSync(path.join(outDir, '909班_護照連結對照表_無姓名.csv'), csvLines.join('\n'), 'utf8');

    const cardsHtml = [];
    for (const c of sortedCards) {
      const url = `${baseUrl}/m/${c.passToken}`;
      const qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 132 });
      cardsHtml.push(`<div class="card">
  <div class="meta">
    <span class="badge">909 班</span>
    <span class="seat">${String(c.seat).padStart(2, '0')} 號</span>
    <span class="ver">B1–B4 複習 · v${c.tokenVersion}</span>
  </div>
  <div class="qr">${qrSvg}</div>
  <div class="desc">
    <strong>個人數學精熟護照（12/10診斷）</strong>
    <p>iPad / 手機掃碼直達：看你的 B1–B4 紅綠燈，立即做專屬會考類題任務包！</p>
    <small>僅限本人使用，遺失請向老師補發作廢舊卡</small>
  </div>
</div>`);
    }
    const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>909班 個人精熟護照卡（零姓名）</title>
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
.desc strong { font-size: 13.5px; display: block; margin-bottom: 4px; color: #0f766e; }
.desc p { margin: 0 0 6px; font-size: 11.5px; line-height: 1.45; color: #334155; }
.desc small { font-size: 10px; color: #64748b; }
@media print { .no-print { display: none; } }
</style></head><body>
<p class="no-print" style="margin:0 0 10px;font-size:13px;color:#475569;">909 班個人精熟護照卡（共 ${sortedCards.length} 張，零姓名，請用 A4 直式列印並沿虛線裁切）｜目標網址：${baseUrl}</p>
<div class="sheet">${cardsHtml.join('\n')}</div></body></html>`;
    writeFileSync(path.join(outDir, '909班_個人精熟護照卡.html'), html, 'utf8');
    console.log(`✓ 已輸出 909 班無姓名護照卡與對照 CSV 至：${outDir}`);
  }
} finally {
  await target.close();
}
