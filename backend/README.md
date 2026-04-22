# Backend Service

本地 Flask 后端服务，负责 classes/students/exams/mistakes/docx 的持久化。

## 目录结构
- `app.py`：Flask 应用入口
- `db.py`：SQLite 连接与数据库初始化
- `schema.sql`：数据库模式定义
- `requirements.txt`：Python 依赖
- `static/docs/`：Word 文档存储目录

## 启动步骤

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 db.py
python3 app.py
```

## 可用接口

- `GET /api/classes`
- `POST /api/classes`
- `PUT /api/classes/<id>`
- `DELETE /api/classes/<id>`
- `GET /api/students?class_id=<id>`
- `POST /api/students`
- `PUT /api/students/<id>`
- `DELETE /api/students/<id>`
- `GET /api/exams`
- `POST /api/exams`
- `DELETE /api/exams/<id>`
- `GET /api/mistakes?student_id=<id>&class_id=<id>&exam_id=<id>`
- `POST /api/mistakes/batch`
- `PUT /api/mistakes/<id>`
- `POST /api/docx/upload`
- `GET /api/docx`
- `GET /api/docx/<filename>`

## 数据存储
使用 `backend/database.db` 保存数据。

## 说明
前端开发服务器会通过 Vite 代理将 `/api` 请求转发到 Flask 后端。
