---
version: "1.0"
type: "mvp-spec"
baseDoc: "prd.md v2.0"
createdAt: "2026-04-21"
status: "待开发确认"
---

# Rexcheker MVP 功能规格细化文档

> **说明**：本文档为 prd.md 第一阶段（MVP）的落地规格，覆盖每个功能块的**页面设计、接口定义、数据结构**。开发人员按此文档可直接进入实现阶段。

---

## 目录

1. [技术基线与约定](#一技术基线与约定)
2. [数据库迁移方案](#二数据库迁移方案)
3. [功能块规格](#三功能块规格)
   - [F1 学生账号管理](#f1-学生账号管理)
   - [F2 试卷导入与解析](#f2-试卷导入与解析)
   - [F3 答题卡生成](#f3-答题卡生成)
   - [F4 AI 预处理管道（外部方案）](#f4-ai-预处理管道外部方案)
   - [F5 自动批改引擎](#f5-自动批改引擎)
   - [F6 错题库](#f6-错题库)
   - [F7 分析报告](#f7-分析报告)
   - [F8 错题推送](#f8-错题推送)
   - [F9 学生端答题卡模式](#f9-学生端答题卡模式)
4. [路由总表](#四路由总表)
5. [接口总表](#五接口总表)
6. [开发优先级顺序](#六开发优先级顺序)

---

## 一、技术基线与约定

| 项目 | 说明 |
|---|---|
| **后端** | Flask + SQLite（现有代码继续扩展） |
| **前端（教师端）** | React + TypeScript（现有代码继续扩展） |
| **前端（学生端）** | React + TypeScript（独立新应用，同仓库 `/frontend-student/`） |
| **端口** | 教师端 `5001`，学生端 `5002`，后端 API `5000` |
| **通信** | 局域网 HTTP，前端配 `VITE_API_BASE=http://<教师机IP>:5000` |
| **认证** | 学生端用 sessionToken（Cookie），教师端暂无认证（本地单机） |
| **软删除** | 所有删除操作均为逻辑删除（`is_deleted = 1`），查询时默认过滤 |
| **ID 格式** | UUID v4 字符串 |
| **时间格式** | ISO 8601：`2026-04-21T14:30:00` |
| **错误格式** | `{"success": false, "error": "描述", "code": "ERROR_CODE"}` |
| **成功格式** | `{"success": true, "data": {...}}` |

---

## 二、数据库迁移方案

### 2.1 现有表改造（添加字段）

```sql
-- classes 表：加软删除 + 时间戳
ALTER TABLE classes ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE classes ADD COLUMN created_at TEXT NOT NULL DEFAULT (datetime('now'));

-- students 表：加软删除 + 登录支持（学生端）
ALTER TABLE students ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE students ADD COLUMN login_code TEXT;       -- 学生端登录码（4位数字，由教师生成）
ALTER TABLE students ADD COLUMN created_at TEXT NOT NULL DEFAULT (datetime('now'));

-- exams 表：加软删除 + 状态字段
ALTER TABLE exams ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE exams ADD COLUMN status TEXT NOT NULL DEFAULT 'draft';
  -- 'draft' | 'published' | 'archived'
ALTER TABLE exams ADD COLUMN class_id TEXT;            -- 关联班级（可选）

-- exam_tags 表：扩展字段（重命名为 questions_legacy，仅做过渡）
ALTER TABLE exam_tags ADD COLUMN std_answer TEXT;      -- 标准答案
ALTER TABLE exam_tags ADD COLUMN score REAL NOT NULL DEFAULT 2;  -- 每题分值
ALTER TABLE exam_tags ADD COLUMN options TEXT;         -- 选项 JSON（选择题用）

-- mistake_records 表：加时间戳
ALTER TABLE mistake_records ADD COLUMN created_at TEXT NOT NULL DEFAULT (datetime('now'));
ALTER TABLE mistake_records ADD COLUMN updated_at TEXT NOT NULL DEFAULT (datetime('now'));

-- exam_documents 表：加软删除
ALTER TABLE exam_documents ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0;
```

### 2.2 新增表

```sql
-- 学生账号（扩展现有 students 表，新增 accounts 子表）
CREATE TABLE IF NOT EXISTS student_accounts (
  id       TEXT PRIMARY KEY,              -- 与 students.id 相同
  username TEXT NOT NULL UNIQUE,          -- 学号或自定义登录名
  login_code TEXT NOT NULL,               -- 4-6位数字登录码（教师设置）
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 答题卡记录（学生提交的答题数据）
CREATE TABLE IF NOT EXISTS answer_sheets (
  id            TEXT PRIMARY KEY,
  student_id    TEXT NOT NULL,
  exam_id       TEXT NOT NULL,
  source        TEXT NOT NULL,            -- 'student_web'（学生端直接填）| 'teacher_import'（教师导入）
  raw_data      TEXT,                     -- 原始导入文件路径（teacher_import 时有值）
  ai_prompt_ver TEXT,                     -- 使用的 AI 提示词版本（teacher_import 时记录）
  status        TEXT NOT NULL DEFAULT 'draft',  -- 'draft' | 'submitted' | 'graded'
  submitted_at  TEXT,
  FOREIGN KEY(student_id) REFERENCES students(id),
  FOREIGN KEY(exam_id) REFERENCES exams(id)
);

-- 逐题批改结果
CREATE TABLE IF NOT EXISTS grading_results (
  id               TEXT PRIMARY KEY,
  answer_sheet_id  TEXT NOT NULL,
  q_number         INTEGER NOT NULL,      -- 题号
  q_type           TEXT NOT NULL,         -- 题型（T1-T11）
  student_answer   TEXT,                  -- 学生答案
  std_answer       TEXT,                  -- 标准答案（冗余存储，便于溯源）
  is_correct       INTEGER,               -- 1=正确 0=错误 NULL=待人工
  score            REAL,                  -- 得分（NULL=未批改）
  max_score        REAL NOT NULL DEFAULT 2,
  teacher_override INTEGER DEFAULT 0,     -- 1=教师已人工覆盖
  graded_at        TEXT,
  FOREIGN KEY(answer_sheet_id) REFERENCES answer_sheets(id)
);

-- 错题推送任务
CREATE TABLE IF NOT EXISTS task_pushes (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,             -- 任务标题（如"第3单元选择题重练"）
  exam_id      TEXT,                      -- 来源试卷（可选）
  question_ids TEXT NOT NULL,             -- JSON 数组：["q_number_1", "q_number_2", ...]
  target_type  TEXT NOT NULL,             -- 'class' | 'students'
  target_ids   TEXT NOT NULL,             -- JSON 数组：班级ID或学生ID列表
  pushed_at    TEXT NOT NULL DEFAULT (datetime('now')),
  status       TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'closed'
  FOREIGN KEY(exam_id) REFERENCES exams(id)
);

-- 学生练习会话（接收推送后的作答记录）
CREATE TABLE IF NOT EXISTS practice_sessions (
  id           TEXT PRIMARY KEY,
  student_id   TEXT NOT NULL,
  push_id      TEXT NOT NULL,             -- 来源推送任务
  status       TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'in_progress' | 'completed'
  score        REAL,                      -- 本次练习得分率（0-1）
  mastery      TEXT,                      -- 'excellent' | 'review' | 'warning'
  started_at   TEXT,
  completed_at TEXT,
  FOREIGN KEY(student_id) REFERENCES students(id),
  FOREIGN KEY(push_id) REFERENCES task_pushes(id)
);

-- 练习答题明细
CREATE TABLE IF NOT EXISTS practice_records (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL,
  q_number        INTEGER NOT NULL,
  exam_id         TEXT NOT NULL,
  student_answer  TEXT,
  is_correct      INTEGER,
  duration_sec    INTEGER,                -- 作答耗时（秒）
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(session_id) REFERENCES practice_sessions(id)
);
```

### 2.3 数据迁移脚本概要

```python
# migrate_v1_to_v2.py（伪代码，开发时按此逻辑实现）

# Step 1: 给现有表加字段（见 2.1）
# Step 2: 将 exam_tags 中的数据复制进 grading_results 作为历史记录（无 answer_sheet，来源标注 'legacy'）
# Step 3: 为所有现有 students 创建 student_accounts 记录，初始登录码 = '0000'，提示教师修改
# Step 4: 现有 mistake_records 中的 tags 字段拆分并打标签到知识点
```

---

## 三、功能块规格

---

### F1 学生账号管理

**位置**：教师端 → 班级管理 → 学生列表

#### 页面设计

```
┌─────────────────────────────────────────────────────┐
│  班级：初三(1)班                          [+ 新增学生] │
├─────────────────────────────────────────────────────┤
│  姓名       学号        登录码    状态    操作        │
│  张三       2026001    ****      正常   [重置码][删除] │
│  李四       2026002    ****      正常   [重置码][删除] │
├─────────────────────────────────────────────────────┤
│  [批量导入学生（CSV）]   [导出学生列表]               │
└─────────────────────────────────────────────────────┘
```

- **登录码**：教师创建时自动生成4位数字，学生凭"学号+登录码"登录学生端
- **重置码**：教师可为单个学生重置登录码，系统生成新的随机4位码并展示一次
- **删除**：软删除，先进回收站

#### 接口

| Method | URL | 描述 |
|---|---|---|
| `GET` | `/api/students?class_id=&include_deleted=false` | 获取学生列表 |
| `POST` | `/api/students` | 新增学生（同时创建 student_accounts） |
| `PUT` | `/api/students/:id` | 更新学生信息 |
| `DELETE` | `/api/students/:id` | 软删除学生 |
| `POST` | `/api/students/:id/reset-code` | 重置登录码 |
| `POST` | `/api/students/bulk-import` | 批量导入（CSV）|

#### 请求/响应示例

```json
// POST /api/students
Request:
{
  "name": "张三",
  "class_id": "cls_001",
  "username": "2026001"
}
Response:
{
  "success": true,
  "data": {
    "id": "stu_abc123",
    "name": "张三",
    "class_id": "cls_001",
    "username": "2026001",
    "login_code": "4782",   // 仅创建时返回，之后加密不可见
    "created_at": "2026-04-21T14:30:00"
  }
}

// POST /api/students/:id/reset-code
Response:
{
  "success": true,
  "data": { "new_login_code": "5391" }  // 仅此次返回，之后不再展示
}
```

---

### F2 试卷导入与解析

**位置**：教师端 → 试卷管理 → 新建试卷 → 上传 Word

#### 页面设计（3步流程）

```
Step 1 — 上传文件
┌─────────────────────────────────────────────────────┐
│  试卷标题：_______________  年级：___  学期：___      │
│  ┌─────────────────────────────────────┐            │
│  │     拖拽 .docx 文件到此处，或点击上传    │            │
│  └─────────────────────────────────────┘            │
│  [上一步]                              [解析试卷 →]   │
└─────────────────────────────────────────────────────┘

Step 2 — 解析确认
┌─────────────────────────────────────────────────────┐
│  解析结果：共识别 27 道题                            │
│  题号  题型       标准答案   分值   状态              │
│  1     单项选择   B          2分    ✅ 自动识别        │
│  2     单项选择   C          2分    ✅ 自动识别        │
│  ...                                                │
│  16    填空题     running    3分    ✅ 自动识别        │
│  25    写作题     -          15分   ⚠️ 无标准答案      │
│                                                     │
│  [全部接受]  [逐题编辑]        [重新上传]  [保存试卷 →] │
└─────────────────────────────────────────────────────┘

Step 3 — 知识点标签
┌─────────────────────────────────────────────────────┐
│  （可选）为题目批量打知识点标签                       │
│  第1-10题（单项选择）： [时态] [词汇] [句型] + 添加  │
│  第11-15题（阅读理解）：[阅读理解] [推理] + 添加     │
│                                                     │
│  [跳过，后续再标]               [完成，生成答题卡 →]  │
└─────────────────────────────────────────────────────┘
```

#### Word 解析规则

系统按以下优先级识别题目结构：

| 规则 | 匹配模式 | 识别结果 |
|---|---|---|
| 题号 | `1.` / `（1）` / `第1题` | 题号 |
| 单项选择 | 选项行含 `A.` `B.` `C.` `D.` | q_type = T1 |
| 判断题 | 选项含 `T/F` `√/×` `对/错` | q_type = T2 |
| 填空题 | 题干含 `______` 或 `（  ）` | q_type = T4-T6 |
| 阅读理解 | 大题标题含"阅读理解"且子题含 A/B/C/D | q_type = T7 |
| 写作题 | 大题标题含"写作"/"书面表达" | q_type = T11 |
| 标准答案 | 文档末尾 `参考答案` 段落后的数字序号对应内容 | std_answer |

> **解析失败处理**：无法识别的题目标为"待人工确认"（黄色高亮），教师需要手动填写题型和标准答案后才可保存。

#### 接口

| Method | URL | 描述 |
|---|---|---|
| `POST` | `/api/exams` | 新建试卷（元数据） |
| `POST` | `/api/exams/:id/upload-doc` | 上传 .docx，触发后台解析 |
| `GET` | `/api/exams/:id/parse-result` | 获取解析结果（含每题识别状态） |
| `PUT` | `/api/exams/:id/questions` | 批量保存/更新题目（含答案修正） |
| `PUT` | `/api/exams/:id/tags` | 批量设置知识点标签 |
| `GET` | `/api/exams` | 获取试卷列表 |
| `GET` | `/api/exams/:id` | 获取单份试卷详情（含题目） |
| `DELETE` | `/api/exams/:id` | 软删除试卷 |

#### 关键数据结构

```json
// GET /api/exams/:id 响应
{
  "success": true,
  "data": {
    "id": "exam_001",
    "title": "初三英语第一次月考",
    "grade": "Grade9",
    "term": "2026-spring",
    "status": "draft",
    "created_at": "2026-04-21T10:00:00",
    "questions": [
      {
        "q_number": 1,
        "q_type": "T1",          // 题型代码
        "content": "— Can you swim? — ______.",
        "options": {             // 仅选择题有此字段
          "A": "Yes, I can",
          "B": "Yes, I do",
          "C": "No, I can't",
          "D": "No, I don't"
        },
        "std_answer": "A",
        "score": 2.0,
        "tags": ["情态动词", "日常对话"],
        "parse_status": "auto"   // 'auto' | 'manual' | 'pending'
      },
      {
        "q_number": 16,
        "q_type": "T4",
        "content": "She is good at ______ (run).",
        "std_answer": "running",
        "score": 3.0,
        "tags": ["动名词"],
        "parse_status": "auto"
      }
    ]
  }
}
```

---

### F3 答题卡生成

**位置**：教师端 → 试卷详情 → 生成答题卡

#### 页面设计

```
┌──────────────────────────────────────────────────────┐
│  答题卡配置                                           │
│  选择题格式：○ 打钩 [✓]    ○ 涂黑 [ ]（默认打钩）      │
│  包含学生信息行：☑ 姓名  ☑ 班级  ☑ 座号               │
│  每页题数：自动排列                                    │
│                                                      │
│  [预览答题卡]                [生成并下载 .docx]        │
└──────────────────────────────────────────────────────┘
```

#### 答题卡生成规则

1. **选择题区域**：每题一行，格式 `题号 [A][B][C][D]`，按列分组（最多4列/行）
2. **填空题区域**：每题一行，格式 `题号 _______________（30字符横线）`
3. **写作题区域**：提示"请在背面方格纸书写"
4. **页眉**：试卷标题 + 班级姓名栏
5. **输出格式**：`.docx`，A4 纸，支持下载打印

#### 接口

| Method | URL | 描述 |
|---|---|---|
| `POST` | `/api/exams/:id/answer-sheet` | 生成答题卡，返回 .docx 文件下载链接 |
| `GET` | `/api/exams/:id/answer-sheet/download` | 下载答题卡 .docx |

```json
// POST /api/exams/:id/answer-sheet
Request: { "format": "checkbox" }   // 'checkbox' | 'fill'（暂时只支持 checkbox）
Response:
{
  "success": true,
  "data": {
    "file_url": "/api/files/answer_sheets/exam_001_sheet.docx",
    "generated_at": "2026-04-21T14:30:00"
  }
}
```

---

### F4 AI 预处理管道（外部方案）

**位置**：教师端 → 试卷详情 → 批改 → 导入答案

#### 页面设计（两个子流程）

**流程A：获取提示词**
```
┌─────────────────────────────────────────────────────────┐
│  📋 AI 预处理提示词                                      │
│  ─────────────────────────────────────────────────────  │
│  以下是为本套试卷生成的标准提示词，请将答题卡图片和提示    │
│  词一起提交给 Gemini / 豆包等 AI 工具进行处理。           │
│                                                         │
│  ┌───────────────────────────────────────────────────┐  │
│  │ 你是一个答题卡识别助手。以下是试卷题目列表：         │  │
│  │ 1. 单项选择，选项 A/B/C/D，打钩格式                 │  │
│  │ 2. 单项选择，选项 A/B/C/D，打钩格式                 │  │
│  │ ...                                               │  │
│  │ 16. 填空题，手写答案                               │  │
│  │                                                   │  │
│  │ 请识别图片中每道题学生的答案，以JSON格式返回：        │  │
│  │ {"studentName": "XXX", "answers": [               │  │
│  │   {"q": 1, "answer": "B"},                        │  │
│  │   {"q": 16, "answer": "running"}                  │  │
│  │ ]}                                                │  │
│  └───────────────────────────────────────────────────┘  │
│  [复制提示词]                                            │
└─────────────────────────────────────────────────────────┘
```

**流程B：导入AI处理结果**
```
┌─────────────────────────────────────────────────────────┐
│  📂 导入学生答案                                         │
│                                                         │
│  ┌─────────────────────────────────────┐               │
│  │     拖拽 JSON 或 CSV 文件到此处       │               │
│  └─────────────────────────────────────┘               │
│                                                         │
│  支持格式：                                              │
│  · JSON：[{studentName, answers: [{q, answer}]}]        │
│  · CSV：学号,题1,题2,...（首行为表头）                    │
│                                                         │
│  [上传并预览]                                            │
└─────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────┐
│  预览导入结果（共 35 条记录）                            │
│  学生姓名  题1  题2  题3  ...  题16    状态              │
│  张三      B    C    A   ...  running  ✅                │
│  李四      A    C    D   ...  (空)     ⚠️ 第16题缺失     │
│  王五      B    B    A   ...  quickly  ✅                │
│                                                         │
│  [取消]                     [确认导入，开始批改 →]        │
└─────────────────────────────────────────────────────────┘
```

#### 接口

| Method | URL | 描述 |
|---|---|---|
| `GET` | `/api/exams/:id/ai-prompt` | 获取当前试卷的 AI 预处理提示词 |
| `POST` | `/api/exams/:id/import-answers` | 上传 JSON/CSV，返回预览数据 |
| `POST` | `/api/exams/:id/confirm-import` | 确认预览无误，写入 answer_sheets |

```json
// POST /api/exams/:id/import-answers （预览阶段）
Request: multipart/form-data { file: <json_or_csv> }
Response:
{
  "success": true,
  "data": {
    "preview_id": "preview_xyz",       // 临时预览 ID，确认时用
    "total": 35,
    "valid": 33,
    "warnings": [
      { "student": "李四", "q": 16, "msg": "答案缺失" }
    ],
    "records": [
      {
        "student_name": "张三",
        "matched_student_id": "stu_001",   // 系统自动匹配
        "answers": [
          { "q": 1, "answer": "B" },
          { "q": 16, "answer": "running" }
        ]
      }
    ]
  }
}

// POST /api/exams/:id/confirm-import
Request: { "preview_id": "preview_xyz", "overwrite_existing": false }
Response: { "success": true, "data": { "created": 35 } }
```

---

### F5 自动批改引擎

**位置**：教师端 → 试卷详情 → 批改

#### 页面设计

```
Step 1 — 选择批改数据来源
┌─────────────────────────────────────────────────────────┐
│  批改数据来源：                                          │
│  ● 使用已导入的答案数据（35条，导入于 04-21 14:30）      │
│  ○ 使用学生端直接提交的答案（学生自主答题）              │
│                                                         │
│  [开始批改 →]                                           │
└─────────────────────────────────────────────────────────┘

Step 2 — 批改结果确认
┌─────────────────────────────────────────────────────────┐
│  批改结果（班级：初三(1)班，试卷：第一次月考）           │
│                                                         │
│  学生    总分   选择(50) 填空(25) 阅读(25) 写作(15)*    │
│  张三    78     40       18       20       -（待录入）   │
│  李四    65     36       15       14       -             │
│                                                         │
│  * 写作题需教师手动录入分值                              │
│                                                         │
│  [查看明细] [录入写作分] [确认并生成错题库] [导出Excel]  │
└─────────────────────────────────────────────────────────┘

Step 2b — 明细页
┌─────────────────────────────────────────────────────────┐
│  张三 — 逐题批改结果                                    │
│  题号   题型      学生答案  标准答案  判定    分值        │
│  1      单项选择  B         A         ❌错误   0/2        │
│  2      单项选择  C         C         ✅正确   2/2        │
│  16     填空题    runing    running   ❌错误   0/3        │
│                                                         │
│  [教师覆盖]（点击单题可手动调整判定）                    │
└─────────────────────────────────────────────────────────┘
```

#### 批改规则

| 题型 | 批改逻辑 |
|---|---|
| T1 单项选择 | `student_answer.upper() == std_answer.upper()` → 全对/全错 |
| T2 判断题 | `T/F/√/×` 规范化后对比 |
| T3 七选五 | 同 T1 |
| T4-T6 填空 | 去空格/大小写规范化后对比；允许配置 `accept_alternatives`（同义词列表） |
| T7 阅读选择 | 同 T1 |
| T8 补全对话 | 同 T1 |
| T9-T10 AI辅助 | MVP 阶段降级为人工批改（is_correct = NULL） |
| T11 写作 | 跳过，教师录入分值 |

#### 接口

| Method | URL | 描述 |
|---|---|---|
| `POST` | `/api/exams/:id/grade` | 触发自动批改，返回批改结果 |
| `GET` | `/api/exams/:id/grade-result` | 获取批改结果汇总 |
| `GET` | `/api/exams/:id/grade-result/:student_id` | 获取单个学生逐题结果 |
| `PUT` | `/api/grading/:result_id` | 教师覆盖单题判定 |
| `POST` | `/api/exams/:id/grade/submit` | 批改确认，生成错题库记录 |
| `GET` | `/api/exams/:id/grade/export-excel` | 导出成绩单 .xlsx |

```json
// POST /api/exams/:id/grade
Request: { "source": "imported" }   // 'imported' | 'student_web'
Response:
{
  "success": true,
  "data": {
    "summary": {
      "total_students": 35,
      "graded": 35,
      "pending_manual": 35   // 写作题待教师录分
    },
    "students": [
      {
        "student_id": "stu_001",
        "name": "张三",
        "total_score": 78,
        "max_score": 85,      // 写作分未录入时为已批改部分满分
        "correct_count": 22,
        "wrong_count": 5
      }
    ]
  }
}
```

---

### F6 错题库

**位置**：教师端 → 错题库

#### 页面设计

```
┌─────────────────────────────────────────────────────────┐
│  错题库                                                  │
│  筛选：班级 [全部 ▼]  学生 [全部 ▼]  知识点 [全部 ▼]    │
│        错误次数 [≥2次 ▼]  状态 [未掌握 ▼]               │
├─────────────────────────────────────────────────────────┤
│  学生   题号  知识点        错误次数  状态     操作       │
│  张三   Q1   情态动词       3次      未掌握   [标记掌握][推送] │
│  张三   Q16  动名词         2次      未掌握   [标记掌握][推送] │
│  李四   Q1   情态动词       1次      未掌握   [标记掌握][推送] │
├─────────────────────────────────────────────────────────┤
│  [批量标记掌握]  [批量推送]  [导出错题报表]  [回收站]     │
└─────────────────────────────────────────────────────────┘
```

**错题去重逻辑**：同一学生同一试卷同一题目，只记录一条 `mistake_records`，`wrong_count` 累加。

#### 接口

| Method | URL | 描述 |
|---|---|---|
| `GET` | `/api/mistakes?class_id=&student_id=&tags=&min_wrong=` | 错题列表（多维筛选） |
| `PUT` | `/api/mistakes/:id/master` | 标记单条掌握 |
| `POST` | `/api/mistakes/bulk-master` | 批量标记掌握 |
| `DELETE` | `/api/mistakes/:id` | 软删除错题记录 |
| `GET` | `/api/mistakes/trash` | 回收站列表 |
| `POST` | `/api/mistakes/:id/restore` | 从回收站恢复 |
| `DELETE` | `/api/mistakes/:id/purge` | 彻底删除（仅回收站中的） |

---

### F7 分析报告

**位置**：教师端 → 报告

#### 报告维度

**班级报告**
```
┌─────────────────────────────────────────────────────────┐
│  班级：初三(1)班   试卷：第一次月考                      │
│                                                         │
│  ┌─────────────────┐  ┌─────────────────────────────┐  │
│  │  班级平均分      │  │  各题正确率（柱形图）         │  │
│  │    78.5 分      │  │  Q1: 45%  Q2: 89%  Q3: 67%  │  │
│  │  最高: 95 最低: 52 │  │  ...                        │  │
│  └─────────────────┘  └─────────────────────────────┘  │
│                                                         │
│  高频错题 TOP 10（按班级错误率排序）                     │
│  排名  题号  知识点        错误率  平均错误次数          │
│  1     Q1   情态动词       67%     2.3次                │
│  2     Q16  动名词         54%     1.8次                │
└─────────────────────────────────────────────────────────┘
```

**学生个人报告**
```
┌─────────────────────────────────────────────────────────┐
│  学生：张三   班级：初三(1)班                            │
│                                                         │
│  薄弱知识点（按错误次数降序）                            │
│  知识点     错误次数  最近一次错误                       │
│  情态动词    5次      2026-04-15                        │
│  动名词      3次      2026-04-15                        │
│                                                         │
│  历史试卷得分趋势（折线图）                              │
│  月考1: 65  月考2: 72  月考3: 78  ↑                     │
└─────────────────────────────────────────────────────────┘
```

#### 接口

| Method | URL | 描述 |
|---|---|---|
| `GET` | `/api/reports/class?class_id=&exam_id=` | 班级报告数据 |
| `GET` | `/api/reports/student?student_id=` | 学生个人报告 |
| `GET` | `/api/reports/knowledge?class_id=` | 知识点薄弱分析 |

```json
// GET /api/reports/class?class_id=cls_001&exam_id=exam_001
Response:
{
  "success": true,
  "data": {
    "class_name": "初三(1)班",
    "exam_title": "第一次月考",
    "avg_score": 78.5,
    "max_score": 95,
    "min_score": 52,
    "question_stats": [
      { "q_number": 1, "correct_rate": 0.45, "avg_wrong_count": 2.3, "tags": ["情态动词"] },
      { "q_number": 2, "correct_rate": 0.89, "avg_wrong_count": 0.3, "tags": ["词汇"] }
    ],
    "top_mistakes": [
      { "q_number": 1, "tags": ["情态动词"], "error_rate": 0.67 }
    ]
  }
}
```

---

### F8 错题推送

**位置**：教师端 → 错题库 → 推送 / 推送中心

#### 页面设计

**创建推送**
```
┌─────────────────────────────────────────────────────────┐
│  创建错题推送                                            │
│                                                         │
│  任务标题：___________________________________           │
│                                                         │
│  推送对象：● 全班  ○ 指定学生                           │
│  班级：[初三(1)班 ▼]                                    │
│                                                         │
│  推送题目（已选 8 道）：                                 │
│  ☑ Q1  情态动词  错误率67%                              │
│  ☑ Q16 动名词    错误率54%                              │
│  □ Q3  时态      错误率32%                              │
│                                                         │
│  [取消]                           [确认推送]            │
└─────────────────────────────────────────────────────────┘
```

**推送记录**
```
┌─────────────────────────────────────────────────────────┐
│  推送记录                                                │
│  任务标题        推送时间     完成率    状态   操作       │
│  情态动词重练    04-21 15:00  18/35     进行中  [详情][关闭] │
│  上次错题回顾    04-15 10:00  35/35     已完成  [详情]    │
└─────────────────────────────────────────────────────────┘
```

#### 接口

| Method | URL | 描述 |
|---|---|---|
| `GET` | `/api/pushes` | 推送记录列表 |
| `POST` | `/api/pushes` | 创建推送任务 |
| `GET` | `/api/pushes/:id` | 推送详情（含学生完成状态） |
| `PUT` | `/api/pushes/:id/close` | 关闭推送 |

```json
// POST /api/pushes
Request:
{
  "title": "情态动词重练",
  "exam_id": "exam_001",
  "question_ids": [1, 16, 25],         // 题号列表
  "target_type": "class",
  "target_ids": ["cls_001"]
}
Response:
{
  "success": true,
  "data": {
    "id": "push_001",
    "title": "情态动词重练",
    "pushed_at": "2026-04-21T15:00:00",
    "student_count": 35
  }
}
```

---

### F9 学生端答题卡模式

**位置**：独立学生端应用（`localhost:5002`）

#### 页面设计

**登录页**
```
┌─────────────────────────────────────────────────────────┐
│              Rexcheker 学生端                            │
│                                                         │
│  学号：_______________________                          │
│  登录码：____________________                           │
│                                                         │
│                    [登录]                               │
└─────────────────────────────────────────────────────────┘
```

**学生首页**
```
┌─────────────────────────────────────────────────────────┐
│  你好，张三 👋   初三(1)班                               │
├─────────────────────────────────────────────────────────┤
│  📋 待完成推送任务（2个）                                │
│  ┌─────────────────────────────────────────────────┐   │
│  │ 情态动词重练   8题  推送于 04-21               [答题] │
│  │ 上次错题回顾   5题  推送于 04-15    ✅ 已完成        │
│  └─────────────────────────────────────────────────┘   │
│                                                         │
│  📊 我的学习进度                                        │
│  总练习题数：68   已掌握：45   掌握率：66%              │
└─────────────────────────────────────────────────────────┘
```

**答题卡模式（选择题）**
```
┌─────────────────────────────────────────────────────────┐
│  情态动词重练   进度：3 / 8                  [保存退出]  │
│─────────────────────────────────────────────────────────│
│  第 3 题 · 单项选择                                     │
│  ─────────────────────────────────────────────────────  │
│  — Can you swim? — ______.                              │
│                                                         │
│  ○ A. Yes, I can.                                       │
│  ○ B. Yes, I do.                                        │
│  ○ C. No, I can't.                                      │
│  ○ D. No, I don't.                                      │
│─────────────────────────────────────────────────────────│
│  [上一题]                               [下一题 →]      │
└─────────────────────────────────────────────────────────┘
```

**答题后即时反馈**
```
┌─────────────────────────────────────────────────────────┐
│  ❌ 答错了                                               │
│                                                         │
│  你的答案：B                                            │
│  正确答案：A  — Yes, I can.                             │
│                                                         │
│  知识点：情态动词 can 的肯定回答                        │
│                                                         │
│                              [继续下一题 →]             │
└─────────────────────────────────────────────────────────┘
```

**完成页面**
```
┌─────────────────────────────────────────────────────────┐
│  ✅ 本次练习完成！                                       │
│                                                         │
│  得分：6 / 8    正确率：75%                              │
│                                                         │
│  掌握评级：⭐⭐⭐ 继续努力                               │
│  评级标准：≥90% 完全掌握 / 70-89% 需复习 / <70% 仍薄弱  │
│                                                         │
│  错误题目：Q1（情态动词）  Q5（动名词）                  │
│                                                         │
│  [返回首页]                                             │
└─────────────────────────────────────────────────────────┘
```

#### 接口（学生端专用）

| Method | URL | 描述 |
|---|---|---|
| `POST` | `/api/student/login` | 学生登录（返回 sessionToken） |
| `POST` | `/api/student/logout` | 退出登录 |
| `GET` | `/api/student/me` | 获取当前学生信息 |
| `GET` | `/api/student/pushes` | 获取推送任务列表 |
| `GET` | `/api/student/pushes/:id` | 获取推送详情（含题目列表） |
| `POST` | `/api/student/sessions` | 开始练习会话 |
| `GET` | `/api/student/sessions/:id` | 获取会话进度（用于断点续练） |
| `POST` | `/api/student/sessions/:id/answer` | 提交单题答案（即时返回对错） |
| `POST` | `/api/student/sessions/:id/complete` | 完成练习，写入掌握状态 |
| `GET` | `/api/student/progress` | 个人学习进度摘要 |

```json
// POST /api/student/sessions/:id/answer
Request: { "q_number": 3, "answer": "B" }
Response:
{
  "success": true,
  "data": {
    "is_correct": false,
    "std_answer": "A",
    "std_answer_text": "Yes, I can.",
    "knowledge_tags": ["情态动词 can"],
    "session_progress": { "answered": 3, "total": 8 }
  }
}

// POST /api/student/sessions/:id/complete
Response:
{
  "success": true,
  "data": {
    "score": 0.75,
    "correct_count": 6,
    "total": 8,
    "mastery": "review",         // 'excellent' | 'review' | 'warning'
    "wrong_questions": [1, 5]
  }
}
```

---

## 四、路由总表

### 教师端路由

| 路径 | 页面 | 功能 |
|---|---|---|
| `/` | 首页仪表盘 | 班级概览、待处理事项 |
| `/classes` | 班级管理 | 班级列表、CRUD |
| `/classes/:id/students` | 学生管理 | 学生列表、账号管理 |
| `/exams` | 试卷列表 | 试卷管理 |
| `/exams/new` | 新建试卷 | 上传Word / Step 1-3 |
| `/exams/:id` | 试卷详情 | 题目查看/编辑 |
| `/exams/:id/answer-sheet` | 答题卡 | 生成/预览/下载 |
| `/exams/:id/ai-preprocess` | AI 预处理 | 获取提示词 + 导入答案 |
| `/exams/:id/grade` | 批改 | 批改流程 + 结果确认 |
| `/mistakes` | 错题库 | 错题查询/管理/推送 |
| `/pushes` | 推送中心 | 推送记录 + 完成跟踪 |
| `/reports` | 分析报告 | 班级/学生报告 |
| `/trash` | 回收站 | 已软删除数据 |

### 学生端路由

| 路径 | 页面 | 功能 |
|---|---|---|
| `/login` | 登录 | 学号+登录码 |
| `/` | 首页 | 任务列表 + 学习进度 |
| `/tasks/:id` | 任务详情 | 查看题目列表 |
| `/tasks/:id/practice` | 练习界面 | 答题卡模式 |
| `/tasks/:id/result` | 完成结果 | 得分+掌握评级 |
| `/history` | 历史记录 | 历史练习和错题本 |

---

## 五、接口总表

### 教师端接口（共 34 个）

| 模块 | 数量 | 接口前缀 |
|---|---|---|
| 班级/学生 | 9 | `/api/classes`, `/api/students` |
| 试卷管理 | 8 | `/api/exams` |
| AI 预处理 | 3 | `/api/exams/:id/ai-prompt`, `/api/exams/:id/import-answers` |
| 批改 | 6 | `/api/exams/:id/grade`, `/api/grading` |
| 错题库 | 8 | `/api/mistakes` |
| 报告 | 3 | `/api/reports` |
| 推送 | 4 | `/api/pushes` |

### 学生端接口（共 11 个）

| 模块 | 数量 | 接口前缀 |
|---|---|---|
| 认证 | 2 | `/api/student/login`, `/api/student/logout` |
| 推送任务 | 2 | `/api/student/pushes` |
| 练习会话 | 4 | `/api/student/sessions` |
| 个人信息 | 3 | `/api/student/me`, `/api/student/progress` |

---

## 六、开发优先级顺序

建议按以下顺序开发，每步可独立验证：

```
Sprint 1 — 数据基础
  ✅ 数据库迁移脚本（现有表改造 + 新增表）
  ✅ 学生账号管理（F1）

Sprint 2 — 试卷流程
  ✅ 试卷导入与解析（F2）
  ✅ 答题卡生成（F3）

Sprint 3 — 批改核心
  ✅ AI 预处理管道 — 外部导入（F4）
  ✅ 自动批改引擎（F5）

Sprint 4 — 错题与分析
  ✅ 错题库（F6）
  ✅ 分析报告（F7）

Sprint 5 — 学生端
  ✅ 学生端登录 + 首页（F9 基础部分）
  ✅ 错题推送（F8）
  ✅ 学生端答题卡模式（F9 完整版）
```

每个 Sprint 对应功能可独立运行和测试。Sprint 3 完成后，整个教师端批改闭环即可完整跑通。

---

*本规格文档由 Rexcheker 需求确认会话（2026-04-21）生成，基于 prd.md v2.0。*
