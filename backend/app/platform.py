"""metadatum's super admin console: schools, their principal and correspondent sign-ins, and the change log.

A super admin manages people and settings across every school on this install. Their token is refused by
every endpoint that reads school records, and nothing here asks the engine for students, marks or attendance.
"""
from __future__ import annotations

import re
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import dune_client as dune
from .audit import out as audit_out
from .audit import record, who
from .config import get_settings
from .db import get_db
from .models import AuditLog, PlatformAdmin, School, User
from .scopes import school_profile
from .security import check_password, current_platform, hash_password, make_platform_token, password_changed
from .tenancy import CODE_RE, clean_code, set_tenant

router = APIRouter(prefix="/api/platform")


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)


def _temp_password() -> str:
    from .manage import _temp_password as tp

    return tp()


def _me(a: PlatformAdmin) -> dict:
    return {"id": a.id, "username": a.username, "name": a.display_name, "role": "superadmin",
            "title": "metadatum super admin", "school": "metadatum console", "must_change": a.must_change}


# ------------------------------------------------------------------ sign-in
class LoginBody(BaseModel):
    username: str
    password: str


@router.post("/login")
def login(body: LoginBody, request: Request, db: Session = Depends(get_db)) -> dict:
    from .main import _paused, _wrong

    name = body.username.strip().lower()
    keys = [f"p:{name}", f"ip:{request.client.host if request.client else '-'}"]
    if _paused(keys):
        raise HTTPException(429, f"Too many wrong tries. Wait {get_settings().lockout_minutes} minutes.")
    a = db.scalar(select(PlatformAdmin).where(PlatformAdmin.username == name))
    if a is None or not a.active or not check_password(body.password, a.password_hash):
        now = time.monotonic()
        _wrong[keys[0]].append(now)
        _wrong[keys[1]].append(now)
        raise HTTPException(401, "Wrong username or password")
    _wrong.pop(keys[0], None)
    a.last_login_at = _now()
    db.commit()
    return {"token": make_platform_token(a), "user": _me(a)}


@router.get("/me")
def me(admin: PlatformAdmin = Depends(current_platform)) -> dict:
    return _me(admin)


class PasswordIn(BaseModel):
    current: str | None = None
    new: str


@router.put("/me/password")
def change_password(body: PasswordIn, admin: PlatformAdmin = Depends(current_platform),
                    db: Session = Depends(get_db)) -> dict:
    if not admin.must_change and not check_password(body.current or "", admin.password_hash):
        raise HTTPException(403, "Your current password is not right")
    if len(body.new) < 10:
        raise HTTPException(422, "Use at least 10 characters for a super admin password")
    if check_password(body.new, admin.password_hash):
        raise HTTPException(422, "Pick a password different from the one you have now")
    admin.password_hash, admin.must_change = hash_password(body.new), False
    password_changed(admin)
    db.commit()
    return {"ok": True, "token": make_platform_token(admin)}


# ------------------------------------------------------------------ schools
def _school_out(sch: School, db: Session) -> dict:
    rows = db.execute(select(User.role, User.active, func.count(), func.max(User.last_login_at))
                      .where(User.tenant_id == sch.code).group_by(User.role, User.active)).all()
    counts = {"admin": 0, "teacher": 0, "parent": 0, "off": 0}
    last = None
    for role, active, n, ll in rows:
        if active:
            counts[role] = counts.get(role, 0) + n
        else:
            counts["off"] += n
        last = max(filter(None, [last, ll]), default=None)
    return {"code": sch.code, "name": sch.name, "active": sch.active,
            "created_at": sch.created_at.isoformat() if sch.created_at else None, "created_by": sch.created_by,
            "signins": counts, "last_sign_in": last.isoformat() if last else None}


def _school(db: Session, code: str) -> School:
    sch = db.get(School, (code or "").lower())
    if sch is None:
        raise HTTPException(404, "School not found")
    return sch


@router.get("/schools")
def schools(admin: PlatformAdmin = Depends(current_platform), db: Session = Depends(get_db)) -> list[dict]:
    return [_school_out(s, db) for s in db.scalars(select(School).order_by(School.name)).all()]


class SchoolIn(BaseModel):
    code: str
    name: str
    principal_name: str
    correspondent_name: str | None = None


def _admin_signin(db: Session, code: str, name: str, title: str, username: str) -> tuple[User, str]:
    from .manage import _free

    set_tenant(code)
    pw = _temp_password()
    u = User(tenant_id=code, username=_free(username, db), password_hash=hash_password(pw), role="admin",
             display_name=re.sub(r"\s+", " ", name).strip(), title=title, must_change=True)
    db.add(u)
    db.flush()
    return u, pw


def _slip(u: User, pw: str, sch: School) -> dict:
    return {"name": u.display_name, "title": u.title, "username": u.username, "password": pw,
            "school": sch.name, "school_code": sch.code}


@router.post("/schools")
def add_school(body: SchoolIn, admin: PlatformAdmin = Depends(current_platform), db: Session = Depends(get_db)) -> dict:
    code = (body.code or "").strip().lower()
    if not CODE_RE.fullmatch(code):
        raise HTTPException(422, "School code needs 3 to 32 small letters, digits or dashes, like sunrise-vellore")
    name = re.sub(r"\s+", " ", body.name or "").strip()
    if not name:
        raise HTTPException(422, "School name is required")
    if not (body.principal_name or "").strip():
        raise HTTPException(422, "The principal's name is required")
    if db.get(School, code):
        raise HTTPException(409, f"The code {code} is already used by another school")
    if db.scalar(select(User.id).where(User.tenant_id == code)):
        raise HTTPException(409, f"The code {code} already has sign-ins on this install; pick another")
    set_tenant(code)
    # The school's name goes to the engine, where the principal fills in the rest of its details at Set up.
    # This writes only the school profile; a super admin never reads students, marks or attendance.
    try:
        have = school_profile(force=True)
    except HTTPException:
        have = {}
    if not have.get("name"):
        dune.put("/school", {"scope": {"role": "admin", "user": who(admin)},
                             "data": {"name": name, "working_days": [1, 2, 3, 4, 5, 6]}})
        school_profile(force=True)
    sch = School(code=code, name=name, active=True, created_by=who(admin))
    db.add(sch)
    db.flush()
    slips = []
    p, pw = _admin_signin(db, code, body.principal_name, "Principal", "principal")
    slips.append(_slip(p, pw, sch))
    if (body.correspondent_name or "").strip():
        c, pw2 = _admin_signin(db, code, body.correspondent_name, "Correspondent", "correspondent")
        slips.append(_slip(c, pw2, sch))
    record(db, admin, "school.created", tenant_id=code, target=f"{name} ({code})",
           detail="Sign-ins made for " + ", ".join(f"{s['name']} ({s['username']})" for s in slips))
    db.commit()
    return {"school": _school_out(sch, db), "slips": slips}


class SchoolEdit(BaseModel):
    name: str | None = None
    active: bool | None = None


@router.patch("/schools/{code}")
def edit_school(code: str, body: SchoolEdit, admin: PlatformAdmin = Depends(current_platform),
                db: Session = Depends(get_db)) -> dict:
    sch = _school(db, code)
    if body.name is not None and body.name.strip() and body.name.strip() != sch.name:
        old, sch.name = sch.name, re.sub(r"\s+", " ", body.name).strip()
        record(db, admin, "school.renamed", tenant_id=sch.code, target=f"{sch.name} ({sch.code})", detail=f"was {old}")
    if body.active is not None and body.active != sch.active:
        sch.active = body.active
        record(db, admin, "school.on" if body.active else "school.off", tenant_id=sch.code,
               target=f"{sch.name} ({sch.code})")
    db.commit()
    return _school_out(sch, db)


# ------------------------------------------------------------------ a school's sign-ins (no student records)
def _signin_out(u: User) -> dict:
    return {"id": u.id, "username": u.username, "name": u.display_name, "role": u.role, "title": u.title,
            "active": u.active, "must_change": u.must_change, "phone": u.phone,
            # Parents: how many children, never which, so no student record leaves the school.
            "children": len(u.children) if u.role == "parent" else None,
            "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None}


@router.get("/schools/{code}/signins")
def signins(code: str, admin: PlatformAdmin = Depends(current_platform), db: Session = Depends(get_db)) -> dict:
    sch = _school(db, code)
    rows = db.scalars(select(User).where(User.tenant_id == sch.code)).all()
    order = {"admin": 0, "teacher": 1, "parent": 2}
    return {"school": _school_out(sch, db),
            "signins": [_signin_out(u) for u in sorted(rows, key=lambda u: (order.get(u.role, 3), u.display_name))]}


class AdminIn(BaseModel):
    name: str
    title: str = "Principal"
    username: str | None = None


@router.post("/schools/{code}/signins")
def add_admin(code: str, body: AdminIn, admin: PlatformAdmin = Depends(current_platform),
              db: Session = Depends(get_db)) -> dict:
    """A further principal, correspondent or office admin. Teachers and parents are the school's to add."""
    sch = _school(db, code)
    if not body.name.strip():
        raise HTTPException(422, "Name is required")
    set_tenant(sch.code)
    base = (body.username or re.sub(r"[^a-z]", "", (body.title or "admin").lower()) or "admin").strip().lower()
    if body.username:
        from .manage import _clean_username, taken

        base = _clean_username(body.username)
        if taken(base, db):
            raise HTTPException(409, f"The username {base} is taken at this school")
    u, pw = _admin_signin(db, sch.code, body.name, (body.title or "Principal").strip(), base)
    record(db, admin, "signin.added", tenant_id=sch.code, target=u, detail=u.title)
    db.commit()
    return {"signin": _signin_out(u), "slip": _slip(u, pw, sch)}


def _signin(db: Session, code: str, user_id: int) -> tuple[School, User]:
    sch = _school(db, code)
    u = db.get(User, user_id)
    if u is None or u.tenant_id != sch.code:
        raise HTTPException(404, "Sign-in not found")
    return sch, u


class SigninEdit(BaseModel):
    active: bool


@router.patch("/schools/{code}/signins/{user_id}")
def switch_signin(code: str, user_id: int, body: SigninEdit, admin: PlatformAdmin = Depends(current_platform),
                  db: Session = Depends(get_db)) -> dict:
    sch, u = _signin(db, code, user_id)
    if body.active is False and u.role == "admin" and u.active:
        left = db.scalar(select(func.count()).select_from(User).where(
            User.tenant_id == sch.code, User.role == "admin", User.active.is_(True), User.id != u.id))
        if not left:
            raise HTTPException(409, "This is the school's last principal or correspondent sign-in. Add another "
                                     "first, or switch the whole school off instead")
    if body.active != u.active:
        u.active = body.active
        record(db, admin, "signin.on" if body.active else "signin.off", tenant_id=sch.code, target=u)
    db.commit()
    return _signin_out(u)


@router.post("/schools/{code}/signins/{user_id}/reset-password")
def reset_signin(code: str, user_id: int, admin: PlatformAdmin = Depends(current_platform),
                 db: Session = Depends(get_db)) -> dict:
    sch, u = _signin(db, code, user_id)
    if u.role != "admin":
        # Teachers and parents ask their own school office, which knows them.
        raise HTTPException(409, "Teachers and parents get a new password from their school office")
    pw = _temp_password()
    u.password_hash, u.must_change, u.active = hash_password(pw), True, True
    password_changed(u)
    record(db, admin, "signin.reset", tenant_id=sch.code, target=u)
    db.commit()
    return {"slip": _slip(u, pw, sch)}


# ------------------------------------------------------------------ change log
@router.get("/audit")
def audit(school: str | None = None, limit: int = 200, admin: PlatformAdmin = Depends(current_platform),
          db: Session = Depends(get_db)) -> list[dict]:
    q = select(AuditLog)
    if school:
        q = q.where(AuditLog.tenant_id == clean_code(school))
    rows = db.scalars(q.order_by(AuditLog.at.desc(), AuditLog.id.desc()).limit(max(1, min(limit, 1000)))).all()
    names = {s.code: s.name for s in db.scalars(select(School)).all()}
    return [audit_out(r, names) for r in rows]


# ------------------------------------------------------------------ super admins
def _pa_out(a: PlatformAdmin) -> dict:
    return {"id": a.id, "username": a.username, "name": a.display_name, "active": a.active,
            "must_change": a.must_change, "last_login_at": a.last_login_at.isoformat() if a.last_login_at else None}


@router.get("/admins")
def admins(admin: PlatformAdmin = Depends(current_platform), db: Session = Depends(get_db)) -> list[dict]:
    return [_pa_out(a) for a in db.scalars(select(PlatformAdmin).order_by(PlatformAdmin.display_name)).all()]


class PAIn(BaseModel):
    name: str
    username: str


@router.post("/admins")
def add_platform_admin(body: PAIn, admin: PlatformAdmin = Depends(current_platform),
                       db: Session = Depends(get_db)) -> dict:
    uname = body.username.strip().lower()
    if not re.fullmatch(r"[a-z0-9._-]{3,32}", uname):
        raise HTTPException(422, "Username needs 3 to 32 letters, digits, dots, dashes or underscores")
    if not body.name.strip():
        raise HTTPException(422, "Name is required")
    if db.scalar(select(PlatformAdmin).where(PlatformAdmin.username == uname)):
        raise HTTPException(409, f"The username {uname} is taken")
    pw = _temp_password()
    a = PlatformAdmin(username=uname, display_name=re.sub(r"\s+", " ", body.name).strip(),
                      password_hash=hash_password(pw), must_change=True)
    db.add(a)
    db.flush()
    record(db, admin, "superadmin.added", tenant_id=None, target=a)
    db.commit()
    return {"admin": _pa_out(a), "temporary_password": pw}


class PAEdit(BaseModel):
    active: bool


@router.patch("/admins/{admin_id}")
def switch_platform_admin(admin_id: int, body: PAEdit, admin: PlatformAdmin = Depends(current_platform),
                          db: Session = Depends(get_db)) -> dict:
    a = db.get(PlatformAdmin, admin_id)
    if a is None:
        raise HTTPException(404, "Super admin not found")
    if a.id == admin.id and not body.active:
        raise HTTPException(409, "You can't switch off your own sign-in")
    if body.active != a.active:
        a.active = body.active
        record(db, admin, "superadmin.on" if body.active else "superadmin.off", tenant_id=None, target=a)
    db.commit()
    return _pa_out(a)


@router.post("/admins/{admin_id}/reset-password")
def reset_platform_admin(admin_id: int, admin: PlatformAdmin = Depends(current_platform),
                         db: Session = Depends(get_db)) -> dict:
    a = db.get(PlatformAdmin, admin_id)
    if a is None:
        raise HTTPException(404, "Super admin not found")
    if a.id == admin.id:
        raise HTTPException(409, "Change your own password from Change password")
    pw = _temp_password()
    a.password_hash, a.must_change = hash_password(pw), True
    password_changed(a)
    record(db, admin, "superadmin.reset", tenant_id=None, target=a)
    db.commit()
    return {"username": a.username, "temporary_password": pw}
