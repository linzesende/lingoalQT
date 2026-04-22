"""Student-facing routes."""

from __future__ import annotations

from datetime import UTC, datetime

from flask import Blueprint, jsonify, request

from core.auth import generate_token
from core.database import get_db

student_bp = Blueprint("student", __name__, url_prefix="/api/student")


@student_bp.post("/login")
def student_login():
    """Authenticate a student and return a JWT."""
    payload = request.get_json(silent=True) or {}
    student_no = payload.get("student_no")
    login_code = payload.get("login_code")

    if not student_no or not login_code:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "student_no and login_code required",
                    "code": "MISSING_FIELDS",
                }
            ),
            400,
        )

    db = get_db()
    student = db.execute(
        """
        SELECT students.id, students.name, students.class_id
        FROM students
        JOIN student_accounts ON student_accounts.student_id = students.id
        WHERE students.student_no = ? AND student_accounts.login_code = ?
          AND students.is_deleted = 0 AND student_accounts.is_deleted = 0
        """,
        (student_no, login_code),
    ).fetchone()

    if student is None:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "invalid credentials",
                    "code": "INVALID_CREDENTIALS",
                }
            ),
            401,
        )

    last_login_at = datetime.now(UTC).isoformat()
    db.execute(
        """
        UPDATE student_accounts
        SET last_login_at = ?
        WHERE student_id = ? AND login_code = ? AND is_deleted = 0
        """,
        (last_login_at, student["id"], login_code),
    )
    db.commit()

    token = generate_token(student["id"])
    return jsonify(
        {
            "success": True,
            "data": {
                "token": token,
                "student": {
                    "id": student["id"],
                    "name": student["name"],
                    "class_id": student["class_id"],
                },
            },
        }
    )


@student_bp.get("/health")
def student_health():
    """Basic health endpoint for student clients."""
    return jsonify({"success": True, "data": {"status": "ok", "role": "student"}})
