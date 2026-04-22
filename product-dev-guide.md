# Rexcheker 产品开发执行指南

> **文档版本**：v1.0
> **基于**：mvp-spec-v2.md + Lingoal MVP 技术执行指令集
> **状态**：可直接交予开发团队执行
> **生成时间**：2026-04-21

---

## 目录

1. [概述与术语表](#1-概述与术语表)
2. [核心架构策略](#2-核心架构策略)
3. [身份验证与状态管理](#3-身份验证与状态管理)
4. [数据库与并发防御](#4-数据库与并发防御)
5. [核心业务流程](#5-核心业务流程)
6. [风险防御清单](#6-风险防御清单)
7. [附录](#7-附录)

---

## 1. 概述与术语表

### 1.1 项目背景

Rexcheker 是一款面向英语课堂教学的本地化错题管理系统。教师在 PC 上运行教师端（Server 模式），学生通过手机 H5 经局域网接入。教师导入试卷 → 生成答题卡 → 学生扫码作答 → 系统自动批改（T1-T8）/教师录分（T9-T11）→ 错题自动归档 → 推送复习任务。

### 1.2 术语表

| 术语 | 定义 |
|---|---|
| **教师端** | 运行在教师 PC 上的 FastAPI 后端 + Electron 前端，充当局域网内的 HTTP Server |
| **学生端** | 独立部署的 H5 单页应用，运行在学生手机浏览器中，通过局域网 IP 访问教师端 |
| **Bearer Token** | 替代 Cookie 的身份凭证，存储于 localStorage，请求头格式：`Authorization: Bearer <token>` |
| **WAL 模式** | SQLite Write-Ahead Logging，写操作并行化，减少 I/O 阻塞 |
| **Waitress** | Python WSGI 服务器，支持多线程（`--threads=8`），实现写操作串行化排队 |
| **@with_sqlite_retry** | 数据库写操作装饰器，检测到 `database is locked` 时自动重试 3 次 |
| **get_lan_ip()** | 启动时通过 UDP trick 自动探测本机局域网 IP |
| **F2/F4/F5/F9** | 功能模块编号：F2=试卷导入，F4=AI 预处理，F5=批改引擎，F9=学生端 |
| **T1-T11** | 题型代码：T1=单选，T2=判断，T3=七选五，T4=单空填空，T5=多空填空，T6=改错，T7=阅读理解，T8=补全对话，T9=简答，T10=翻译，T11=写作 |
| **null 容错** | AI 预处理时，未能识别的题目答案必须显式返回 `null` 而非跳过，防止题号索引偏移 |

### 1.3 硬性设计约束（必须遵守）

以下约束为架构级红线，任何代码实现不得违反：

```
✅ 必须：Bearer Token 认证，不使用 Cookie
✅ 必须：localStorage 缓存 Token + api_url
✅ 必须：SQLite WAL 模式 + 重试装饰器 + Waitress --threads=8
✅ 必须：数据库仅存图片相对路径，API 动态拼接完整 URL
✅ 必须：Prompt 强制要求 AI 返回完整题号 JSON，缺失项为 null
✅ 必须：后端校验 expected_keys，AI 跳题时降级确认而非静默偏移
✅ 必须：F9 每答一题写 localStorage，进入答题页检查本地缓存
✅ 必须：每次 ALTER TABLE 前执行 db_backup
```

---

## 2. 核心架构策略

### 2.1 系统架构图

```
┌─────────────────────────────────────────────────────────────────────┐
│                        教师 PC（局域网 Server）                      │
│                                                                     │
│   ┌─────────────────┐          ┌─────────────────────────────────┐ │
│   │  Electron 前端   │          │       FastAPI 后端              │ │
│   │  (教师端 React)   │◄────────►│  (localhost:5000)              │ │
│   │  Port 5001       │  REST    │  ┌──────────────────────────┐   │ │
│   └─────────────────┘          │  │  Waitress --threads=8   │   │ │
│                                 │  │  SQLite WAL mode         │   │ │
│   ┌─────────────────┐          │  │  ┌────────────────────┐  │   │ │
│   │  二维码生成模块   │          │  │  │  exams/            │  │   │ │
│   │  get_lan_ip()   │          │  │  │  students/         │  │   │ │
│   │  ┌───────────┐  │          │  │  │  answer_sheets/    │  │   │ │
│   │  │  QR Code  │  │          │  │  │  grading_results/  │  │   │ │
│   │  │  ?api=URL │  │          │  │  │  wrong_questions/  │  │   │ │
│   │  └───────────┘  │          │  │  └────────────────────┘  │   │ │
│   └─────────────────┘          │  │                            │   │ │
│                                 │  │  /media/<path>  静态文件   │   │ │
│   ┌─────────────────┐          │  └─────────────────────────────────┘ │
│   │  AI 预处理管道   │          │                                     │
│   │  Prompt 生成     │          │  Port 8000  ←─── Firewall 规则      │
│   │  JSON 导入      │          └───────────────────────────────────── │
│   └─────────────────┘                        ▲                      │
└───────────────────────────────────────────────┼──────────────────────┘
                                                │ 局域网 HTTP
                                    ┌───────────┼───────────┐
                              Port 8000      Port 8000     Port 8000
                              ┌─────┴─────┐  ┌─────┴─────┐  ┌─────┴─────┐
                              │ 学生手机1  │  │ 学生手机2  │  │ 学生手机N  │
                              │ H5 浏览器  │  │ H5 浏览器  │  │ H5 浏览器  │
                              │ localSto. │  │ localSto. │  │ localSto. │
                              └───────────┘  └───────────┘  └───────────┘
```

### 2.2 教师端架构（PC Server 模式）

```
技术栈：
  后端：Python 3.11 + FastAPI + SQLite 3（WAL）+ Uvicorn/Waitress
  前端：Electron + React 18 + TypeScript + Vite
  端口：API 8000，教师端 UI 5173/3000（开发）/ Electron 内置

职责：
  ✅ 启动时自动获取局域网 IP（get_lan_ip）
  ✅ 生成并展示学生端登录二维码（含 ?api= 参数）
  ✅ 管理试卷（导入/编辑/答题卡生成）
  ✅ AI 预处理（生成 Prompt + 导入 JSON 结果）
  ✅ 批改（自动 T1-T8 + 人工录分 T9-T11）
  ✅ 错题归档 + 班级分析报告
  ✅ 启动时自检防火墙端口，异常时弹窗引导
```

### 2.3 学生端架构（H5 独立部署）

```
技术栈：
  前端：React 18 + TypeScript + Vite
  部署：独立 Vite 构建目录，部署在教师 PC 的静态文件服务器
        或 Nginx/Waitress 托管在同一台机器的 5002 端口

访问路径：
  学生手机浏览器 → 扫描二维码 → URL 含 ?api=http://192.168.1.x:8000
  → 学生端读取 ?api= 写入 localStorage → 进入登录页

职责：
  ✅ Bearer Token 登录（存储于 localStorage）
  ✅ 接收推送练习列表
  ✅ 答题（T1-T11 各题型 UI）
  ✅ 每题答完即写 localStorage
  ✅ 进入答题页检查本地缓存，存在则提示恢复
  ✅ 提交答案，即时获取对错反馈
```

### 2.4 通信路径约定

```
所有 API 走局域网 HTTP（无 HTTPS，无域名）

学生端 → 教师端：
  POST /api/student/login          登录
  GET  /api/student/pushes          获取推送列表
  GET  /api/student/tasks/:id       获取练习详情+题目
  POST /api/student/tasks/:id/submit  提交答案

教师端 → 后端（本地）：
  POST /api/exams/import            导入试卷
  GET  /api/exams/:id/ai-prompt     获取 AI Prompt
  POST /api/exams/:id/ai-import     导入 AI 结果
  POST /api/exams/:id/grade         执行批改
  GET  /api/exams/:id/report        获取分析报告
```

---

## 3. 身份验证与状态管理

### 3.1 废弃 Cookie，强制 Bearer Token

**原因**：局域网 HTTP 环境下，`SameSite=None` + Cookie 方案会被浏览器拒绝。改用 `Authorization: Bearer <token>` 请求头，token 存于 localStorage，无跨域限制。

#### 后端 Token 生成

```python
# backend/core/auth.py

import jwt
from datetime import datetime, timedelta
from typing import Optional

SECRET_KEY = "rexcheker-local-secret-change-in-production"  # 可移至环境变量
TOKEN_EXPIRE_HOURS = 8  # 覆盖整个上课日


def create_session_token(student_id: str) -> str:
    """生成学生登录 Token，有效期 8 小时"""
    payload = {
        "sub": student_id,
        "type": "student_session",
        "iat": datetime.utcnow(),
        "exp": datetime.utcnow() + timedelta(hours=TOKEN_EXPIRE_HOURS),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm="HS256")


def verify_token(token: str) -> Optional[dict]:
    """验证 Token，返回 payload 或 None（过期/无效）"""
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        return None
    except jwt.InvalidTokenError:
        return None


def student_token_required(f):
    """教师端路由装饰器：验证 Bearer Token"""
    from functools import wraps
    from flask import request, jsonify

    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return jsonify({"success": False, "error": "缺少认证信息", "code": "AUTH_REQUIRED"}), 401

        token = auth_header[7:]  # 去掉 "Bearer " 前缀
        payload = verify_token(token)
        if payload is None:
            return jsonify({"success": False, "error": "Token 无效或已过期", "code": "AUTH_INVALID"}), 401

        request.student_id = payload["sub"]
        return f(*args, **kwargs)
    return decorated
```

#### 前端登录与 Token 存储

```typescript
// frontend-student/src/api/client.ts

const API_BASE_KEY = "rexcheker_api_base";
const TOKEN_KEY = "rexcheker_token";

/** 从 URL 参数或 localStorage 读取 API Base URL */
export function getApiBase(): string {
  const urlParams = new URLSearchParams(window.location.search);
  const urlApi = urlParams.get("api");
  if (urlApi) {
    localStorage.setItem(API_BASE_KEY, urlApi);
    return urlApi;
  }
  return localStorage.getItem(API_BASE_KEY) || "";
}

/** 通用请求封装：自动附加 Bearer Token */
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const base = getApiBase();
  const token = localStorage.getItem(TOKEN_KEY);

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
    signal: AbortSignal.timeout(8000),
  });

  if (res.status === 401) {
    // Token 过期：清除并跳转登录页
    localStorage.removeItem(TOKEN_KEY);
    window.location.href = "/login";
    throw new Error("登录已过期，请重新登录");
  }

  const json = await res.json();
  if (!json.success) {
    throw new Error(json.error || "请求失败");
  }
  return json.data;
}
```

### 3.2 localStorage 缓存策略

```typescript
// frontend-student/src/utils/storage.ts

const STORAGE_KEYS = {
  API_BASE: "rexcheker_api_base",    // 教师端内网 URL
  TOKEN:     "rexcheker_token",      // Bearer Token
  SESSION_PREFIX: "rexcheker_session_", // 答题进度前缀
} as const;

/**
 * 存储格式：rexcheker_session_{sessionId}
 * 在答题过程中实时写入，页面刷新后可恢复
 */
interface LocalSession {
  sessionId: string;
  pushId: string;
  studentId: string;
  answers: Record<number, string>;  // { q_number: answer }
  lastSavedAt: string;               // ISO 时间
  isCompleted: boolean;
  apiBase: string;                   // 缓存 API Base，IP 变化时兜底
}

function sessionKey(sessionId: string): string {
  return `${STORAGE_KEYS.SESSION_PREFIX}${sessionId}`;
}

export function saveAnswerLocally(
  sessionId: string,
  pushId: string,
  studentId: string,
  qNum: number,
  answer: string,
  apiBase: string
): void {
  const key = sessionKey(sessionId);
  const existing: LocalSession = JSON.parse(
    localStorage.getItem(key) || JSON.stringify({
      sessionId, pushId, studentId,
      answers: {}, lastSavedAt: "", isCompleted: false, apiBase,
    })
  );
  existing.answers[qNum] = answer;
  existing.lastSavedAt = new Date().toISOString();
  existing.apiBase = apiBase; // 同步最新 IP
  localStorage.setItem(key, JSON.stringify(existing));
}

export function loadSession(sessionId: string): LocalSession | null {
  const key = sessionKey(sessionId);
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try {
    const session: LocalSession = JSON.parse(raw);
    return session.isCompleted ? null : session; // 已完成的不恢复
  } catch {
    localStorage.removeItem(key); // 损坏记录清除
    return null;
  }
}

export function clearSession(sessionId: string): void {
  localStorage.removeItem(sessionKey(sessionId));
}
```

---

## 4. 数据库与并发防御

### 4.1 SQLite WAL 模式配置（必须）

```python
# backend/core/database.py

import sqlite3, os
from contextlib import contextmanager
from functools import wraps
import time

DB_PATH = os.path.join(os.path.dirname(__file__), "..", "rexcheker.db")

# 全局连接池（WAL 模式单连接即可，高并发由 Waitress 线程处理）
_conn = None


def get_connection() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(DB_PATH, timeout=30, check_same_thread=False)
        _conn.row_factory = sqlite3.Row
        _enable_wal_mode(_conn)
        _create_tables(_conn)
    return _conn


def _enable_wal_mode(conn: sqlite3.Connection):
    """必须：启用 WAL 模式，写操作不阻塞读操作"""
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")   # 平衡性能与安全性
    conn.execute("PRAGMA busy_timeout=30000")   # 30s 写锁等待
    conn.execute("PRAGMA cache_size=-64000")    # 64MB 缓存
    conn.execute("PRAGMA foreign_keys=ON")


@contextmanager
def get_db():
    """所有数据库操作的入口上下文管理器"""
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise


def with_sqlite_retry(retries: int = 3):
    """
    数据库写操作装饰器：检测到 'database is locked' 时自动重试
    配合 WAL 模式 + timeout=30 使用，14 人并发下成功率接近 100%
    """
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            last_error = None
            for attempt in range(retries):
                try:
                    return func(*args, **kwargs)
                except sqlite3.OperationalError as e:
                    if "database is locked" in str(e) and attempt < retries - 1:
                        last_error = e
                        time.sleep(0.2 * (attempt + 1))  # 0.2s / 0.4s / 0.6s
                        continue
                    raise
            raise last_error  # 所有重试均失败
        return wrapper
    return decorator
```

### 4.2 Waitress 多线程部署配置

```python
# backend/run.py

"""
启动命令：
  waitress-serve --host=0.0.0.0 --port=8000 --threads=8 backend.app:app

说明：
  --threads=8：物理上最多 8 个并发写操作，其余请求排队
  SQLite WAL 模式下，8 线程完全满足 14 人班级的并发写入需求
  禁止使用 --workers>1（多进程共享 SQLite 会导致文件锁冲突）
"""

import os
from waitress import serve
from backend.app import app

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    print(f"启动服务：http://0.0.0.0:{port}")
    print(f"数据库：{os.path.abspath('rexcheker.db')}")
    serve(app, host="0.0.0.0", port=port, threads=8)
```

### 4.3 迁移前强制备份

```python
# backend/core/backup.py

import shutil, os, sqlite3
from datetime import datetime

BACKUP_DIR = os.path.join(os.path.dirname(__file__), "..", "backups")


def db_backup():
    """每次 ALTER TABLE 前必须调用此函数"""
    os.makedirs(BACKUP_DIR, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    db_path = os.path.join(os.path.dirname(__file__), "..", "rexcheker.db")
    backup_path = os.path.join(BACKUP_DIR, f"rexcheker_{ts}.db")
    shutil.copy2(db_path, backup_path)
    print(f"[备份完成] {backup_path}")
    return backup_path


def run_migration(sql_statements: list[str]):
    """安全的迁移执行器：先备份，再执行"""
    db_backup()
    conn = sqlite3.connect(os.path.join(os.path.dirname(__file__), "..", "rexcheker.db"))
    try:
        for stmt in sql_statements:
            conn.execute(stmt)
        conn.commit()
        print("[迁移成功]")
    finally:
        conn.close()
```

### 4.4 核心表结构

```sql
-- ============================================================
-- exams：试卷主表
-- ============================================================
CREATE TABLE IF NOT EXISTS exams (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  subject         TEXT,
  grade_level     TEXT,
  total_score     INTEGER DEFAULT 100,
  question_count  INTEGER DEFAULT 0,
  status          TEXT DEFAULT 'draft',  -- draft | published | graded
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  is_deleted      INTEGER DEFAULT 0
);

-- ============================================================
-- questions：题目表（支持 T1~T11 全题型）
-- ============================================================
CREATE TABLE IF NOT EXISTS questions (
  id            TEXT PRIMARY KEY,
  exam_id       TEXT NOT NULL,
  q_number      INTEGER NOT NULL,
  q_type        TEXT NOT NULL,        -- T1~T11
  content       TEXT,                  -- 题干（纯文本）
  image_url     TEXT,                   -- 图片相对路径（动态拼接）
  options       TEXT,                  -- JSON：选择题选项
  std_answer    TEXT,                  -- 标准答案
  alt_answers   TEXT,                  -- JSON：允许的替代答案列表
  score         INTEGER DEFAULT 1,
  created_at    TEXT NOT NULL,
  is_deleted    INTEGER DEFAULT 0,
  FOREIGN KEY (exam_id) REFERENCES exams(id),
  UNIQUE (exam_id, q_number)
);

CREATE INDEX idx_questions_exam ON questions(exam_id, q_number);

-- ============================================================
-- students：学生表
-- ============================================================
CREATE TABLE IF NOT EXISTS students (
  id          TEXT PRIMARY KEY,
  student_no  TEXT UNIQUE NOT NULL,   -- 学号
  name        TEXT NOT NULL,
  class_name  TEXT,
  login_code  TEXT NOT NULL,          -- 随机 4 位码
  created_at  TEXT NOT NULL,
  is_deleted  INTEGER DEFAULT 0
);

CREATE INDEX idx_student_no ON students(student_no);

-- ============================================================
-- answer_sheets：答卷表（一次练习对应一条记录）
-- ============================================================
CREATE TABLE IF NOT EXISTS answer_sheets (
  id          TEXT PRIMARY KEY,
  exam_id     TEXT NOT NULL,
  student_id  TEXT NOT NULL,
  push_id     TEXT,                    -- 推送任务 ID（可空）
  source      TEXT NOT NULL,           -- 'student_web' | 'imported' | 'paper'
  status      TEXT DEFAULT 'in_progress', -- in_progress | submitted | graded
  submitted_at TEXT,
  graded_at   TEXT,
  total_score INTEGER,
  created_at  TEXT NOT NULL,
  is_deleted  INTEGER DEFAULT 0,
  FOREIGN KEY (exam_id) REFERENCES exams(id),
  FOREIGN KEY (student_id) REFERENCES students(id)
);

CREATE INDEX idx_sheet_student ON answer_sheets(student_id, exam_id);

-- ============================================================
-- grading_results：批改结果表
-- ============================================================
CREATE TABLE IF NOT EXISTS grading_results (
  id                  TEXT PRIMARY KEY,
  answer_sheet_id     TEXT NOT NULL,
  q_number            INTEGER NOT NULL,
  q_type              TEXT NOT NULL,
  student_answer      TEXT,            -- 学生答案原文（可为 NULL）
  std_answer          TEXT,            -- 标准答案
  is_correct          INTEGER,         -- 1=正确, 0=错误, NULL=未批改
  auto_grade_status   TEXT,            -- auto | manual | pending
  score               INTEGER,
  graded_at           TEXT,
  FOREIGN KEY (answer_sheet_id) REFERENCES answer_sheets(id)
);

CREATE INDEX idx_result_sheet ON grading_results(answer_sheet_id);

-- ============================================================
-- wrong_questions：错误题库
-- ============================================================
CREATE TABLE IF NOT EXISTS wrong_questions (
  id              TEXT PRIMARY KEY,
  student_id      TEXT NOT NULL,
  exam_id         TEXT NOT NULL,
  q_number        INTEGER NOT NULL,
  q_type          TEXT NOT NULL,
  wrong_answer    TEXT,
  std_answer      TEXT,
  times_wrong     INTEGER DEFAULT 1,
  last_wrong_at   TEXT NOT NULL,
  review_status   TEXT DEFAULT 'pending', -- pending | reviewed | mastered
  created_at      TEXT NOT NULL,
  is_deleted      INTEGER DEFAULT 0,
  FOREIGN KEY (student_id) REFERENCES students(id),
  FOREIGN KEY (exam_id) REFERENCES exams(id)
);

CREATE INDEX idx_wrong_student ON wrong_questions(student_id);
CREATE INDEX idx_wrong_review ON wrong_questions(student_id, review_status);

-- ============================================================
-- push_tasks：推送任务表
-- ============================================================
CREATE TABLE IF NOT EXISTS push_tasks (
  id          TEXT PRIMARY KEY,
  exam_id     TEXT NOT NULL,
  title       TEXT NOT NULL,
  description TEXT,
  due_at      TEXT,
  created_at  TEXT NOT NULL,
  is_deleted  INTEGER DEFAULT 0,
  FOREIGN KEY (exam_id) REFERENCES exams(id)
);

-- ============================================================
-- push_records：推送记录表（谁收到了哪个推送）
-- ============================================================
CREATE TABLE IF NOT EXISTS push_records (
  id          TEXT PRIMARY KEY,
  push_id     TEXT NOT NULL,
  student_id  TEXT NOT NULL,
  session_id  TEXT,
  status      TEXT DEFAULT 'unread',  -- unread | in_progress | submitted
  received_at TEXT NOT NULL,
  FOREIGN KEY (push_id) REFERENCES push_tasks(id),
  FOREIGN KEY (student_id) REFERENCES students(id)
);
```

---

## 5. 核心业务流程

### 5.1 F2：试卷导入——Word 约定优于配置

#### 5条解析约定

| # | 约定 | 示例 |
|---|---|---|
| 1 | 题号行格式：`第1题`、`第1小题`、`1.`、`(1)` 均可识别 | `第1题` → q_number=1 |
| 2 | 题型标记：`[T1]`、`单选` → T1；`[T4]`、`填空` → T4 | 无标记默认 T1 |
| 3 | 选项格式：`A. xxx`、`A.xxx`、`A.xxx（正确）` | 提取 A.xxx 为选项文本 |
| 4 | 标准答案：答案行的 `答案：` 后内容；或 `[答案A]` 格式 | 单选取选项字母；多空取 `\|` 分隔 |
| 5 | 图片：Word 中内嵌图片，下方或上方紧跟题号行 → 归属该题 | 图片存入 `uploads/static/exams/{exam_id}/` |

#### Word 解析器核心代码

```python
# backend/services/word_parser.py

import re, uuid, json, os
from docx import Document
from docx.oxml.ns import qn
from PIL import Image
import io

QTYPE_KEYWORDS = {
    "T1": ["单选", "选择题", "单项选择"],
    "T2": ["判断", "对错"],
    "T3": ["七选五", "七选"],
    "T4": ["填空", "单词填空", "单空"],
    "T5": ["多空", "多空填空", "用所给词的适当形式填空"],
    "T6": ["改错", "句型转换"],
    "T7": ["阅读", "阅读理解"],
    "T8": ["补全", "对话补全"],
    "T9": ["简答", "回答问题", "问答"],
    "T10": ["翻译", "中译英", "英译中"],
    "T11": ["写作", "书面表达", "作文"],
}

TAGS = {"T1","T2","T3","T4","T5","T6","T7","T8","T9","T10","T11"}


def parse_docx(filepath: str, exam_id: str, static_dir: str) -> list[dict]:
    doc = Document(filepath)
    questions = []
    current = None
    image_map = extract_images(doc, exam_id, static_dir)

    for para in doc.paragraphs:
        text = para.text.strip()
        if not text:
            continue

        # 检测题号行
        q_match = re.match(r"^(第?\d+[小题题]?|[（(]?\d+[）)])\s*", text)
        if q_match and len(text) < 60:
            q_num = int(re.search(r"\d+", q_match.group()).group())
            q_type = detect_qtype(text)

            # 保存上一题
            if current:
                questions.append(finalize_question(current))

            current = {
                "id": str(uuid.uuid4()),
                "exam_id": exam_id,
                "q_number": q_num,
                "q_type": q_type,
                "content": "",
                "image_url": None,
                "options": {},
                "std_answer": None,
            }
            # 题干从题号后开始
            current["content"] = text[q_match.end():].strip()
            continue

        # 检测选项
        opt_match = re.match(r"^([A-G])[.、](.+)", text)
        if opt_match and current:
            current["options"][opt_match.group(1)] = opt_match.group(2).strip()
            continue

        # 检测答案行
        ans_match = re.search(r"[答案Answer][][：:]\s*(.+)", text)
        if ans_match and current:
            current["std_answer"] = parse_std_answer(ans_match.group(1), current["q_type"])
            continue

        # 追加到当前题干
        if current:
            current["content"] += "\n" + text

    if current:
        questions.append(finalize_question(current))

    return questions


def detect_qtype(text: str) -> str:
    """从文本中识别题型标记"""
    text_upper = text.upper()
    for tag in TAGS:
        if tag in text_upper:
            return tag
    for qtype, keywords in QTYPE_KEYWORDS.items():
        if any(kw in text for kw in keywords):
            return qtype
    return "T1"  # 默认单选


def parse_std_answer(ans_text: str, q_type: str) -> str:
    """解析标准答案文本"""
    ans = ans_text.strip()
    if q_type == "T1":
        m = re.search(r"\b([A-D])\b", ans, re.IGNORECASE)
        return m.group(1).upper() if m else ans
    elif q_type == "T5":
        return ans.replace("，", "|").replace(",", "|")  # 多空分隔符统一
    return ans


def extract_images(doc: Document, exam_id: str, static_dir: str) -> dict:
    """提取 .docx 内嵌图片，返回 {rId: relative_path}"""
    image_map = {}
    img_dir = os.path.join(static_dir, "exams", exam_id)
    os.makedirs(img_dir, exist_ok=True)

    for rel in doc.part.rels.values():
        if "image" not in rel.reltype:
            continue
        blob = rel.target_part.blob
        ext = rel.target_part.content_type.split("/")[-1]
        if ext not in ("png", "jpeg", "jpg", "gif"):
            ext = "png"
        filename = f"{uuid.uuid4().hex[:8]}.{ext}"
        filepath = os.path.join(img_dir, filename)

        # 自动压缩：宽 > 800px 时压缩
        img = Image.open(io.BytesIO(blob))
        if img.width > 800:
            ratio = 800 / img.width
            img = img.resize((800, int(img.height * ratio)), Image.LANCZOS)
        img.save(filepath, optimize=True)

        image_map[rel.rId] = f"exams/{exam_id}/{filename}"

    return image_map


def finalize_question(q: dict) -> dict:
    """将选项 JSON 序列化，存入数据库"""
    q["options"] = json.dumps(q["options"], ensure_ascii=False)
    return q
```

### 5.2 F4：AI 预处理管道——动态 Prompt 引擎

#### 核心逻辑

```
老师选择试卷 → 系统生成 Prompt → 老师复制到 Gemini/豆包
  → 上传答题卡图片 → AI 输出 JSON → 老师导入 JSON → 系统解析写入数据库
```

#### Prompt 构建函数

```python
# backend/services/prompt_builder.py

import json, hashlib
from typing import List, Dict

QTYPE_DESC = {
    "T1": "单项选择题（识别答题卡打钩的选项字母 A/B/C/D）",
    "T2": "判断题（T=对/√，F=错/×）",
    "T3": "七选五（识别打钩的选项字母 A~G）",
    "T4": "单空填空题（识别手写文字，原样转录）",
    "T5": "多空填空题（识别每空手写内容，用 | 分隔，如 running|quickly）",
    "T6": "改错题（识别手写答案）",
    "T7": "阅读理解（每题选 A/B/C/D，格式：A/B/C/D）",
    "T8": "补全对话（选字母 A~G）",
    "T9": "简答题（手写简短回答，原样转录）",
    "T10": "翻译题（手写，原样转录）",
    "T11": "写作题（跳过，不识别）",
}


def build_prompt(exam_id: str, questions: List[Dict]) -> Dict:
    """动态生成高质量 AI 识别 Prompt"""
    active_qs = [q for q in questions if q["q_type"] != "T11"]

    # Part 1: 角色定义
    role = (
        "你是一个专业的英语考试答题卡识别助手。"
        "我将提供学生答题卡的图片，请严格按照下方规则识别每道题的答案，"
        "以标准 JSON 格式输出。不要输出 JSON 以外的任何文字。\n"
    )

    # Part 2: 题目列表
    q_lines = []
    for q in active_qs:
        line = f"  第{q['q_number']}题：{QTYPE_DESC.get(q['q_type'], '未知题型')}"
        if q.get("options"):
            opts = "、".join([f"{k}.{v}" for k, v in json.loads(q["options"]).items()])
            line += f"（选项：{opts}）"
        q_lines.append(line)
    q_block = "答题卡包含以下题目：\n" + "\n".join(q_lines)

    # Part 3: 输出格式（带 Schema 强制约束）
    format_block = f"""请以严格 JSON 格式输出，结构如下：

```json
{{
  "student_name": "识别到的学生姓名，未知填 null",
  "answers": {{
    "1": "第1题答案",
    "2": "第2题答案",
    ...
  }}
}}
```

**强制规则（必须遵守）：**
1. answers 对象中必须包含每一道题的题号，不得遗漏任何一题
2. 无法识别的题目，**必须显式返回 null**，严禁跳过题号
   示例：`{{"1": "A", "2": null, "3": "B"}}` ✓ 正确
   示例：`{{"1": "A", "3": "B"}}` ✗ 错误（缺少第2题！）
3. 选择题只写字母（A/B/C/D），不写选项文本
4. 多空填空题用竖线 | 分隔各空答案，如 `"running|quickly"`
5. 如果包含多名学生，返回 JSON 数组，每个元素的 answers 键集合必须完全相同"""

    # Part 4: 注意事项
    notes = """识别注意事项：
- 只识别打钩（✓）的选项，不识别划掉的
- 手写文字保留原样拼写（包括错误拼写），不要纠错
- 图片模糊时，对应题填 null 而非猜测"""

    full_prompt = "\n\n".join([role, q_block, format_block, notes])
    version = hashlib.sha256(full_prompt.encode()).hexdigest()[:8]

    return {
        "prompt": full_prompt,
        "version": version,
        "q_count": len(active_qs),
        "expected_keys": [str(q["q_number"]) for q in active_qs],
    }
```

#### AI 结果导入（校验 + 写入）

```python
# backend/services/ai_import.py

import json
from backend.core.database import with_sqlite_retry


def validate_ai_result(ai_data: dict, expected_keys: list) -> dict:
    """
    校验 AI 返回的 answers 结构完整性。
    防止 AI 跳题导致题号索引偏移。
    """
    answers = ai_data.get("answers", {})
    actual_keys = set(str(k) for k in answers.keys())
    expected_set = set(str(k) for k in expected_keys)

    missing = sorted(expected_set - actual_keys)  # AI 漏掉的题号
    extra   = sorted(actual_keys - expected_set)   # AI 多余的题号

    return {"valid": len(missing) == 0, "missing": missing, "extra": extra}


@with_sqlite_retry(retries=3)
def import_single_result(
    sheet_id: str,
    ai_data: dict,
    expected_keys: list,
    conn
) -> dict:
    """
    将单条 AI 识别结果写入 grading_results 表。
    - 校验结构完整性
    - null 值正常写入（student_answer = NULL），不断言失败
    - 返回校验结果供前端展示告警
    """
    check = validate_ai_result(ai_data, expected_keys)
    answers = ai_data.get("answers", {})

    for q_num in expected_keys:
        student_answer = answers.get(str(q_num))  # None = AI 无法识别，正常写入
        status = "pending" if student_answer is None else "auto"

        conn.execute("""
            INSERT OR REPLACE INTO grading_results
            (id, answer_sheet_id, q_number, q_type, student_answer, auto_grade_status)
            VALUES (?, ?, ?, ?,
                    (SELECT q_type FROM questions WHERE q_number=? AND answer_sheet_id IN
                     (SELECT exam_id FROM answer_sheets WHERE id=?)),
                    ?, ?)
        """, (str(uuid.uuid4()), sheet_id, q_num, q_num, sheet_id,
              student_answer, status))

    return {
        "warnings": check["missing"],  # 前端展示缺失题号
        "valid": check["valid"],
    }


# GET /api/exams/:id/ai-prompt
@app.route("/api/exams/<exam_id>/ai-prompt")
def get_ai_prompt(exam_id):
    questions = db.execute(
        "SELECT * FROM questions WHERE exam_id=? AND is_deleted=0 ORDER BY q_number",
        (exam_id,)
    ).fetchall()
    result = build_prompt(exam_id, [dict(q) for q in questions])
    return jsonify({"success": True, "data": result})
```

#### 前端导入预览页

```
┌──────────────────────────────────────────────────────────────┐
│  导入预览：识别到 35 名学生，27 道题                         │
│  ────────────────────────────────────────────────────────   │
│  ✅ 结构完整：32 人                                          │
│  ⚠️ 缺失题号（需人工核查）：3 人                             │
│       张三：第14题(T5)、第22题(T9)                           │
│       李四：第8题(T1)                                        │
│  ────────────────────────────────────────────────────────   │
│  [取消导入]                              [确认导入（含 null）] │
└──────────────────────────────────────────────────────────────┘
```

### 5.3 F5：批改降级策略

#### T1-T8：规则引擎自动批改

```python
# backend/services/grader.py

import re, unicodedata


def normalize(raw: str) -> str:
    """通用答案规范化：去首尾空白→小写→全角转半角→合并空格"""
    if raw is None:
        return ""
    s = raw.strip().lower()
    s = unicodedata.normalize("NFKC", s)
    s = re.sub(r"\s+", " ", s)
    return s


def grade_single(q_type: str, student_raw: str, std_raw: str,
                 alt_answers_json: str = None) -> dict:
    """
    单题批改，返回 {is_correct: bool, score: int, reason: str}
    """
    if student_raw is None:
        return {"is_correct": False, "score": 0, "reason": "未作答"}

    std = normalize(std_raw)
    student = normalize(student_raw)

    # ---- T1 单选：精确匹配 ----
    if q_type == "T1":
        is_correct = student == std
        return {"is_correct": is_correct, "score": 1 if is_correct else 0, "reason": ""}

    # ---- T2 判断：规范化 T/F ----
    if q_type == "T2":
        norm_map = {"t": "T", "true": "T", "√": "T", "对": "T", "正确": "T",
                    "f": "F", "false": "F", "×": "F", "错": "F", "错误": "F"}
        student_n = norm_map.get(student, student.upper())
        std_n = norm_map.get(std, std.upper())
        is_correct = student_n == std_n and student_n in ("T", "F")
        return {"is_correct": is_correct, "score": 1 if is_correct else 0, "reason": ""}

    # ---- T3 七选五：多选字母串行化后比对 ----
    if q_type == "T3":
        student_letters = sorted(re.findall(r"[A-G]", student.upper()))
        std_letters = sorted(re.findall(r"[A-G]", std.upper()))
        is_correct = student_letters == std_letters
        return {"is_correct": is_correct, "score": 1 if is_correct else 0, "reason": ""}

    # ---- T4 单空填空：精确匹配（含备选答案）----
    if q_type in ("T4", "T6"):
        alts = []
        if alt_answers_json:
            alts = [normalize(a) for a in json.loads(alt_answers_json)]
        is_correct = student == std or student in alts
        return {"is_correct": is_correct, "score": 1 if is_correct else 0,
                "reason": "" if is_correct else f"学生答案: {student_raw}"}

    # ---- T5 多空填空：逐空比对 ----
    if q_type == "T5":
        student_parts = [normalize(p) for p in student.split("|")]
        std_parts = [normalize(p) for p in std.split("|")]
        if len(student_parts) != len(std_parts):
            return {"is_correct": False, "score": 0,
                    "reason": f"空数不匹配：期望{len(std_parts)}空，得到{len(student_parts)}空"}
        correct_count = sum(1 for s, t in zip(student_parts, std_parts) if s == t)
        return {"is_correct": correct_count == len(std_parts),
                "score": round(correct_count / len(std_parts), 2),
                "reason": f"正确 {correct_count}/{len(std_parts)} 空"}

    # ---- T7 阅读理解：/ 分隔多题 ----
    if q_type == "T7":
        student_answers = [normalize(p) for p in re.split(r"[/,]", student)]
        std_answers = [normalize(p) for p in re.split(r"[/,]", std)]
        is_correct = student_answers == std_answers
        return {"is_correct": is_correct, "score": 1 if is_correct else 0, "reason": ""}

    # ---- T8 补全对话：字母序列比对 ----
    if q_type == "T8":
        student_letters = re.findall(r"[A-G]", student.upper())
        std_letters = re.findall(r"[A-G]", std.upper())
        is_correct = student_letters == std_letters
        return {"is_correct": is_correct, "score": 1 if is_correct else 0, "reason": ""}

    # ---- T9/T10/T11：人工批改 ----
    if q_type in ("T9", "T10", "T11"):
        return {"is_correct": None, "score": None, "reason": "需人工批改"}

    return {"is_correct": False, "score": 0, "reason": "未知题型"}
```

#### T9-T11：人工录分面板

```python
# POST /api/exams/:id/grade-manual
@app.route("/api/exams/<exam_id>/grade-manual", methods=["POST"])
@student_token_required
def grade_manual(exam_id):
    """教师批量录入 T9/T10/T11 分数"""
    data = request.json
    records = data.get("records", [])  # [{sheet_id, q_number, score}]

    for r in records:
        db.execute("""
            UPDATE grading_results
            SET score=?, auto_grade_status='manual', graded_at=?
            WHERE answer_sheet_id=? AND q_number=?
        """, (r["score"], datetime.now().isoformat(), r["sheet_id"], r["q_number"]))

    return jsonify({"success": True, "data": {"updated": len(records)}})
```

教师端"快速录分"面板：按学生分列，T9/T10 输入分值，T11 输入 0-15 分，批量提交。

### 5.4 F9：学生端断点续传

#### 完整恢复流程

```typescript
// frontend-student/src/pages/TaskPage.tsx

import { useSessionRecovery } from "../hooks/useSessionRecovery";
import { saveAnswerLocally } from "../utils/storage";
import { apiRequest } from "../api/client";

export function TaskPage({ pushId, sessionId }: Props) {
  const { recoveredAnswers, hasLocalDraft } = useSessionRecovery(pushId, sessionId);
  const [currentQ, setCurrentQ] = useState(1);
  const [answers, setAnswers] = useState<Record<number, string>>(recoveredAnswers);

  // 每题作答后：写入 localStorage + 尝试提交服务端
  async function handleAnswer(qNum: number, answer: string) {
    // 1. 立即写本地（防丢）
    const apiBase = localStorage.getItem("rexcheker_api_base") || "";
    saveAnswerLocally(sessionId, pushId, studentId, qNum, answer, apiBase);

    // 2. 乐观更新 UI
    setAnswers(prev => ({ ...prev, [qNum]: answer }));

    // 3. 尝试提交服务端（带重试）
    try {
      await submitWithRetry(`/api/student/tasks/${pushId}/submit`, {
        session_id: sessionId,
        q_number: qNum,
        answer,
      });
    } catch {
      // 网络失败：本地已暂存，下次进入页面可恢复
      console.warn("提交失败，已本地暂存");
    }
  }

  // 恢复提示 UI
  if (hasLocalDraft) {
    const answeredCount = Object.keys(recoveredAnswers).length;
    return (
      <RecoveryPrompt
        answeredCount={answeredCount}
        recoveredAnswers={recoveredAnswers}
        onContinue={() => setAnswers(recoveredAnswers)}
        onRestart={() => {
          clearSession(sessionId);
          setAnswers({});
        }}
      />
    );
  }

  return <AnswerCard question={questions[currentQ]} onAnswer={handleAnswer} />;
}

// 重试逻辑（来自 2.3 节）
async function submitWithRetry(url: string, body: object, attempt = 0): Promise<void> {
  const delays = [1000, 2000, 4000];
  try {
    await apiRequest(url, { method: "POST", body: JSON.stringify(body) });
  } catch (err) {
    if (attempt < delays.length) {
      await new Promise(r => setTimeout(r, delays[attempt]));
      return submitWithRetry(url, body, attempt + 1);
    }
    // 全部失败：已在 saveAnswerLocally 中暂存，抛出以触发 UI 提示
    throw err;
  }
}
```

#### 恢复提示组件 UI

```
┌─────────────────────────────────────────────────┐
│  🔄 检测到未完成的练习                            │
│  ─────────────────────────────────────────────   │
│  上次做到第 14 题，已作答 13 道（共 27 道）      │
│  暂存时间：今天 14:32                           │
├─────────────────────────────────────────────────┤
│  [继续上次答题]         [重新开始]               │
└─────────────────────────────────────────────────┘
```

#### Token 有效期设计

```
上课日 08:00-16:00：Token 有效，学生无需中途重新登录
Token 过期后：学生重新扫码登录，本地暂存答案仍可继续使用
一个推送任务的 localStorage 记录：完成后 24h 自动清除
```

---

## 6. 风险防御清单

### 6.1 防火墙——启动时自检

```python
# backend/core/startup_check.py

import socket, sys, os

def check_firewall(port: int = 8000) -> dict:
    """检测指定端口是否可从外部访问"""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(2)
    result = s.connect_ex(("127.0.0.1", port))
    s.close()

    if result != 0:
        return {
            "ok": False,
            "issue": "端口被占用",
            "action": f"请检查端口 {port} 是否被其他程序占用",
        }

    # 检测对外监听能力
    try:
        test_s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        test_s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        test_s.bind(("0.0.0.0", port))
        test_s.close()
        return {"ok": True}
    except OSError as e:
        return {
            "ok": False,
            "issue": "无法绑定端口（可能被防火墙拦截）",
            "action": (
                f"请在系统防火墙中允许 Python 应用接受传入连接：\n"
                f"  macOS：系统设置 → 隐私与安全性 → 防火墙 → 选项 → 添加 python3\n"
                f"  Windows：控制面板 → Windows Defender 防火墙 → 允许应用"
            ),
        }


def startup_warn():
    """Flask 启动时调用，打印警告信息"""
    result = check_firewall(8000)
    if not result["ok"]:
        print("=" * 60)
        print("⚠️  网络连接自检失败")
        print(f"  问题：{result['issue']}")
        print(f"  操作：{result['action']}")
        print("=" * 60)
```

### 6.2 IP 变动——实时监控与提示

```python
# backend/core/lan_ip.py

import socket, uuid

_cached_ip = None


def get_lan_ip() -> str:
    """
    通过 UDP trick 自动探测本机局域网 IP。
    原理：创建 UDP Socket 连接外部 DNS（不实际发包），
          操作系统自动选择正确的出口网卡和 IP。
    """
    global _cached_ip
    if _cached_ip:
        return _cached_ip

    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 53))  # 不实际发包
        ip = s.getsockname()[0]
        s.close()
        _cached_ip = ip
        return ip
    except Exception:
        return "127.0.0.1"


def get_qr_url(port: int = 8000) -> str:
    """生成含 api= 参数的二维码 URL"""
    ip = get_lan_ip()
    return f"http://{ip}:{port}/student/login?api=http://{ip}:{port}"
```

教师端 UI：顶部固定区域显示当前 IP，IP 变化时高亮闪烁提示"IP 已变更，请重新扫码"。

### 6.3 数据安全——迁移强制备份

```python
# backend/migrations/run.py
# 所有迁移脚本的模板

import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from core.backup import db_backup, run_migration

if __name__ == "__main__":
    print("正在备份数据库...")
    db_backup()

    print("正在执行迁移...")
    run_migration([
        "ALTER TABLE questions ADD COLUMN tags TEXT",
        "CREATE INDEX IF NOT EXISTS idx_wrong_times ON wrong_questions(times_wrong)",
    ])

    print("迁移完成 ✓")
```

---

## 7. 附录

### 7.1 核心 API 定义

#### API 1：学生登录

```http
POST /api/student/login
Content-Type: application/json

{
  "student_no": "2024001",
  "login_code": "3742"
}
```

| 响应字段 | 类型 | 说明 |
|---|---|---|
| success | bool | 是否成功 |
| data.token | string | Bearer Token（有效期 8h） |
| data.student_id | string | 学生 UUID |
| data.name | string | 学生姓名 |
| data.class_name | string | 班级名称 |

```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIs...",
    "student_id": "a1b2c3d4...",
    "name": "张三",
    "class_name": "初三(1)班"
  }
}
```

#### API 2：学生端获取推送任务列表

```http
GET /api/student/pushes
Authorization: Bearer <token>
```

```json
{
  "success": true,
  "data": [
    {
      "push_id": "p001",
      "title": "Module 3 单元测试",
      "description": "共 27 题，满分 100 分",
      "due_at": "2026-04-21T15:00:00",
      "status": "unread",
      "received_at": "2026-04-21T09:00:00"
    }
  ]
}
```

#### API 3：提交单题答案（即时反馈）

```http
POST /api/student/tasks/:push_id/submit
Authorization: Bearer <token>
Content-Type: application/json

{
  "session_id": "sess_abc123",
  "q_number": 5,
  "answer": "running|quickly"
}
```

| 响应字段 | 类型 | 说明 |
|---|---|---|
| success | bool | 是否成功 |
| data.is_correct | bool | 是否正确（仅 T1-T8） |
| data.auto_grade_status | string | auto/pending（AI 未识别时 pending） |
| data.retry | bool | 服务端要求重试（写锁竞争） |

```json
{
  "success": true,
  "data": {
    "is_correct": true,
    "auto_grade_status": "auto",
    "retry": false
  }
}
```

#### API 4：执行批改（教师端）

```http
POST /api/exams/:exam_id/grade
Authorization: Bearer <admin_token>
Content-Type: application/json

{
  "source": "student_web"  // student_web | imported
}
```

```json
{
  "success": true,
  "data": {
    "total_sheets": 35,
    "auto_graded": 28,
    "manual_required": 7,
    "report_id": "r001"
  }
}
```

#### API 5：获取班级分析报告

```http
GET /api/exams/:exam_id/report
Authorization: Bearer <admin_token>
```

```json
{
  "success": true,
  "data": {
    "exam_title": "Module 3 单元测试",
    "total_students": 35,
    "class_avg_score": 82.4,
    "top_score": 98,
    "bottom_score": 45,
    "question_stats": [
      {
        "q_number": 5,
        "q_type": "T5",
        "correct_rate": 0.43,
        "wrong_students": ["张三", "李四", "王五", ...]
      }
    ],
    "knowledge_weak_points": [
      {"tag": "动词时态", "wrong_count": 12},
      {"tag": "介词搭配", "wrong_count": 9}
    ]
  }
}
```

### 7.2 Sprint 规划（5个 Sprint）

```
════════════════════════════════════════════════════════════
Sprint 1 — 基础设施 + 局域网连通（1周）
════════════════════════════════════════════════════════════

目标：骨架搭建完成，局域网连通验证通过

验收标准：
  ✅ 手机扫教师端二维码，能打开学生端登录页
  ✅ 学生用学号+登录码能成功登录（Token 获取）
  ✅ 14 台设备同时连接后端，HTTP 200 无报错（ab/hey 压测）

任务清单：
  [ ] 1.1  数据库迁移（WAL 模式 + 8张核心表 + 索引）
  [ ] 1.2  get_lan_ip() 自动探测局域网 IP
  [ ] 1.3  二维码生成（含 ?api= 参数）
  [ ] 1.4  CORS 配置（Bearer Token 认证通道）
  [ ] 1.5  学生账号 CRUD + 批量导入
  [ ] 1.6  学生端登录页（学号+码 → Token → localStorage）
  [ ] 1.7  防火墙自检（启动时端口检测，异常弹窗）
  [ ] 1.8  启动后端：Waitress --threads=8

════════════════════════════════════════════════════════════
Sprint 2 — 试卷流程（1周）
════════════════════════════════════════════════════════════

目标：Word 导入 → 数据库 → 答题卡，完整链路

验收标准：
  ✅ 上传标准模板 .docx，27 题正确识别 ≥ 24 题
  ✅ 生成的答题卡 .docx 打印格式正确
  ✅ 解析失败题目能手动修正并保存
  ✅ 图片资源能通过 /media/ 路由正确加载

任务清单：
  [ ] 2.1  Word 解析器（5条约定 + 图片提取）
  [ ] 2.2  F2 试卷导入 3 步流程
  [ ] 2.3  题目手动编辑修正界面
  [ ] 2.4  F3 答题卡 .docx 生成
  [ ] 2.5  /media/<path> 静态文件路由 + serialize_question()
  [ ] 2.6  试卷列表/详情页面

════════════════════════════════════════════════════════════
Sprint 3 — 核心批改闭环（1.5周）
════════════════════════════════════════════════════════════

目标：导入-扫码-答题-批改 完整闭环（含断线恢复）

验收标准：
  ✅ 导入一套 35 人 AI 识别结果 → 触发批改 → 获得成绩汇总
  ✅ 学生扫码登录 → 接收推送 → 手机作答 → 看到即时对错反馈
  ✅ 网络断开 5s 恢复后，答题进度不丢失

任务清单：
  [ ] 3.1  F4 Prompt 生成接口（build_prompt）
  [ ] 3.2  AI JSON 结果导入（validate_ai_result + 降级确认）
  [ ] 3.3  T1-T8 规则批改引擎（grade_single）
  [ ] 3.4  T9/T10/T11 人工录分面板
  [ ] 3.5  学生端推送列表页
  [ ] 3.6  学生端答题卡 T1-T8（T7 上下分栏）
  [ ] 3.7  F9 断点续传（useSessionRecovery + 恢复 UI）
  [ ] 3.8  重试队列 + 离线降级
  [ ] 3.9  提交答案即时反馈接口
  [ ] 3.10 批改结果汇总页（成绩单）

════════════════════════════════════════════════════════════
Sprint 4 — 错题分析体系（1周）
════════════════════════════════════════════════════════════

目标：批改后自动生成错题库 + 班级/个人报告

验收标准：
  ✅ 批改完成后，错题库自动有记录，无需手动操作
  ✅ 班级报告展示各题正确率、薄弱知识点

任务清单：
  [ ] 4.1  批改确认 → 自动写入 wrong_questions 表
  [ ] 4.2  错题库页面（多维筛选 + 回收站）
  [ ] 4.3  班级分析报告（含 question_stats）
  [ ] 4.4  学生个人报告
  [ ] 4.5  成绩单导出 Excel

════════════════════════════════════════════════════════════
Sprint 5 — 教师端优化 + 部署打包（1周）
════════════════════════════════════════════════════════════

目标：Electron 打包 + 一步启动 + 产品化

验收标准：
  ✅ 双击图标启动，教师端界面直接可用
  ✅ 学生端 H5 打包后一并嵌入 Electron 应用
  ✅ 异常操作（网络断开/导入失败）有友好提示

任务清单：
  [ ] 5.1  Electron 教师端应用打包
  [ ] 5.2  学生端 H5 静态文件集成到 Electron
  [ ] 5.3  错误边界 + 友好提示（所有异常不白屏）
  [ ] 5.4  README 文档（含防火墙配置步骤）
  [ ] 5.5  静态 DHCP 绑定教程（路由器配置）
  [ ] 5.6  首次启动向导（二维码 + 防火墙引导）
```

### 7.3 项目目录结构

```
Rexcheker/
├── backend/
│   ├── run.py                      # 启动入口（Waitress）
│   ├── app.py                      # FastAPI 应用实例
│   ├── core/
│   │   ├── database.py             # SQLite 连接 + WAL + 重试装饰器
│   │   ├── auth.py                 # Bearer Token 生成与验证
│   │   ├── lan_ip.py               # get_lan_ip() + get_qr_url()
│   │   ├── startup_check.py        # 防火墙自检
│   │   └── backup.py               # db_backup() + run_migration()
│   ├── services/
│   │   ├── word_parser.py          # F2 Word 解析 + extract_images
│   │   ├── prompt_builder.py       # F4 build_prompt() 动态 Prompt
│   │   ├── ai_import.py            # F4 AI 结果导入 + validate
│   │   ├── grader.py               # F5 grade_single() 规则批改
│   │   └── question_serializer.py  # serialize_question() 图片 URL 拼接
│   ├── routes/
│   │   ├── teacher.py              # 教师端 API（F2/F3/F4/F5/F6）
│   │   └── student.py              # 学生端 API（F1/F7/F8/F9）
│   ├── migrations/
│   │   └── run.py                  # 迁移脚本模板（含强制备份）
│   └── uploads/
│       └── static/
│           └── exams/
│               └── {exam_id}/
│                   └── *.png / *.jpg
│
├── frontend-teacher/               # 教师端 Electron + React
│   ├── electron/
│   │   └── main.ts                 # Electron 主进程
│   └── src/
│       ├── pages/
│       │   ├── Dashboard.tsx
│       │   ├── ExamImport.tsx      # F2 导入页
│       │   ├── AIPrompt.tsx        # F4 Prompt 生成
│       │   ├── GradePanel.tsx      # F5 批改+录分
│       │   └── ReportPage.tsx     # F7 分析报告
│       ├── components/
│       │   ├── QRCodeDisplay.tsx   # 二维码 + IP 显示
│       │   └── RecoveryWarning.tsx # 防火墙/网络告警
│       └── hooks/
│
├── frontend-student/               # 学生端 H5 React
│   └── src/
│       ├── pages/
│       │   ├── LoginPage.tsx
│       │   ├── PushList.tsx
│       │   └── TaskPage.tsx        # F9 答题页（含断点续传）
│       ├── hooks/
│       │   └── useSessionRecovery.ts
│       ├── utils/
│       │   ├── storage.ts          # localStorage 读写
│       │   └── retryQueue.ts       # 重试队列
│       └── api/
│           └── client.ts           # Bearer Token 请求封装
│
├── docs/
│   ├── mvp-spec-v2.md              # 详细技术规格（开发参考）
│   └── product-dev-guide.md        # 本文档（可直接执行）
│
└── README.md                       # 包含防火墙配置 + 静态 DHCP 教程
```

### 7.4 环境要求

| 项目 | 最低要求 | 推荐 |
|---|---|---|
| Python | 3.11+ | 3.11 |
| Node.js | 18+ | 20 LTS |
| SQLite | 3.39+（内置） | 内置 |
| 内存 | 4GB | 8GB |
| 教师端操作系统 | Windows 10 / macOS 12+ | macOS（更稳定） |

### 7.5 已知限制

| 限制 | 说明 | 应对 |
|---|---|---|
| 无 HTTPS | 局域网 HTTP，无域名证书 | 仅内网使用，风险可控 |
| SQLite 无真正并发写入 | WAL 模式实际串行化写 | 14 人班级由 Waitress 8 线程兜底 |
| AI 识别准确率依赖 Prompt | Prompt 质量影响 JSON 输出 | v2.1 Schema 约束 + 后端校验兜底 |
| T9/T10 无自动批改 | NLP 批改超出 MVP 范围 | 人工录分面板满足教学基本需求 |
| Electron 包体积 | ~150MB | 可接受 |

---

*本文档版本 v1.0，整合自 mvp-spec-v2.md v2.1 及 Lingoal MVP 技术执行指令集。直接交予开发团队执行，无需额外查阅其他文档。*
