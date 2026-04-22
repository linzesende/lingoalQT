import json
import os
import sqlite3
from datetime import datetime
from pathlib import Path
from uuid import uuid4

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS

from db import get_db, init_db, close_db
from routes.grading import grading_bp
from routes.student import student_bp
from routes.teacher import teacher_bp

BASE_DIR = os.path.dirname(__file__)
UPLOAD_DIR = os.path.join(BASE_DIR, "static", "docs")
Path(UPLOAD_DIR).mkdir(parents=True, exist_ok=True)

app = Flask(__name__)
CORS(app)
app.register_blueprint(student_bp)
app.register_blueprint(teacher_bp)
app.register_blueprint(grading_bp)
app.teardown_appcontext(close_db)

init_db()


def to_dict(row):
    result = dict(row)
    if "tags" in result and isinstance(result["tags"], str):
        try:
            result["tags"] = json.loads(result["tags"])
        except json.JSONDecodeError:
            result["tags"] = []
    if "is_mastered" in result:
        result["is_mastered"] = bool(result["is_mastered"])
    return result


def query_all(query, params=()):
    db = get_db()
    return [to_dict(row) for row in db.execute(query, params).fetchall()]


def query_one(query, params=()):
    db = get_db()
    row = db.execute(query, params).fetchone()
    return to_dict(row) if row else None


@app.route("/api/classes", methods=["GET"])
def get_classes():
    return jsonify(query_all("SELECT * FROM classes ORDER BY name"))


@app.route("/api/classes", methods=["POST"])
def create_class():
    payload = request.get_json() or {}
    name = (payload.get("name") or "").strip()
    if not name:
        return jsonify({"error": "class name required"}), 400
    class_id = payload.get("id") or uuid4().hex
    db = get_db()
    db.execute("INSERT OR REPLACE INTO classes (id, name) VALUES (?, ?)", (class_id, name))
    db.commit()
    return jsonify({"id": class_id, "name": name})


@app.route("/api/classes/<class_id>", methods=["PUT"])
def update_class(class_id):
    payload = request.get_json() or {}
    name = (payload.get("name") or "").strip()
    if not name:
        return jsonify({"error": "class name required"}), 400
    db = get_db()
    db.execute("UPDATE classes SET name = ? WHERE id = ?", (name, class_id))
    db.commit()
    return jsonify({"id": class_id, "name": name})


@app.route("/api/classes/<class_id>", methods=["DELETE"])
def delete_class(class_id):
    db = get_db()
    db.execute("DELETE FROM classes WHERE id = ?", (class_id,))
    db.commit()
    return jsonify({"deleted": class_id})


@app.route("/api/students", methods=["GET"])
def get_students():
    class_id = request.args.get("class_id")
    if class_id:
        return jsonify(query_all("SELECT * FROM students WHERE class_id = ? ORDER BY name", (class_id,)))
    return jsonify(query_all("SELECT * FROM students ORDER BY name"))


@app.route("/api/students", methods=["POST"])
def create_student():
    payload = request.get_json() or {}
    name = (payload.get("name") or "").strip()
    class_id = payload.get("class_id")
    if not name or not class_id:
        return jsonify({"error": "student name and class_id required"}), 400
    student_id = payload.get("id") or uuid4().hex
    db = get_db()
    db.execute("INSERT OR REPLACE INTO students (id, name, class_id) VALUES (?, ?, ?)", (student_id, name, class_id))
    db.commit()
    return jsonify({"id": student_id, "name": name, "class_id": class_id})


@app.route("/api/students/<student_id>", methods=["PUT"])
def update_student(student_id):
    payload = request.get_json() or {}
    name = (payload.get("name") or "").strip()
    if not name:
        return jsonify({"error": "student name required"}), 400
    db = get_db()
    db.execute("UPDATE students SET name = ? WHERE id = ?", (name, student_id))
    db.commit()
    student = query_one("SELECT * FROM students WHERE id = ?", (student_id,))
    return jsonify(student)


@app.route("/api/students/<student_id>", methods=["DELETE"])
def delete_student(student_id):
    db = get_db()
    db.execute("DELETE FROM students WHERE id = ?", (student_id,))
    db.commit()
    return jsonify({"deleted": student_id})


@app.route("/api/exams", methods=["GET"])
def get_exams():
    db = get_db()
    exams = []
    for row in db.execute("SELECT * FROM exams ORDER BY created_at DESC"):
        exam = dict(row)
        tags = [to_dict(tag) for tag in db.execute("SELECT * FROM exam_tags WHERE exam_id = ? ORDER BY q_number", (exam["id"],))]
        exam["tags"] = tags
        exams.append(exam)
    return jsonify(exams)


@app.route("/api/exams", methods=["POST"])
def create_exam():
    payload = request.get_json() or {}
    title = (payload.get("title") or "").strip()
    grade = (payload.get("grade") or "").strip()
    term = (payload.get("term") or "").strip()
    type_value = (payload.get("typeValue") or "").strip()
    tags = payload.get("tags") or []
    if not title or not grade or not term:
        return jsonify({"error": "title, grade, and term are required"}), 400
    exam_id = payload.get("id") or uuid4().hex
    created_at = payload.get("createdAt") or datetime.utcnow().isoformat()
    db = get_db()
    db.execute(
        "INSERT OR REPLACE INTO exams (id, title, grade, term, type_value, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (exam_id, title, grade, term, type_value, created_at),
    )
    db.execute("DELETE FROM exam_tags WHERE exam_id = ?", (exam_id,))
    for tag in tags:
        db.execute(
            "INSERT INTO exam_tags (exam_id, q_number, question_type, tags) VALUES (?, ?, ?, ?)",
            (exam_id, tag.get("qNumber"), tag.get("questionType", ""), json.dumps(tag.get("tags", []))),
        )
    db.commit()
    return jsonify({"id": exam_id, "title": title, "grade": grade, "term": term, "typeValue": type_value, "tags": tags, "createdAt": created_at})


@app.route("/api/exams/<exam_id>", methods=["DELETE"])
def delete_exam(exam_id):
    db = get_db()
    db.execute("DELETE FROM exams WHERE id = ?", (exam_id,))
    db.commit()
    return jsonify({"deleted": exam_id})


@app.route("/api/mistakes", methods=["GET"])
def get_mistakes():
    student_id = request.args.get("student_id")
    class_id = request.args.get("class_id")
    exam_id = request.args.get("exam_id")
    db = get_db()
    sql = "SELECT * FROM mistake_records"
    params = []
    where = []
    if student_id:
        where.append("student_id = ?")
        params.append(student_id)
    if exam_id:
        where.append("exam_id = ?")
        params.append(exam_id)
    if class_id:
        students = db.execute("SELECT id FROM students WHERE class_id = ?", (class_id,)).fetchall()
        student_ids = [row[0] for row in students]
        if student_ids:
            placeholders = ",".join("?" for _ in student_ids)
            where.append(f"student_id IN ({placeholders})")
            params.extend(student_ids)
        else:
            return jsonify([])
    if where:
        sql += " WHERE " + " AND ".join(where)
    rows = db.execute(sql, params).fetchall()
    return jsonify([to_dict(row) for row in rows])


@app.route("/api/mistakes", methods=["POST"])
def create_mistake():
    payload = request.get_json() or {}
    student_id = payload.get("studentId")
    exam_id = payload.get("examId")
    q_number = payload.get("qNumber")
    tags = payload.get("tags") or []
    wrong_count = int(payload.get("wrongCount", 1))
    is_mastered = bool(payload.get("isMastered", False))
    if not student_id or not exam_id or q_number is None:
        return jsonify({"error": "studentId, examId and qNumber are required"}), 400
    record_id = payload.get("id") or uuid4().hex
    db = get_db()
    db.execute(
        "INSERT OR REPLACE INTO mistake_records (id, student_id, exam_id, q_number, tags, wrong_count, is_mastered) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (record_id, student_id, exam_id, q_number, json.dumps(tags), wrong_count, int(is_mastered)),
    )
    db.commit()
    return jsonify({"id": record_id})


@app.route("/api/mistakes/batch", methods=["POST"])
def create_or_update_mistakes_batch():
    payload = request.get_json() or {}
    records = payload.get("records") or []
    db = get_db()
    saved = []
    for record in records:
        student_id = record.get("studentId")
        exam_id = record.get("examId")
        q_number = record.get("qNumber")
        tags = record.get("tags") or []
        wrong_count = int(record.get("wrongCount", 1))
        is_mastered = bool(record.get("isMastered", False))
        if not student_id or not exam_id or q_number is None:
            continue
        existing = db.execute(
            "SELECT id, wrong_count FROM mistake_records WHERE student_id = ? AND exam_id = ? AND q_number = ?",
            (student_id, exam_id, q_number),
        ).fetchone()
        if existing:
            wrong_count = existing["wrong_count"] + wrong_count
            record_id = existing["id"]
            db.execute(
                "UPDATE mistake_records SET tags = ?, wrong_count = ?, is_mastered = ? WHERE id = ?",
                (json.dumps(tags), wrong_count, int(is_mastered), record_id),
            )
        else:
            record_id = uuid4().hex
            db.execute(
                "INSERT INTO mistake_records (id, student_id, exam_id, q_number, tags, wrong_count, is_mastered) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (record_id, student_id, exam_id, q_number, json.dumps(tags), wrong_count, int(is_mastered)),
            )
        saved.append(record_id)
    db.commit()
    return jsonify({"saved": saved})


@app.route("/api/mistakes/<mistake_id>", methods=["PUT"])
def update_mistake(mistake_id):
    payload = request.get_json() or {}
    fields = []
    params = []
    if "wrongCount" in payload:
        fields.append("wrong_count = ?")
        params.append(int(payload["wrongCount"]))
    if "isMastered" in payload:
        fields.append("is_mastered = ?")
        params.append(int(bool(payload["isMastered"])))
    if "tags" in payload:
        fields.append("tags = ?")
        params.append(json.dumps(payload["tags"] or []))
    if not fields:
        return jsonify({"error": "no update fields provided"}), 400
    params.append(mistake_id)
    db = get_db()
    db.execute(f"UPDATE mistake_records SET {', '.join(fields)} WHERE id = ?", tuple(params))
    db.commit()
    mistake = query_one("SELECT * FROM mistake_records WHERE id = ?", (mistake_id,))
    return jsonify(mistake)


@app.route("/api/docx", methods=["GET"])
def list_docx():
    return jsonify(query_all("SELECT * FROM exam_documents ORDER BY uploaded_at DESC"))


@app.route("/api/docx/upload", methods=["POST"])
def upload_docx():
    if "file" not in request.files:
        return jsonify({"error": "file required"}), 400
    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "file name required"}), 400
    if not file.filename.lower().endswith(".docx"):
        return jsonify({"error": "only .docx files are supported"}), 400
    file_id = uuid4().hex
    filename = f"{file_id}.docx"
    file_path = os.path.join(UPLOAD_DIR, filename)
    file.save(file_path)
    original_name = file.filename
    exam_id = request.form.get("exam_id")
    uploaded_at = datetime.utcnow().isoformat()
    db = get_db()
    db.execute(
        "INSERT INTO exam_documents (id, exam_id, filename, original_name, uploaded_at) VALUES (?, ?, ?, ?, ?)",
        (file_id, exam_id, filename, original_name, uploaded_at),
    )
    db.commit()
    return jsonify({"id": file_id, "exam_id": exam_id, "filename": filename, "original_name": original_name, "uploaded_at": uploaded_at})


@app.route("/api/docx/<doc_id>", methods=["DELETE"])
def delete_docx(doc_id):
    row = query_one("SELECT * FROM exam_documents WHERE id = ?", (doc_id,))
    if not row:
        return jsonify({"error": "document not found"}), 404
    file_path = os.path.join(UPLOAD_DIR, row["filename"])
    if os.path.exists(file_path):
        os.remove(file_path)
    db = get_db()
    db.execute("DELETE FROM exam_documents WHERE id = ?", (doc_id,))
    db.commit()
    return jsonify({"deleted": doc_id})


@app.route("/api/docx/<filename>", methods=["GET"])
def get_docx(filename):
    return send_from_directory(UPLOAD_DIR, filename, as_attachment=True)


if __name__ == "__main__":
    from run import main

    main()
