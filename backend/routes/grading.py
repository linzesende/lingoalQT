"""Teacher-facing routes for prompt generation and AI answer imports."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from uuid import uuid4

from flask import Blueprint, jsonify, request

from core.backup import db_backup
from core.database import get_db, db_transaction
from services.ai_grader import grade_answer
from services.prompt_builder import (
    build_answer_recognition_prompt,
    build_structure_parsing_prompt,
    validate_answer_recognition_result,
    QuestionInfo,
)

grading_bp = Blueprint("grading", __name__, url_prefix="/api/teacher")


def _error_response(message: str, code: str, status: int):
    return jsonify({"success": False, "error": message, "code": code}), status


def _exam_exists(exam_id: str) -> bool:
    row = get_db().execute(
        "SELECT id FROM exams WHERE id = ? AND is_deleted = 0",
        (exam_id,),
    ).fetchone()
    return row is not None


def _coerce_bool(value: object, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in {"1", "true", "yes", "y", "on"}:
            return True
        if normalized in {"0", "false", "no", "n", "off"}:
            return False
    if isinstance(value, (int, float)):
        return bool(value)
    return default


def _ensure_import_class(db, created_at: str) -> str:
    """Return a fallback class for AI-imported students, creating it when needed."""
    row = db.execute(
        """
        SELECT id
        FROM classes
        WHERE name = ? AND is_deleted = 0
        ORDER BY created_at ASC
        LIMIT 1
        """,
        ("AI导入未分班",),
    ).fetchone()
    if row is not None:
        return row["id"]

    class_id = str(uuid4())
    db.execute(
        """
        INSERT INTO classes (id, name, created_at, is_deleted)
        VALUES (?, ?, ?, 0)
        """,
        (class_id, "AI导入未分班", created_at),
    )
    return class_id


def _resolve_student_for_import(db, student_name: str, created_at: str) -> tuple[str, str, bool]:
    """
    Match an existing student by name.
    When no match exists, create a temporary student so imported answers still become a sheet.
    """
    normalized_name = student_name.strip()
    if normalized_name:
        row = db.execute(
            """
            SELECT id, name
            FROM students
            WHERE name LIKE ? AND is_deleted = 0
            ORDER BY CASE WHEN name = ? THEN 0 ELSE 1 END, created_at ASC
            LIMIT 1
            """,
            (f"%{normalized_name}%", normalized_name),
        ).fetchone()
        if row is not None:
            return row["id"], row["name"], False

    student_id = str(uuid4())
    class_id = _ensure_import_class(db, created_at)
    resolved_name = normalized_name or f"AI导入学生-{student_id[:8]}"
    student_no = f"AI-{student_id[:12]}"
    db.execute(
        """
        INSERT INTO students (id, class_id, name, student_no, created_at, is_deleted)
        VALUES (?, ?, ?, ?, ?, 0)
        """,
        (student_id, class_id, resolved_name, student_no, created_at),
    )
    return student_id, resolved_name, True


@grading_bp.get("/exams/<exam_id>/prompt")
def generate_exam_prompt(exam_id: str):
    if not _exam_exists(exam_id):
        return _error_response("exam not found", "EXAM_NOT_FOUND", 404)

    prompt_type = request.args.get("type", "answer_recognition")
    VALID_TYPES = {"answer_recognition", "structure_parsing"}
    if prompt_type not in VALID_TYPES:
        return _error_response(
            f"不支持的 prompt 类型：{prompt_type}，可选值：answer_recognition / structure_parsing",
            "INVALID_PROMPT_TYPE",
            400,
        )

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


@grading_bp.post("/exams/<exam_id>/answer-sheets")
def import_answer_sheets(exam_id: str):
    if not _exam_exists(exam_id):
        return _error_response("exam not found", "EXAM_NOT_FOUND", 404)

    ai_data = None
    content_type = request.content_type or ""

    if "multipart" in content_type:
        file = request.files.get("file")
        if file is None:
            return _error_response("请上传 JSON 文件", "NO_FILE", 400)
        try:
            ai_data = json.loads(file.read().decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            return _error_response(f"JSON 解析失败：{exc}", "INVALID_JSON", 400)
    elif request.is_json:
        payload = request.get_json(silent=True)
        if isinstance(payload, dict):
            ai_data = payload.get("ai_json")
            if isinstance(ai_data, str):
                try:
                    ai_data = json.loads(ai_data)
                except json.JSONDecodeError as exc:
                    return _error_response(f"ai_json 解析失败：{exc}", "INVALID_JSON", 400)
            elif ai_data is None:
                ai_data = payload
        else:
            ai_data = payload
    else:
        raw = request.get_data(as_text=True)
        try:
            ai_data = json.loads(raw)
        except json.JSONDecodeError as exc:
            return _error_response(f"JSON 解析失败：{exc}", "INVALID_JSON", 400)

    if ai_data is None:
        return _error_response("请求体为空", "EMPTY_BODY", 400)

    if isinstance(ai_data, dict):
        entries = [ai_data]
    elif isinstance(ai_data, list):
        entries = ai_data
    else:
        return _error_response("JSON 必须是对象或数组", "INVALID_STRUCTURE", 400)

    for entry in entries:
        if not isinstance(entry, dict):
            return _error_response("每个条目必须是对象", "INVALID_STRUCTURE", 400)
        if not isinstance(entry.get("student_name"), (str, type(None))):
            return _error_response("student_name 必须是字符串或 null", "INVALID_STRUCTURE", 400)
        if not isinstance(entry.get("answers"), dict):
            return _error_response("answers 必须是对象", "INVALID_STRUCTURE", 400)

    question_rows = get_db().execute(
        """
        SELECT id, q_number
        FROM questions
        WHERE exam_id = ? AND is_deleted = 0
        ORDER BY q_number ASC
        """,
        (exam_id,),
    ).fetchall()
    question_map = {str(row["q_number"]): row["id"] for row in question_rows}
    expected_keys = [int(row["q_number"]) for row in question_rows]

    now = datetime.now(UTC).isoformat()
    warnings: list[str] = []
    imported_count = 0
    has_writes = False

    with db_transaction() as db:
        for entry in entries:
            student_name = (entry.get("student_name") or "").strip()
            answers = entry["answers"]

            validation = validate_answer_recognition_result(
                {"answers": answers}, expected_keys
            )
            if validation["missing"]:
                warnings.append(
                    f"{student_name or '未知学生'} 缺少题号：{', '.join(validation['missing'])}"
                )
            if validation["extra"]:
                warnings.append(
                    f"{student_name or '未知学生'} 多余题号（已忽略）：{', '.join(validation['extra'])}"
                )
            if validation["null_count"] > 0:
                warnings.append(
                    f"{student_name or '未知学生'} 共 {validation['null_count']} 题识别为 null（需人工核查）"
                )

            student_id, resolved_name, created_student = _resolve_student_for_import(
                db, student_name, now
            )
            if created_student:
                warning = f"未找到学生：{student_name or '空姓名'}，已创建临时学生档案：{resolved_name}"
                if warning not in warnings:
                    warnings.append(warning)

            answer_sheet_id = str(uuid4())
            db.execute(
                """
                INSERT INTO answer_sheets (
                    id, exam_id, student_id, status, submitted_at, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    answer_sheet_id,
                    exam_id,
                    student_id,
                    "graded",
                    now,
                    now,
                ),
            )

            for q_number in expected_keys:
                question_id = question_map.get(str(q_number))
                if question_id is None:
                    continue

                normalized = answers.get(str(q_number))
                if normalized is not None and not isinstance(normalized, str):
                    normalized = json.dumps(normalized, ensure_ascii=False)

                db.execute(
                    """
                    INSERT INTO grading_results (
                        id, answer_sheet_id, question_id, student_answer,
                        is_correct, score, ai_feedback, created_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid4()),
                        answer_sheet_id,
                        question_id,
                        normalized,
                        None,
                        None,
                        None,
                        now,
                    ),
                )

            imported_count += 1
            has_writes = True

    if has_writes:
        db_backup()

    return jsonify(
        {
            "success": True,
            "data": {
                "imported_count": imported_count,
                "warnings": warnings,
            },
        }
    )


@grading_bp.get("/exams/<exam_id>/answer-sheets")
def list_answer_sheets(exam_id: str):
    if not _exam_exists(exam_id):
        return _error_response("exam not found", "EXAM_NOT_FOUND", 404)

    rows = get_db().execute(
        """
        SELECT
            a.id,
            a.exam_id,
            a.student_id,
            s.name AS student_name,
            a.status,
            a.submitted_at,
            a.created_at
        FROM answer_sheets a
        JOIN students s ON s.id = a.student_id
        WHERE a.exam_id = ? AND a.is_deleted = 0
        ORDER BY a.created_at DESC
        """,
        (exam_id,),
    ).fetchall()

    sheets = [dict(row) for row in rows]
    return jsonify({"success": True, "data": {"sheets": sheets}})


# ---------------------------------------------------------------------------
# GET /api/teacher/sheets/<sheet_id>/results
# 获取指定答卷的批改结果详情
# ---------------------------------------------------------------------------

@grading_bp.get("/sheets/<sheet_id>/results")
def get_sheet_results(sheet_id: str):
    """返回指定答卷所有题目的批改结果（题目内容 + 学生答案 + 批改状态）。"""
    sheet_row = get_db().execute(
        "SELECT id, exam_id, student_id FROM answer_sheets WHERE id = ? AND is_deleted = 0",
        (sheet_id,),
    ).fetchone()
    if not sheet_row:
        return _error_response("answer sheet not found", "SHEET_NOT_FOUND", 404)

    rows = get_db().execute(
        """
        SELECT
            gr.id,
            gr.question_id,
            q.q_number,
            q.content      AS question_content,
            q.answer       AS reference_answer,
            gr.student_answer,
            gr.is_correct,
            gr.score,
            gr.ai_feedback,
            gr.created_at
        FROM grading_results gr
        JOIN questions q ON q.id = gr.question_id
        WHERE gr.answer_sheet_id = ? AND gr.is_deleted = 0 AND q.is_deleted = 0
        ORDER BY q.q_number ASC
        """,
        (sheet_id,),
    ).fetchall()

    results = [dict(row) for row in rows]
    return jsonify({
        "success": True,
        "data": {
            "sheet_id": sheet_id,
            "exam_id": sheet_row["exam_id"],
            "student_id": sheet_row["student_id"],
            "results": results,
        }
    })


# ---------------------------------------------------------------------------
# POST /api/teacher/exams/<exam_id>/auto-grade
# AI 自动批改指定答卷，默认不覆盖已有人工结果
# ---------------------------------------------------------------------------

@grading_bp.post("/exams/<exam_id>/auto-grade")
def auto_grade_sheet(exam_id: str):
    if not _exam_exists(exam_id):
        return _error_response("exam not found", "EXAM_NOT_FOUND", 404)

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        payload = {}

    sheet_id: str | None = payload.get("sheet_id")
    student_id: str | None = payload.get("student_id")
    provider = payload.get("provider")
    model = payload.get("model")
    overwrite_existing = _coerce_bool(payload.get("overwrite_existing"), False)

    if not sheet_id and not student_id:
        return _error_response(
            "sheet_id or student_id is required",
            "MISSING_TARGET",
            400,
        )

    if sheet_id:
        sheet_row = get_db().execute(
            """
            SELECT id, student_id
            FROM answer_sheets
            WHERE id = ? AND exam_id = ? AND is_deleted = 0
            LIMIT 1
            """,
            (sheet_id, exam_id),
        ).fetchone()
    else:
        sheet_row = get_db().execute(
            """
            SELECT id, student_id
            FROM answer_sheets
            WHERE exam_id = ? AND student_id = ? AND is_deleted = 0
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (exam_id, student_id),
        ).fetchone()

    if sheet_row is None:
        return _error_response("answer sheet not found", "SHEET_NOT_FOUND", 404)

    sheet_id = sheet_row["id"]
    rows = get_db().execute(
        """
        SELECT
            gr.id           AS grading_result_id,
            gr.question_id,
            q.q_number,
            q.content       AS question_content,
            q.answer        AS reference_answer,
            gr.student_answer,
            gr.is_correct,
            gr.score,
            gr.ai_feedback
        FROM grading_results gr
        JOIN questions q ON q.id = gr.question_id
        WHERE gr.answer_sheet_id = ? AND gr.is_deleted = 0 AND q.is_deleted = 0
        ORDER BY q.q_number ASC
        """,
        (sheet_id,),
    ).fetchall()

    if not rows:
        return _error_response("该答卷暂无可批改题目", "NO_RESULTS", 400)

    now = datetime.now(UTC).isoformat()
    updated_count = 0
    skipped_count = 0
    results: list[dict] = []

    with db_transaction() as db:
        for row in rows:
            has_existing_grade = (
                row["is_correct"] is not None
                or row["score"] is not None
                or bool((row["ai_feedback"] or "").strip())
            )

            if has_existing_grade and not overwrite_existing:
                skipped_count += 1
                results.append(
                    {
                        "question_id": row["question_id"],
                        "q_number": row["q_number"],
                        "question_content": row["question_content"],
                        "reference_answer": row["reference_answer"],
                        "student_answer": row["student_answer"],
                        "is_correct": row["is_correct"],
                        "score": row["score"],
                        "ai_feedback": row["ai_feedback"],
                        "skipped": True,
                    }
                )
                continue

            graded = grade_answer(
                question_content=row["question_content"] or "",
                reference_answer=row["reference_answer"] or "",
                student_answer=row["student_answer"] or "",
                provider=provider if isinstance(provider, str) and provider.strip() else None,
                model=model if isinstance(model, str) and model.strip() else None,
            )

            db.execute(
                """
                UPDATE grading_results
                SET is_correct = ?, score = ?, ai_feedback = ?, created_at = ?
                WHERE id = ?
                """,
                (
                    int(graded["is_correct"]),
                    graded["score"],
                    graded["ai_feedback"],
                    now,
                    row["grading_result_id"],
                ),
            )
            updated_count += 1
            results.append(
                {
                    "question_id": row["question_id"],
                    "q_number": row["q_number"],
                    "question_content": row["question_content"],
                    "reference_answer": row["reference_answer"],
                    "student_answer": row["student_answer"],
                    "is_correct": graded["is_correct"],
                    "score": graded["score"],
                    "ai_feedback": graded["ai_feedback"],
                    "skipped": False,
                }
            )

        db.execute(
            "UPDATE answer_sheets SET status = ?, submitted_at = ? WHERE id = ?",
            ("graded", now, sheet_id),
        )

    if updated_count > 0:
        db_backup()

    return jsonify(
        {
            "success": True,
            "data": {
                "answer_sheet_id": sheet_id,
                "student_id": sheet_row["student_id"],
                "provider": provider if isinstance(provider, str) and provider.strip() else None,
                "model": model if isinstance(model, str) and model.strip() else None,
                "updated_count": updated_count,
                "skipped_count": skipped_count,
                "results": results,
            },
        }
    )


# ---------------------------------------------------------------------------
# POST /api/teacher/exams/<exam_id>/grade
# 手动提交批改结果（老师逐题输入得分、是否正确、AI反馈）
# ---------------------------------------------------------------------------

@grading_bp.post("/exams/<exam_id>/grade")
def submit_grade(exam_id: str):
    """接收老师填写的批改数据，写入 grading_results 表。"""
    if not _exam_exists(exam_id):
        return _error_response("exam not found", "EXAM_NOT_FOUND", 404)

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return _error_response("request body must be JSON object", "INVALID_FORMAT", 400)

    student_id: str | None = payload.get("student_id")
    answers: list = payload.get("answers") or []

    if not student_id:
        return _error_response("student_id is required", "MISSING_STUDENT_ID", 400)
    if not isinstance(answers, list) or not answers:
        return _error_response("answers must be a non-empty list", "INVALID_ANSWERS", 400)

    # 验证 student 属于本试卷的某个答卷
    sheet_row = get_db().execute(
        "SELECT id FROM answer_sheets WHERE exam_id = ? AND student_id = ? AND is_deleted = 0 LIMIT 1",
        (exam_id, student_id),
    ).fetchone()
    if not sheet_row:
        return _error_response("该学生在该试卷下没有答卷记录", "SHEET_NOT_FOUND", 404)

    sheet_id = sheet_row["id"]
    now = datetime.now(UTC).isoformat()

    written: list = []
    with db_transaction() as db:
        for item in answers:
            if not isinstance(item, dict):
                continue
            question_id: str | None = item.get("question_id")
            student_answer: str | None = item.get("student_answer")
            is_correct: bool | None = item.get("is_correct")
            score: float | int | None = item.get("score")
            ai_feedback: str | None = item.get("ai_feedback")

            if not question_id:
                continue

            # upsert：删除旧记录再插入新记录
            db.execute(
                "DELETE FROM grading_results WHERE answer_sheet_id = ? AND question_id = ?",
                (sheet_id, question_id),
            )
            db.execute(
                """
                INSERT INTO grading_results (
                    id, answer_sheet_id, question_id, student_answer,
                    is_correct, score, ai_feedback, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid4()),
                    sheet_id,
                    question_id,
                    student_answer,
                    is_correct,
                    score,
                    ai_feedback,
                    now,
                ),
            )
            written.append({
                "question_id": question_id,
                "is_correct": is_correct,
                "score": score,
                "ai_feedback": ai_feedback,
            })

        # 更新答卷状态
        db.execute(
            "UPDATE answer_sheets SET status = ?, submitted_at = ? WHERE id = ?",
            ("graded", now, sheet_id),
        )

    db_backup()

    return jsonify({
        "success": True,
        "data": {
            "answer_sheet_id": sheet_id,
            "results": written,
        }
    })
