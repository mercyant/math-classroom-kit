// 個人化線上精熟評量後端（worker/mastery.ts）：用 node:sqlite 模擬 D1，跑 0001–0004 migrations。
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const dir = await mkdtemp(join(tmpdir(), 'mastery-test-'));
test.after(() => rm(dir, { recursive: true, force: true }));
await build({
  entryPoints: [resolve('worker/mastery.ts')],
  outdir: dir,
  bundle: true,
  platform: 'node',
  format: 'esm',
  outExtension: { '.js': '.mjs' },
  logLevel: 'silent',
});
const { handleMastery, sha256Hex, computeNextMasteryState, gradeMasteryAnswer } = await import(
  pathToFileURL(join(dir, 'mastery.mjs')).href
);

function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const f of ['0001_practice.sql', '0002_practice_question_hash.sql', '0003_practice_pass_rate.sql', '0004_mastery.sql', '0005_mastery_claim_token.sql']) {
    db.exec(readFileSync(`migrations/${f}`, 'utf8'));
  }
  const stmt = (sql, params = []) => ({
    sql,
    bind: (...v) => stmt(sql, v),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...params).changes) } }),
    _exec: () => ({ meta: { changes: Number(db.prepare(sql).run(...params).changes) } }),
  });
  return {
    raw: db,
    prepare: (sql) => stmt(sql),
    async batch(list) {
      db.exec('BEGIN');
      try {
        const out = list.map((s) => s._exec());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

async function seedFixture() {
  const db = d1();
  const now = Date.UTC(2026, 11, 7, 6, 0, 0);
  const insBq = db.raw.prepare(
    "INSERT INTO bank_questions (id, source, source_set, year, num, book, chapter, topic, perf, codes, difficulty, pass_rate, empirical_difficulty, qtype, stem, options, answer, solution, steps, trap, image_key, image_hash, content_hash, updated_at) VALUES (?, '會考', '115', 115, 1, 'B3', '2-2', '根式', '[]', '[]', '中', 0.42, '', 'choice', '圖題', '[\"A\",\"B\",\"C\",\"D\"]', 'B', '解析B', '[\"先算\"]', '', ?, 'imghash', 'chash', 0)",
  );
  insBq.run('115-01', 'default/bank/115-01.png');
  insBq.run('115-99-unlinked', 'default/bank/115-99.png');

  const insSk = db.raw.prepare(
    'INSERT INTO mastery_skills (id, grade, book, chapter, section, name, curriculum_codes, prereq_ids, tip_md, study_links_json, sort_order, active, updated_at) VALUES (?, 8, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
  );
  insSk.run(
    'S-RAD',
    'B3',
    '第2章',
    '2-2',
    '根式化簡',
    '["N-8-1"]',
    '[]',
    '先把平方因數提出根號外！',
    '[{"label":"互動教材","url":"https://kwmath-115-g8-interactive.pages.dev/","kind":"interactive"}]',
    1,
    now,
  );
  insSk.run('S-PYTH', 'B3', '第2章', '2-3', '畢氏定理', '["S-8-6"]', '["S-RAD"]', '斜邊最大：$a^2+b^2=c^2$', '[]', 2, now);

  const insIt = db.raw.prepare(
    'INSERT INTO mastery_items (id, source, source_ref, bank_question_id, render_mode, qtype, answer_mode, tier, pass_rate, stem, options_json, figure_svg, answer, solution, steps_json, trap, content_hash, active, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
  );
  insIt.run('it-c1', 'quiz', 'q1', null, 'latex', 'choice', 'choice', 'basic', null, '$1+1=$？', '["$1$","$2$","$3$","$4$"]', '', 'B', '詳解：$1+1=2$', '["考點：加法"]', '陷阱1', 'h1', now);
  insIt.run('it-c2', 'quiz', 'q2', null, 'latex', 'choice', 'choice', 'basic', null, '$2+3=$？', '["$4$","$5$","$6$","$7$"]', '', 'B', '詳解：$2+3=5$', '["考點：加法"]', '', 'h2', now);
  insIt.run('it-c3', 'custom_review', 'q3', null, 'latex', 'choice', 'choice', 'mid', null, '$3\\times 4=$？', '["$10$","$11$","$12$","$13$"]', '', 'C', '詳解：$12$', '["考點：乘法"]', '', 'h3', now);
  insIt.run('it-rad', 'homework', 'h1', null, 'latex', 'numeric', 'radical', 'mid', null, '化簡 $\\sqrt{12}$', '[]', '', '2√3', '$\\sqrt{12}=\\sqrt{4\\times 3}=2\\sqrt{3}$', '["拆出完全平方數 4"]', '不要寫成小數', 'h4', now);
  insIt.run('it-num', 'homework', 'h2', null, 'latex', 'numeric', 'number', 'adv', 0.4, '求 $\\frac{3}{4}$ 的值', '[]', '', '3/4', '$3\\div 4=0.75$', '["維持分數或小數皆可"]', '', 'h5', now);
  insIt.run('it-img', 'bank_809', '115-01', '115-01', 'bank_image', 'choice', 'choice', 'adv', 0.42, '', '["A","B","C","D"]', '', 'B', '會考詳解', '["先看圖"]', '', 'h6', now);
  insIt.run('it-pyth', 'quiz', 'p1', null, 'latex', 'choice', 'choice', 'basic', null, '直角三角形兩股 3, 4，斜邊？', '["5","6","7","8"]', '', 'A', '$3^2+4^2=5^2$', '["套用畢氏定理"]', '', 'h7', now);

  const insLink = db.raw.prepare('INSERT INTO mastery_item_skills (item_id, skill_id, weight) VALUES (?, ?, 1.0)');
  for (const id of ['it-c1', 'it-c2', 'it-c3', 'it-rad', 'it-num', 'it-img']) insLink.run(id, 'S-RAD');
  insLink.run('it-pyth', 'S-PYTH');

  // DB 僅存 token_hash，不存明碼 pass_token
  const token = 'demo-token-815-01-abcdef123456';
  const thash = await sha256Hex(token);
  db.raw
    .prepare(
      "INSERT INTO mastery_students (student_key, owner_id, class_id, class_name, grade, seat, level, token_hash, token_version, active, created_at, rotated_at) VALUES ('115-815-01', 't1', 'c815', '815', 8, 1, 'L1', ?, 1, 1, ?, ?)",
    )
    .run(thash, now, now);
  db.raw
    .prepare(
      "INSERT INTO mastery_states (student_key, skill_id, state, mastery_score, streak, attempts, corrects, consec_wrong, next_review_at, last_mistake_note, updated_at) VALUES ('115-815-01', 'S-RAD', 'struggling', 15, 0, 2, 0, 1, NULL, '二段錯題', ?)",
    )
    .run(now);
  db.raw
    .prepare(
      "INSERT INTO mastery_packs (id, student_key, owner_id, title, origin_type, skill_ids_json, item_ids_json, note, status, created_at) VALUES ('pk-1', '115-815-01', 't1', '補救包', 'paper_followup', '[\"S-RAD\"]', '[\"it-c1\",\"it-rad\"]', '先寫兩題', 'open', ?)",
    )
    .run(now);

  const r2 = new Map([
    ['default/bank/115-01.png', 'png-allowed'],
    ['default/bank/115-99.png', 'png-forbidden'],
  ]);
  const PHOTOS = {
    async get(k) {
      return r2.has(k)
        ? { arrayBuffer: async () => new TextEncoder().encode(r2.get(k)).buffer, httpMetadata: { contentType: 'image/png' } }
        : null;
    },
  };
  const who = {
    teacher: {
      user: { id: 't1', role: 'teacher', name: '老師' },
      classes: [
        { id: 'c815', name: '815', seats: 32 },
        { id: 'c806', name: '806', seats: 2 },
      ],
    },
    teacherDup806: {
      user: { id: 't1', role: 'teacher', name: '老師' },
      classes: [
        { id: 'c815', name: '815', seats: 32 },
        { id: 'c806b', name: '806', seats: 2 },
      ],
    },
    otherTeacher: { user: { id: 't2', role: 'teacher', name: '其他老師' }, classes: [{ id: 'c999', name: '999', seats: 30 }] },
    s1NoCode: {
      user: { id: 's1', role: 'student', name: '1號', classId: 'c815', seat: 1 },
      classroom: { id: 'c815', name: '815', seats: 32, requireCode: false },
    },
    s1WithCode: {
      user: { id: 's1', role: 'student', name: '1號', classId: 'c815', seat: 1 },
      classroom: { id: 'c815', name: '815', seats: 32, requireCode: true },
    },
    s806WithCode: {
      user: { id: 's806-1', role: 'student', name: '1號', classId: 'c806', seat: 1 },
      classroom: { id: 'c806', name: '806', seats: 2, requireCode: true },
    },
  };
  let clock = now;
  return {
    db,
    token,
    get now() {
      return clock;
    },
    tick(ms) {
      clock += ms;
    },
    async call(as, path, method = 'GET', body) {
      const headers = { Origin: 'http://localhost' };
      if (method !== 'GET' && method !== 'DELETE') headers['Content-Type'] = 'application/json';
      const res = await handleMastery(
        new Request(`http://localhost/api/mastery${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
        { env: { DB: db, PHOTOS }, whoami: async () => (as ? who[as] : null), now: () => clock },
      );
      const ct = res.headers.get('Content-Type') || '';
      return { status: res.status, headers: res.headers, body: ct.includes('json') ? await res.json() : await res.text() };
    },
  };
}

test('Token 免登入總覽、答案保密與 /me 個人識別碼門檻', async () => {
  const f = await seedFixture();
  assert.equal((await f.call(null, '/p/wrong-token-12345/overview')).status, 404);

  const ov = await f.call(null, `/p/${f.token}/overview`);
  assert.equal(ov.status, 200);
  assert.equal(ov.body.student.className, '815');
  assert.equal(ov.body.summary.struggling, 1);

  const next = await f.call(null, `/p/${f.token}/next?skillId=S-RAD`);
  assert.equal(next.status, 200);
  assert.ok(next.body.item.deliveryId, '須回傳 deliveryId');
  assert.equal('answer' in next.body.item, false, '不可洩漏正解');
  assert.equal('solution' in next.body.item, false, '不可洩漏詳解');
  assert.equal('steps' in next.body.item, false, '不可洩漏步驟');
  assert.equal('trap' in next.body.item, false, '不可洩漏易錯提醒');

  // 未開啟 requireCode 的班級絕不可直接透過座號領取護照
  const meBlocked = await f.call('s1NoCode', '/me');
  assert.equal(meBlocked.status, 200);
  assert.equal(meBlocked.body.linked, false);
  assert.equal(meBlocked.body.requiresCode, true);
  assert.equal((await f.call('s1NoCode', '/me/overview')).status, 403);

  // 開啟 requireCode 後可直接使用 /me/*（且不回傳任何明碼 token）
  const meOk = await f.call('s1WithCode', '/me');
  assert.equal(meOk.status, 200);
  assert.equal(meOk.body.linked, true);
  assert.equal('passPath' in meOk.body, false);
  assert.equal((await f.call('s1WithCode', '/me/overview')).status, 200);
});

test('最小權限讀圖：限已納入精熟題庫的 809 題圖', async () => {
  const f = await seedFixture();
  const okImg = await f.call(null, `/images/115-01?t=${f.token}`);
  assert.equal(okImg.status, 200);
  assert.equal(okImg.body, 'png-allowed');
  assert.equal(okImg.headers.get('Cache-Control'), 'private, no-store');

  assert.equal((await f.call(null, `/images/115-99-unlinked?t=${f.token}`)).status, 403);
  assert.equal((await f.call('s1NoCode', '/images/115-01')).status, 403);
  assert.equal((await f.call('s1WithCode', '/images/115-01')).status, 200);
});

test('派題綁定、防重送原子鎖、算式字元白名單、5秒防猜與連錯介入', async () => {
  const f = await seedFixture();

  // 1) 取得第一題（應為 it-c1）
  const n1 = await f.call(null, `/p/${f.token}/next?skillId=S-RAD`);
  const d1 = n1.body.item.deliveryId;
  assert.equal(n1.body.item.itemId, 'it-c1');

  // 2) 偷換別題或別技能必須擋下 (400)
  const spoof = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: d1,
    itemId: 'it-pyth',
    skillId: 'S-PYTH',
    answer: 'A',
  });
  assert.equal(spoof.status, 400);

  // 3) 伺服器計算經過時間：1.2 秒後錯答觸發 fastGuessHint + 連錯 2 題介入
  f.tick(1200);
  const fastErr = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: d1,
    itemId: 'it-c1',
    skillId: 'S-RAD',
    answer: 'A',
  });
  assert.equal(fastErr.status, 200);
  assert.equal(fastErr.body.isCorrect, false);
  assert.equal(fastErr.body.fastGuessHint, true);
  assert.ok(fastErr.body.intervention);

  // 4) 重送同一 deliveryId 必須回 409 Conflict（原子鎖防雙重計分）
  const replay = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: d1,
    itemId: 'it-c1',
    skillId: 'S-RAD',
    answer: 'B',
  });
  assert.equal(replay.status, 409);

  // 5) 測試根式填空題（透過 packId 取得 it-rad）
  const np1 = await f.call(null, `/p/${f.token}/next?packId=pk-1`);
  assert.equal(np1.body.item.itemId, 'it-c1');
  f.tick(8000);
  const c1Ok = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: np1.body.item.deliveryId,
    itemId: 'it-c1',
    skillId: 'S-RAD',
    packId: 'pk-1',
    answer: 'B',
  });
  assert.equal(c1Ok.status, 200);
  assert.equal(c1Ok.body.streak, 1);

  const np2 = await f.call(null, `/p/${f.token}/next?packId=pk-1`);
  assert.equal(np2.body.item.itemId, 'it-rad');
  const dRad = np2.body.item.deliveryId;

  // 數值輸入禁止任意非數學文字（防姓名／個資寫入 DB）
  const badText = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: dRad,
    itemId: 'it-rad',
    skillId: 'S-RAD',
    packId: 'pk-1',
    answer: '王小明不會寫',
  });
  assert.equal(badText.status, 400);

  // 未化簡 √12 → needsSimplify=true 且不鎖死 deliveryId，學生可修正後重送
  const unsimplified = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: dRad,
    itemId: 'it-rad',
    skillId: 'S-RAD',
    packId: 'pk-1',
    answer: '√12',
  });
  assert.equal(unsimplified.status, 200);
  assert.equal(unsimplified.body.needsSimplify, true);

  // 點逐步提示 → 伺服器端記錄 hint_count=1（不信任前端偽造 hintUsed=false）
  const hint = await f.call(null, `/p/${f.token}/hint`, 'POST', { deliveryId: dRad, itemId: 'it-rad' });
  assert.equal(hint.status, 200);
  f.tick(9000);
  const radOk = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: dRad,
    itemId: 'it-rad',
    skillId: 'S-RAD',
    packId: 'pk-1',
    answer: '2√3',
  });
  assert.equal(radOk.status, 200);
  assert.equal(radOk.body.isCorrect, true);
  assert.equal(radOk.body.packCompleted, true);
  assert.equal(radOk.body.streak, 1, '伺服器端 hint_count>0 不得累計無提示連對（應維持 1，不得升為 2）');
  assert.equal(radOk.body.newState, 'familiar', '看提示答對不得越級升級為熟練');
});

test('跨師隔離、證據匯入去重、全班重發護照卡與權限檢查', async () => {
  const f = await seedFixture();
  assert.equal((await f.call(null, '/teacher/overview')).status, 401);
  assert.equal((await f.call('s1WithCode', '/teacher/overview')).status, 403);

  // t2 看不到 t1 的 815 學生，也無法對 t1 學生重發或匯入
  const ov2 = await f.call('otherTeacher', '/teacher/overview');
  assert.equal(ov2.status, 200);
  assert.equal(ov2.body.students.length, 0);
  assert.equal((await f.call('otherTeacher', '/teacher/student/115-815-01')).status, 404);
  assert.equal((await f.call('otherTeacher', '/teacher/students/115-815-01/rotate', 'POST', {})).status, 404);
  assert.equal(
    (
      await f.call('otherTeacher', '/teacher/import-evidence', 'POST', {
        records: [{ studentKey: '115-815-01', skillId: 'S-RAD', source: 'paper_exam', sourceRef: 'x1', isCorrect: true }],
      })
    ).status,
    403,
  );

  // t1 匯入相同 sourceRef 兩次：第二次應去重不重複推進狀態
  const imp1 = await f.call('teacher', '/teacher/import-evidence', 'POST', {
    records: [{ studentKey: '115-815-01', skillId: 'S-RAD', source: 'paper_exam', sourceRef: 'exam-dedup-1', isCorrect: true }],
  });
  assert.equal(imp1.body.imported, 1);
  const imp2 = await f.call('teacher', '/teacher/import-evidence', 'POST', {
    records: [{ studentKey: '115-815-01', skillId: 'S-RAD', source: 'paper_exam', sourceRef: 'exam-dedup-1', isCorrect: true }],
  });
  assert.equal(imp2.body.imported, 0);
  assert.equal(imp2.body.skippedDuplicates, 1);

  // 全班重發護照卡 → 產生新版本，舊卡失效
  const issued = await f.call('teacher', '/teacher/cards/issue', 'POST', { className: '815' });
  assert.equal(issued.status, 200);
  assert.equal(issued.body.cards.length, 1);
  assert.equal(issued.body.cards[0].tokenVersion, 2);
  assert.equal((await f.call(null, `/p/${f.token}/overview`)).status, 404);
  assert.equal((await f.call(null, `/p/${issued.body.cards[0].passToken}/overview`)).status, 200);
});

test('狀態機純函式：高分生看提示答對不降分、0 分合法', () => {
  const t0 = 1_700_000_000_000;
  const high = computeNextMasteryState({ state: 'proficient', masteryScore: 90, streak: 3, attempts: 4, corrects: 4, consecWrong: 0, nextReviewAt: t0 + 1000 }, { isCorrect: true, hintUsed: true }, t0);
  assert.equal(high.masteryScore, 90, '高分生看提示答對不可倒扣成 75');
  assert.equal(gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'number', answer: '0' }, '0').isCorrect, true);
});

test('provision 強制自有班級與無損重綁既有未綁定護照', async () => {
  const f = await seedFixture();
  const tok806 = 'token-806-01-preserve-abcdef0123';
  const hash806 = await sha256Hex(tok806);
  f.db.raw
    .prepare(
      "INSERT INTO mastery_students (student_key, owner_id, class_id, class_name, grade, seat, level, token_hash, token_version, active, created_at, rotated_at) VALUES ('115-806-01', 't1', '', '806', 8, 1, 'L2', ?, 1, 1, ?, ?)",
    )
    .run(hash806, f.now, f.now);
  f.db.raw
    .prepare(
      "INSERT INTO mastery_states (student_key, skill_id, state, mastery_score, streak, attempts, corrects, consec_wrong, next_review_at, last_mistake_note, updated_at) VALUES ('115-806-01', 'S-RAD', 'familiar', 55, 2, 3, 2, 0, NULL, '', ?)",
    )
    .run(f.now);

  // 未重綁前，class_id='' 無法從等待室進入 /me
  assert.equal((await f.call('s806WithCode', '/me')).body.linked, false);

  // 非自有班級或跨師搶佔一律回 403
  assert.equal(
    (await f.call('teacher', '/teacher/students/provision', 'POST', { className: '998', seats: [1] })).status,
    403,
  );
  assert.equal(
    (await f.call('otherTeacher', '/teacher/students/provision', 'POST', { classId: 'c806', className: '806', seats: [1] })).status,
    403,
  );

  // 教師重綁 806：保留既有 1 號 token 與 55 分進度，只新建 2 號
  const prov = await f.call('teacher', '/teacher/students/provision', 'POST', {
    classId: 'c806',
    className: '806',
    grade: 8,
    seats: [1, 2],
  });
  assert.equal(prov.status, 200);
  assert.equal(prov.body.rebound, 1);
  assert.equal(prov.body.created, 1);
  assert.equal(prov.body.cards.length, 1);
  assert.equal(prov.body.cards[0].seat, 2);

  // 原 QR 仍有效且 /me 已串通，原有分數保留 55
  const byToken = await f.call(null, `/p/${tok806}/overview`);
  assert.equal(byToken.status, 200);
  assert.equal(byToken.body.skills.find((s) => s.id === 'S-RAD').masteryScore, 55);
  const byMe = await f.call('s806WithCode', '/me');
  assert.equal(byMe.body.linked, true);
  assert.equal(byMe.body.className, '806');
});

test('併發交卷單交易 CAS 重試不漏計、交卷前不洩口訣、交卷後禁止領提示', async () => {
  const f = await seedFixture();
  f.db.raw.prepare("UPDATE mastery_states SET consec_wrong = 2 WHERE student_key = '115-815-01' AND skill_id = 'S-RAD'").run();

  const d1 = await f.call(null, `/p/${f.token}/next?skillId=S-RAD`);
  assert.equal(d1.status, 200);
  assert.ok(d1.body.item.intervention, '連錯>=2 派題應提供先備與自學救急站');
  assert.equal(d1.body.item.intervention.tipMd, '', '交卷前不得把提示口訣直接顯示於救急站');

  const d2 = await f.call(null, `/p/${f.token}/next?skillId=S-RAD&exclude=${d1.body.item.itemId}`);
  assert.equal(d2.status, 200);
  assert.notEqual(d1.body.item.deliveryId, d2.body.item.deliveryId);

  f.tick(8000);
  const [r1, r2] = await Promise.all([
    f.call(null, `/p/${f.token}/answer`, 'POST', {
      deliveryId: d1.body.item.deliveryId,
      itemId: d1.body.item.itemId,
      skillId: 'S-RAD',
      answer: d1.body.item.itemId === 'it-c3' ? 'C' : 'B',
    }),
    f.call(null, `/p/${f.token}/answer`, 'POST', {
      deliveryId: d2.body.item.deliveryId,
      itemId: d2.body.item.itemId,
      skillId: 'S-RAD',
      answer: d2.body.item.itemId === 'it-c3' ? 'C' : 'B',
    }),
  ]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);

  const ov = await f.call(null, `/p/${f.token}/overview`);
  const sRad = ov.body.skills.find((s) => s.id === 'S-RAD');
  assert.equal(sRad.attempts, 4, '初始 2 次加上併發兩題應剛好為 4 次，不得發生遺失更新');
  assert.equal(sRad.corrects, 2);

  // 已交卷的派題不能再領提示
  const lateHint = await f.call(null, `/p/${f.token}/hint`, 'POST', {
    deliveryId: d1.body.item.deliveryId,
    itemId: d1.body.item.itemId,
  });
  assert.equal(lateHint.status, 409);
});

test('證據匯入必帶穩定 sourceRef 與單批原子去重', async () => {
  const f = await seedFixture();
  assert.equal(
    (
      await f.call('teacher', '/teacher/import-evidence', 'POST', {
        records: [{ studentKey: '115-815-01', skillId: 'S-RAD', source: 'paper_exam', isCorrect: true }],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.call('teacher', '/teacher/import-evidence', 'POST', {
        records: [{ studentKey: '115-815-01', skillId: 'NO-SUCH-SKILL', source: 'paper_exam', sourceRef: 'ref-bad', isCorrect: true }],
      })
    ).status,
    400,
  );

  // 同批內重複 + 併發重複都只能記入 1 筆
  const [c1, c2] = await Promise.all([
    f.call('teacher', '/teacher/import-evidence', 'POST', {
      records: [
        { studentKey: '115-815-01', skillId: 'S-RAD', source: 'paper_exam', sourceRef: 'atomic-ref-1', isCorrect: true },
        { studentKey: '115-815-01', skillId: 'S-RAD', source: 'paper_exam', sourceRef: 'atomic-ref-1', isCorrect: true },
      ],
    }),
    f.call('teacher', '/teacher/import-evidence', 'POST', {
      records: [{ studentKey: '115-815-01', skillId: 'S-RAD', source: 'paper_exam', sourceRef: 'atomic-ref-1', isCorrect: true }],
    }),
  ]);
  assert.equal(c1.status, 200);
  assert.equal(c2.status, 200);
  assert.equal(c1.body.imported + c2.body.imported, 1);

  const st = await f.call(null, `/p/${f.token}/overview`);
  assert.equal(st.body.skills.find((s) => s.id === 'S-RAD').attempts, 3);
});

test('任務包進度隔離每日練習、完成後鎖定 409、作答語法與變數白名單', async () => {
  const f = await seedFixture();

  // 先從每日練習答對 it-c1，任務包 pk-1 進度仍應為 0/2
  const dailyNext = await f.call(null, `/p/${f.token}/next?skillId=S-RAD`);
  assert.equal(dailyNext.body.item.itemId, 'it-c1');
  f.tick(7000);
  await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: dailyNext.body.item.deliveryId,
    itemId: 'it-c1',
    skillId: 'S-RAD',
    answer: 'B',
  });
  const ovMid = await f.call(null, `/p/${f.token}/overview`);
  assert.equal(ovMid.body.packs[0].completedItemIds.length, 0);

  // 在 pk-1 內預先領兩份派題測試完成後鎖定
  const pkNext1 = await f.call(null, `/p/${f.token}/next?packId=pk-1`);
  assert.equal(pkNext1.body.item.itemId, 'it-c1');
  f.tick(7000);
  await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: pkNext1.body.item.deliveryId,
    itemId: 'it-c1',
    skillId: 'S-RAD',
    packId: 'pk-1',
    answer: 'B',
  });

  const pkNext2 = await f.call(null, `/p/${f.token}/next?packId=pk-1`);
  const pkNext2Dup = await f.call(null, `/p/${f.token}/next?packId=pk-1`);
  assert.equal(pkNext2.body.item.itemId, 'it-rad');
  f.tick(7000);
  const doneRes = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: pkNext2.body.item.deliveryId,
    itemId: 'it-rad',
    skillId: 'S-RAD',
    packId: 'pk-1',
    answer: '2√3',
  });
  assert.equal(doneRes.body.packCompleted, true);

  // 任務包完成後：/next 回 done=true，舊派題補交同包應回 409
  const afterDone = await f.call(null, `/p/${f.token}/next?packId=pk-1`);
  assert.equal(afterDone.body.done, true);
  assert.equal(afterDone.body.packCompleted, true);
  const lateSubmit = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: pkNext2Dup.body.item.deliveryId,
    itemId: 'it-rad',
    skillId: 'S-RAD',
    packId: 'pk-1',
    answer: '2√3',
  });
  assert.equal(lateSubmit.status, 409);

  // 作答語法與變數白名單驗證
  assert.throws(() => gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'radical', answer: '2√3' }, '2*/3'));
  assert.throws(() => gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'radical', answer: '2√3' }, '√'));
  assert.throws(() => gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'exact', answer: 'x+2' }, 'JohnSmith'));
  assert.throws(() => gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'exact', answer: 'x+2' }, 'y+2'));
  assert.throws(() => gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'exact', answer: 'x+2' }, '2*/x'));
  assert.throws(() => gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'exact', answer: 'x+2' }, '=2'));
  assert.throws(() => gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'exact', answer: 'x+2' }, 'x+'));
  assert.equal(gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'exact', answer: 'x+2' }, 'x + 2').isCorrect, true);
  assert.equal(gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'exact', answer: '(x+1)(x-1)' }, '(x+1)(x-1)').isCorrect, true);
  assert.equal(gradeMasteryAnswer({ qtype: 'numeric', answerMode: 'exact', answer: 'x=2' }, 'x=2').isCorrect, true);
});

test('R3收尾：同師同名班級不覆蓋、純空白 sourceRef 拒絕、任務包下架同步完成判定', async () => {
  const f = await seedFixture();
  const tok806 = 'token-806-lock-no-overwrite-0123';
  const hash806 = await sha256Hex(tok806);
  f.db.raw
    .prepare(
      "INSERT INTO mastery_students (student_key, owner_id, class_id, class_name, grade, seat, level, token_hash, token_version, active, created_at, rotated_at) VALUES ('115-806-01', 't1', 'c806', '806', 8, 1, 'L1', ?, 1, 1, ?, ?)",
    )
    .run(hash806, f.now, f.now);

  // 同師另一同名班級 c806b 不得覆蓋既有已綁定 c806 的護照
  const conflict = await f.call('teacherDup806', '/teacher/students/provision', 'POST', {
    classId: 'c806b',
    className: '806',
    grade: 8,
    seats: [1],
  });
  assert.equal(conflict.status, 409);
  assert.equal((await f.call('s806WithCode', '/me/overview')).status, 200);

  // 純空白 sourceRef（trim 後為空）必須擋下 (400)
  const blankRef = await f.call('teacher', '/teacher/import-evidence', 'POST', {
    records: [{ studentKey: '115-815-01', skillId: 'S-RAD', source: 'paper_exam', sourceRef: '   ', isCorrect: true }],
  });
  assert.equal(blankRef.status, 400);

  // 任務包半數題目下架：只剩 1 題有效，答對該題即完成
  f.db.raw.prepare("UPDATE mastery_items SET active = 0 WHERE id = 'it-rad'").run();
  const ovHalf = await f.call(null, `/p/${f.token}/overview`);
  assert.equal(ovHalf.body.packs[0].itemIds.length, 1);
  assert.equal(ovHalf.body.packs[0].targetCount, 1);

  const nHalf = await f.call(null, `/p/${f.token}/next?packId=pk-1`);
  assert.equal(nHalf.body.item.itemId, 'it-c1');
  f.tick(7000);
  const doneHalf = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: nHalf.body.item.deliveryId,
    itemId: 'it-c1',
    skillId: 'S-RAD',
    packId: 'pk-1',
    answer: 'B',
  });
  assert.equal(doneHalf.body.packCompleted, true);

  // 任務包全部題目下架：另開一包 pk-2，原 2 題皆停用時改派替代題，答對 2 題不同替代題後完成
  f.db.raw.prepare("UPDATE mastery_items SET active = 0 WHERE id = 'it-c1'").run();
  f.db.raw
    .prepare(
      "INSERT INTO mastery_packs (id, student_key, owner_id, title, origin_type, skill_ids_json, item_ids_json, note, status, created_at) VALUES ('pk-2', '115-815-01', 't1', '全下架替代包', 'paper_followup', '[\"S-RAD\"]', '[\"it-c1\",\"it-rad\"]', '測試', 'open', ?)",
    )
    .run(f.now);
  const rep1 = await f.call(null, `/p/${f.token}/next?packId=pk-2`);
  assert.equal(rep1.body.done, false);
  assert.equal(rep1.body.packProgress.total, 2);
  f.tick(7000);
  const ans1 = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: rep1.body.item.deliveryId,
    itemId: rep1.body.item.itemId,
    skillId: 'S-RAD',
    packId: 'pk-2',
    answer: rep1.body.item.itemId === 'it-c3' ? 'C' : rep1.body.item.itemId === 'it-num' ? '3/4' : 'B',
  });
  assert.equal(ans1.body.packCompleted ?? false, false);

  const rep2 = await f.call(null, `/p/${f.token}/next?packId=pk-2`);
  assert.equal(rep2.body.done, false);
  assert.notEqual(rep2.body.item.itemId, rep1.body.item.itemId);
  f.tick(7000);
  const ans2 = await f.call(null, `/p/${f.token}/answer`, 'POST', {
    deliveryId: rep2.body.item.deliveryId,
    itemId: rep2.body.item.itemId,
    skillId: 'S-RAD',
    packId: 'pk-2',
    answer: rep2.body.item.itemId === 'it-c3' ? 'C' : rep2.body.item.itemId === 'it-num' ? '3/4' : 'B',
  });
  assert.equal(ans2.body.packCompleted, true);
});

test('R3收尾：舊版 0004 資料庫套用 0005 增量遷移保留既有護照與進度', async () => {
  const dbRaw = new DatabaseSync(':memory:');
  dbRaw.exec('PRAGMA foreign_keys = ON');
  for (const f of ['0001_practice.sql', '0002_practice_question_hash.sql', '0003_practice_pass_rate.sql', '0004_mastery.sql']) {
    dbRaw.exec(readFileSync(`migrations/${f}`, 'utf8'));
  }
  const now = Date.UTC(2026, 11, 7, 6, 0, 0);
  const tok = 'legacy-0004-token-keep-me-0123456';
  const thash = await sha256Hex(tok);
  dbRaw
    .prepare(
      "INSERT INTO mastery_skills (id, grade, book, chapter, section, name, curriculum_codes, prereq_ids, tip_md, study_links_json, sort_order, active, updated_at) VALUES ('S1', 8, 'B3', '第2章', '2-2', '根式', '[]', '[]', '', '[]', 1, 1, ?)",
    )
    .run(now);
  dbRaw
    .prepare(
      "INSERT INTO mastery_items (id, source, source_ref, bank_question_id, render_mode, qtype, answer_mode, tier, pass_rate, stem, options_json, figure_svg, answer, solution, steps_json, trap, content_hash, active, updated_at) VALUES ('it1', 'quiz', 'q1', NULL, 'latex', 'choice', 'choice', 'basic', NULL, '$1+1=$', '[\"1\",\"2\",\"3\",\"4\"]', '', 'B', '2', '[]', '', 'h1', 1, ?)",
    )
    .run(now);
  dbRaw.prepare("INSERT INTO mastery_item_skills (item_id, skill_id, weight) VALUES ('it1', 'S1', 1.0)").run();
  dbRaw
    .prepare(
      "INSERT INTO mastery_students (student_key, owner_id, class_id, class_name, grade, seat, level, token_hash, token_version, active, created_at, rotated_at) VALUES ('115-815-01', 't1', 'c815', '815', 8, 1, 'L1', ?, 1, 1, ?, ?)",
    )
    .run(thash, now, now);
  dbRaw
    .prepare(
      "INSERT INTO mastery_states (student_key, skill_id, state, mastery_score, streak, attempts, corrects, consec_wrong, next_review_at, last_mistake_note, updated_at) VALUES ('115-815-01', 'S1', 'familiar', 45, 1, 2, 1, 0, NULL, '', ?)",
    )
    .run(now);

  // 升級執行 0005_mastery_claim_token.sql
  dbRaw.exec(readFileSync('migrations/0005_mastery_claim_token.sql', 'utf8'));

  const stmt = (sql, params = []) => ({
    sql,
    bind: (...v) => stmt(sql, v),
    first: async () => dbRaw.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: dbRaw.prepare(sql).all(...params) }),
    run: async () => ({ meta: { changes: Number(dbRaw.prepare(sql).run(...params).changes) } }),
    _exec: () => ({ meta: { changes: Number(dbRaw.prepare(sql).run(...params).changes) } }),
  });
  const wrapDb = {
    prepare: (sql) => stmt(sql),
    async batch(list) {
      dbRaw.exec('BEGIN');
      try {
        const out = list.map((s) => s._exec());
        dbRaw.exec('COMMIT');
        return out;
      } catch (e) {
        dbRaw.exec('ROLLBACK');
        throw e;
      }
    },
  };
  const call = async (path, method = 'GET', body, asTeacher = false) => {
    const res = await handleMastery(
      new Request(`http://localhost/api/mastery${path}`, {
        method,
        headers: { Origin: 'http://localhost', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      }),
      {
        env: { DB: wrapDb },
        whoami: async () =>
          asTeacher ? { user: { id: 't1', role: 'teacher', name: '老師' }, classes: [{ id: 'c815', name: '815', seats: 30 }] } : null,
        now: () => now + 8000,
      },
    );
    return { status: res.status, body: await res.json() };
  };

  const ov = await call(`/p/${tok}/overview`);
  assert.equal(ov.status, 200);
  assert.equal(ov.body.skills[0].masteryScore, 45);
  const nxt = await call(`/p/${tok}/next?skillId=S1`);
  assert.equal(nxt.status, 200);
  const ans = await call(`/p/${tok}/answer`, 'POST', {
    deliveryId: nxt.body.item.deliveryId,
    itemId: 'it1',
    skillId: 'S1',
    answer: 'B',
  });
  assert.equal(ans.status, 200);
  assert.equal(ans.body.isCorrect, true);
  const imp = await call(
    '/teacher/import-evidence',
    'POST',
    { records: [{ studentKey: '115-815-01', skillId: 'S1', source: 'paper_exam', sourceRef: 'upg-1', isCorrect: true }] },
    true,
  );
  assert.equal(imp.status, 200);
  assert.equal(imp.body.imported, 1);
});
