"""AI grading helper supporting OpenAI, Doubao, Gemini and a local mock provider."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from typing import TypedDict

DEFAULT_PROVIDER = os.environ.get("AI_GRADER_PROVIDER", "openai").strip().lower() or "openai"
DEFAULT_MODEL = os.environ.get("AI_GRADER_MODEL", "").strip()
DEFAULT_TIMEOUT_SECONDS = int(os.environ.get("AI_GRADER_TIMEOUT_SECONDS", "20"))

OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY", "").strip()
OPENAI_API_BASE = os.environ.get("OPENAI_API_BASE", "https://api.openai.com/v1").strip()
OPENAI_MODEL = os.environ.get("OPENAI_MODEL", "gpt-4o-mini").strip()

DOUBAO_API_KEY = os.environ.get("DOUBAO_API_KEY", "").strip()
DOUBAO_API_BASE = os.environ.get(
    "DOUBAO_API_BASE",
    "https://ark.cn-beijing.volces.com/api/v3",
).strip()
DOUBAO_MODEL = os.environ.get("DOUBAO_MODEL", "").strip()

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "").strip()
GEMINI_API_BASE = os.environ.get(
    "GEMINI_API_BASE",
    "https://generativelanguage.googleapis.com/v1beta",
).strip()
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.0-flash").strip()

_FALLBACK_MESSAGE = "批改服务暂时不可用"
_MISSING_ANSWER_MESSAGE = "未识别到学生答案，请人工核查"

_SYSTEM_PROMPT = (
    "你是一位英语考试评分助手。"
    "用户会提供题目内容、参考答案和学生答案。"
    "请判断学生答案是否正确，给出 0.0~1.0 的得分，并提供不超过 100 字的中文反馈。"
    "如果参考答案为空，请根据题目内容做保守判断；拿不准时降低得分并提醒人工复核。"
    "只返回 JSON，不要输出其他任何内容。"
    '格式：{"is_correct": <bool>, "score": <float 0.0~1.0>, "feedback": "<string>"}'
)


class GradeResult(TypedDict):
    is_correct: bool
    score: float
    ai_feedback: str


def _fallback(feedback: str = _FALLBACK_MESSAGE) -> GradeResult:
    return {
        "is_correct": False,
        "score": 0.0,
        "ai_feedback": feedback,
    }


def _normalize_score(value: object) -> float:
    score = float(value)
    if score < 0:
        return 0.0
    if score > 1:
        return 1.0
    return score


def _extract_json_text(content: object) -> str:
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
        content = "\n".join(parts)

    if not isinstance(content, str):
        raise TypeError("content is not a string")

    normalized = content.strip()
    if normalized.startswith("```"):
        lines = normalized.splitlines()
        normalized = "\n".join(
            line for line in lines if not line.strip().startswith("```")
        ).strip()
    return normalized


def _parse_grade_payload(payload_text: str) -> GradeResult:
    payload = json.loads(payload_text)
    feedback = payload.get("feedback", payload.get("ai_feedback", ""))
    return {
        "is_correct": bool(payload["is_correct"]),
        "score": _normalize_score(payload["score"]),
        "ai_feedback": str(feedback).strip()[:100],
    }


def _build_user_message(
    question_content: str,
    reference_answer: str,
    student_answer: str,
) -> str:
    reference_text = reference_answer.strip() if reference_answer.strip() else "无参考答案"
    return (
        f"题目：{question_content.strip()}\n"
        f"参考答案：{reference_text}\n"
        f"学生答案：{student_answer.strip()}"
    )


def _resolve_provider(provider: str | None) -> str:
    return (provider or DEFAULT_PROVIDER or "openai").strip().lower()


def _resolve_openai_like_config(
    provider: str,
    model: str | None,
) -> tuple[str, str, str]:
    requested_model = (model or DEFAULT_MODEL).strip()
    if provider == "doubao":
        return (
            DOUBAO_API_KEY,
            DOUBAO_API_BASE,
            requested_model or DOUBAO_MODEL,
        )
    return (
        OPENAI_API_KEY,
        OPENAI_API_BASE,
        requested_model or OPENAI_MODEL,
    )


def _call_openai_compatible(
    provider: str,
    model: str | None,
    user_message: str,
) -> GradeResult:
    api_key, api_base, resolved_model = _resolve_openai_like_config(provider, model)
    if not api_key or not api_base or not resolved_model:
        return _fallback()

    payload = json.dumps(
        {
            "model": resolved_model,
            "messages": [
                {"role": "system", "content": _SYSTEM_PROMPT},
                {"role": "user", "content": user_message},
            ],
            "temperature": 0,
            "response_format": {"type": "json_object"},
        },
        ensure_ascii=False,
    ).encode("utf-8")

    request_obj = urllib.request.Request(
        f"{api_base.rstrip('/')}/chat/completions",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(request_obj, timeout=DEFAULT_TIMEOUT_SECONDS) as response:
            body = response.read().decode("utf-8")
        outer = json.loads(body)
        content = outer["choices"][0]["message"]["content"]
        return _parse_grade_payload(_extract_json_text(content))
    except (urllib.error.URLError, OSError, json.JSONDecodeError, KeyError, TypeError, ValueError):
        return _fallback()


def _call_gemini(model: str | None, user_message: str) -> GradeResult:
    resolved_model = (model or DEFAULT_MODEL or GEMINI_MODEL).strip()
    if not GEMINI_API_KEY or not GEMINI_API_BASE or not resolved_model:
        return _fallback()

    payload = json.dumps(
        {
            "system_instruction": {
                "parts": [{"text": _SYSTEM_PROMPT}],
            },
            "contents": [
                {
                    "role": "user",
                    "parts": [{"text": user_message}],
                }
            ],
            "generationConfig": {
                "temperature": 0,
                "responseMimeType": "application/json",
            },
        },
        ensure_ascii=False,
    ).encode("utf-8")

    endpoint = (
        f"{GEMINI_API_BASE.rstrip('/')}/models/"
        f"{urllib.parse.quote(resolved_model, safe='')}:generateContent"
        f"?key={urllib.parse.quote(GEMINI_API_KEY, safe='')}"
    )
    request_obj = urllib.request.Request(
        endpoint,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(request_obj, timeout=DEFAULT_TIMEOUT_SECONDS) as response:
            body = response.read().decode("utf-8")
        outer = json.loads(body)
        content = outer["candidates"][0]["content"]["parts"][0]["text"]
        return _parse_grade_payload(_extract_json_text(content))
    except (urllib.error.URLError, OSError, json.JSONDecodeError, KeyError, TypeError, ValueError):
        return _fallback()


def _call_mock(reference_answer: str, student_answer: str) -> GradeResult:
    normalized_student = student_answer.strip().lower()
    normalized_reference = reference_answer.strip().lower()

    if not normalized_student:
        return _fallback(_MISSING_ANSWER_MESSAGE)

    if normalized_reference:
        is_correct = normalized_student == normalized_reference
        return {
            "is_correct": is_correct,
            "score": 1.0 if is_correct else 0.0,
            "ai_feedback": "Mock 批改：已按参考答案完成比对",
        }

    return {
        "is_correct": True,
        "score": 0.6,
        "ai_feedback": "Mock 批改：缺少参考答案，已给出保守估分",
    }


def grade_answer(
    question_content: str,
    reference_answer: str,
    student_answer: str,
    *,
    provider: str | None = None,
    model: str | None = None,
) -> GradeResult:
    """Grade a single answer via the configured provider."""
    normalized_student = (student_answer or "").strip()
    if not normalized_student:
        return _fallback(_MISSING_ANSWER_MESSAGE)

    user_message = _build_user_message(
        question_content=question_content or "",
        reference_answer=reference_answer or "",
        student_answer=normalized_student,
    )
    resolved_provider = _resolve_provider(provider)

    if resolved_provider == "mock":
        return _call_mock(reference_answer or "", normalized_student)
    if resolved_provider == "gemini":
        return _call_gemini(model, user_message)
    if resolved_provider in {"openai", "doubao"}:
        return _call_openai_compatible(resolved_provider, model, user_message)

    return _fallback(f"不支持的批改服务：{resolved_provider}")
