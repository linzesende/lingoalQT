"""Waitress entrypoint for the backend app."""

from __future__ import annotations

import os

from waitress import serve

from app import app
from core.lan_ip import build_qr_url, get_lan_ip
from core.startup_check import ensure_directories, run_startup_checks


def main() -> None:
    """Run the Flask app with startup checks and LAN discovery."""
    ensure_directories()

    issues = run_startup_checks()
    for issue in issues:
        print(f"Startup warning: {issue}")

    port = int(os.environ.get("PORT", "5000"))

    print(f"LAN: http://{get_lan_ip()}:{port}")
    print(f"QR URL: {build_qr_url(port)}")

    serve(app, host="0.0.0.0", port=port, threads=8)


if __name__ == "__main__":
    main()
