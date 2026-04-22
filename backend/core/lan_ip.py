"""LAN and port utilities for backend startup."""

from __future__ import annotations

import os
import socket


def get_lan_ip() -> str:
    """Return the machine's LAN IP address, or localhost on failure."""
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("8.8.8.8", 80))
        return probe.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        probe.close()


def build_qr_url(backend_port: int) -> str:
    """Build a student-frontend URL that carries the backend API base."""
    lan_ip = get_lan_ip()
    student_port = int(os.environ.get("FRONTEND_STUDENT_PORT", "5002"))
    return f"http://{lan_ip}:{student_port}?api=http://{lan_ip}:{backend_port}"


def check_port_available(port: int) -> bool:
    """Return whether the given port can be bound on all interfaces."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.bind(("0.0.0.0", port))
        return True
    except OSError:
        return False
    finally:
        sock.close()
