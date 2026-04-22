# smart-study-helper-main

全栈本地架构：React + Vite 前端，Flask + SQLite 后端。

## 当前实现
- `src/pages/*` 已改造为调用后端 API
- `backend/app.py` 提供班级、学生、试卷、错题和 Word 文档管理接口
- `backend/db.py` 和 `backend/schema.sql` 管理 SQLite 数据库
- `vite.config.ts` 已配置 `/api` 代理到 `http://127.0.0.1:5000`

## 快速启动

1. 安装后端依赖：
   ```bash
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```
2. 初始化数据库：
   ```bash
   npm run backend:init
   ```
3. 启动后端服务：
   ```bash
   npm run backend:start
   ```
4. 启动前端开发服务器：
   ```bash
   npm run dev
   ```

## 目录说明
- `src/lib/api.ts`：前端 API 客户端，连接后端 REST 接口
- `backend/app.py`：Flask 应用入口
- `backend/db.py`：SQLite 连接与初始化脚本
- `backend/schema.sql`：数据库表结构

## 说明
目前架构已完成：
- 班级/学生 CRUD
- 试卷备份与 Markdown 考点录入
- 答案批改结果写入错题库
- 错题统计与报告分析

后续可继续补充：
- Word `.docx` 上传/下载页面
- 后端批改引擎与更多题型解析
- 真实前端文件管理界面
