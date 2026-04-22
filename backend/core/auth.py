"""JWT helpers for student authentication."""

from __future__ import annotations

import os
from datetime import UTC, datetime, timedelta
from functools import wraps
from typing import Any, Callable, ParamSpec, TypeVar

import jwt
from flask import jsonify, request

JWT_SECRET = os.environ.get("REXCHEKER_SECRET", "dev-secret-change-in-prod")
JWT_ALGORITHM = "HS256"

P = ParamSpec("P")
T = TypeVar("T")


def generate_token(student_id: str) -> str:
    """Generate a signed token for a student."""
    now = datetime.now(UTC)
    payload = {
        "sub": student_id,
        "iat": now,
        "exp": now + timedelta(hours=8),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def verify_token(token: str) -> dict[str, Any]:
    """Decode and validate a JWT token."""
    return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])


def student_token_required(func: Callable[P, T]) -> Callable[P, T | tuple[Any, int]]:
    """Require a valid bearer token for a Flask route."""

    @wraps(func)
    def wrapper(*args: P.args, **kwargs: P.kwargs) -> T | tuple[Any, int]:
        auth_header = request.headers.get("Authorization", "")
        scheme, _, token = auth_header.partition(" ")

        if scheme != "Bearer" or not token:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "missing token",
                        "code": "MISSING_TOKEN",
                    }
                ),
                401,
            )

        try:
            kwargs["token_data"] = verify_token(token)
        except (jwt.ExpiredSignatureError, jwt.InvalidTokenError):
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "invalid or expired token",
                        "code": "INVALID_TOKEN",
                    }
                ),
                401,
            )

        return func(*args, **kwargs)

    return wrapper
