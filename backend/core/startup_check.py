"""Startup checks and directory preparation for backend services."""

from __future__ import annotations

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = PROJECT_ROOT / "backend"
SCHEMA_PATH = BACKEND_DIR / "schema.sql"
DATABASE_DIRECTORY = BACKEND_DIR / "database.db"
EXAMS_DIRECTORY = BACKEND_DIR / "uploads" / "static" / "exams"
BACKUPS_DIRECTORY = BACKEND_DIR / "backups"


def run_startup_checks() -> list[str]:
    """Return a list of startup issues, or an empty list when all checks pass."""
    issues: list[str] = []

    if not SCHEMA_PATH.exists():
        issues.append(f"Missing schema file: {SCHEMA_PATH}")

    if not DATABASE_DIRECTORY.parent.exists():
        issues.append(f"Missing database directory: {DATABASE_DIRECTORY.parent}")

    if not EXAMS_DIRECTORY.exists():
        issues.append(f"Missing directory: {EXAMS_DIRECTORY}")

    return issues


def ensure_directories() -> None:
    """Create required backend directories if they do not already exist."""
    EXAMS_DIRECTORY.mkdir(parents=True, exist_ok=True)
    BACKUPS_DIRECTORY.mkdir(parents=True, exist_ok=True)
