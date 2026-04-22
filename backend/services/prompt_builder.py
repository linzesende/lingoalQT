"""
prompt_builder.py
根据试卷题型，生成可直接复制给豆包 / DeepSeek / Gemini 等免费 AI 使用的 Prompt 文本。
不依赖任何外部 API，纯本地生成。
"""

from __future__ import annotations

from typing import TypedDict


# ---------------------------------------------------------------------------
# 题型说明映射（用于在 Prompt 中告知 AI 每种题型的格式）
# ---------------------------------------------------------------------------

QUESTION_TYPE_LABELS: dict[str, str] = {
    "T1": "单选题（答案为单个大写字母，如 A / B / C / D）",
    "T2": "多选题（答案为多个大写字母，如 AB / ACD）",
    "T3": "判断题（答案为 T 或 F）",
    "T4": "填空题（答案为填写的文字内容）",
    "T5": "完形填空（答案为单个大写字母）",
    "T6": "阅读理解选择题（答案为单个大写字母）",
    "T7": "阅读理解判断题（答案为 T 或 F）",
    "T8": "词汇/语法填空（答案为填写的单词或短语）",
    "T9": "翻译题（答案为学生写的译文）",
    "T10": "写作题（答案为学生写的作文）",
    "T11": "口语/其他主观题（答案为学生的描述性文字）",
    "T0": "未分类题目",
}


# ---------------------------------------------------------------------------
# 数据结构
# ---------------------------------------------------------------------------

class QuestionInfo(TypedDict):
    q_number: int
    question_type: str
    content: str | None


class PromptResult(TypedDict):
    prompt_type: str          # "answer_recognition" | "structure_parsing"
    prompt_text: str          # 最终生成的 Prompt，可直接粘贴给 AI
    expected_keys: list[int]  # 预期 AI 返回的题号列表（答卷识别模式）
    output_schema: str        # 期望 AI 返回的 JSON 结构说明


# ---------------------------------------------------------------------------
# 模板 A：答卷识别 Prompt
# 用途：把学生答卷图片/截图 → AI 识别出每题答案 → 返回 JSON
# ---------------------------------------------------------------------------

_ANSWER_RECOGNITION_SYSTEM = """你是一个专业的试卷答案识别助手。
你的任务是从学生答卷图片（或粘贴的文字描述）中，识别出每一题的学生答案。

**输出格式要求（非常重要）：**
- 只返回合法 JSON，不要有任何注释、省略号或多余文字
- 返回格式为一个 JSON 对象，包含 student_name 和 answers 两个字段
- answers 对象中，键为题号字符串，值为该题的学生答案
- 当某题无法识别时，必须返回 null，严禁跳过该题号
- 题号必须与给定的题号列表完全一致（不多不少）

JSON Schema：
{{
  "student_name": "学生姓名（如无法识别则为 null）",
  "answers": {{
    "<题号>": "<答案字符串 | null>"
  }}
}}"""

_ANSWER_RECOGNITION_USER = """以下是本次试卷的题目信息：

**试卷：{exam_title}**
**共 {total_count} 道题，题号列表：{q_numbers}**

各题型说明：
{type_descriptions}

---

**请识别下方学生的答卷，返回 JSON：**

（将学生答卷图片粘贴于此，或在此描述答卷内容）"""


# ---------------------------------------------------------------------------
# 模板 B：试卷结构解析 Prompt
# 用途：将无 DOCX 的试卷（图片/文字）→ AI 解析出题目结构 → 返回 JSON
# ---------------------------------------------------------------------------

_STRUCTURE_PARSING_SYSTEM = """你是一个专业的试卷结构解析助手。
你的任务是将一份试卷的文字内容或图片，解析成标准化的 JSON 题目列表。

**输出格式要求（非常重要）：**
- 只返回合法 JSON 数组，不要有任何注释或多余文字
- 每个元素代表一道题目

题型编码规则（question_type 字段使用以下编码）：
- T1：单选题  T2：多选题  T3：判断题  T4：填空题
- T5：完形填空  T6：阅读理解选择题  T7：阅读理解判断题
- T8：词汇/语法填空  T9：翻译题  T10：写作题  T11：其他主观题

JSON Schema（数组）：
[
  {{
    "q_number": 1,
    "question_type": "T1",
    "content": "题目正文内容",
    "answer": "参考答案（如无参考答案则为 null）"
  }},
  ...
]"""

_STRUCTURE_PARSING_USER = """请将以下试卷解析为标准 JSON 题目列表：

（将试卷图片或文字粘贴于此）

**要求：**
- 题号从 1 开始连续编号
- 正确识别每道题的题型（参考上方编码规则）
- 尽量保留完整题目内容
- 无法识别的答案填 null"""


# ---------------------------------------------------------------------------
# 公开接口
# ---------------------------------------------------------------------------

def build_answer_recognition_prompt(
    exam_title: str,
    questions: list[QuestionInfo],
) -> PromptResult:
    """
    生成「答卷识别」Prompt。
    老师将此 Prompt 复制给豆包/DeepSeek/Gemini，粘贴上学生答卷图片，
    AI 返回每个学生的答案 JSON。
    """
    if not questions:
        raise ValueError("questions 列表不能为空")

    q_numbers = [q["q_number"] for q in questions]
    q_numbers_str = ", ".join(str(n) for n in q_numbers)

    # 按题型分组，生成「各题型说明」段落
    type_groups: dict[str, list[int]] = {}
    for q in questions:
        qt = q["question_type"] or "T0"
        type_groups.setdefault(qt, []).append(q["q_number"])

    type_desc_lines = []
    for qt, nums in type_groups.items():
        label = QUESTION_TYPE_LABELS.get(qt, qt)
        nums_str = ", ".join(str(n) for n in sorted(nums))
        type_desc_lines.append(f"- 第 {nums_str} 题 → {label}")
    type_descriptions = "\n".join(type_desc_lines)

    system_part = _ANSWER_RECOGNITION_SYSTEM
    user_part = _ANSWER_RECOGNITION_USER.format(
        exam_title=exam_title,
        total_count=len(questions),
        q_numbers=q_numbers_str,
        type_descriptions=type_descriptions,
    )

    prompt_text = (
        "【System Prompt（系统提示，填入 AI 的系统设定框）】\n\n"
        + system_part
        + "\n\n"
        + "【User Prompt（用户消息，在此粘贴答卷图片或文字）】\n\n"
        + user_part
    )

    output_schema = (
        '{"student_name": "姓名或null", "answers": {"1": "A", "2": null, ...}}'
    )

    return PromptResult(
        prompt_type="answer_recognition",
        prompt_text=prompt_text,
        expected_keys=q_numbers,
        output_schema=output_schema,
    )


def build_structure_parsing_prompt() -> PromptResult:
    """
    生成「试卷结构解析」Prompt。
    用于无法通过 DOCX 导入的场景（手写试卷、PDF 截图等）。
    """
    prompt_text = (
        "【System Prompt（系统提示，填入 AI 的系统设定框）】\n\n"
        + _STRUCTURE_PARSING_SYSTEM
        + "\n\n"
        + "【User Prompt（用户消息，在此粘贴试卷图片或文字）】\n\n"
        + _STRUCTURE_PARSING_USER
    )

    output_schema = (
        '[{"q_number": 1, "question_type": "T1", "content": "题干", "answer": "A"}, ...]'
    )

    return PromptResult(
        prompt_type="structure_parsing",
        prompt_text=prompt_text,
        expected_keys=[],
        output_schema=output_schema,
    )


# ---------------------------------------------------------------------------
# AI 返回结果校验（answer_recognition 模式）
# ---------------------------------------------------------------------------

class ValidationResult(TypedDict):
    valid: bool
    missing: list[str]   # AI 漏掉的题号
    extra: list[str]     # AI 多出的题号
    null_count: int      # 识别为 null 的题目数量


def validate_answer_recognition_result(
    ai_data: dict,
    expected_keys: list[int],
) -> ValidationResult:
    """
    校验 AI 返回的答卷识别结果结构完整性。
    expected_keys: 来自 build_answer_recognition_prompt() 的 expected_keys。
    """
    actual_keys = set(str(k) for k in ai_data.get("answers", {}).keys())
    expected_set = set(str(k) for k in expected_keys)

    answers = ai_data.get("answers", {})
    null_count = sum(1 for v in answers.values() if v is None)

    return ValidationResult(
        valid=len(expected_set - actual_keys) == 0,
        missing=sorted(expected_set - actual_keys),
        extra=sorted(actual_keys - expected_set),
        null_count=null_count,
    )
