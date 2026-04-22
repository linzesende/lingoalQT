from __future__ import annotations

import re
from pathlib import Path

from docx import Document


_QUESTION_RE = re.compile(r"^(\d+)[.、）)]\s*(.*)$")


def extract_paragraphs(docx_path: str | Path) -> list[str]:
    document = Document(str(docx_path))
    paragraphs: list[str] = []

    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        if text:
            paragraphs.append(text)

    return paragraphs


def extract_images(docx_path: str | Path, output_dir: str | Path) -> dict[str, str]:
    document = Document(str(docx_path))
    output_path = Path(output_dir)
    output_path.mkdir(parents=True, exist_ok=True)

    image_map: dict[str, str] = {}
    index = 1

    for rel_id, rel in document.part.rels.items():
        if rel.reltype != "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image":
            continue

        image_part = rel.target_part
        suffix = Path(image_part.partname).suffix or ".bin"
        filename = f"image_{index:03d}{suffix}"
        file_path = output_path / filename

        file_path.write_bytes(image_part.blob)
        image_map[rel_id] = filename
        index += 1

    return image_map


def parse_questions(paragraphs: list[str]) -> list[dict]:
    questions: list[dict] = []
    current_question: dict | None = None

    for paragraph in paragraphs:
        match = _QUESTION_RE.match(paragraph.strip())
        if match:
            if current_question is not None:
                current_question["content"] = "\n".join(current_question["content"])
                questions.append(current_question)

            current_question = {
                "q_number": int(match.group(1)),
                "question_type": "T0",
                "content": [match.group(2).strip()] if match.group(2).strip() else [],
                "answer": None,
                "image_path": None,
            }
            continue

        if current_question is not None:
            current_question["content"].append(paragraph)

    if current_question is not None:
        current_question["content"] = "\n".join(current_question["content"])
        questions.append(current_question)

    return questions if questions else []
