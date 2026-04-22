"""Teacher-facing routes."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from flask import Blueprint, jsonify, request

from core.backup import db_backup
from core.database import get_db, db_transaction
from services.word_parser import extract_images, extract_paragraphs, parse_questions

teacher_bp = Blueprint("teacher", __name__, url_prefix="/api/teacher")

BACKEND_DIR = Path(__file__).resolve().parent.parent
UPLOAD_ROOT = BACKEND_DIR / "uploads" / "static" / "exams"


def _error_response(message: str, code: str, status: int):
    return jsonify({"success": False, "error": message, "code": code}), status


def _exam_exists(exam_id: str) -> bool:
    row = get_db().execute(
        "SELECT id FROM exams WHERE id = ? AND is_deleted = 0",
        (exam_id,),
    ).fetchone()
    return row is not None


@teacher_bp.get("/health")
def teacher_health():
    """Basic health endpoint for teacher clients."""
    return jsonify({"success": True, "data": {"status": "ok", "role": "teacher"}})


@teacher_bp.post("/exams")
def create_exam():
    """Create an exam draft."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        payload = {}

    title = (payload.get("title") or "").strip()
    grade = (payload.get("grade") or "").strip()
    term = (payload.get("term") or "").strip()
    type_value = payload.get("type_value")
    if isinstance(type_value, str):
        type_value = type_value.strip()

    if not title or not grade or not term:
        return _error_response(
            "title, grade, and term are required",
            "MISSING_FIELDS",
            400,
        )

    exam_id = str(uuid4())
    created_at = datetime.now(UTC).isoformat()

    with db_transaction() as db:
        db.execute(
            """
            INSERT INTO exams (id, title, grade, term, type_value, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (exam_id, title, grade, term, type_value, "draft", created_at),
        )

    return jsonify(
        {
            "success": True,
            "data": {
                "id": exam_id,
                "title": title,
                "grade": grade,
                "term": term,
                "status": "draft",
            },
        }
    )


@teacher_bp.post("/exams/<exam_id>/upload")
def upload_exam(exam_id: str):
    """Upload a DOCX exam file, parse it, and persist extracted questions."""
    if not _exam_exists(exam_id):
        return _error_response("exam not found", "EXAM_NOT_FOUND", 404)

    file = request.files.get("file")
    filename = (file.filename or "").strip() if file is not None else ""
    if file is None or not filename or not filename.lower().endswith(".docx"):
        return _error_response("a .docx file is required", "INVALID_FILE", 400)

    exam_dir = UPLOAD_ROOT / exam_id
    images_dir = exam_dir / "images"
    exam_dir.mkdir(parents=True, exist_ok=True)

    original_path = exam_dir / "original.docx"
    file.save(original_path)

    paragraphs = extract_paragraphs(original_path)
    parsed_questions = parse_questions(paragraphs)
    extract_images(original_path, images_dir)

    created_at = datetime.now(UTC).isoformat()
    question_rows = []
    response_questions = []

    for question in parsed_questions:
        question_id = str(uuid4())
        q_number = question.get("q_number")
        question_type = question.get("question_type") or "T0"
        content = question.get("content")
        answer = question.get("answer")

        question_rows.append(
            (
                question_id,
                exam_id,
                q_number,
                question_type,
                content,
                answer,
                None,
                created_at,
            )
        )
        response_questions.append(
            {
                "id": question_id,
                "q_number": q_number,
                "question_type": question_type,
                "content": content,
            }
        )

    if question_rows:
        # Snapshot the database before bulk question import.
        db_backup()
        with db_transaction() as db:
            db.executemany(
                """
                INSERT INTO questions (
                    id, exam_id, q_number, question_type, content, answer, image_path, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                question_rows,
            )

    return jsonify(
        {
            "success": True,
            "data": {
                "exam_id": exam_id,
                "question_count": len(response_questions),
                "questions": response_questions,
            },
        }
    )


@teacher_bp.get("/exams")
def list_exams():
    """List active exams."""
    exams = [
        dict(row)
        for row in get_db().execute(
            """
            SELECT id, title, grade, term, type_value, status, created_at
            FROM exams
            WHERE is_deleted = 0
            ORDER BY created_at DESC
            """
        ).fetchall()
    ]

    return jsonify({"success": True, "data": {"exams": exams}})


@teacher_bp.get("/exams/<exam_id>/questions")
def list_exam_questions(exam_id: str):
    """List active questions for an exam."""
    if not _exam_exists(exam_id):
        return _error_response("exam not found", "EXAM_NOT_FOUND", 404)

    questions = [
        dict(row)
        for row in get_db().execute(
            """
            SELECT id, exam_id, q_number, question_type, content, answer, image_path, created_at
            FROM questions
            WHERE exam_id = ? AND is_deleted = 0
            ORDER BY q_number ASC
            """,
            (exam_id,),
        ).fetchall()
    ]

    return jsonify({"success": True, "data": {"questions": questions}})
