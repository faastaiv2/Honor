from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

settings = get_settings()

DB_URL_PROBLEM = ""  # the database address could not be read: the server still starts and says why at /api/health
if not settings.database_url.strip():
    DB_URL_PROBLEM = "DATABASE_URL is empty"
    settings.database_url = "sqlite://"

if settings.database_url.startswith("sqlite"):
    _connect_args: dict = {"check_same_thread": False}
else:
    # Neon's pooled connections (PgBouncer) do not keep server-side prepared statements.
    # connect_timeout gives a sleeping Neon database time to wake up.
    _connect_args = {"prepare_threshold": None, "connect_timeout": 15}
try:
    engine = create_engine(settings.database_url, connect_args=_connect_args, pool_pre_ping=True, pool_size=2,
                           max_overflow=3, pool_recycle=300) if not settings.database_url.startswith("sqlite") else \
        create_engine(settings.database_url, connect_args=_connect_args, pool_pre_ping=True)
except Exception as _e:  # noqa: BLE001 — a malformed address must not stop the server from starting
    DB_URL_PROBLEM = f"DATABASE_URL can't be read ({type(_e).__name__})"
    settings.database_url = "sqlite://"
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False})



def prefer_ipv4(eng) -> None:
    """Connect over IPv4. The database host can also answer with an IPv6 address, which Vercel's servers can't
    reach ("Cannot assign requested address"). The host name is still used for TLS, so only the route changes."""
    import socket

    from sqlalchemy import event

    @event.listens_for(eng, "do_connect")
    def _ipv4(dialect, conn_rec, cargs, cparams):  # noqa: ARG001
        host = cparams.get("host") or eng.url.host
        if not host or host.startswith("/") or host in ("localhost", "127.0.0.1") or "hostaddr" in cparams:
            return
        try:
            ip = socket.getaddrinfo(host, eng.url.port or 5432, socket.AF_INET, socket.SOCK_STREAM)[0][4][0]
        except OSError:
            return  # no IPv4 address found: leave it to the normal lookup
        cparams["hostaddr"] = ip


if not settings.database_url.startswith("sqlite"):
    prefer_ipv4(engine)

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
