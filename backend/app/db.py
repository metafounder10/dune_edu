from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


@lru_cache
def engine():
    url = get_settings().database_url
    args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    return create_engine(url, connect_args=args, future=True)


def SessionLocal():
    return sessionmaker(bind=engine(), expire_on_commit=False)()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def create_all():
    from . import models  # noqa: F401

    Base.metadata.create_all(engine())
    _add_missing_columns()


def _add_missing_columns() -> None:
    """Columns added after a database was first made. create_all only makes missing tables."""
    from sqlalchemy import inspect, text

    eng = engine()
    have = {c["name"] for c in inspect(eng).get_columns("users")}
    adds = {"must_change": "BOOLEAN NOT NULL DEFAULT FALSE", "last_login_at": "TIMESTAMP",
            "pw_changed_at": "TIMESTAMP", "phone": "VARCHAR(16)", "session_key": "VARCHAR(16)"}
    with eng.begin() as conn:
        for col, ddl in adds.items():
            if col not in have:
                conn.execute(text(f"ALTER TABLE users ADD COLUMN {col} {ddl}"))
