"""SQLite helpers shared across backend services."""

from __future__ import annotations

import sqlite3
import threading
import time
from contextlib import contextmanager
from functools import wraps
from pathlib import Path
from typing import Callable, Iterator, ParamSpec, TypeVar

BASE_DIR = Path(__file__).resolve().parent.parent
DATABASE_PATH = BASE_DIR / "database.db"
SCHEMA_PATH = BASE_DIR / "schema.sql"

_thread_local = threading.local()
P = ParamSpec("P")
T = TypeVar("T")


def get_db() -> sqlite3.Connection:
    """Return the current thread's database connection."""
    connection = getattr(_thread_local, "connection", None)
    if connection is None:
        DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(DATABASE_PATH, timeout=30)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode=WAL;")
        connection.execute("PRAGMA wal_autocheckpoint=100;")
        connection.execute("PRAGMA synchronous=NORMAL;")
        connection.execute("PRAGMA cache_size=-64000;")
        connection.execute("PRAGMA temp_store=MEMORY;")
        connection.execute("PRAGMA foreign_keys=ON;")
        _thread_local.connection = connection
    return connection


def close_db() -> None:
    """Close and clear the current thread's database connection."""
    connection = getattr(_thread_local, "connection", None)
    if connection is not None:
        connection.close()
        delattr(_thread_local, "connection")


@contextmanager
def db_transaction() -> Iterator[sqlite3.Connection]:
    """Run database work in a transaction."""
    connection = get_db()
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise


def with_sqlite_retry(
    retries: int = 3,
    delay: float = 0.2,
) -> Callable[[Callable[P, T]], Callable[P, T]]:
    """Retry database-locked operational errors with exponential backoff."""

    def decorator(func: Callable[P, T]) -> Callable[P, T]:
        @wraps(func)
        def wrapper(*args: P.args, **kwargs: P.kwargs) -> T:
            for attempt in range(retries + 1):
                try:
                    return func(*args, **kwargs)
                except sqlite3.OperationalError as exc:
                    if "database is locked" not in str(exc).lower() or attempt >= retries:
                        raise
                    time.sleep(delay * (2 ** attempt))
            raise RuntimeError("unreachable")

        return wrapper

    return decorator


def init_db(schema_path: str | Path) -> None:
    """Initialize the database from a schema file."""
    schema_sql = Path(schema_path).read_text(encoding="utf-8")
    get_db().executescript(schema_sql)
