---
version: "2.1"
type: "mvp-spec-technical"
baseDoc: "mvp-spec.md v1.0 + prd.md v2.0"
createdAt: "2026-04-21"
updatedAt: "2026-04-21"
status: "可直接指导编码"
---

# Rexcheker MVP 技术规格文档 v2.1

> **v2.0 升级说明**：在 v1.0 基础上深度重构，新增局域网部署方案、WAL 数据库配置、Word 约定解析规范、动态 Prompt 引擎、批改算法细节、移动端布局方案，以及面向"单机充当服务器"场景的完整风险规避指引。

> **v2.1 补强说明**（2026-04-21）：三处关键细节补充：
> 1. **F4 结构化输出约束**：Prompt 中追加 JSON Schema 强制约束；`validate_ai_result()` 后端校验函数；null 题索引偏移预防逻辑；前端导入预览告警 UI
> 2. **静态资源内网路径**：Flask `/media/` 路由挂载方案；数据库存相对路径 + 接口动态拼接内网 URL；Word 解析时自动提取图片到 `uploads/static/`
> 3. **F9 断点续传**：`useSessionRecovery` Hook 完整实现；逐题写 localStorage + 页面恢复提示 UI；Token 8 小时有效期覆盖整个课日

---

## 目录

1. [技术基线与系统约定](#一技术基线与系统约定)
2. [A. 局域网连接与通信](#二a-局域网连接与通信)
   - [2.1 服务发现与二维码](#21-服务发现与二维码生成)
   - [2.2 CORS 标准配置](#22-跨域cors标准配置)
   - [2.3 断线保护（重试队列）](#23-局域网不稳定连接处理)
   - [2.4 静态资源内网路径 ★新增](#24-静态资源图片附件内网路径方案)
3. [B. 数据库演进方案](#三b-数据库演进方案)
4. [C. 业务模块技术细化](#四c-业务模块技术细化)
   - [F2 Word 约定解析方案](#f2-word-约定优于配置解析方案)
   - [F4 动态 Prompt 引擎（含 Schema 约束 ★补强）](#f4-动态-prompt-引擎)
   - [F5 批改算法细化](#f5-自动批改算法细化)
   - [F9 移动端布局 + 断点续传 ★补强](#f9-学生端移动端布局)
5. [D. Sprint 规划（优化版）](#五d-sprint-规划优化版)
6. [架构数据流图](#六架构数据流图)
7. [核心 API 定义](#七核心-api-定义)
8. [风险规避清单](#八风险规避清单)
9. [完整路由与接口总表](#九完整路由与接口总表)

---

## 一、技术基线与系统约定

| 项目 | 说明 |
|---|---|
| **后端** | Flask 2.x + SQLite 3（WAL 模式） |
| **前端（教师端）** | React 18 + TypeScript + Vite |
| **前端（学生端）** | React 18 + TypeScript + Vite（独立应用 `/frontend-student/`） |
| **端口** | 后端 API `5000`；教师前端 `5001`；学生前端 `5002` |
| **认证** | 学生端：sessionToken（HTTP-Only Cookie）；教师端：本机单机，无需认证 |
| **通信** | 局域网 HTTP（开发/生产均为 HTTP，无 HTTPS，因无域名） |
| **ID 格式** | UUID v4 字符串（`uuid.uuid4()` 生成） |
| **时间格式** | ISO 8601：`2026-04-21T14:30:00`（SQLite 存 TEXT） |
| **错误格式** | `{"success": false, "error": "人类可读描述", "code": "SNAKE_CASE_CODE"}` |
| **成功格式** | `{"success": true, "data": {...}}` |
| **软删除** | 全表覆盖 `is_deleted INTEGER DEFAULT 0`，查询默认加 `WHERE is_deleted=0` |
| **并发写入上限** | 设计目标：14 名学生同时提交（≤30 req/s） |

---

## 二、A. 局域网连接与通信

### 2.1 服务发现：教师机 IP 自动获取与二维码生成

#### 方案选择

局域网内无 DNS 解析，学生设备必须知道教师机的真实局域网 IP 才能访问。
采用**"启动时自动探测 + 二维码展示"**方案，零配置部署。

#### 实现细节

```python
# backend/utils/network.py

import socket
import qrcode
import io

def get_lan_ip() -> str:
    """
    获取本机局域网 IP（非 127.0.0.1）。
    通过向 8.8.8.8:80 发起 UDP 连接来探测本机出口 IP，
    此方式无需真正建立连接，但能让 OS 选择正确的网卡。
    """
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        # 回退方案：遍历网卡找第一个非回环 IP
        hostname = socket.gethostname()
        return socket.gethostbyname(hostname)


def generate_qr_png(url: str) -> bytes:
    """生成二维码 PNG 字节流"""
    qr = qrcode.QRCode(
        version=1,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=4,
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()
```

```python
# backend/app.py 启动时

from utils.network import get_lan_ip, generate_qr_png

LAN_IP = get_lan_ip()
STUDENT_URL = f"http://{LAN_IP}:5002"

@app.route("/api/system/qr-code")
def get_qr_code():
    """返回学生端入口二维码（PNG 图片）"""
    png_bytes = generate_qr_png(STUDENT_URL)
    return Response(png_bytes, mimetype="image/png")

@app.route("/api/system/info")
def get_system_info():
    """返回系统基础信息，教师端启动后轮询此接口展示连接状态"""
    return jsonify({
        "success": True,
        "data": {
            "lan_ip": LAN_IP,
            "student_url": STUDENT_URL,
            "api_url": f"http://{LAN_IP}:5000"
        }
    })
```

#### 教师端"连接状态"展示区（页眉组件）

```
┌─────────────────────────────────────────────────────────────┐
│  Rexcheker 教师端                    🟢 局域网已就绪         │
│                                     IP: 192.168.1.105       │
│  [显示连接二维码]  ← 点击弹出二维码弹窗供学生扫码            │
└─────────────────────────────────────────────────────────────┘
```

**二维码弹窗内容**：
- 二维码图（学生端完整 URL）
- 文字显示当前 IP 和端口（给不会扫码的学生手动输入）
- "刷新二维码"按钮（IP 变更时重新获取）

#### 学生端 API Base URL 注入

学生端打开时，URL 本身已携带教师机 IP（因为是通过扫二维码打开的），无需额外配置。

但需要处理"学生刷新页面后 API base URL 丢失"问题：

```typescript
// frontend-student/src/config/api.ts

const STORAGE_KEY = "rexcheker_api_base";

export function getApiBase(): string {
  // 优先从 URL 参数获取（扫码时携带）
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get("api");
  if (fromUrl) {
    localStorage.setItem(STORAGE_KEY, fromUrl);
    return fromUrl;
  }
  // 其次从 localStorage 恢复（刷新页面时）
  const fromStorage = localStorage.getItem(STORAGE_KEY);
  if (fromStorage) return fromStorage;
  // 最后回退到同源（开发环境）
  return import.meta.env.VITE_API_BASE || "http://localhost:5000";
}
```

**二维码携带参数格式**：
```
http://192.168.1.105:5002?api=http://192.168.1.105:5000
```

---

### 2.2 跨域（CORS）标准配置

局域网内前端（`5001/5002`）访问后端（`5000`）必须配置 CORS。

```python
# backend/app.py

from flask_cors import CORS

# 开发环境：允许所有来源（方便调试）
# 生产环境（局域网部署）：限制为已知来源
CORS(app, resources={
    r"/api/*": {
        "origins": [
            f"http://{LAN_IP}:5001",   # 教师端
            f"http://{LAN_IP}:5002",   # 学生端
            "http://localhost:5001",    # 本机开发
            "http://localhost:5002",
        ],
        "supports_credentials": True,  # Cookie 认证需要
        "methods": ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        "allow_headers": ["Content-Type", "Authorization"],
        "max_age": 86400,              # preflight 缓存 24 小时
    }
})
```

**Cookie 跨域注意事项**（学生端登录）：

```python
# 设置 Cookie 时不能用 SameSite=Strict
response.set_cookie(
    "session_token",
    value=token,
    httponly=True,
    samesite="None" if IS_PRODUCTION else "Lax",
    secure=False,           # 局域网 HTTP 无法使用 Secure
    max_age=86400 * 7,      # 7天有效
    path="/"
)
```

> ⚠️ **已知限制**：局域网 HTTP 下无法设置 `Secure=True`，因此 `SameSite=None` 在部分浏览器（Chrome 80+）会被拒绝。  
> **对策**：改用 `Authorization: Bearer <token>` 请求头代替 Cookie，前端将 token 存入 `localStorage`，详见 F9 学生端登录接口。

---

### 2.3 局域网不稳定连接处理

局域网 Wi-Fi 质量参差不齐，尤其是教室场景，需要多层保护防止学生答题数据丢失。

#### 策略层次

```
第 1 层：即时本地保存（每题提交后立即写 localStorage）
第 2 层：会话恢复机制（进入答题页先检查是否有未完成会话）
第 3 层：重试队列（失败请求自动重试 3 次，间隔 1/2/4 秒）
第 4 层：离线降级（网络中断时仍可继续作答，恢复后批量提交）
```

#### localStorage 数据结构

```typescript
// 键：rexcheker_session_{sessionId}
interface LocalSession {
  sessionId: string;
  pushId: string;
  studentId: string;
  answers: Record<number, string>;  // { q_number: answer }
  lastSavedAt: string;              // ISO 时间
  isCompleted: boolean;
}

// 每次提交单题答案后，立即同步写本地
function saveAnswerLocally(sessionId: string, qNum: number, answer: string) {
  const key = `rexcheker_session_${sessionId}`;
  const existing = JSON.parse(localStorage.getItem(key) || "{}");
  existing.answers = existing.answers || {};
  existing.answers[qNum] = answer;
  existing.lastSavedAt = new Date().toISOString();
  localStorage.setItem(key, JSON.stringify(existing));
}
```

#### 重试队列实现

```typescript
// frontend-student/src/utils/retryQueue.ts

const RETRY_DELAYS = [1000, 2000, 4000]; // ms

async function submitWithRetry(
  url: string,
  body: object,
  retryCount = 0
): Promise<Response> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000), // 8s 超时
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } catch (err) {
    if (retryCount < RETRY_DELAYS.length) {
      await new Promise(r => setTimeout(r, RETRY_DELAYS[retryCount]));
      return submitWithRetry(url, body, retryCount + 1);
    }
    // 全部重试失败：加入离线队列
    offlineQueue.push({ url, body, timestamp: Date.now() });
    throw err;
  }
}
```

#### 会话恢复接口

```http
GET /api/student/sessions/:id
```

学生重新打开练习页时，前端先检查 localStorage 中是否有对应 sessionId 的未完成记录，有则提示"检测到未完成的练习，是否继续？"，并将本地暂存答案展示出来。

---

### 2.4 静态资源（图片/附件）内网路径方案

试卷 Word 文件中内嵌的图片（如听力题配图、阅读理解插图）在学生手机端访问时，必须通过一个统一的 HTTP 地址来加载，否则路径会失效。

#### 设计决策：Flask StaticFiles 挂载

```python
# backend/app.py — 启动时挂载静态目录

import os
from flask import Flask, send_from_directory

STATIC_DIR = os.path.join(os.path.dirname(__file__), "uploads", "static")
os.makedirs(STATIC_DIR, exist_ok=True)

app = Flask(__name__)

# 挂载静态文件服务（独立于 Flask 内置 /static，避免冲突）
@app.route("/media/<path:filename>")
def serve_media(filename):
    return send_from_directory(STATIC_DIR, filename)
```

目录结构约定：

```
backend/
└── uploads/
    └── static/
        └── exams/
            └── {exam_id}/
                ├── q_14_figure.png      ← 第14题图片
                └── q_21_passage_img.jpg ← 阅读配图
```

#### 数据库存储：相对路径

`questions` 表中 `image_url` 字段存储**相对路径**（非完整 URL）：

```sql
-- questions 表 image_url 字段存储示例
image_url = "exams/abc123/q_14_figure.png"
```

#### 后端接口动态拼接完整 URL

后端在返回题目数据时，根据当前请求上下文动态拼接完整的内网 URL：

```python
# backend/services/question_serializer.py

def serialize_question(q: dict, local_ip: str, port: int = 5000) -> dict:
    """
    将数据库中的相对路径转换为学生端可访问的完整 URL。
    local_ip 从 get_lan_ip() 获取，随每次请求注入。
    """
    result = dict(q)
    if result.get("image_url"):
        result["image_url"] = f"http://{local_ip}:{port}/media/{result['image_url']}"
    return result


# 在接口处调用
@app.route("/api/student/tasks/<push_id>/questions")
def get_student_questions(push_id):
    local_ip = get_lan_ip()
    questions = db.execute(...).fetchall()
    return jsonify({
        "success": True,
        "data": [serialize_question(dict(q), local_ip) for q in questions]
    })
```

#### Word 解析时的图片提取

F2 解析器在解析 `.docx` 时，同步提取内嵌图片并存入正确目录：

```python
# backend/services/word_parser.py — 图片提取片段

from docx import Document
import uuid, os

def extract_images(doc: Document, exam_id: str, static_dir: str) -> dict:
    """
    提取 .docx 内嵌图片，保存到 uploads/static/exams/{exam_id}/
    返回 { rel_id: relative_path } 映射
    """
    image_map = {}
    exam_img_dir = os.path.join(static_dir, "exams", exam_id)
    os.makedirs(exam_img_dir, exist_ok=True)

    for rel in doc.part.rels.values():
        if "image" in rel.reltype:
            img_data = rel.target_part.blob
            ext = rel.target_part.content_type.split("/")[-1]  # png / jpeg
            filename = f"{uuid.uuid4().hex[:8]}.{ext}"
            filepath = os.path.join(exam_img_dir, filename)
            with open(filepath, "wb") as f:
                f.write(img_data)
            # 存相对路径
            image_map[rel.rId] = f"exams/{exam_id}/{filename}"

    return image_map
```

#### 注意事项

| 问题 | 对策 |
|---|---|
| 学生端图片加载慢 | 图片建议压缩至 ≤ 300KB，Word 导入时可用 Pillow 自动缩放到 800px 宽 |
| IP 变化后图片失效 | 图片 URL 在每次接口请求时动态生成，不缓存在客户端。IP 变化后重新登录即可恢复 |
| 多题共用同一图片 | Word 解析时同一 rel_id 复用同一文件路径，避免重复存储 |

---

## 三、B. 数据库演进方案

### 3.1 支持 11 种题型的核心表结构

#### 题型代码表

| 代码 | 题型 | 答案格式 | 批改方式 |
|---|---|---|---|
| T1 | 单项选择 | `"A"` / `"B"` / `"C"` / `"D"` | 自动 |
| T2 | 判断题 | `"T"` / `"F"` | 自动 |
| T3 | 七选五 | `"A"` / `"B"` ... / `"G"` | 自动 |
| T4 | 单空填空 | `"running"` | 自动（模糊匹配） |
| T5 | 多空填空 | `"running|quickly"` （`|` 分隔） | 自动 |
| T6 | 改错填空 | `"running"` | 自动（同 T4） |
| T7 | 阅读理解选择 | `"A"` 或 `"B/C/A/D"` （`/` 分隔） | 自动 |
| T8 | 补全对话 | `"A"` 或字母序列 | 自动 |
| T9 | 简答/简短回答 | 自然语言文本 | 人工（MVP 降级） |
| T10 | 翻译 | 自然语言文本 | 人工（MVP 降级） |
| T11 | 写作 | 无标准答案 | 人工录分 |

#### 核心表结构（完整 DDL）

```sql
-- ============================================================
-- 核心题库表：questions（取代 exam_tags）
-- ============================================================
CREATE TABLE IF NOT EXISTS questions (
  id            TEXT PRIMARY KEY,
  exam_id       TEXT NOT NULL,
  q_number      INTEGER NOT NULL,        -- 题号（唯一在同一试卷内）
  q_type        TEXT NOT NULL,           -- T1~T11
  content       TEXT,                    -- 题干文本
  options       TEXT,                    -- JSON: {"A":"...","B":"...","C":"...","D":"..."}
                                         --   仅 T1/T3/T7/T8 有值
  std_answer    TEXT,                    -- 标准答案（见题型代码表格式）
  alt_answers   TEXT,                    -- JSON 数组: ["color","colour"] 同义词/变体
  score         REAL NOT NULL DEFAULT 2, -- 本题满分
  tags          TEXT,                    -- JSON 数组: ["情态动词","日常对话"]
  parse_status  TEXT DEFAULT 'auto',     -- 'auto'|'manual'|'pending'
  is_deleted    INTEGER DEFAULT 0,
  created_at    TEXT DEFAULT (datetime('now')),
  UNIQUE(exam_id, q_number),
  FOREIGN KEY(exam_id) REFERENCES exams(id)
);

-- ============================================================
-- 答题卡表：answer_sheets
-- ============================================================
CREATE TABLE IF NOT EXISTS answer_sheets (
  id            TEXT PRIMARY KEY,
  student_id    TEXT NOT NULL,
  exam_id       TEXT NOT NULL,
  source        TEXT NOT NULL,           -- 'student_web'|'teacher_import'
  raw_file_path TEXT,                    -- teacher_import 时原始文件路径
  ai_prompt_ver TEXT,                    -- 使用的 prompt 版本 hash
  status        TEXT DEFAULT 'draft',    -- 'draft'|'submitted'|'graded'
  submitted_at  TEXT,
  graded_at     TEXT,
  FOREIGN KEY(student_id) REFERENCES students(id),
  FOREIGN KEY(exam_id) REFERENCES exams(id)
);

-- ============================================================
-- 逐题批改结果：grading_results
-- ============================================================
CREATE TABLE IF NOT EXISTS grading_results (
  id               TEXT PRIMARY KEY,
  answer_sheet_id  TEXT NOT NULL,
  q_number         INTEGER NOT NULL,
  q_type           TEXT NOT NULL,        -- 冗余存储，便于统计
  student_answer   TEXT,
  std_answer       TEXT,                 -- 冗余存储，便于溯源
  is_correct       INTEGER,              -- 1=正确 0=错误 NULL=待人工
  score            REAL,                 -- 实际得分（NULL=未批改）
  max_score        REAL NOT NULL DEFAULT 2,
  teacher_override INTEGER DEFAULT 0,    -- 1=教师已覆盖自动结果
  override_note    TEXT,                 -- 教师覆盖时的备注
  graded_at        TEXT,
  FOREIGN KEY(answer_sheet_id) REFERENCES answer_sheets(id)
);

-- 批改结果高频查询索引
CREATE INDEX IF NOT EXISTS idx_gr_sheet ON grading_results(answer_sheet_id);
CREATE INDEX IF NOT EXISTS idx_gr_q ON grading_results(q_number);
CREATE INDEX IF NOT EXISTS idx_gr_correct ON grading_results(is_correct);

-- ============================================================
-- 错题记录：mistake_records（改造现有表）
-- ============================================================
-- 在现有表基础上添加字段（迁移脚本执行）：
-- ALTER TABLE mistake_records ADD COLUMN exam_id TEXT;
-- ALTER TABLE mistake_records ADD COLUMN q_type TEXT;
-- ALTER TABLE mistake_records ADD COLUMN wrong_count INTEGER DEFAULT 1;
-- ALTER TABLE mistake_records ADD COLUMN is_mastered INTEGER DEFAULT 0;
-- ALTER TABLE mistake_records ADD COLUMN is_deleted INTEGER DEFAULT 0;
-- ALTER TABLE mistake_records ADD COLUMN created_at TEXT DEFAULT (datetime('now'));
-- ALTER TABLE mistake_records ADD COLUMN updated_at TEXT DEFAULT (datetime('now'));

-- 错题记录查询索引
CREATE INDEX IF NOT EXISTS idx_mr_student ON mistake_records(student_id);
CREATE INDEX IF NOT EXISTS idx_mr_exam ON mistake_records(exam_id);
CREATE INDEX IF NOT EXISTS idx_mr_mastered ON mistake_records(is_mastered);

-- ============================================================
-- 学生账号：student_accounts
-- ============================================================
CREATE TABLE IF NOT EXISTS student_accounts (
  id         TEXT PRIMARY KEY,          -- 与 students.id 相同（一对一）
  login_code TEXT NOT NULL,             -- 4-6 位数字，明文存储（无敏感性，教师可查阅）
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- ============================================================
-- 错题推送任务：task_pushes
-- ============================================================
CREATE TABLE IF NOT EXISTS task_pushes (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  exam_id      TEXT,
  question_ids TEXT NOT NULL,           -- JSON: [1, 16, 25]（题号列表）
  target_type  TEXT NOT NULL,           -- 'class'|'students'
  target_ids   TEXT NOT NULL,           -- JSON: ["cls_001"] 或 ["stu_001","stu_002"]
  pushed_at    TEXT DEFAULT (datetime('now')),
  status       TEXT DEFAULT 'active',   -- 'active'|'closed'
  FOREIGN KEY(exam_id) REFERENCES exams(id)
);

-- ============================================================
-- 学生练习会话：practice_sessions
-- ============================================================
CREATE TABLE IF NOT EXISTS practice_sessions (
  id           TEXT PRIMARY KEY,
  student_id   TEXT NOT NULL,
  push_id      TEXT NOT NULL,
  status       TEXT DEFAULT 'pending',  -- 'pending'|'in_progress'|'completed'
  score        REAL,                    -- 得分率 0.0~1.0
  mastery      TEXT,                    -- 'excellent'|'review'|'warning'
  started_at   TEXT,
  completed_at TEXT,
  FOREIGN KEY(student_id) REFERENCES students(id),
  FOREIGN KEY(push_id) REFERENCES task_pushes(id)
);

-- ============================================================
-- 练习答题明细：practice_records
-- ============================================================
CREATE TABLE IF NOT EXISTS practice_records (
  id             TEXT PRIMARY KEY,
  session_id     TEXT NOT NULL,
  q_number       INTEGER NOT NULL,
  exam_id        TEXT NOT NULL,
  student_answer TEXT,
  is_correct     INTEGER,
  duration_sec   INTEGER,               -- 作答耗时（秒）
  created_at     TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(session_id) REFERENCES practice_sessions(id)
);

CREATE INDEX IF NOT EXISTS idx_pr_session ON practice_records(session_id);
```

---

### 3.2 SQLite WAL 模式配置

#### 为什么需要 WAL

默认 SQLite 使用 **DELETE journal 模式**：写操作时整个文件加写锁，14 名学生同时提交答案时会触发 `database is locked` 错误（因为每次提交都是写操作）。

**WAL（Write-Ahead Logging）模式**允许：
- 多个读操作并发进行（不阻塞）
- 写操作时不阻塞读操作
- 同时只允许**一个**写操作（但 Flask 多线程下通过连接池串行化可接受）

14 名学生同时提交，实际写操作约 14 req/s，WAL 模式完全可以承受。

#### 配置方法

```python
# backend/database.py

import sqlite3
from contextlib import contextmanager
import threading

DATABASE_PATH = "rexcheker.db"

# 全局连接池（每线程一个连接）
_local = threading.local()

def get_db() -> sqlite3.Connection:
    """获取当前线程的数据库连接"""
    if not hasattr(_local, "conn") or _local.conn is None:
        conn = sqlite3.connect(
            DATABASE_PATH,
            check_same_thread=False,
            timeout=30,           # 等待锁最多 30 秒（防止立即失败）
        )
        # 关键：启用 WAL 模式
        conn.execute("PRAGMA journal_mode=WAL")
        # 关键：启用 WAL 检查点（合并 WAL 文件，防止无限增长）
        conn.execute("PRAGMA wal_autocheckpoint=100")
        # 性能优化
        conn.execute("PRAGMA synchronous=NORMAL")  # WAL 模式下 NORMAL 足够安全
        conn.execute("PRAGMA cache_size=-64000")   # 64MB 内存缓存
        conn.execute("PRAGMA temp_store=MEMORY")
        conn.execute("PRAGMA foreign_keys=ON")
        conn.row_factory = sqlite3.Row              # 返回字典式结果
        _local.conn = conn
    return _local.conn

@contextmanager
def db_transaction():
    """上下文管理器：自动提交/回滚"""
    conn = get_db()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise

# Flask 应用启动时初始化
def init_db(app):
    with app.app_context():
        conn = get_db()
        conn.execute("PRAGMA journal_mode=WAL")
        # 执行建表脚本
        with open("schema.sql") as f:
            conn.executescript(f.read())
        conn.commit()
```

#### 验证 WAL 已启用

```python
# 检查脚本（开发时运行确认）
import sqlite3
conn = sqlite3.connect("rexcheker.db")
result = conn.execute("PRAGMA journal_mode").fetchone()
print(result[0])  # 应输出 "wal"
```

#### Flask 并发写入保护

Flask 开发服务器单线程，生产部署用 Waitress 或 Gunicorn 多线程时需要额外保护：

```python
# backend/app.py

# Waitress 部署（推荐，Windows/Mac 兼容）
# pip install waitress
# waitress-serve --port=5000 --threads=4 app:app

# Gunicorn 部署（Linux 推荐）
# gunicorn -w 1 --threads 8 -b 0.0.0.0:5000 app:app
# 注意：worker 数必须为 1（SQLite 不支持多进程写）
#       线程数可以多（WAL 支持多线程读，写通过 timeout 串行化）
```

---

### 3.3 数据库迁移脚本

```python
# backend/migrate_v1_to_v2.py

import sqlite3
import uuid
import json
from datetime import datetime

DB_PATH = "rexcheker.db"

def run_migrations():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA journal_mode=WAL")

    migrations = [
        # ---- Step 1: 现有表加字段 ----
        "ALTER TABLE classes ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE classes ADD COLUMN created_at TEXT NOT NULL DEFAULT (datetime('now'))",

        "ALTER TABLE students ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE students ADD COLUMN login_code TEXT",
        "ALTER TABLE students ADD COLUMN created_at TEXT NOT NULL DEFAULT (datetime('now'))",

        "ALTER TABLE exams ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE exams ADD COLUMN status TEXT NOT NULL DEFAULT 'draft'",
        "ALTER TABLE exams ADD COLUMN class_id TEXT",

        "ALTER TABLE exam_tags ADD COLUMN std_answer TEXT",
        "ALTER TABLE exam_tags ADD COLUMN score REAL NOT NULL DEFAULT 2",
        "ALTER TABLE exam_tags ADD COLUMN options TEXT",

        "ALTER TABLE mistake_records ADD COLUMN exam_id TEXT",
        "ALTER TABLE mistake_records ADD COLUMN q_type TEXT",
        "ALTER TABLE mistake_records ADD COLUMN wrong_count INTEGER DEFAULT 1",
        "ALTER TABLE mistake_records ADD COLUMN is_mastered INTEGER DEFAULT 0",
        "ALTER TABLE mistake_records ADD COLUMN is_deleted INTEGER DEFAULT 0",
        "ALTER TABLE mistake_records ADD COLUMN created_at TEXT DEFAULT (datetime('now'))",
        "ALTER TABLE mistake_records ADD COLUMN updated_at TEXT DEFAULT (datetime('now'))",

        "ALTER TABLE exam_documents ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0",
    ]

    for sql in migrations:
        try:
            conn.execute(sql)
        except sqlite3.OperationalError as e:
            if "duplicate column" in str(e).lower():
                pass  # 字段已存在，跳过
            else:
                raise

    # ---- Step 2: 为现有学生创建 student_accounts ----
    students = conn.execute("SELECT id FROM students WHERE is_deleted=0").fetchall()
    for (sid,) in students:
        exists = conn.execute(
            "SELECT 1 FROM student_accounts WHERE id=?", (sid,)
        ).fetchone()
        if not exists:
            conn.execute(
                "INSERT INTO student_accounts(id, login_code) VALUES (?, ?)",
                (sid, "0000")
            )
    print(f"[迁移] 为 {len(students)} 名学生创建初始登录码（0000）")

    # ---- Step 3: 执行新建表 DDL ----
    with open("schema_v2.sql") as f:
        conn.executescript(f.read())

    conn.commit()
    conn.close()
    print("[迁移] 完成！请提醒教师重置所有学生登录码（初始码为 0000）。")


if __name__ == "__main__":
    run_migrations()
```

---

## 四、C. 业务模块技术细化

### F2 Word 约定优于配置解析方案

#### 核心思想

不尝试解析任意格式的 Word 文件（复杂度极高，容易出错）。  
改为定义**标准 Word 模板**，老师按模板格式保存试卷，系统只需按约定规则提取，解析器简单可靠。

#### 标准模板规范（教给老师）

系统提供一份 `试卷模板.docx` 供下载，老师只需在此模板上填写内容。模板约定如下：

**约定1：大题标题行**

```
格式：【题型关键词】（n分/题，共n题）
示例：
  一、【单项选择】（每题2分，共20题）
  二、【判断题】（每题2分，共5题）
  三、【填空题】（每题3分，共10题）
  四、【阅读理解】（每题2分，共10题）
  五、【写作】（共15分）
```

题型关键词映射表（系统内置，大小写不敏感）：

| 关键词 | 映射题型 |
|---|---|
| 单项选择、单选 | T1 |
| 判断题、判断 | T2 |
| 七选五 | T3 |
| 单空填空、单词拼写 | T4 |
| 多空填空、完形填空 | T5 |
| 改错 | T6 |
| 阅读理解、阅读 | T7 |
| 补全对话、情景对话 | T8 |
| 简答、简短回答 | T9 |
| 翻译 | T10 |
| 写作、书面表达 | T11 |

**约定2：题号格式**

```
支持的题号格式（任选其一，同一文档内保持一致）：
  1.  2.  3.      ← 最推荐
  （1） （2）      ← 也支持
  第1题 第2题     ← 也支持
```

**约定3：选择题选项**

```
选项必须独立成行，以 A/B/C/D 开头（后跟 . 或 、或空格）：
  A. Yes, I can.
  B. Yes, I do.
  C. No, I can't.
  D. No, I don't.
```

**约定4：填空题空格标记**

```
空格必须用 6 个以上下划线表示（Word 中的横线），
或用中文括号 （  ） 表示：
  She is good at ______ (run).
  He （  ） to school every day. （go）
```

**约定5：参考答案**

```
文档末尾独立一节，标题行包含关键词"参考答案"或"答案"：

参考答案：
1. A   2. C   3. B   4. D   5. A
6. T   7. F   8. T
16. running   17. quickly   18. has been

写作部分：无固定答案，由教师评分。
```

#### 解析器实现

```python
# backend/services/word_parser.py

import re
from docx import Document
from typing import List, Dict, Any

# 题型关键词 → 类型代码
QTYPE_KEYWORDS = {
    "单项选择": "T1", "单选": "T1",
    "判断题": "T2", "判断": "T2",
    "七选五": "T3",
    "单空填空": "T4", "单词拼写": "T4",
    "多空填空": "T5", "完形填空": "T5",
    "改错": "T6",
    "阅读理解": "T7", "阅读": "T7",
    "补全对话": "T8", "情景对话": "T8",
    "简答": "T9", "简短回答": "T9",
    "翻译": "T10",
    "写作": "T11", "书面表达": "T11",
}

# 题号正则（匹配 1. / (1) / 第1题 开头）
Q_NUMBER_RE = re.compile(
    r'^(?:第\s*(\d+)\s*题|（(\d+)）|(\d+)\s*[.。、])\s*(.*)$'
)

# 选项正则
OPTION_RE = re.compile(r'^([A-G])[.。、\s]\s*(.+)$')

# 参考答案节标题
ANSWER_SECTION_RE = re.compile(r'参考答案|答案', re.IGNORECASE)


def parse_word_exam(file_path: str) -> Dict[str, Any]:
    """
    解析标准模板 Word 文件，返回：
    {
      "questions": [...],     # 题目列表
      "answers": {...},       # {q_number: answer}
      "parse_warnings": [...]  # 待人工确认的问题
    }
    """
    doc = Document(file_path)
    paragraphs = [p.text.strip() for p in doc.paragraphs]

    questions = []
    answers = {}
    warnings = []
    current_qtype = None
    current_score = 2.0
    current_options = {}
    current_q = None
    in_answer_section = False

    for para in paragraphs:
        if not para:
            continue

        # 检查是否进入参考答案区
        if ANSWER_SECTION_RE.search(para):
            in_answer_section = True
            continue

        if in_answer_section:
            _parse_answer_line(para, answers)
            continue

        # 检查大题标题（含题型关键词）
        qtype, score = _detect_section_header(para)
        if qtype:
            current_qtype = qtype
            current_score = score
            if current_q:
                questions.append(_finalize_question(current_q, current_options))
                current_q = None
                current_options = {}
            continue

        # 检查题号行
        q_match = Q_NUMBER_RE.match(para)
        if q_match:
            # 保存上一题
            if current_q:
                questions.append(_finalize_question(current_q, current_options))
            # 提取题号
            q_num = int(
                q_match.group(1) or q_match.group(2) or q_match.group(3)
            )
            q_content = q_match.group(4) or ""
            current_q = {
                "q_number": q_num,
                "q_type": current_qtype or "T1",
                "content": q_content,
                "score": current_score,
                "parse_status": "auto" if current_qtype else "pending",
            }
            current_options = {}
            if not current_qtype:
                warnings.append(f"题目 {q_num} 未能识别题型，请手动确认")
            continue

        # 检查选项行（A/B/C/D）
        opt_match = OPTION_RE.match(para)
        if opt_match and current_q:
            current_options[opt_match.group(1)] = opt_match.group(2)
            continue

        # 追加到当前题目题干
        if current_q:
            current_q["content"] = (current_q["content"] + " " + para).strip()

    # 保存最后一题
    if current_q:
        questions.append(_finalize_question(current_q, current_options))

    return {
        "questions": questions,
        "answers": answers,
        "parse_warnings": warnings,
    }


def _detect_section_header(text: str):
    """识别大题标题，返回 (qtype_code, score_per_q)"""
    for keyword, code in QTYPE_KEYWORDS.items():
        if keyword in text:
            # 提取分值：匹配"每题X分"或"共X分"
            score_match = re.search(r'每题\s*(\d+(?:\.\d+)?)\s*分', text)
            score = float(score_match.group(1)) if score_match else 2.0
            return code, score
    return None, 2.0


def _parse_answer_line(line: str, answers: dict):
    """
    解析答案行，如：
    "1. A  2. C  3. B"
    "16. running  17. quickly"
    """
    matches = re.findall(r'(\d+)[.。、]\s*([^\s\d]+)', line)
    for q_num_str, answer in matches:
        answers[int(q_num_str)] = answer.strip()


def _finalize_question(q: dict, options: dict) -> dict:
    if options:
        q["options"] = options
    return q
```

---

### F4 动态 Prompt 引擎

#### 设计目标

根据数据库中已存储的试卷结构，自动生成一段高质量的提示词，老师复制给 Gemini / 豆包后，能准确识别答题卡图片中的学生答案，输出标准 JSON。

#### Prompt 模板架构

Prompt 由 4 个部分拼装：

```
[角色定义] + [题目列表] + [输出格式规范] + [注意事项]
```

#### 实现代码

```python
# backend/services/prompt_builder.py

import json
import hashlib
from typing import List, Dict

QTYPE_DESC = {
    "T1": "单项选择题（选项 A/B/C/D，答题卡打钩格式，识别打钩的选项字母）",
    "T2": "判断题（T=对/True/√，F=错/False/×，识别打钩或圈选的符号）",
    "T3": "七选五（选项 A~G，答题卡打钩格式）",
    "T4": "单空填空题（手写答案，识别手写文字）",
    "T5": "多空填空题（每空手写，用 | 分隔多个空的答案，如 running|quickly）",
    "T6": "改错题（手写答案）",
    "T7": "阅读理解选择题（每小题选 A/B/C/D，用 / 分隔，如 B/A/C/D）",
    "T8": "补全对话（选 A~G 字母）",
    "T9": "简答题（手写简短回答，原样转录）",
    "T10": "翻译题（手写，原样转录）",
    "T11": "写作题（不在本批次识别，跳过）",
}


def build_prompt(exam_id: str, questions: List[Dict]) -> Dict:
    """
    根据题目列表动态生成提示词。
    返回 { "prompt": "...", "version": "sha256前8位", "expected_format": {...} }
    """
    # 过滤 T11（写作不需要 AI 识别）
    active_qs = [q for q in questions if q["q_type"] != "T11"]

    # ---- Part 1: 角色定义 ----
    role_block = (
        "你是一个专业的英语考试答题卡识别助手。"
        "我将提供一张或多张学生答题卡的图片，你需要识别每道题的作答内容，"
        "严格按照指定 JSON 格式输出结果，不要添加任何额外说明。"
    )

    # ---- Part 2: 题目列表 ----
    q_lines = []
    for q in active_qs:
        desc = QTYPE_DESC.get(q["q_type"], "未知题型")
        line = f"  第{q['q_number']}题：{desc}"
        if q.get("options"):
            opts = "、".join([f"{k}.{v}" for k, v in q["options"].items()])
            line += f"（选项：{opts}）"
        q_lines.append(line)

    q_block = "本次答题卡包含以下题目：\n" + "\n".join(q_lines)

    # ---- Part 3: 输出格式规范 ----
    # 动态生成期望的 JSON 示例结构
    example_answers = {}
    for q in active_qs[:3]:  # 只展示前 3 题作为示例
        if q["q_type"] in ("T1", "T2", "T3", "T7", "T8"):
            example_answers[str(q["q_number"])] = "A"
        elif q["q_type"] in ("T4", "T6", "T9", "T10"):
            example_answers[str(q["q_number"])] = "（手写内容）"
        elif q["q_type"] == "T5":
            example_answers[str(q["q_number"])] = "word1|word2"

    example_json = json.dumps({
        "student_name": "张三",
        "answers": example_answers
    }, ensure_ascii=False, indent=2)

    format_block = f"""请以以下 JSON 格式输出每位学生的答题结果：

```json
{example_json}
```

规则：
1. student_name：识别答题卡上的学生姓名（如果有的话，否则填 null）
2. answers：对象，键为题号字符串，值为该题的答案
3. 选择题答案只写字母（大写），不要写选项内容
4. 填空题如有多个空用竖线 | 分隔
5. 无法识别的题目填 null
6. 如果图片包含多名学生答题卡，返回 JSON 数组
"""

    # ---- Part 4: 注意事项 ----
    notes_block = """注意事项：
- 只识别打钩（✓）的选项，划掉的不算
- 填空题识别手写文字时保留原有拼写（包括错误拼写），不要自动纠错
- 如图片模糊无法确认，对应题目填 null
- 不要输出 JSON 以外的任何文字
"""

    full_prompt = "\n\n".join([role_block, q_block, format_block, notes_block])

    # 生成版本 hash（用于溯源）
    version = hashlib.sha256(full_prompt.encode()).hexdigest()[:8]

    return {
        "prompt": full_prompt,
        "version": version,
        "q_count": len(active_qs),
        "expected_keys": [str(q["q_number"]) for q in active_qs],
    }
```

#### 接口实现

```python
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

#### 前端展示

```
┌─────────────────────────────────────────────────────────┐
│  📋 AI 识别提示词（版本 a3f8c2d1，共 27 道题）           │
│  ─────────────────────────────────────────────────────  │
│  ┌───────────────────────────────────────────────────┐  │
│  │ 你是一个专业的英语考试答题卡识别助手。             │  │
│  │ 本次答题卡包含以下题目：                          │  │
│  │   第1题：单项选择题（选项 A.Yes,I can、B...）      │  │
│  │   第2题：单项选择题                               │  │
│  │   ...                                            │  │
│  │ 请以以下 JSON 格式输出...                         │  │
│  └───────────────────────────────────────────────────┘  │
│  [📋 一键复制]    字符数：1,234                          │
│                                                         │
│  使用步骤：                                             │
│  1️⃣ 点击"一键复制"复制提示词                           │
│  2️⃣ 打开 Gemini / 豆包，粘贴提示词                     │
│  3️⃣ 上传答题卡图片，获取 JSON 结果                     │
│  4️⃣ 返回此页面，点击"导入 AI 结果"                     │
└─────────────────────────────────────────────────────────┘
```

#### ⚠️ 补强：结构化输出约束（Schema 强制 + null 空值规则）

这是 F4 最容易被忽视、后果最严重的细节：**AI 跳过某题不返回，会导致数据库写入时出现索引偏移 bug。**

##### Schema 强制约束

在 `format_block` 中追加以下强制说明（拼接在原有规则之后）：

```python
# prompt_builder.py — format_block 追加内容

schema_constraint = """
**结构化输出强制要求（非常重要）：**
- 你的输出必须是严格合法的 JSON，不允许有注释、省略号或多余文字
- answers 对象中，键的数量必须与题目列表完全一致（不多不少）
- 当某题答案无法识别时，必须显式返回 null，例如：{"12": null}
- 严禁跳过任何题号。例如题目有第1、2、3题，answers 必须包含 "1"、"2"、"3" 三个键
- 如包含多名学生，返回 JSON 数组，每个元素的 answers 键集合必须相同

JSON Schema 定义如下（单学生模式）：
{
  "student_name": "string | null",
  "answers": {
    "<q_number_string>": "string | null"
  }
}
"""
```

完整 `format_block` 拼接方式：

```python
format_block = format_block + schema_constraint
```

##### 后端导入时的 null 校验

AI 返回结果导入时，后端必须做结构完整性检验：

```python
# backend/services/ai_import.py

def validate_ai_result(ai_data: dict, expected_keys: list) -> dict:
    """
    校验 AI 返回的 answers 结构完整性。
    expected_keys: 来自 build_prompt() 返回的 expected_keys 字段。
    返回: {"valid": bool, "missing": [...], "extra": [...]}
    """
    actual_keys = set(str(k) for k in ai_data.get("answers", {}).keys())
    expected_set = set(str(k) for k in expected_keys)

    missing = sorted(expected_set - actual_keys)   # AI 漏掉的题号
    extra   = sorted(actual_keys - expected_set)   # AI 多出的题号

    return {
        "valid": len(missing) == 0,
        "missing": missing,
        "extra": extra,
    }


def import_ai_answers(exam_id: str, ai_result: dict, expected_keys: list):
    """
    将 AI 结果写入 grading_results 表。
    - null 值正常写入（student_answer = NULL），不跳过
    - 发现缺题时抛出带提示的异常，由前端预览页展示告警
    """
    check = validate_ai_result(ai_result, expected_keys)
    if not check["valid"]:
        # 不硬拦截，降级为告警：前端展示缺失题号，由老师确认是否继续
        pass  # 记录告警，可在 response 中返回 warnings 字段

    answers = ai_result.get("answers", {})
    for q_num in expected_keys:
        student_answer = answers.get(str(q_num))  # null 题返回 None，正常写入
        db.execute(
            "INSERT OR REPLACE INTO grading_results "
            "(answer_sheet_id, q_number, student_answer, auto_grade_status) "
            "VALUES (?, ?, ?, ?)",
            (sheet_id, q_num, student_answer, "pending" if student_answer is None else "auto")
        )
```

##### 前端导入预览页的告警展示

```
┌─────────────────────────────────────────────────────────┐
│  导入预览：共识别 35 名学生，27 道题                     │
│  ─────────────────────────────────────────────────────  │
│  ⚠️  以下题号 AI 未能识别，已标记为 null（需人工核查）   │
│      第 14 题（T5）、第 22 题（T9）                     │
│  ─────────────────────────────────────────────────────  │
│  其余 25 题识别正常                                     │
│                                                         │
│  [取消导入]              [确认导入（含 null 条目）]      │
└─────────────────────────────────────────────────────────┘
```

> **设计决策**：null 不等于"未答"，仅表示"AI 无法识别"。导入后在人工批改队列中会自动包含这些条目，由老师手动判断。

---

### F5 自动批改算法细化

#### 算法入口

```python
# backend/services/grader.py

import re
import json
import unicodedata


def normalize_answer(raw: str) -> str:
    """
    通用答案规范化：
    1. 去首尾空白
    2. 转小写
    3. 全角转半角
    4. 合并多余空格
    """
    if raw is None:
        return ""
    s = raw.strip().lower()
    # 全角转半角
    s = unicodedata.normalize("NFKC", s)
    # 合并多余空格
    s = re.sub(r'\s+', ' ', s)
    return s


def grade_single(q_type: str, student_raw: str, std_raw: str,
                  alt_answers_json: str = None) -> dict:
    """
    批改单题，返回：
    {
      "is_correct": bool | None,
      "normalized_student": str,
      "normalized_std": str,
      "method": "auto" | "manual_required"
    }
    """
    if not student_raw:
        return {"is_correct": False, "method": "auto",
                "normalized_student": "", "normalized_std": normalize_answer(std_raw)}

    ns = normalize_answer(student_raw)
    nstd = normalize_answer(std_raw)

    # -------- T9/T10/T11：人工批改 --------
    if q_type in ("T9", "T10", "T11"):
        return {"is_correct": None, "method": "manual_required",
                "normalized_student": ns, "normalized_std": nstd}

    # -------- T1/T2/T3/T7/T8：字母精确匹配 --------
    if q_type in ("T1", "T2", "T3", "T7", "T8"):
        # 只取字母部分（去除非字母字符）
        ns_letters = re.sub(r'[^a-g]', '', ns)
        nstd_letters = re.sub(r'[^a-g]', '', nstd)
        # T2 规范化：t/true/√ → t，f/false/× → f
        if q_type == "T2":
            ns_letters = _normalize_tf(student_raw)
            nstd_letters = _normalize_tf(std_raw)
        # T7 多题答案（"B/A/C/D" 格式）
        if q_type == "T7" and "/" in nstd:
            return _grade_multi_choice(ns, nstd)
        is_correct = ns_letters == nstd_letters
        return {"is_correct": is_correct, "method": "auto",
                "normalized_student": ns_letters, "normalized_std": nstd_letters}

    # -------- T4/T5/T6：填空模糊匹配 --------
    if q_type in ("T4", "T5", "T6"):
        # T5：多空，用 | 分隔
        if q_type == "T5" and "|" in nstd:
            std_parts = [normalize_answer(p) for p in nstd.split("|")]
            stu_parts = [normalize_answer(p) for p in ns.split("|")]
            if len(stu_parts) != len(std_parts):
                return {"is_correct": False, "method": "auto",
                        "normalized_student": ns, "normalized_std": nstd}
            all_correct = all(
                _fill_match(s, t, alt_answers_json) 
                for s, t in zip(stu_parts, std_parts)
            )
            return {"is_correct": all_correct, "method": "auto",
                    "normalized_student": ns, "normalized_std": nstd}
        else:
            is_correct = _fill_match(ns, nstd, alt_answers_json)
            return {"is_correct": is_correct, "method": "auto",
                    "normalized_student": ns, "normalized_std": nstd}

    return {"is_correct": None, "method": "manual_required",
            "normalized_student": ns, "normalized_std": nstd}


def _normalize_tf(raw: str) -> str:
    """将 True/true/对/T/√ 统一为 t，False/false/错/F/× 统一为 f"""
    s = raw.strip().lower()
    if s in ("t", "true", "对", "√", "yes", "y", "正确"):
        return "t"
    if s in ("f", "false", "错", "×", "no", "n", "错误"):
        return "f"
    return s


def _fill_match(student: str, std: str, alt_answers_json: str = None) -> bool:
    """
    填空题匹配：
    1. 直接匹配（规范化后）
    2. 匹配同义词列表（alt_answers）
    """
    if student == std:
        return True
    # 检查同义词
    if alt_answers_json:
        try:
            alts = [normalize_answer(a) for a in json.loads(alt_answers_json)]
            if student in alts:
                return True
        except (json.JSONDecodeError, TypeError):
            pass
    return False


def _grade_multi_choice(student: str, std: str) -> dict:
    """T7 阅读理解多题批改（整体对比）"""
    std_parts = std.split("/")
    stu_parts = re.split(r'[/\s,，]', student)
    # 过滤空字符
    stu_parts = [p for p in stu_parts if p]
    is_correct = stu_parts == std_parts
    return {"is_correct": is_correct, "method": "auto",
            "normalized_student": student, "normalized_std": std}
```

#### 批改流程接口

```python
# POST /api/exams/:id/grade

@app.route("/api/exams/<exam_id>/grade", methods=["POST"])
def run_grading(exam_id):
    data = request.json
    source = data.get("source", "imported")  # 'imported' | 'student_web'

    # 获取所有待批改的 answer_sheets
    sheets = db.execute(
        "SELECT * FROM answer_sheets WHERE exam_id=? AND source=? AND status='submitted'",
        (exam_id, source)
    ).fetchall()

    questions = {
        q["q_number"]: dict(q)
        for q in db.execute(
            "SELECT * FROM questions WHERE exam_id=? AND is_deleted=0", (exam_id,)
        ).fetchall()
    }

    results = []
    for sheet in sheets:
        sheet = dict(sheet)
        answers = json.loads(db.execute(
            "SELECT student_answer, q_number FROM grading_results WHERE answer_sheet_id=?",
            (sheet["id"],)
        ).fetchall() or "[]")
        # ... 批改逻辑
```

#### T9/T10/T11 人工录分交互

```
┌─────────────────────────────────────────────────────────┐
│  人工批改队列（共 35 条待批改）                          │
│  筛选：题型 [T9简答 ▼]  学生 [全部 ▼]                   │
├─────────────────────────────────────────────────────────┤
│  学生  题号  类型  学生答案（原文）              操作     │
│  张三  Q22  T9   "He goes to school."         [√正确][✗错误][部分] │
│  李四  Q22  T9   "He go to school every day." [√正确][✗错误][部分] │
├─────────────────────────────────────────────────────────┤
│  T11 写作题：每位学生单独录入分值（0~15）                │
│  张三：[  12  ] 分    李四：[  10  ] 分    王五：[   8  ] 分 │
└─────────────────────────────────────────────────────────┘
```

---

### F9 学生端移动端布局

#### 整体原则

- 所有交互区域高度 ≥ 44px（iOS HIG 最小触摸目标）
- 字体：题干 ≥ 16px，选项 ≥ 15px
- 长文本题干不截断，采用滚动展示

#### 11 种题型的手机展示方案

**T1/T3/T7/T8（选择题）**

```
┌─────────────────────────────────────────────────┐ ← 屏幕宽 375px
│  第 3 题 · 单项选择                    [3/8]    │
├─────────────────────────────────────────────────┤
│  题干区（可滚动，最高 40vh）                     │
│  — Can you swim? — ______.                      │
├─────────────────────────────────────────────────┤
│  选项区（固定在下方，4 个选项垂直排列）           │
│  ┌─────────────────────────────────────────┐    │
│  │  A  Yes, I can.                         │    │ ← 高度 56px
│  ├─────────────────────────────────────────┤    │
│  │  B  Yes, I do.                          │    │ ← 高度 56px
│  ├─────────────────────────────────────────┤    │
│  │  C  No, I can't.                        │    │
│  ├─────────────────────────────────────────┤    │
│  │  D  No, I don't.                        │    │
│  └─────────────────────────────────────────┘    │
│  [← 上一题]                    [下一题 →]        │
└─────────────────────────────────────────────────┘
```

**T4/T6（单空填空）**

```
┌─────────────────────────────────────────────────┐
│  第 16 题 · 填空题                   [6/8]     │
├─────────────────────────────────────────────────┤
│  She is good at ______ (run).                   │
├─────────────────────────────────────────────────┤
│  ┌─────────────────────────────────────────┐    │
│  │  请输入答案...                          │    │ ← input 高 48px
│  └─────────────────────────────────────────┘    │
│  提示：括号内为词形变化提示                      │
│  [← 上一题]                    [下一题 →]        │
└─────────────────────────────────────────────────┘
```

**T5（多空填空）**—— 每个空单独一行输入框

```
┌─────────────────────────────────────────────────┐
│  第 20 题 · 填空题（共 3 空）        [7/8]     │
├─────────────────────────────────────────────────┤
│  The boy is (1)______ and (2)______ ,           │
│  so he (3)______ go to school today.            │
├─────────────────────────────────────────────────┤
│  第(1)空：[___________]                         │
│  第(2)空：[___________]                         │
│  第(3)空：[___________]                         │
│  [← 上一题]                    [下一题 →]        │
└─────────────────────────────────────────────────┘
```

**T7（阅读理解）**—— 长文本 + 多题联动

```
长文本阅读理解采用"上下分栏"布局：

┌─────────────────────────────────────────────────┐
│  阅读理解   A 篇 · 第 21-25 题      [进度: 5/8] │
├─────────────────────────────────────────────────┤
│  ┌─────────────────────────────────────────┐    │
│  │  文章内容（上半区，可上下滚动，占 50vh） │    │
│  │                                         │    │
│  │  London is the capital of England...    │    │
│  │  It is a great city with ...            │    │
│  └─────────────────────────────────────────┘    │
├─────────────────────────────────────────────────┤ ← 分隔线
│  ┌─────────────────────────────────────────┐    │
│  │  第 21 题：What is London?              │    │ ← 当前子题
│  │  ○ A. A country     ○ B. A city        │    │
│  │  ○ C. A village     ○ D. A school      │    │
│  └─────────────────────────────────────────┘    │
│  子题导航：[21] [22] [23] [24] [25]             │
│  [← 上组题]                    [下组题 →]        │
└─────────────────────────────────────────────────┘
```

**T11（写作）**—— 学生端仅展示题目，不需要输入

```
┌─────────────────────────────────────────────────┐
│  第 27 题 · 写作题                   [8/8]     │
├─────────────────────────────────────────────────┤
│  📝 写作题说明                                  │
│  请在纸质答题卡的写作区域完成本题。              │
│  本题由老师手动批改，不需要在此提交答案。         │
├─────────────────────────────────────────────────┤
│                         [完成本次练习 →]         │
└─────────────────────────────────────────────────┘
```

#### ⚠️ 补强：断点续传——逐题自动暂存 + 页面恢复

这是 14 人班级中几乎必然发生的场景：学生做到一半，手机息屏锁屏、Wi-Fi 断开或切换网络，重新打开页面时进度全丢。

##### 设计原则

> **每完成一题，立即写 localStorage。进入答题页，先检查本地是否有未完成记录。**

localStorage 已有基础 `saveAnswerLocally()` 函数（见 2.3 节），此处补充完整的恢复入口逻辑。

##### 完整的页面恢复流程（React Hook）

```typescript
// frontend-student/src/hooks/useSessionRecovery.ts

import { useEffect, useState } from "react";

interface LocalSession {
  sessionId: string;
  pushId: string;
  studentId: string;
  answers: Record<number, string>;
  lastSavedAt: string;
  isCompleted: boolean;
  apiBase: string;     // 缓存的 API Base URL，防止 IP 变化后无法恢复
}

/**
 * 进入答题页时调用：
 * 1. 检查 localStorage 是否有未完成的本地记录
 * 2. 如有，还原答案到组件 state
 * 3. 向后端同步最新状态（以服务端为准，但本地 null 优先保留本地值）
 */
export function useSessionRecovery(pushId: string, sessionId: string) {
  const [recoveredAnswers, setRecoveredAnswers] = useState<Record<number, string>>({});
  const [hasLocalDraft, setHasLocalDraft] = useState(false);

  useEffect(() => {
    const key = `rexcheker_session_${sessionId}`;
    const raw = localStorage.getItem(key);
    if (!raw) return;

    try {
      const local: LocalSession = JSON.parse(raw);
      if (local.isCompleted) return; // 已完成的不恢复

      const answeredCount = Object.keys(local.answers || {}).length;
      if (answeredCount > 0) {
        setRecoveredAnswers(local.answers);
        setHasLocalDraft(true);
      }
    } catch {
      localStorage.removeItem(key); // 损坏的记录直接清除
    }
  }, [sessionId]);

  return { recoveredAnswers, hasLocalDraft };
}
```

##### 答题页恢复提示 UI

```
┌─────────────────────────────────────────────────┐
│  🔄 检测到未完成的练习                           │
│  上次做到第 14 题，已作答 13 道（共 27 道）      │
│  暂存时间：今天 14:32                           │
├─────────────────────────────────────────────────┤
│  [从第 14 题继续]         [从头重新开始]         │
└─────────────────────────────────────────────────┘
```

- 点击"继续"：将 `recoveredAnswers` 注入答题组件初始 state，跳转至第一道未答题
- 点击"重新开始"：清除 localStorage 中该 sessionId 的记录，重新开始

##### 暂存数据的生命周期管理

| 时机 | 操作 |
|---|---|
| 学生答完每一题，点击"下一题" | `saveAnswerLocally(sessionId, qNum, answer)` 写入 localStorage |
| 学生点击"完成本次练习"并成功提交 | 将 localStorage 记录的 `isCompleted` 设为 `true` |
| 成功提交后 24 小时 | 下次进入答题页时，检测到 `isCompleted=true`，自动清除该条 localStorage 记录 |
| 同一学生开始新的推送任务 | 旧 pushId 的 localStorage 记录独立存在，互不干扰 |

##### Token 未过期时的后端同步

即使页面刷新，只要 Token 没过期，学生的本地暂存答案就有效。Token 过期时间建议设为 **8小时**（覆盖一整个上课日），学生无需重新登录：

```python
# backend/routes/student.py — token 生命周期配置

SESSION_TTL_HOURS = 8  # 当日课程覆盖

def create_session_token(student_id: str) -> str:
    payload = {
        "student_id": student_id,
        "exp": datetime.utcnow() + timedelta(hours=SESSION_TTL_HOURS),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm="HS256")
```

---

## 五、D. Sprint 规划（优化版）

### 各 Sprint 目标与验收标准

```
════════════════════════════════════════════════════════════
Sprint 1 — 基础设施 + 局域网连通（1周）
════════════════════════════════════════════════════════════

目标：搭好骨架，完成局域网连通性验证

任务：
  [ ] 1.1  数据库迁移脚本执行（WAL 模式 + 新建表）
  [ ] 1.2  Flask 启动时自动获取局域网 IP
  [ ] 1.3  GET /api/system/info 接口（返回 IP/URL）
  [ ] 1.4  GET /api/system/qr-code 接口（生成二维码 PNG）
  [ ] 1.5  CORS 配置（学生端 + 教师端均可访问 API）
  [ ] 1.6  学生账号管理 F1（CRUD + 批量导入 + 重置码）
  [ ] 1.7  学生端登录页（输入学号+码 → 调用 /api/student/login）

★ Sprint 1 验收标准：
  - 手机扫教师端二维码，能打开学生端登录页 ✓
  - 学生用学号+登录码能成功登录 ✓
  - 14 台设备同时连接后端无报错 ✓（用 ab/hey 压测 14 并发 GET）

════════════════════════════════════════════════════════════
Sprint 2 — 试卷流程（1周）
════════════════════════════════════════════════════════════

目标：试卷从 Word 到数据库，到答题卡

任务：
  [ ] 2.1  Word 解析器（按约定模板规则）
  [ ] 2.2  试卷导入 3步流程（F2：上传→解析预览→确认保存）
  [ ] 2.3  手动编辑题目（待确认题的修正流程）
  [ ] 2.4  答题卡生成（F3：.docx 输出）
  [ ] 2.5  试卷列表/详情页面

★ Sprint 2 验收标准：
  - 上传标准模板 .docx，27题能正确识别 ≥ 24 题 ✓
  - 生成的答题卡 .docx 打印格式正确 ✓
  - 解析失败的题目能手动修正并保存 ✓

════════════════════════════════════════════════════════════
Sprint 3 — 核心批改闭环（1.5周）
════════════════════════════════════════════════════════════

目标：完成"导入-扫码-答题-批改"完整核心流程

任务：
  [ ] 3.1  动态 Prompt 生成接口（F4）
  [ ] 3.2  AI 结果导入（JSON/CSV 上传→预览→确认）
  [ ] 3.3  批改引擎 T1-T8 自动批改（F5）
  [ ] 3.4  T9/T10 人工批改队列界面
  [ ] 3.5  T11 写作录分界面
  [ ] 3.6  批改结果汇总页（成绩单）
  [ ] 3.7  学生端首页（推送列表）
  [ ] 3.8  学生端答题卡模式（T1-T8 题型，F9 基础版）
  [ ] 3.9  答题提交接口（即时反馈）
  [ ] 3.10 localStorage 断线恢复

★ Sprint 3 验收标准（核心闭环）：
  导入一套 35 人试卷答案 → 触发批改 → 获得成绩汇总 ✓
  学生扫码登录 → 接收推送 → 手机作答 → 看到即时对错反馈 ✓
  网络断开 5 秒后恢复，答题进度不丢失 ✓

════════════════════════════════════════════════════════════
Sprint 4 — 错题分析体系（1周）
════════════════════════════════════════════════════════════

目标：错题管理 + 数据报告

任务：
  [ ] 4.1  批改确认 → 自动生成错题库记录（F6 写入逻辑）
  [ ] 4.2  错题库页面（多维筛选 + 软删除 + 回收站）
  [ ] 4.3  班级分析报告（F7）
  [ ] 4.4  学生个人报告（F7）
  [ ] 4.5  知识点薄弱分析
  [ ] 4.6  成绩单导出 Excel

★ Sprint 4 验收标准：
  批改结束后，错题库自动有记录，无需手动操作 ✓
  班级报告展示各题正确率柱形图 ✓

════════════════════════════════════════════════════════════
Sprint 5 — 错题推送 + 学生端完整版（1周）
════════════════════════════════════════════════════════════

目标：推送闭环 + 全题型学生端

任务：
  [ ] 5.1  错题推送创建和管理（F8）
  [ ] 5.2  学生端 T7 阅读理解分栏布局
  [ ] 5.3  学生端 T5 多空填空布局
  [ ] 5.4  学生端 T11 写作题跳过提示
  [ ] 5.5  学生端完成评级页面（得分+掌握评级）
  [ ] 5.6  推送完成率统计（教师端）
  [ ] 5.7  端到端集成测试（全流程走通）

★ Sprint 5 验收标准：
  老师推送 8 题 → 学生手机完成 → 教师看到完成率 100% ✓
  11 种题型在手机上全部可正常作答 ✓
```

---

## 六、架构数据流图

```
数据流向总览
═══════════════════════════════════════════════════════════════

                        ┌─────────────────────────────┐
                        │      教师机（单机服务器）      │
                        │                             │
 .docx 试卷 ──────────► │  Flask Backend :5000        │
                        │  ├── /api/exams（试卷管理）   │
 AI JSON ─────────────► │  ├── /api/exams/:id/grade   │
                        │  ├── /api/student/*（学生端）│
                        │  └── SQLite（WAL模式）        │
                        │                             │
                        │  React 教师端 :5001          │
                        │  React 学生端 :5002          │
                        └──────────────┬──────────────┘
                                       │ 局域网 Wi-Fi
                           ┌───────────┼───────────┐
                           │           │           │
                    ┌──────┴──┐  ┌─────┴───┐  ┌───┴─────┐
                    │ 学生手机1 │  │ 学生手机2│  │ 学生手机n│
                    │扫码→登录 │  │         │  │（最多14）│
                    └─────────┘  └─────────┘  └─────────┘

教师端主要数据流
═══════════════════════════════════════════════════════════════

  [ Word 试卷 ]
       │
       ▼
  POST /api/exams/:id/upload-doc
       │ 解析器（约定模板规则）
       ▼
  [ questions 表 ]
       │
       │──────────────► GET /api/exams/:id/ai-prompt
       │                    │ 动态 Prompt 引擎
       │                    ▼
       │               [ 提示词文本 ] ──► 复制到 Gemini ──► [ AI JSON ]
       │                                                        │
       │◄───────────────────────────────────────────────────────┘
       │ POST /api/exams/:id/import-answers
       ▼
  [ answer_sheets 表 ]
       │
       │ POST /api/exams/:id/grade
       ▼
  [ grading_results 表 ]
       │
       │ POST /api/exams/:id/grade/submit
       ▼
  [ mistake_records 表 ] ──► [ reports ] ──► 班级/学生报告
       │
       │ POST /api/pushes
       ▼
  [ task_pushes 表 ]

学生端主要数据流
═══════════════════════════════════════════════════════════════

  [ 扫二维码 ] ──► http://192.168.x.x:5002?api=http://192.168.x.x:5000
       │ localStorage 缓存 API Base URL
       ▼
  POST /api/student/login ──► sessionToken（localStorage）
       │
       ▼
  GET /api/student/pushes ──► 待完成推送列表
       │
       ▼
  POST /api/student/sessions ──► sessionId
       │
       ▼
  POST /api/student/sessions/:id/answer（每题即时提交）
       │ 同时写 localStorage（断线保护）
       ▼
  [ practice_records 表 ] ──► 即时反馈（对/错 + 正确答案）
       │
       ▼
  POST /api/student/sessions/:id/complete ──► 掌握评级
```

---

## 七、核心 API 定义

### API 1：学生登录

```http
POST /api/student/login
Content-Type: application/json

{
  "username": "2026001",
  "login_code": "4782"
}
```

**成功响应（200）**
```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "student": {
      "id": "stu_abc123",
      "name": "张三",
      "class_id": "cls_001",
      "class_name": "初三(1)班"
    },
    "expires_at": "2026-04-28T18:48:00"
  }
}
```

**失败响应（401）**
```json
{
  "success": false,
  "error": "学号或登录码不正确",
  "code": "INVALID_CREDENTIALS"
}
```

**前端处理**
```typescript
const res = await fetch(`${getApiBase()}/api/student/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username, login_code }),
});
const data = await res.json();
if (data.success) {
  // 存 token 到 localStorage（代替 Cookie，解决跨域 Cookie 问题）
  localStorage.setItem("rexcheker_token", data.data.token);
  localStorage.setItem("rexcheker_student", JSON.stringify(data.data.student));
}
```

**后端实现要点**
```python
import secrets
import hmac

@app.route("/api/student/login", methods=["POST"])
def student_login():
    data = request.json
    username = data.get("username", "").strip()
    login_code = data.get("login_code", "").strip()

    student = db.execute(
        """SELECT s.*, sa.login_code as stored_code
           FROM students s
           JOIN student_accounts sa ON s.id = sa.id
           WHERE s.username = ? AND s.is_deleted = 0""",
        (username,)
    ).fetchone()

    if not student or not hmac.compare_digest(student["stored_code"], login_code):
        return jsonify({"success": False, "error": "学号或登录码不正确",
                        "code": "INVALID_CREDENTIALS"}), 401

    # 生成 token（简单方案：随机字符串，存入 session 表）
    token = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO student_sessions(token, student_id, expires_at) VALUES (?,?,datetime('now','+7 days'))",
        (token, student["id"])
    )
    db.commit()

    return jsonify({
        "success": True,
        "data": {
            "token": token,
            "student": {
                "id": student["id"],
                "name": student["name"],
                "class_id": student["class_id"],
            }
        }
    })
```

---

### API 2：提交单题答案（即时反馈）

```http
POST /api/student/sessions/{session_id}/answer
Authorization: Bearer {token}
Content-Type: application/json

{
  "q_number": 3,
  "answer": "A",
  "duration_sec": 12
}
```

**成功响应（200）**
```json
{
  "success": true,
  "data": {
    "is_correct": false,
    "std_answer": "C",
    "std_answer_text": "No, I can't.",
    "knowledge_tags": ["情态动词 can", "否定回答"],
    "explanation": null,
    "session_progress": {
      "answered": 3,
      "total": 8,
      "correct_so_far": 2
    }
  }
}
```

**后端实现要点**
```python
@app.route("/api/student/sessions/<session_id>/answer", methods=["POST"])
@require_student_auth
def submit_answer(session_id, current_student):
    data = request.json
    q_number = data["q_number"]
    answer = data.get("answer", "")
    duration = data.get("duration_sec", 0)

    # 获取本题标准答案
    session = db.execute(
        "SELECT push_id FROM practice_sessions WHERE id=? AND student_id=?",
        (session_id, current_student["id"])
    ).fetchone()
    if not session:
        return jsonify({"success": False, "error": "会话不存在", "code": "SESSION_NOT_FOUND"}), 404

    # 从推送任务获取 exam_id
    push = db.execute("SELECT exam_id FROM task_pushes WHERE id=?", (session["push_id"],)).fetchone()
    question = db.execute(
        "SELECT * FROM questions WHERE exam_id=? AND q_number=?",
        (push["exam_id"], q_number)
    ).fetchone()

    if not question:
        return jsonify({"success": False, "error": "题目不存在", "code": "QUESTION_NOT_FOUND"}), 404

    # 执行批改
    grade_result = grade_single(
        q_type=question["q_type"],
        student_raw=answer,
        std_raw=question["std_answer"],
        alt_answers_json=question["alt_answers"],
    )

    # 写入练习记录
    db.execute(
        """INSERT INTO practice_records(id, session_id, q_number, exam_id, student_answer, is_correct, duration_sec)
           VALUES (?,?,?,?,?,?,?)""",
        (str(uuid.uuid4()), session_id, q_number, push["exam_id"],
         answer, grade_result["is_correct"], duration)
    )
    db.commit()

    # 更新会话进度
    progress = db.execute(
        """SELECT COUNT(*) as answered,
                  SUM(CASE WHEN is_correct=1 THEN 1 ELSE 0 END) as correct
           FROM practice_records WHERE session_id=?""",
        (session_id,)
    ).fetchone()
    total = db.execute(
        "SELECT COUNT(*) FROM json_each((SELECT question_ids FROM task_pushes WHERE id=?))",
        (session["push_id"],)
    ).fetchone()[0]

    return jsonify({
        "success": True,
        "data": {
            "is_correct": grade_result["is_correct"],
            "std_answer": question["std_answer"],
            "std_answer_text": (
                json.loads(question["options"] or "{}").get(question["std_answer"])
                if question["q_type"] in ("T1", "T3", "T7", "T8") else None
            ),
            "knowledge_tags": json.loads(question["tags"] or "[]"),
            "session_progress": {
                "answered": progress["answered"],
                "total": total,
                "correct_so_far": progress["correct"] or 0,
            }
        }
    })
```

---

### API 3：获取班级分析报告

```http
GET /api/reports/class?class_id=cls_001&exam_id=exam_001
```

**成功响应（200）**
```json
{
  "success": true,
  "data": {
    "class_name": "初三(1)班",
    "exam_title": "第一次月考",
    "student_count": 35,
    "graded_count": 35,
    "score_stats": {
      "avg": 78.5,
      "max": 95,
      "min": 52,
      "median": 79,
      "pass_rate": 0.88
    },
    "question_stats": [
      {
        "q_number": 1,
        "q_type": "T1",
        "tags": ["情态动词"],
        "correct_count": 12,
        "total_count": 35,
        "correct_rate": 0.34,
        "difficulty": "hard"
      }
    ],
    "top_mistakes": [
      {
        "q_number": 1,
        "tags": ["情态动词"],
        "error_rate": 0.66,
        "avg_wrong_count": 2.3
      }
    ],
    "score_distribution": {
      "90_100": 3,
      "80_89": 12,
      "70_79": 10,
      "60_69": 7,
      "below_60": 3
    }
  }
}
```

**后端查询实现（核心 SQL）**
```python
@app.route("/api/reports/class")
def class_report():
    class_id = request.args.get("class_id")
    exam_id = request.args.get("exam_id")

    # 各题正确率统计
    question_stats = db.execute("""
        SELECT
            gr.q_number,
            gr.q_type,
            q.tags,
            COUNT(*) as total_count,
            SUM(CASE WHEN gr.is_correct=1 THEN 1 ELSE 0 END) as correct_count,
            ROUND(AVG(CASE WHEN gr.is_correct=1 THEN 1.0 ELSE 0 END), 2) as correct_rate
        FROM grading_results gr
        JOIN answer_sheets ans ON gr.answer_sheet_id = ans.id
        JOIN students s ON ans.student_id = s.id
        JOIN questions q ON ans.exam_id = q.exam_id AND gr.q_number = q.q_number
        WHERE ans.exam_id = ?
          AND s.class_id = ?
          AND ans.status = 'graded'
        GROUP BY gr.q_number
        ORDER BY gr.q_number
    """, (exam_id, class_id)).fetchall()

    # 学生总分统计
    score_stats = db.execute("""
        SELECT
            AVG(total_score) as avg,
            MAX(total_score) as max,
            MIN(total_score) as min
        FROM (
            SELECT ans.student_id, SUM(gr.score) as total_score
            FROM grading_results gr
            JOIN answer_sheets ans ON gr.answer_sheet_id = ans.id
            JOIN students s ON ans.student_id = s.id
            WHERE ans.exam_id = ? AND s.class_id = ? AND ans.status='graded'
            GROUP BY ans.student_id
        )
    """, (exam_id, class_id)).fetchone()

    # ... 组装返回
```

---

## 八、风险规避清单

### 风险 1：防火墙阻断局域网访问

**场景**：学生手机扫码后显示"无法连接"，但手机和教师机在同一 Wi-Fi 下。

**根本原因**：macOS/Windows 系统防火墙默认阻止入站连接。

**对策（开发时预置）**：

```bash
# macOS：提示用户打开防火墙入站规则
# 在 README/部署文档中明确写出：
# 1. 系统偏好设置 → 安全性与隐私 → 防火墙 → 防火墙选项
# 2. 确保"阻止所有传入连接"未勾选
# 3. 为 Python/Flask 进程添加允许规则

# Windows：
# 控制面板 → Windows Defender 防火墙 → 高级设置
# 新建入站规则 → 端口 5000/5001/5002 → 允许连接
```

**程序层面的自检**：

```python
# backend/utils/network.py 增加自检

import socket

def check_port_accessible(port: int, timeout: float = 2.0) -> bool:
    """验证端口对外可访问（本机回环测试）"""
    try:
        s = socket.socket()
        s.settimeout(timeout)
        s.connect(("127.0.0.1", port))
        s.close()
        return True
    except Exception:
        return False

# 启动时调用，如端口不通则打印警告
if not check_port_accessible(5000):
    print("⚠️  警告：端口 5000 无法访问，请检查防火墙设置！")
```

---

### 风险 2：DHCP 动态 IP 导致二维码失效

**场景**：老师重启路由器、或重启电脑后，教师机 IP 从 `192.168.1.105` 变为 `192.168.1.108`，之前分享的二维码全部失效，学生页面也无法访问 API。

**对策**：

1. **路由器层面（最佳）**：在路由器管理界面，为教师机 MAC 地址绑定固定 IP（静态 DHCP 分配）。在 README 中写明此配置步骤，强烈推荐。

2. **程序层面（保底）**：
   - 教师端页眉常驻"当前 IP"显示，每 30 秒轮询 `/api/system/info` 刷新
   - IP 变更时弹出警告："⚠️ 检测到 IP 变化，请重新向学生展示二维码"
   - 学生端启动时如 API 不通，提示"请重新扫码获取最新连接地址"

```typescript
// frontend-teacher/src/hooks/useSystemStatus.ts

function useSystemStatus() {
  const [info, setInfo] = useState(null);
  const prevIp = useRef(null);

  useEffect(() => {
    const poll = async () => {
      try {
        const res = await fetch("/api/system/info");
        const data = await res.json();
        if (prevIp.current && prevIp.current !== data.data.lan_ip) {
          toast.warning("IP 地址已变更，请刷新二维码重新让学生扫码！");
        }
        prevIp.current = data.data.lan_ip;
        setInfo(data.data);
      } catch {}
    };
    poll();
    const timer = setInterval(poll, 30000);
    return () => clearInterval(timer);
  }, []);

  return info;
}
```

---

### 风险 3：SQLite 并发写入导致 database is locked

**场景**：14 名学生同时提交答案，Flask 接收多个并发 POST 请求，SQLite 写锁竞争，部分请求报 `sqlite3.OperationalError: database is locked`。

**对策（三层防护）**：

**第1层：WAL 模式（已在 3.2 节配置）**  
大幅减少锁冲突概率（读不阻塞写）。

**第2层：重试装饰器**

```python
# backend/utils/db_retry.py

import time
import sqlite3
import functools

def with_db_retry(max_retries=3, base_delay=0.1):
    """
    SQLite 写操作重试装饰器。
    database is locked 时自动重试，指数退避。
    """
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            for attempt in range(max_retries):
                try:
                    return func(*args, **kwargs)
                except sqlite3.OperationalError as e:
                    if "locked" in str(e) and attempt < max_retries - 1:
                        time.sleep(base_delay * (2 ** attempt))
                        continue
                    raise
        return wrapper
    return decorator

# 用法：
@with_db_retry(max_retries=3)
def save_practice_record(session_id, q_number, answer, is_correct, duration):
    with db_transaction() as conn:
        conn.execute(
            "INSERT INTO practice_records ... VALUES ...",
            (...)
        )
```

**第3层：前端错误处理**

```typescript
// 提交答案时，如收到 500 错误且 error_code = "DB_LOCKED"
// 自动等待 1 秒后重试，最多 3 次
// 同时本地答案已保存，不会丢失

if (res.status === 500) {
  const err = await res.json();
  if (err.code === "DB_LOCKED") {
    await sleep(1000);
    return submitWithRetry(url, body, retryCount + 1);
  }
}
```

**第4层：Flask 部署参数**

```bash
# 使用 Waitress 单进程多线程（SQLite 安全）
waitress-serve --port=5000 --threads=8 app:app
# threads=8 足以处理 14 个并发请求，单进程保证写串行化
```

---

## 九、完整路由与接口总表

### 教师端路由（14条）

| 路径 | 页面 | 功能 |
|---|---|---|
| `/` | 首页仪表盘 | 班级概览、待处理事项、二维码入口 |
| `/classes` | 班级管理 | 班级 CRUD |
| `/classes/:id/students` | 学生管理 | 学生账号 + 登录码管理 |
| `/exams` | 试卷列表 | 试卷 CRUD |
| `/exams/new` | 新建试卷 | 上传 Word 3步流程 |
| `/exams/:id` | 试卷详情 | 题目查看/编辑/知识点 |
| `/exams/:id/answer-sheet` | 答题卡 | 生成/预览/下载 |
| `/exams/:id/ai-preprocess` | AI 预处理 | 动态 Prompt + 导入答案 |
| `/exams/:id/grade` | 批改 | 自动批改 + 人工队列 + 写作录分 |
| `/mistakes` | 错题库 | 筛选/标记/推送/软删除 |
| `/pushes` | 推送中心 | 推送创建 + 完成率追踪 |
| `/reports` | 分析报告 | 班级报告 + 学生报告 |
| `/trash` | 回收站 | 已软删除数据恢复 |
| `/settings` | 系统设置 | 二维码刷新、数据库备份 |

### 学生端路由（7条）

| 路径 | 页面 | 功能 |
|---|---|---|
| `/login` | 登录 | 学号 + 登录码，token 存 localStorage |
| `/` | 首页 | 推送任务列表 + 学习进度 |
| `/tasks/:id` | 任务详情 | 查看推送题目 |
| `/tasks/:id/practice` | 练习界面 | 答题卡（含断点续练） |
| `/tasks/:id/result` | 完成结果 | 得分 + 掌握评级 + 错题列表 |
| `/history` | 历史记录 | 历史练习记录 |
| `/offline` | 离线提示 | 网络中断时引导页 |

### 接口汇总（共 49 个）

**系统接口（2个）**

| Method | URL | 描述 |
|---|---|---|
| `GET` | `/api/system/info` | 返回局域网 IP 和 URL |
| `GET` | `/api/system/qr-code` | 返回学生端二维码 PNG |

**教师端接口（36个）**

| 模块 | 数量 | 代表接口 |
|---|---|---|
| 班级/学生 | 9 | `/api/classes`, `/api/students`, `/api/students/:id/reset-code` |
| 试卷管理 | 8 | `/api/exams`, `/api/exams/:id/upload-doc`, `/api/exams/:id/parse-result` |
| AI 预处理 | 3 | `/api/exams/:id/ai-prompt`, `/api/exams/:id/import-answers`, `/api/exams/:id/confirm-import` |
| 批改 | 6 | `/api/exams/:id/grade`, `/api/exams/:id/grade-result`, `/api/grading/:id`（覆盖） |
| 错题库 | 7 | `/api/mistakes`, `/api/mistakes/bulk-master`, `/api/mistakes/trash` |
| 报告 | 3 | `/api/reports/class`, `/api/reports/student`, `/api/reports/knowledge` |
| 推送 | 4 | `/api/pushes`, `/api/pushes/:id`, `/api/pushes/:id/close` |

**学生端接口（11个）**

| 模块 | 数量 | 代表接口 |
|---|---|---|
| 认证 | 3 | `/api/student/login`, `/api/student/logout`, `/api/student/me` |
| 推送任务 | 2 | `/api/student/pushes`, `/api/student/pushes/:id` |
| 练习会话 | 4 | `/api/student/sessions`（创建）, `/api/student/sessions/:id`（进度）, `.../answer`, `.../complete` |
| 个人信息 | 2 | `/api/student/progress`, `/api/student/history` |

---

*本文档版本 v2.0，基于 mvp-spec.md v1.0 深度重构，新增局域网方案、WAL 配置、约定解析规范、动态 Prompt 引擎、批改算法、移动端布局和风险规避清单。生成于 2026-04-21。*
