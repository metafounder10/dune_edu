"""Day-to-day work in the app: entering students, exams, marks and attendance, report cards,
and the principal's tools for sign-ins and who teaches what.

School data is written to the Dune engine with the person's scope; sign-ins and parent links live
only here, in dune_edu's own database.
"""
from __future__ import annotations

import re
import secrets
from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import dune_client as dune
from .config import get_settings
from .db import get_db
from .models import GuardianLink, User
from .scopes import meta, school_profile, scope_for
from .audit import record
from .security import check_password, current_user, hash_password, make_token, password_changed
from .tenancy import current_tenant

router = APIRouter(prefix="/api")
IST = ZoneInfo("Asia/Kolkata")


def _body(user: User, **extra) -> dict:
    return {"scope": scope_for(user), **{k: v for k, v in extra.items() if v is not None}}


def _today() -> date:
    return datetime.now(IST).date()


def _admin(user: User) -> None:
    if user.role != "admin":
        raise HTTPException(403, "Only the principal or correspondent can do this")


def _staff(user: User) -> None:
    if user.role == "parent":
        raise HTTPException(403, "Not available for parents")


# ------------------------------------------------------------------ students and exams
class StudentIn(BaseModel):
    admission_no: str
    name: str
    section_id: str
    roll_no: str | None = None
    status: str = "active"


@router.post("/manage/students")
def add_student(body: StudentIn, user: User = Depends(current_user)) -> dict:
    _admin(user)
    return dune.post("/manage/students", _body(user, **body.model_dump()))


@router.put("/manage/students/{admission_no}")
def edit_student(admission_no: str, body: StudentIn, user: User = Depends(current_user)) -> dict:
    _admin(user)
    return dune.put(f"/manage/students/{admission_no}", _body(user, **body.model_dump(exclude={"admission_no"}),
                                                                admission_no=admission_no))


@router.get("/exams")
def exams(user: User = Depends(current_user)) -> list:
    _staff(user)
    return dune.get("/exams")


class ExamIn(BaseModel):
    name: str
    max_marks: float = 100


@router.post("/manage/exams")
def add_exam(body: ExamIn, user: User = Depends(current_user)) -> dict:
    _admin(user)
    out = dune.post("/manage/exams", _body(user, **body.model_dump()))
    meta(force=True)
    return out


# ------------------------------------------------------------------ marks
@router.get("/mark-sheet")
def mark_sheet(section: str, subject: str, exam: str, user: User = Depends(current_user)) -> dict:
    _staff(user)
    return dune.post("/mark-sheet", _body(user, section_id=section, subject_code=subject, exam_code=exam))


class SheetIn(BaseModel):
    section_id: str
    subject_code: str
    exam_code: str
    entries: list[dict]
    max_marks: float | None = None


@router.put("/mark-sheet")
def save_mark_sheet(body: SheetIn, user: User = Depends(current_user)) -> dict:
    _staff(user)
    out = dune.put("/mark-sheet", _body(user, **body.model_dump()))
    meta(force=True)   # an exam with its first marks now shows in the exam pickers
    return out


# ------------------------------------------------------------------ attendance
@router.get("/attendance")
def attendance(day: date | None = None, user: User = Depends(current_user)) -> dict:
    _staff(user)
    return dune.post("/attendance", _body(user, day=day.isoformat() if day else None, today=_today().isoformat()))


@router.get("/register")
def register(section: str, day: date | None = None, user: User = Depends(current_user)) -> dict:
    _staff(user)
    return dune.post("/register", _body(user, section_id=section, day=(day or _today()).isoformat(),
                                        today=_today().isoformat()))


class RegisterIn(BaseModel):
    section_id: str
    day: date
    marks: dict[str, str]


@router.put("/register")
def save_register(body: RegisterIn, user: User = Depends(current_user)) -> dict:
    _staff(user)
    return dune.put("/register", _body(user, section_id=body.section_id, day=body.day.isoformat(), marks=body.marks,
                                       today=_today().isoformat()))


# ------------------------------------------------------------------ report cards
@router.get("/students/{admission_no}/report")
def report(admission_no: str, exam: str | None = None, user: User = Depends(current_user)) -> dict:
    out = dune.post(f"/students/{admission_no}/report", _body(user, exam_code=exam))
    p = school_profile()
    out["school"] = p.get("name") or get_settings().school_name
    out["school_address"] = p.get("address")
    return out


class RemarkIn(BaseModel):
    exam_code: str
    remark: str


@router.put("/students/{admission_no}/remark")
def remark(admission_no: str, body: RemarkIn, user: User = Depends(current_user)) -> dict:
    _staff(user)
    return dune.put(f"/students/{admission_no}/remark", _body(user, **body.model_dump()))


# ------------------------------------------------------------------ who teaches what
class AssignIn(BaseModel):
    section_id: str
    subject_code: str | None = None
    staff_code: str | None = None


@router.put("/manage/assignments")
def set_assignment(body: AssignIn, user: User = Depends(current_user)) -> dict:
    _admin(user)
    out = dune.put("/manage/assignments", _body(user, **body.model_dump()))
    meta(force=True)
    return out


@router.put("/manage/class-teacher")
def set_class_teacher(body: AssignIn, user: User = Depends(current_user)) -> dict:
    _admin(user)
    out = dune.put("/manage/class-teacher", _body(user, section_id=body.section_id, staff_code=body.staff_code))
    meta(force=True)
    return out


# ------------------------------------------------------------------ sign-ins
def _temp_password() -> str:
    words = ["mango", "river", "lotus", "tiger", "cloud", "pearl", "maple", "coral", "amber", "cedar"]
    return f"{secrets.choice(words)}-{secrets.randbelow(9000) + 1000}"


def _user_out(u: User, roster: dict | None = None) -> dict:
    out = {"id": u.id, "username": u.username, "name": u.display_name, "role": u.role, "title": u.title,
           "staff_code": u.staff_code, "active": u.active, "phone": u.phone,
           "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None}
    if u.role == "parent":
        out["children"] = [{"admission_no": c.admission_no, "relation": c.relation,
                            "name": (roster or {}).get(c.admission_no, {}).get("name"),
                            "section_id": (roster or {}).get(c.admission_no, {}).get("section_id")}
                           for c in u.children]
    return out


def _roster(user: User) -> dict:
    return {s["admission_no"]: s for s in dune.post("/students", _body(user))}


@router.get("/manage/users")
def users(user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[dict]:
    _admin(user)
    roster = _roster(user)
    rows = db.scalars(select(User).where(User.tenant_id == user.tenant_id)).all()
    order = {"admin": 0, "teacher": 1, "parent": 2}
    return [_user_out(u, roster) for u in sorted(rows, key=lambda u: (order[u.role], u.display_name))]


class UserIn(BaseModel):
    role: str
    name: str
    username: str | None = None
    title: str | None = None
    staff_code: str | None = None      # teacher already in the school's staff list
    children: list[str] = []           # parent: admission numbers
    phone: str | None = None           # parent: mobile, which becomes their username


def _clean_username(raw: str) -> str:
    u = raw.strip().lower()
    if not re.fullmatch(r"[a-z0-9._-]{3,32}", u):
        raise HTTPException(422, "Username needs 3 to 32 letters, digits, dots, dashes or underscores")
    return u


def mobile(raw: object) -> str | None:
    """An Indian mobile number as 10 digits: '+91 98400 12345', '098400-12345' -> '9840012345'."""
    d = re.sub(r"\D", "", str(raw or ""))
    if len(d) == 12 and d.startswith("91"):
        d = d[2:]
    elif len(d) == 11 and d.startswith("0"):
        d = d[1:]
    return d if re.fullmatch(r"[6-9]\d{9}", d) else None


def login_name(raw: str) -> str:
    """What someone types as their username. Parents sign in with their mobile, written any way."""
    s = raw.strip().lower()
    return mobile(s) or s if re.fullmatch(r"[+\d\s()-]{10,18}", s) else s


def taken(username: str, db: Session) -> bool:
    """Usernames are unique inside one school."""
    return db.scalar(select(User.id).where(User.tenant_id == current_tenant(), User.username == username)) is not None


def _free(base: str, db: Session) -> str:
    base = re.sub(r"[^a-z0-9._-]", "", base.lower())[:28] or "user"
    base = base if len(base) >= 3 else (base + "000")[:3]
    cand, n = base, 1
    while taken(cand, db):
        n += 1
        cand = f"{base}-{n}"
    return cand


def teacher_username(staff_code: str, db: Session) -> str:
    """Teachers sign in with their staff code, which the school already uses: T017 -> t017."""
    return _free(staff_code, db)


def parent_username(phone: str | None, admission_no: str | None, db: Session) -> str:
    """Parents sign in with their mobile number; with none on file, p + their child's admission number."""
    if phone and not taken(phone, db):
        return phone
    return _free(f"p{admission_no}" if admission_no else "parent", db)


def _suggest(name: str, db: Session) -> str:
    """Principal or correspondent with no username given: the longest part of their name."""
    parts = [p for p in re.split(r"[\s.]+", name.lower()) if p and p not in {"mr", "mrs", "ms", "dr", "selvi", "thiru",
                                                                           "tmt"}]
    parts = [re.sub(r"[^a-z0-9]", "", p) for p in parts]
    best = max(parts, key=len, default="") if parts else ""
    return _free(best if len(best) >= 3 else "staff", db)


@router.post("/manage/users")
def add_user(body: UserIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    _admin(user)
    name = re.sub(r"\s+", " ", body.name).strip()
    if not name:
        raise HTTPException(422, "Name is required")
    if body.role not in ("admin", "teacher", "parent"):
        raise HTTPException(422, "Role must be admin, teacher or parent")
    phone = None
    if body.role == "parent" and (body.phone or "").strip():
        phone = mobile(body.phone)
        if not phone:
            raise HTTPException(422, f"{body.phone} doesn't look like a 10-digit mobile number")
    if body.username:
        username = _clean_username(body.username)
        if taken(username, db):
            raise HTTPException(409, f"The username {username} is taken")
    elif phone and taken(phone, db):
        raise HTTPException(409, f"{phone} already signs in as a parent. Link the child to that sign-in instead")
    else:
        username = None
    staff_code, title = None, body.title
    if body.role == "teacher":
        if body.staff_code:
            known = {t["staff_code"]: t for t in meta(force=True)["teachers"]}
            if body.staff_code not in known:
                raise HTTPException(404, "Teacher not found in the staff list")
            if db.scalar(select(User).where(User.tenant_id == user.tenant_id, User.staff_code == body.staff_code,
                                           User.active.is_(True))):
                raise HTTPException(409, "That teacher already has a sign-in")
            staff_code = body.staff_code
        else:
            staff_code = dune.post("/manage/teachers", _body(user, name=name))["staff_code"]
            meta(force=True)
        title = title or "Teacher"
        username = username or teacher_username(staff_code, db)
    kids = []
    if body.role == "parent":
        roster = _roster(user)
        missing = [k for k in body.children if k not in roster]
        if missing:
            raise HTTPException(404, f"No student with admission number {', '.join(missing)}")
        kids = list(dict.fromkeys(body.children))
        title = title or "Parent"
        username = username or parent_username(phone, kids[0] if kids else None, db)
    username = username or _suggest(name, db)
    pw = _temp_password()
    u = User(tenant_id=user.tenant_id, username=username, password_hash=hash_password(pw), role=body.role,
             display_name=name, title=title or ("Principal" if body.role == "admin" else None), staff_code=staff_code,
             must_change=True, phone=phone)
    u.children = [GuardianLink(admission_no=k) for k in kids]
    db.add(u)
    record(db, user, "signin.added", tenant_id=user.tenant_id, target=u,
           detail=f"{u.title or u.role}" + (f", children {', '.join(kids)}" if kids else ""))
    db.commit()
    db.refresh(u)
    return {"user": _user_out(u, _roster(user) if kids else None), "temporary_password": pw}


class UserEdit(BaseModel):
    name: str | None = None
    title: str | None = None
    active: bool | None = None


def _get(db: Session, admin: User, user_id: int) -> User:
    u = db.get(User, user_id)
    if u is None or u.tenant_id != admin.tenant_id:
        raise HTTPException(404, "Sign-in not found")
    return u


@router.patch("/manage/users/{user_id}")
def edit_user(user_id: int, body: UserEdit, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    _admin(user)
    u = _get(db, user, user_id)
    if body.active is False and u.id == user.id:
        raise HTTPException(409, "You can't switch off your own sign-in")
    before = (u.display_name, u.title)
    if body.name is not None:
        if not body.name.strip():
            raise HTTPException(422, "Name is required")
        u.display_name = re.sub(r"\s+", " ", body.name).strip()
    if body.title is not None:
        u.title = body.title.strip() or None
    if (u.display_name, u.title) != before:
        record(db, user, "signin.edited", tenant_id=user.tenant_id, target=u,
               detail=f"was {before[0]}" + (f", {before[1]}" if before[1] else ""))
    if body.active is not None and body.active != u.active:
        u.active = body.active
        record(db, user, "signin.on" if body.active else "signin.off", tenant_id=user.tenant_id, target=u)
    db.commit()
    return _user_out(u, _roster(user) if u.role == "parent" else None)


@router.post("/manage/users/{user_id}/reset-password")
def reset_password(user_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    _admin(user)
    u = _get(db, user, user_id)
    pw = _temp_password()
    u.password_hash = hash_password(pw)
    u.must_change = True
    password_changed(u)
    record(db, user, "signin.reset", tenant_id=user.tenant_id, target=u)
    db.commit()
    return {"username": u.username, "temporary_password": pw}


class ChildIn(BaseModel):
    admission_no: str
    relation: str = "parent"


@router.post("/manage/users/{user_id}/children")
def link_child(user_id: int, body: ChildIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    _admin(user)
    u = _get(db, user, user_id)
    if u.role != "parent":
        raise HTTPException(422, "Only parent sign-ins can be linked to students")
    roster = _roster(user)
    if body.admission_no not in roster:
        raise HTTPException(404, f"No student with admission number {body.admission_no}")
    if any(c.admission_no == body.admission_no for c in u.children):
        raise HTTPException(409, "Already linked")
    u.children.append(GuardianLink(admission_no=body.admission_no, relation=body.relation or "parent"))
    record(db, user, "child.linked", tenant_id=user.tenant_id, target=u, detail=body.admission_no)
    db.commit()
    return _user_out(u, roster)


@router.delete("/manage/users/{user_id}/children/{admission_no}")
def unlink_child(user_id: int, admission_no: str, user: User = Depends(current_user),
                 db: Session = Depends(get_db)) -> dict:
    _admin(user)
    u = _get(db, user, user_id)
    link = next((c for c in u.children if c.admission_no == admission_no), None)
    if link is None:
        raise HTTPException(404, "Not linked")
    u.children.remove(link)
    record(db, user, "child.unlinked", tenant_id=user.tenant_id, target=u, detail=admission_no)
    db.commit()
    return _user_out(u, _roster(user))


class PasswordIn(BaseModel):
    current: str | None = None
    new: str


@router.put("/me/password")
def change_password(body: PasswordIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    # Someone who just signed in with a temporary password picks a new one without typing the old again.
    if not user.must_change and not check_password(body.current or "", user.password_hash):
        raise HTTPException(403, "Your current password is not right")
    if len(body.new) < 8:
        raise HTTPException(422, "Use at least 8 characters")
    if check_password(body.new, user.password_hash):
        raise HTTPException(422, "Pick a password different from the one you have now")
    user.password_hash = hash_password(body.new)
    user.must_change = False
    password_changed(user)
    db.commit()
    # Other phones and computers signed in as this person are signed out; this one gets a fresh sign-in.
    return {"ok": True, "token": make_token(user)}


@router.get("/manage/changes")
def changes(limit: int = 100, user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[dict]:
    """This school's change log: who added or changed which sign-in, newest first."""
    from .audit import out
    from .models import AuditLog

    _admin(user)
    rows = db.scalars(select(AuditLog).where(AuditLog.tenant_id == user.tenant_id)
                      .order_by(AuditLog.at.desc(), AuditLog.id.desc()).limit(max(1, min(limit, 500)))).all()
    return [out(r) for r in rows]
