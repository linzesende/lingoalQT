CREATE TABLE IF NOT EXISTS classes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id),
  name TEXT NOT NULL,
  student_no TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS student_accounts (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id),
  login_code TEXT NOT NULL,
  last_login_at TEXT,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS exams (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  grade TEXT NOT NULL,
  term TEXT NOT NULL,
  type_value TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id),
  q_number INTEGER NOT NULL,
  question_type TEXT NOT NULL,
  content TEXT,
  answer TEXT,
  image_path TEXT,
  created_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS answer_sheets (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id),
  student_id TEXT NOT NULL REFERENCES students(id),
  status TEXT NOT NULL DEFAULT 'pending',
  submitted_at TEXT,
  created_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS grading_results (
  id TEXT PRIMARY KEY,
  answer_sheet_id TEXT NOT NULL REFERENCES answer_sheets(id),
  question_id TEXT NOT NULL REFERENCES questions(id),
  student_answer TEXT,
  is_correct INTEGER,
  score REAL,
  ai_feedback TEXT,
  created_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS wrong_questions (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id),
  question_id TEXT NOT NULL REFERENCES questions(id),
  wrong_count INTEGER NOT NULL DEFAULT 1,
  last_wrong_at TEXT NOT NULL,
  is_mastered INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS push_tasks (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id),
  class_id TEXT NOT NULL REFERENCES classes(id),
  pushed_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS push_records (
  id TEXT PRIMARY KEY,
  push_task_id TEXT NOT NULL REFERENCES push_tasks(id),
  student_id TEXT NOT NULL REFERENCES students(id),
  answer_sheet_id TEXT REFERENCES answer_sheets(id),
  is_deleted INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_students_class_id
  ON students(class_id);

CREATE INDEX IF NOT EXISTS idx_students_student_no
  ON students(student_no);

CREATE INDEX IF NOT EXISTS idx_questions_exam_id
  ON questions(exam_id);

CREATE INDEX IF NOT EXISTS idx_answer_sheets_exam_student
  ON answer_sheets(exam_id, student_id);

CREATE INDEX IF NOT EXISTS idx_grading_results_sheet
  ON grading_results(answer_sheet_id);

CREATE INDEX IF NOT EXISTS idx_wrong_questions_student
  ON wrong_questions(student_id);

CREATE INDEX IF NOT EXISTS idx_push_records_task
  ON push_records(push_task_id);
