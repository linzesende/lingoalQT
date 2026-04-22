import os
import sqlite3

try:
    from flask import g, has_app_context
    FLASK_AVAILABLE = True
except ImportError:
    g = None
    has_app_context = lambda: False  # type: ignore
    FLASK_AVAILABLE = False

BASE_DIR = os.path.dirname(__file__)
DB_PATH = os.path.join(BASE_DIR, "database.db")
SCHEMA_PATH = os.path.join(BASE_DIR, "schema.sql")

_db_conn = None


def table_exists(db, table_name):
    row = db.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
        (table_name,),
    ).fetchone()
    return row is not None


def get_columns(db, table_name):
    return {row["name"] for row in db.execute(f"PRAGMA table_info({table_name})").fetchall()}


def add_column_if_missing(db, table_name, column_name, definition):
    if not table_exists(db, table_name):
        return

    columns = get_columns(db, table_name)
    if column_name in columns:
        return

    db.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {definition}")


def ensure_legacy_schema_compatibility(db):
    """Upgrade older local databases in-place before applying the latest schema."""
    add_column_if_missing(db, "classes", "created_at", "TEXT NOT NULL DEFAULT ''")
    add_column_if_missing(db, "classes", "is_deleted", "INTEGER NOT NULL DEFAULT 0")

    add_column_if_missing(db, "students", "student_no", "TEXT")
    add_column_if_missing(db, "students", "created_at", "TEXT NOT NULL DEFAULT ''")
    add_column_if_missing(db, "students", "is_deleted", "INTEGER NOT NULL DEFAULT 0")

    add_column_if_missing(db, "student_accounts", "is_deleted", "INTEGER NOT NULL DEFAULT 0")

    add_column_if_missing(db, "exams", "status", "TEXT NOT NULL DEFAULT 'draft'")
    add_column_if_missing(db, "exams", "is_deleted", "INTEGER NOT NULL DEFAULT 0")

    add_column_if_missing(db, "questions", "is_deleted", "INTEGER NOT NULL DEFAULT 0")

    add_column_if_missing(db, "answer_sheets", "status", "TEXT NOT NULL DEFAULT 'pending'")
    add_column_if_missing(db, "answer_sheets", "submitted_at", "TEXT")
    add_column_if_missing(db, "answer_sheets", "created_at", "TEXT NOT NULL DEFAULT ''")
    add_column_if_missing(db, "answer_sheets", "is_deleted", "INTEGER NOT NULL DEFAULT 0")

    add_column_if_missing(db, "grading_results", "created_at", "TEXT NOT NULL DEFAULT ''")
    add_column_if_missing(db, "grading_results", "is_deleted", "INTEGER NOT NULL DEFAULT 0")

    add_column_if_missing(db, "wrong_questions", "is_deleted", "INTEGER NOT NULL DEFAULT 0")

    add_column_if_missing(db, "push_tasks", "status", "TEXT NOT NULL DEFAULT 'active'")
    add_column_if_missing(db, "push_tasks", "is_deleted", "INTEGER NOT NULL DEFAULT 0")

    add_column_if_missing(db, "push_records", "is_deleted", "INTEGER NOT NULL DEFAULT 0")


def get_db():
    global _db_conn
    app_ctx = FLASK_AVAILABLE and has_app_context()
    db = None
    if app_ctx:
        db = getattr(g, "_database", None)
    else:
        db = _db_conn

    if db is None:
        os.makedirs(BASE_DIR, exist_ok=True)
        db = sqlite3.connect(DB_PATH, check_same_thread=False)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON;")
        if app_ctx:
            setattr(g, "_database", db)
        else:
            _db_conn = db
    return db


def init_db():
    db = get_db()
    ensure_legacy_schema_compatibility(db)
    with open(SCHEMA_PATH, "r", encoding="utf-8") as schema_file:
        db.executescript(schema_file.read())
    db.commit()


def close_db(e=None):
    global _db_conn
    app_ctx = FLASK_AVAILABLE and has_app_context()
    if app_ctx:
        try:
            db = g.pop("_database", None)
        except RuntimeError:
            db = None
    else:
        db = _db_conn
        _db_conn = None
    if db is not None:
        db.close()


if __name__ == "__main__":
    os.makedirs(BASE_DIR, exist_ok=True)
    init_db()
    print(f"Initialized database at {DB_PATH}")
