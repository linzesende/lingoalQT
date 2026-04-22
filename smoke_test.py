#!/usr/bin/env python3
"""Sprint 1+2 smoke test — runs against a live backend on localhost:5001."""

import io
import sys
import json
import tempfile
import requests
from docx import Document

BASE = "http://localhost:5001/api/teacher"
PASS = "\033[32mPASS\033[0m"
FAIL = "\033[31mFAIL\033[0m"

errors = []


def check(label, condition, detail=""):
    if condition:
        print(f"  {PASS}  {label}")
    else:
        print(f"  {FAIL}  {label}" + (f" — {detail}" if detail else ""))
        errors.append(label)


def section(title):
    print(f"\n{'='*50}")
    print(f"  {title}")
    print(f"{'='*50}")


# ── S1: health ────────────────────────────────────────
section("S1  Health check")
r = requests.get(f"{BASE}/health", timeout=5)
check("status 200", r.status_code == 200, r.status_code)
body = r.json()
check("success=true", body.get("success") is True)
check("role=teacher", body.get("data", {}).get("role") == "teacher")


# ── S2-1: create exam ─────────────────────────────────
section("S2-1  Create exam")
r = requests.post(f"{BASE}/exams", json={
    "title": "Smoke Test Exam",
    "grade": "Grade 1",
    "term": "Term 1",
}, timeout=5)
check("status 200", r.status_code == 200, r.status_code)
body = r.json()
check("success=true", body.get("success") is True)
exam_id = body.get("data", {}).get("id", "")
check("exam_id present", bool(exam_id), repr(exam_id))
check("status=draft", body.get("data", {}).get("status") == "draft")

# missing fields → 400
r2 = requests.post(f"{BASE}/exams", json={"title": "only title"}, timeout=5)
check("missing fields → 400", r2.status_code == 400, r2.status_code)


# ── S2-2: upload docx ─────────────────────────────────
section("S2-2  Upload .docx")

# build a minimal in-memory docx with 2 questions
doc = Document()
doc.add_paragraph("1. 已知函数 f(x)=x^2，求 f(2) 的值。")
doc.add_paragraph("2. 解方程：2x+3=7。")
buf = io.BytesIO()
doc.save(buf)
buf.seek(0)

r = requests.post(
    f"{BASE}/exams/{exam_id}/upload",
    files={"file": ("test.docx", buf, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    timeout=10,
)
check("status 200", r.status_code == 200, r.status_code)
body = r.json()
check("success=true", body.get("success") is True)
q_count = body.get("data", {}).get("question_count", 0)
check("question_count >= 1", q_count >= 1, q_count)
questions_in_resp = body.get("data", {}).get("questions", [])
check("questions list non-empty", len(questions_in_resp) >= 1)

# wrong extension → 400
r2 = requests.post(
    f"{BASE}/exams/{exam_id}/upload",
    files={"file": ("bad.txt", b"hello", "text/plain")},
    timeout=5,
)
check("non-.docx → 400", r2.status_code == 400, r2.status_code)

# unknown exam → 404
r3 = requests.post(
    f"{BASE}/exams/00000000-0000-0000-0000-000000000000/upload",
    files={"file": ("x.docx", b"", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    timeout=5,
)
check("unknown exam → 404", r3.status_code == 404, r3.status_code)


# ── S2-3: list questions ──────────────────────────────
section("S2-3  List questions")
r = requests.get(f"{BASE}/exams/{exam_id}/questions", timeout=5)
check("status 200", r.status_code == 200, r.status_code)
body = r.json()
check("success=true", body.get("success") is True)
qs = body.get("data", {}).get("questions", [])
check("questions list non-empty", len(qs) >= 1, len(qs))
if qs:
    first = qs[0]
    for field in ("id", "exam_id", "q_number", "question_type", "content", "created_at"):
        check(f"field '{field}' present", field in first, list(first.keys()))

# unknown exam → 404
r2 = requests.get(f"{BASE}/exams/00000000-0000-0000-0000-000000000000/questions", timeout=5)
check("unknown exam → 404", r2.status_code == 404, r2.status_code)


# ── S2-4: list exams ──────────────────────────────────
section("S2-4  List exams")
r = requests.get(f"{BASE}/exams", timeout=5)
check("status 200", r.status_code == 200, r.status_code)
body = r.json()
check("success=true", body.get("success") is True)
exams = body.get("data", {}).get("exams", [])
ids = [e.get("id") for e in exams]
check("created exam appears in list", exam_id in ids, ids[:3])


# ── S3-1: generate prompt (answer_recognition) ───────
section("S3-1  Generate prompt — answer_recognition")
r = requests.get(f"{BASE}/exams/{exam_id}/prompt?type=answer_recognition", timeout=5)
check("status 200", r.status_code == 200, r.status_code)
body = r.json()
check("success=true", body.get("success") is True)
check("prompt_type=answer_recognition", body.get("data", {}).get("prompt_type") == "answer_recognition")
check("prompt_text present", bool(body.get("data", {}).get("prompt_text")), "")
check("output_schema present", bool(body.get("data", {}).get("output_schema")), "")

# unknown exam → 404
r2 = requests.get(f"{BASE}/exams/00000000-0000-0000-0000-000000000000/prompt?type=answer_recognition", timeout=5)
check("unknown exam → 404", r2.status_code == 404, r2.status_code)


# ── S3-2: generate prompt (structure_parsing) ────────
section("S3-2  Generate prompt — structure_parsing")
r = requests.get(f"{BASE}/exams/{exam_id}/prompt?type=structure_parsing", timeout=5)
check("status 200", r.status_code == 200, r.status_code)
body = r.json()
check("success=true", body.get("success") is True)
check("prompt_type=structure_parsing", body.get("data", {}).get("prompt_type") == "structure_parsing")

# invalid type → 400
r2 = requests.get(f"{BASE}/exams/{exam_id}/prompt?type=invalid", timeout=5)
check("invalid type → 400", r2.status_code == 400, r2.status_code)


# ── S3-3: import AI answers (text/plain) ─────────────
section("S3-3  Import AI answers — text/plain JSON")
ai_payload = json.dumps({
    "student_name": "Test Student",
    "answers": {
        "1": "A",
        "2": "B",
    }
})
r = requests.post(
    f"{BASE}/exams/{exam_id}/answer-sheets",
    headers={"Content-Type": "text/plain"},
    data=ai_payload,
    timeout=5,
)
check("status 200", r.status_code == 200, r.status_code)
body = r.json()
check("success=true", body.get("success") is True)
check("imported_count >= 1", body.get("data", {}).get("imported_count", 0) >= 1)

# invalid JSON text → 400
r2 = requests.post(
    f"{BASE}/exams/{exam_id}/answer-sheets",
    headers={"Content-Type": "text/plain"},
    data="not valid json",
    timeout=5,
)
check("invalid JSON → 400", r2.status_code == 400, r2.status_code)


# ── S3-4: list answer sheets ─────────────────────────
section("S3-4  List answer sheets")
r = requests.get(f"{BASE}/exams/{exam_id}/answer-sheets", timeout=5)
check("status 200", r.status_code == 200, r.status_code)
body = r.json()
check("success=true", body.get("success") is True)
sheets = body.get("data", {}).get("sheets", [])
check("at least 1 sheet", len(sheets) >= 1, len(sheets))
if sheets:
    sheet_id = sheets[0].get("id", "")
    check("sheet has student_name", "student_name" in sheets[0])
    check("sheet has status", "status" in sheets[0])


# ── S3-5: get sheet results ───────────────────────────
section("S3-5  Get sheet results")
if sheets and sheets[0].get("id"):
    sheet_id = sheets[0]["id"]
    r = requests.get(f"{BASE}/sheets/{sheet_id}/results", timeout=5)
    check("status 200", r.status_code == 200, r.status_code)
    body = r.json()
    check("success=true", body.get("success") is True)
    results = body.get("data", {}).get("results", [])
    check("results is list", isinstance(results, list))
    # answer_sheet_id must match
    check("sheet_id matches", body.get("data", {}).get("sheet_id") == sheet_id)

    # unknown sheet → 404
    r2 = requests.get(f"{BASE}/sheets/00000000-0000-0000-0000-000000000000/results", timeout=5)
    check("unknown sheet → 404", r2.status_code == 404, r2.status_code)
else:
    print("  (skip S3-5 — no sheet available from S3-3)")


# ── S3-6: submit manual grade ─────────────────────────
section("S3-6  Submit manual grade")
# We need a valid student_id. Query sheets to find one.
r_sheets = requests.get(f"{BASE}/exams/{exam_id}/answer-sheets", timeout=5)
sheet_data = r_sheets.json()
sheets = sheet_data.get("data", {}).get("sheets", [])
if sheets and sheets[0].get("student_id"):
    student_id = sheets[0]["student_id"]
    # Get a question_id
    r_qs = requests.get(f"{BASE}/exams/{exam_id}/questions", timeout=5)
    qs = r_qs.json().get("data", {}).get("questions", [])
    if qs:
        question_id = qs[0].get("id", "")
        r = requests.post(
            f"{BASE}/exams/{exam_id}/grade",
            json={
                "student_id": student_id,
                "answers": [{
                    "question_id": question_id,
                    "student_answer": "manual answer",
                    "is_correct": True,
                    "score": 10,
                    "ai_feedback": "good",
                }],
            },
            timeout=5,
        )
        check("status 200", r.status_code == 200, r.status_code)
        body = r.json()
        check("success=true", body.get("success") is True)
        check("answer_sheet_id present", bool(body.get("data", {}).get("answer_sheet_id")))
        check("results non-empty", len(body.get("data", {}).get("results", [])) >= 1)

        # missing student_id → 400
        r2 = requests.post(
            f"{BASE}/exams/{exam_id}/grade",
            json={"answers": [{"question_id": question_id, "student_answer": "x"}]},
            timeout=5,
        )
        check("missing student_id → 400", r2.status_code == 400, r2.status_code)
    else:
        print("  (skip S3-6 — no questions found)")
else:
    print("  (skip S3-6 — no student_id available)")


# ── S5-1: AI auto grade ───────────────────────────────
section("S5-1  AI auto grade")
r_sheets = requests.get(f"{BASE}/exams/{exam_id}/answer-sheets", timeout=5)
sheet_data = r_sheets.json()
sheets = sheet_data.get("data", {}).get("sheets", [])
if sheets and sheets[0].get("id"):
    sheet_id = sheets[0]["id"]
    r = requests.post(
        f"{BASE}/exams/{exam_id}/auto-grade",
        json={
            "sheet_id": sheet_id,
            "provider": "mock",
            "model": "smoke-test-model",
        },
        timeout=5,
    )
    check("status 200", r.status_code == 200, r.status_code)
    body = r.json()
    check("success=true", body.get("success") is True)
    check("answer_sheet_id matches", body.get("data", {}).get("answer_sheet_id") == sheet_id)
    check("results is list", isinstance(body.get("data", {}).get("results", []), list))
    check("updated_count >= 1", body.get("data", {}).get("updated_count", 0) >= 1, body.get("data", {}))

    r2 = requests.get(f"{BASE}/sheets/{sheet_id}/results", timeout=5)
    check("results fetch status 200", r2.status_code == 200, r2.status_code)
    body2 = r2.json()
    results = body2.get("data", {}).get("results", [])
    check("post-auto-grade results non-empty", len(results) >= 1, len(results))
    if results:
        check(
            "at least one result has ai_feedback",
            any(bool((item.get("ai_feedback") or "").strip()) for item in results),
            results,
        )
else:
    print("  (skip S5-1 — no sheet available)")


# ── summary ───────────────────────────────────────────
print(f"\n{'='*50}")
if errors:
    print(f"  {FAIL}  {len(errors)} check(s) failed:")
    for e in errors:
        print(f"       - {e}")
    sys.exit(1)
else:
    print(f"  {PASS}  All checks passed.")
