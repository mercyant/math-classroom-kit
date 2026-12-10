-- 個人化線上精熟評量系統（方案 A：擴充 math-classroom-db，不進 Durable Object 快照）。
-- 嚴格零姓名：學生只用 student_key（如 115-815-01）、班級與座號；分數／次數 0 為合法值。
-- 憑證安全：DB 僅保存 token_hash（SHA-256），絕不儲存明碼 pass_token；發卡時僅一次性輸出。

-- 1. 細項技能樹與自學處方
CREATE TABLE mastery_skills (
  id TEXT PRIMARY KEY,
  grade INTEGER NOT NULL,
  book TEXT NOT NULL,
  chapter TEXT NOT NULL,
  section TEXT NOT NULL,
  name TEXT NOT NULL,
  curriculum_codes TEXT NOT NULL DEFAULT '[]',
  prereq_ids TEXT NOT NULL DEFAULT '[]',
  tip_md TEXT NOT NULL DEFAULT '',
  study_links_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE INDEX mastery_skills_scope ON mastery_skills (active, grade, book, sort_order);

-- 2. 統一精熟題庫（整合 quizzes、homework 數值填空、個人化複習卷母題庫、809 會考題庫）
CREATE TABLE mastery_items (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('quiz', 'homework', 'custom_review', 'bank_809', 'card')),
  source_ref TEXT NOT NULL DEFAULT '',
  bank_question_id TEXT REFERENCES bank_questions (id),
  render_mode TEXT NOT NULL CHECK (render_mode IN ('latex', 'bank_image')),
  qtype TEXT NOT NULL CHECK (qtype IN ('choice', 'numeric')),
  answer_mode TEXT NOT NULL DEFAULT 'choice' CHECK (answer_mode IN ('choice', 'number', 'radical', 'exact')),
  tier TEXT NOT NULL DEFAULT 'basic' CHECK (tier IN ('basic', 'mid', 'adv', 'challenge')),
  pass_rate REAL,
  stem TEXT NOT NULL DEFAULT '',
  options_json TEXT NOT NULL DEFAULT '[]',
  figure_svg TEXT NOT NULL DEFAULT '',
  answer TEXT NOT NULL,
  solution TEXT NOT NULL DEFAULT '',
  steps_json TEXT NOT NULL DEFAULT '[]',
  trap TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE INDEX mastery_items_filter ON mastery_items (active, qtype, tier);
CREATE INDEX mastery_items_bank ON mastery_items (bank_question_id);

-- 3. 題目 × 技能多對多映射
CREATE TABLE mastery_item_skills (
  item_id TEXT NOT NULL REFERENCES mastery_items (id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES mastery_skills (id) ON DELETE CASCADE,
  weight REAL NOT NULL DEFAULT 1.0,
  PRIMARY KEY (item_id, skill_id)
);
CREATE INDEX mastery_item_skills_skill ON mastery_item_skills (skill_id);

-- 4. 學生個人精熟護照（零姓名，僅保存 SHA-256 token_hash，絕不存明碼）
CREATE TABLE mastery_students (
  student_key TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT '',
  class_id TEXT NOT NULL DEFAULT '',
  class_name TEXT NOT NULL,
  grade INTEGER NOT NULL DEFAULT 8,
  seat INTEGER NOT NULL,
  level TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  token_version INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  rotated_at INTEGER NOT NULL
);
CREATE INDEX mastery_students_owner_class ON mastery_students (owner_id, class_name, seat);
CREATE INDEX mastery_students_class_id ON mastery_students (class_id, seat);

-- 5. 伺服器派題與作答防重送憑證（防偷換題、伺服器計時與提示次數、原子鎖定防重複計分）
CREATE TABLE mastery_deliveries (
  id TEXT PRIMARY KEY,
  student_key TEXT NOT NULL REFERENCES mastery_students (student_key) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES mastery_items (id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES mastery_skills (id) ON DELETE CASCADE,
  pack_id TEXT NOT NULL DEFAULT '',
  hint_count INTEGER NOT NULL DEFAULT 0,
  served_at INTEGER NOT NULL,
  answered_at INTEGER
);
CREATE INDEX mastery_deliveries_student ON mastery_deliveries (student_key, served_at);

-- 6. 跨來源作答證據流水帳
CREATE TABLE mastery_evidence (
  id TEXT PRIMARY KEY,
  student_key TEXT NOT NULL REFERENCES mastery_students (student_key) ON DELETE CASCADE,
  source TEXT NOT NULL,
  source_ref TEXT NOT NULL DEFAULT '',
  item_id TEXT,
  skill_id TEXT NOT NULL REFERENCES mastery_skills (id),
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  score_ratio REAL NOT NULL DEFAULT 0,
  student_answer TEXT NOT NULL DEFAULT '',
  hint_used INTEGER NOT NULL DEFAULT 0,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  mistake_note TEXT NOT NULL DEFAULT '',
  recorded_at INTEGER NOT NULL
);
CREATE INDEX mastery_evidence_student_skill ON mastery_evidence (student_key, skill_id, recorded_at);
CREATE INDEX mastery_evidence_student_item ON mastery_evidence (student_key, item_id, recorded_at);
CREATE UNIQUE INDEX mastery_evidence_import_dedup ON mastery_evidence (student_key, source, source_ref, skill_id)
  WHERE item_id IS NULL AND source_ref != '';

-- 7. 學生 × 技能精熟狀態快照
CREATE TABLE mastery_states (
  student_key TEXT NOT NULL REFERENCES mastery_students (student_key) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES mastery_skills (id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'unknown' CHECK (state IN ('unknown', 'struggling', 'familiar', 'proficient', 'mastered')),
  mastery_score REAL NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  corrects INTEGER NOT NULL DEFAULT 0,
  consec_wrong INTEGER NOT NULL DEFAULT 0,
  next_review_at INTEGER,
  last_mistake_note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (student_key, skill_id)
);
CREATE INDEX mastery_states_review ON mastery_states (student_key, next_review_at);

-- 8. 雙層 QR 個人任務包（紙本錯題追擊／每日複習／教師指派）
CREATE TABLE mastery_packs (
  id TEXT PRIMARY KEY,
  student_key TEXT NOT NULL REFERENCES mastery_students (student_key) ON DELETE CASCADE,
  owner_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  origin_type TEXT NOT NULL DEFAULT 'paper_followup' CHECK (origin_type IN ('auto_daily', 'paper_followup', 'teacher_assigned')),
  skill_ids_json TEXT NOT NULL DEFAULT '[]',
  item_ids_json TEXT NOT NULL DEFAULT '[]',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  created_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX mastery_packs_student ON mastery_packs (student_key, status, created_at);
