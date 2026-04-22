"""Database backup helpers."""

from __future__ import annotations

import sqlite3
from datetime import datetime
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATABASE_PATH = BACKEND_DIR / "database.db"
BACKUP_DIR = BACKEND_DIR / "backups"


def db_backup() -> Path:
    """Create a consistent SQLite backup using the official backup API."""
    if not DATABASE_PATH.exists():
        raise FileNotFoundError(f"Database file not found: {DATABASE_PATH}")

    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup_path = BACKUP_DIR / f"backup-{timestamp}.db"

    with sqlite3.connect(DATABASE_PATH) as source_conn:
        with sqlite3.connect(backup_path) as dest_conn:
            source_conn.backup(dest_conn)

    return backup_path
