from fastapi import APIRouter
from sqlalchemy import text

from app.config import DEFAULT_SECRET, get_settings
from app.db import engine

router = APIRouter()


@router.get("/health")
def health() -> dict:
    """Is the server set up? Never shows secret values."""
    from app.main import STARTUP_PROBLEMS, _state, ensure_ready

    try:
        ensure_ready()  # retries a failed set-up (at most every few seconds)
    except Exception as e:  # noqa: BLE001 — health must always answer
        STARTUP_PROBLEMS[:] = [f"Set-up error ({type(e).__name__})"]

    s = get_settings()
    out: dict = {"status": "ok", "env": s.env,
                 "secret_key": "ok" if s.secret_key != DEFAULT_SECRET and len(s.secret_key) >= 32 else "missing or too short",
                 "admin_account_settings": "set" if s.admin_email and s.admin_password else "not set (fine after first sign-in)",
                 "database_kind": "postgresql" if s.database_url.startswith("postgresql") else "sqlite"}
    try:
        with engine.connect() as c:
            c.execute(text("SELECT 1"))
        out["database"] = "ok"
    except Exception as e:  # report the kind of failure only, never the address
        out["database"] = f"cannot connect ({type(e).__name__})"
        try:  # which kinds of address the database host has from here (counts only, no names)
            import socket
            host = engine.url.host or ""
            fams = {a[0] for a in socket.getaddrinfo(host, 5432, 0, socket.SOCK_STREAM)} if host and not host.startswith("/") else set()
            out["database_route"] = {"ipv4": socket.AF_INET in fams, "ipv6": socket.AF_INET6 in fams}
        except Exception as e2:  # noqa: BLE001
            out["database_route"] = f"lookup failed ({type(e2).__name__})"
    out["setup"] = "done" if _state["ready"] else "not done yet"
    if STARTUP_PROBLEMS:
        out["status"] = "needs setup"
        out["problems"] = STARTUP_PROBLEMS
    return out
