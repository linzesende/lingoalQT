"""
prompt_api.py
F4 AI 预处理管道 —— 后端路由
提供两个核心功能：
  1. GET  /api/teacher/exams/<exam_id>/prompt  — 根据题型生成 Prompt 文本
  2. POST /api/teacher/exams/<exam_id>/import-ai-answers — 上传 AI 返回的 JSON，解析并写入 grading_results
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from uuid import uuid4

from flask import Blueprint, jsonify, request

from core.backup import db_backup
from core.database import get_db, db_transaction
from services.prompt_builder import (
    build_answer_recognition_prompt,
    build_structure_parsing_prompt,
    validate_answer_recognition_result,
    QuestionInfo,
)

prompt_bp = Blueprint("prompt", __name__, url_prefix="/api/teacher")


def _error_response(message: str, code: str, status: int):
    return jsonify({"success": False, "error": message, "code": code}), status


def _exam_exists(exam_id: str) -> bool:
    row = get_db().execute(
        "SELECT id FROM exams WHERE id = ? AND is_deleted = 0",
        (exam_id,),
    ).fetchone()
    return row is not None


# ---------------------------------------------------------------------------
# GET /api/teacher/exams/<exam_id>/prompt
# 根据试卷题目信息生成 Prompt 文本
# query param: type=answer_recognition（默认）| structure_parsing
# ---------------------------------------------------------------------------

@prompt_bp.get("/exams/<exam_id>/prompt")
def generate_prompt(exam_id: str):
    """生成可直接复制给豆包/DeepSeek/Gemini 的 Prompt 文本。"""
    if not _exam_exists(exam_id):
        return _error_response("exam not found", "EXAM_NOT_FOUND", 404)

    prompt_type = request.args.get("type", "answer_recognition")

    if prompt_type == "structure_parsing":
        result = build_structure_parsing_prompt()
        return jsonify({
            "success": True,
            "data": {
                "prompt_type": result["prompt_type"],
                "prompt_text": result["prompt_text"],
                "output_schema": result["output_schema"],
                "expected_keys": [],
            }
        })

    # answer_recognition 模式：需要先查出该试卷的题目列表
    rows = get_db().execute(
        """
        SELECT q_number, question_type, content
        FROM questions
        WHERE exam_id = ? AND is_deleted = 0
        ORDER BY q_number ASC
        """,
        (exam_id,),
    ).fetchall()

    if not rows:
        return _error_response(
            "该试卷尚无题目，请先上传 DOCX 文件解析题目",
            "NO_QUESTIONS",
            400,
        )

    exam_row = get_db().execute(
        "SELECT title FROM exams WHERE id = ?", (exam_id,)
    ).fetchone()
    exam_title = dict(exam_row)["title"] if exam_row else "未命名试卷"

    questions: list[QuestionInfo] = [
        QuestionInfo(
            q_number=int(row["q_number"]),
            question_type=str(row["question_type"] or "T0"),
            content=row["content"],
        )
        for row in rows
    ]

    result = build_answer_recognition_prompt(exam_title, questions)

    return jsonify({
        "success": True,
        "data": {
            "prompt_type": result["prompt_type"],
            "prompt_text": result["prompt_text"],
            "output_schema": result["output_schema"],
            "expected_keys": result["expected_keys"],
            "question_count": len(questions),
        }
    })


# ---------------------------------------------------------------------------
# POST /api/teacher/exams/<exam_id>/import-ai-answers
# 上传 AI 返回的 JSON 文件，校验并写入 grading_results 表
# 请求体：multipart/form-data，字段名 "file"（.json）或 text/plain JSON
# 也支持直接 POST application/json body
# ---------------------------------------------------------------------------

@prompt_bp.post("/exams/<exam_id>/import-ai-answers")
def import_ai_answers(exam_id: str):
    """
    接收老师从免费 AI 拿回的 JSON，解析后写入 grading_results。
    支持三种提交方式：
    1. multipart/form-data 上传 .json 文件（字段名 file）
    2. application/json 直接 POST body
    3. text/plain body（直接粘贴 JSON 文本）
    """
    if not _exam_exists(exam_id):
        return _error_response("exam not found", "EXAM_NOT_FOUND", 404)

    # ---- 解析传入的 JSON ----
    ai_data: dict | None = None

    if request.content_type and "multipart" in request.content_type:
        # 文件上传模式
        file = request.files.get("file")
        if file is None:
            return _error_response("请上传 JSON 文件", "NO_FILE", 400)
        try:
            ai_data = json.loads(file.read().decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as e:
            return _error_response(f"JSON 解析失败：{e}", "INVALID_JSON", 400)
    elif request.is_json:
        ai_data = request.get_json(silent=True)
    else:
        raw = request.get_data(as_text=True)
        try:
            ai_data = json.loads(raw)
        except json.JSONDecodeError as e:
            return _error_response(f"JSON 解析失败：{e}", "INVALID_JSON", 400)

    if not isinstance(ai_data, dict):
        return _error_response("JSON 必须是对象格式，顶层为 {student_name, answers}", "INVALID_FORMAT", 400)

    answers: dict = ai_data.get("answers") or {}
    student_name: str | None = ai_data.get("student_name")

    if not isinstance(answers, dict):
        return _error_response("answers 字段必须是对象", "INVALID_FORMAT", 400)

    # ---- 查出预期题号 ----
    rows = get_db().execute(
        """
        SELECT id AS question_id, q_number
        FROM questions
        WHERE exam_id = ? AND is_deleted = 0
        ORDER BY q_number ASC
        """,
        (exam_id,),
    ).fetchall()

    if not rows:
        return _error_response("该试卷尚无题目，无法导入", "NO_QUESTIONS", 400)

    question_map = {str(row["q_number"]): row["question_id"] for row in rows}
    expected_keys = [int(row["q_number"]) for row in rows]

    # ---- 结构校验 ----
    validation = validate_answer_recognition_result(ai_data, expected_keys)
    warnings = []
    if not validation["valid"]:
        warnings.append(f"以下题号 AI 未返回（已填 null）：{', '.join(validation['missing'])}")
    if validation["extra"]:
        warnings.append(f"以下题号不在题目列表中（已忽略）：{', '.join(validation['extra'])}")
    if validation["null_count"] > 0:
        warnings.append(f"共 {validation['null_count']} 题识别为 null（需人工核查）")

    # ---- 查找或创建 student（按姓名匹配，未找到则用 unknown） ----
    student_id: str | None = None
    if student_name:
        student_row = get_db().execute(
            "SELECT id FROM students WHERE name = ? AND is_deleted = 0 LIMIT 1",
            (student_name,),
        ).fetchone()
        if student_row:
            student_id = student_row["id"]

    # ---- 查找或创建 answer_sheet ----
    sheet_id: str | None = None
    if student_id:
        sheet_row = get_db().execute(
            "SELECT id FROM answer_sheets WHERE exam_id = ? AND student_id = ? AND is_deleted = 0 LIMIT 1",
            (exam_id, student_id),
        ).fetchone()
        if sheet_row:
            sheet_id = sheet_row["id"]

    now = datetime.now(UTC).isoformat()

    with db_transaction() as db:
        if student_id and not sheet_id:
            sheet_id = str(uuid4())
            db.execute(
                "INSERT INTO answer_sheets (id, exam_id, student_id, status, created_at) VALUES (?, ?, ?, ?, ?)",
                (sheet_id, exam_id, student_id, "grading", now),
            )

        if sheet_id:
            db.execute(
                "UPDATE answer_sheets SET status = ?, submitted_at = ? WHERE id = ?",
                ("graded", now, sheet_id),
            )

        # 写入 grading_results（逐题写，null 正常写入，不跳过）
        results_written = []
        for q_num_str, question_id in question_map.items():
            student_answer = answers.get(q_num_str)  # None if null or missing

            if sheet_id:
                result_id = str(uuid4())
                db.execute(
                    """
                    INSERT INTO grading_results
                      (id, answer_sheet_id, question_id, student_answer,
                       is_correct, score, ai_feedback, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        result_id,
                        sheet_id,
                        question_id,
                        student_answer,   # null 值正常写入
                        None,             # is_correct 待人工批改时填写
                        None,             # score 待批改
                        None,             # ai_feedback 暂无
                        now,
                    ),
                )
                results_written.append({
                    "q_number": int(q_num_str),
                    "student_answer": student_answer,
                    "is_null": student_answer is None,
                })

    db_backup()

    return jsonify({
        "success": True,
        "data": {
            "exam_id": exam_id,
            "student_name": student_name,
            "student_id": student_id,
            "answer_sheet_id": sheet_id,
            "total_questions": len(expected_keys),
            "results_written": len(results_written),
            "null_count": validation["null_count"],
            "warnings": warnings,
        }
    })
