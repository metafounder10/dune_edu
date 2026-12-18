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
    _usernames_per_school()
    _register_schools()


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


def _usernames_per_school() -> None:
    """Databases made before several schools: usernames were unique across the whole install.
    Now they are unique inside a school, so the old single-column unique index goes."""
    from sqlalchemy import inspect, text

    eng = engine()
    insp = inspect(eng)
    idx = {i["name"]: i for i in insp.get_indexes("users")}
    uniq = {u["name"] for u in insp.get_unique_constraints("users")}
    with eng.begin() as conn:
        old = idx.get("ix_users_username")
        if old and old.get("unique"):
            conn.execute(text("DROP INDEX ix_users_username"))
            conn.execute(text("CREATE INDEX ix_users_username ON users (username)"))
        if "ux_users_tenant_username" not in uniq and "ux_users_tenant_username" not in idx:
            conn.execute(text("CREATE UNIQUE INDEX ux_users_tenant_username ON users (tenant_id, username)"))


def _register_schools() -> None:
    """Every school that already has sign-ins gets a row in the schools list (installs made before it)."""
    from sqlalchemy import select

    from .config import get_settings
    from .models import School, User

    with SessionLocal() as db:
        have = set(db.scalars(select(School.code)).all())
        for t in sorted(set(db.scalars(select(User.tenant_id).distinct()).all()) - have):
            db.add(School(code=t, name=get_settings().school_name if t == get_settings().tenant_id else t,
                          created_by="existing install"))
        db.commit()
