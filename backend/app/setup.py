"""Getting the school ready to go live: school details and calendar, classes, starting lists from
Excel or CSV (checked before anything is saved), sign-ins in bulk with printable slips, and a
go-live checklist for the principal.
"""
from __future__ import annotations

import csv
import io
import re
from collections import OrderedDict

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import dune_client as dune
from .db import get_db
from .manage import _admin, _body, _roster, _staff, _suggest, _temp_password, _today
from .models import GuardianLink, User
from .scopes import meta, school_profile
from .security import current_user, hash_password

router = APIRouter(prefix="/api")
MAX_BYTES = 10 * 1024 * 1024
ENGINE_DATASETS = {"students": "roster", "teachers": "teachers", "subject-teachers": "assignments"}


def _refresh() -> None:
    meta(force=True)
    school_profile(force=True)


# ------------------------------------------------------------------ school details and calendar
@router.get("/setup/school")
def get_school(user: User = Depends(current_user)) -> dict:
    return dune.get("/school")


@router.put("/setup/school")
def put_school(body: dict, user: User = Depends(current_user)) -> dict:
    _admin(user)
    out = dune.put("/school", _body(user, data=body))
    _refresh()
    return out


@router.get("/calendar")
def calendar(user: User = Depends(current_user)) -> dict:
    _staff(user)
    return dune.post("/calendar", _body(user, today=_today().isoformat()))


class HolidayIn(BaseModel):
    start: str
    end: str | None = None
    name: str


@router.post("/setup/holidays")
def add_holidays(body: HolidayIn, user: User = Depends(current_user)) -> list:
    _admin(user)
    return dune.post("/holidays", _body(user, data=body.model_dump()))


@router.delete("/setup/holidays/{day}")
def remove_holiday(day: str, user: User = Depends(current_user)) -> list:
    _admin(user)
    return dune.put(f"/holidays/{day}/remove", _body(user))


# ------------------------------------------------------------------ classes
@router.get("/setup/classes")
def classes(user: User = Depends(current_user)) -> dict:
    _admin(user)
    return {"classes": dune.post("/class-subjects", _body(user)), "streams": dune.get("/streams")}


class SectionIn(BaseModel):
    grade: int
    letter: str
    stream: str


@router.post("/setup/classes")
def add_class(body: SectionIn, user: User = Depends(current_user)) -> dict:
    _admin(user)
    out = dune.post("/manage/sections", _body(user, data=body.model_dump()))
    _refresh()
    return out


@router.delete("/setup/classes/{section_id}")
def remove_class(section_id: str, user: User = Depends(current_user)) -> dict:
    _admin(user)
    out = dune.put(f"/manage/sections/{section_id}/remove", _body(user))
    _refresh()
    return out


# ------------------------------------------------------------------ starting lists
PARENT_HEADERS = {
    "parent_name": {"parentname", "parent", "guardian", "guardianname", "nameofparent", "fathername", "mothername",
                    "parentguardianname", "parentorguardian"},
    "admission_no": {"admissionno", "admissionnumber", "admno", "admnno", "admission", "studentadmissionno"},
    "relation": {"relation", "relationship"},
    "phone": {"phone", "mobile", "mobileno", "phoneno", "contact", "contactno"},
    "username": {"username", "login"},
}


def _key(s: object) -> str:
    return re.sub(r"[^a-z0-9]", "", str(s or "").lower())


def _cells(data: bytes, filename: str) -> list[list[str]]:
    if filename.lower().endswith((".xlsx", ".xlsm")):
        import openpyxl

        try:
            ws = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True).worksheets[0]
        except Exception:
            raise HTTPException(422, "Could not open the Excel file")
        return [["" if v is None else (str(int(v)) if isinstance(v, float) and v.is_integer() else str(v)).strip()
                 for v in row] for row in ws.iter_rows(values_only=True)]
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise HTTPException(422, "Could not read the file")
    return [[c.strip() for c in row] for row in csv.reader(io.StringIO(text))]


def _parent_rows(data: bytes, filename: str) -> tuple[list[tuple[int, dict]], list[str]]:
    cells = _cells(data, filename)
    for i, row in enumerate(cells[:15]):
        cols = {}
        for j, h in enumerate(row):
            for canon, names in PARENT_HEADERS.items():
                if _key(h) in names and canon not in cols:
                    cols[canon] = j
        if "parent_name" in cols and "admission_no" in cols:
            out = []
            for n, r in enumerate(cells[i + 1:], start=i + 2):
                rec = {c: (r[j] if j < len(r) else "").strip() for c, j in cols.items()}
                if any(rec.values()):
                    out.append((n, rec))
            return out, list(cols)
    raise HTTPException(422, "Missing required column(s): parent name and admission number")


def _parents(data: bytes, filename: str, user: User, db: Session, save: bool) -> dict:
    rows, columns = _parent_rows(data, filename)
    roster = _roster(user)
    existing = {u.username for u in db.scalars(select(User)).all()}
    linked = {(u.display_name.lower(), c.admission_no) for u in db.scalars(
        select(User).where(User.tenant_id == user.tenant_id, User.role == "parent")).all() for c in u.children}
    groups: "OrderedDict[tuple, dict]" = OrderedDict()
    issues, ok, rejected, skipped = [], 0, 0, 0
    for n, r in rows:
        name = re.sub(r"\s+", " ", r.get("parent_name", "")).strip()
        adm = r.get("admission_no", "").strip()
        probs = []
        if not name:
            probs.append("Parent name is blank")
        if not adm:
            probs.append("Admission number is blank")
        elif adm not in roster:
            probs.append(f"No student with admission number {adm}")
        elif roster[adm].get("status") == "left":
            probs.append(f"{roster[adm]['name']} has left the school")
        if probs:
            rejected += 1
            issues.append({"row": n, "status": "rejected", "issues": [{"level": "error", "message": p} for p in probs]})
            continue
        if (name.lower(), adm) in linked:
            skipped += 1
            issues.append({"row": n, "status": "skipped",
                           "issues": [{"level": "info", "message": f"{name} already signs in for {roster[adm]['name']}"}]})
            continue
        key = (name.lower(), _key(r.get("phone")))
        g = groups.setdefault(key, {"name": name, "phone": r.get("phone") or None, "username": r.get("username") or None,
                                    "children": [], "rows": []})
        if adm in [c["admission_no"] for c in g["children"]]:
            skipped += 1
            issues.append({"row": n, "status": "skipped", "issues": [{"level": "info", "message": "Same child listed twice"}]})
            continue
        g["children"].append({"admission_no": adm, "name": roster[adm]["name"], "section_id": roster[adm]["section_id"],
                              "relation": (r.get("relation") or "parent").lower()[:32]})
        g["rows"].append(n)
        ok += 1
    for g in groups.values():
        if g["username"]:
            u = g["username"].strip().lower()
            if not re.fullmatch(r"[a-z0-9._-]{3,32}", u) or u in existing:
                issues.append({"row": g["rows"][0], "status": "warned", "issues": [
                    {"level": "warning", "message": f"Username {g['username']} can't be used; a new one will be picked"}]})
                g["username"] = None
            else:
                existing.add(u)
    out = {"dataset": "parents", "columns": columns, "rows_total": len(rows), "rows_ok": ok, "rows_rejected": rejected,
           "rows_skipped": skipped, "rows_warned": 0, "rows": sorted(issues, key=lambda x: x["row"]),
           "parents": len(groups), "file_issues": []}
    out["status"] = ("rejected" if not groups else "partial" if rejected else "accepted")
    if not save:
        out["status"] = "checked_" + out["status"]
        out["preview"] = [{"name": g["name"], "children": g["children"]} for g in list(groups.values())[:8]]
        return out
    slips = []
    for g in groups.values():
        pw = _temp_password()
        uname = g["username"] or _suggest(g["name"], db)
        u = User(tenant_id=user.tenant_id, username=uname, password_hash=hash_password(pw), role="parent",
                 display_name=g["name"], title="Parent", must_change=True)
        u.children = [GuardianLink(admission_no=c["admission_no"], relation=c["relation"]) for c in g["children"]]
        db.add(u)
        db.flush()
        slips.append(_slip(u, pw, g["children"]))
    db.commit()
    out["slips"] = slips
    out["records_written"] = len(slips)
    return out


def _slip(u: User, pw: str, children: list[dict] | None = None, detail: str | None = None) -> dict:
    return {"name": u.display_name, "role": u.role, "username": u.username, "password": pw,
            "detail": detail or ", ".join(f"{c['name']} ({c['section_id']})" for c in children or []),
            "section_id": (children or [{}])[0].get("section_id")}


@router.post("/setup/import/{kind}")
async def import_list(kind: str, file: UploadFile = File(...), check: bool = Form(True),
                      user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """Students, teachers, subject teachers or parents. check=true runs every check and saves nothing."""
    _admin(user)
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File is larger than 10 MB")
    name = file.filename or "upload.csv"
    if not name.lower().endswith((".csv", ".xlsx", ".xlsm", ".xls", ".txt")):
        raise HTTPException(422, "Use an Excel (.xlsx) or CSV file")
    if kind == "parents":
        return _parents(data, name, user, db, save=not check)
    if kind not in ENGINE_DATASETS:
        raise HTTPException(404, "Pick students, teachers, subject-teachers or parents")
    out = dune.upload(f"/ingest/{ENGINE_DATASETS[kind]}", name, data,
                      {"check": "true" if check else "false", "uploaded_by": user.display_name})
    if not check:
        _refresh()
    return out


# ------------------------------------------------------------------ sign-ins in bulk
@router.get("/setup/signins")
def signin_gaps(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """Who still has no sign-in: teachers on the staff list, and students with no parent sign-in."""
    _admin(user)
    m = meta(force=True)
    users = db.scalars(select(User).where(User.tenant_id == user.tenant_id)).all()
    have = {u.staff_code for u in users if u.role == "teacher" and u.active}
    covered = {c.admission_no for u in users if u.role == "parent" and u.active for c in u.children}
    roster = [s for s in _roster(user).values() if s.get("status") != "left"]
    return {"teachers_without": [t for t in m["teachers"] if t.get("active", True) and t["staff_code"] not in have],
            "students_without_parent": len([s for s in roster if s["admission_no"] not in covered]),
            "students": len(roster),
            "never_signed_in": [{"name": u.display_name, "username": u.username, "role": u.role}
                                for u in users if u.active and u.last_login_at is None][:200]}


class BulkIn(BaseModel):
    staff_codes: list[str] | None = None   # None: every teacher without a sign-in


@router.post("/setup/signins/teachers")
def teacher_signins(body: BulkIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    _admin(user)
    gaps = {t["staff_code"]: t for t in signin_gaps(user, db)["teachers_without"]}
    pick = [c for c in (body.staff_codes or list(gaps)) if c in gaps]
    classes = {}
    for a in meta()["assignments"]:
        classes.setdefault(a["staff_code"], set()).add(a["section_id"])
    slips = []
    for code in pick:
        t = gaps[code]
        pw = _temp_password()
        u = User(tenant_id=user.tenant_id, username=_suggest(t["name"], db), password_hash=hash_password(pw),
                 role="teacher", display_name=t["name"], title="Teacher", staff_code=code, must_change=True)
        db.add(u)
        db.flush()
        slips.append(_slip(u, pw, detail=", ".join(sorted(classes.get(code, []))) or "No classes yet"))
    db.commit()
    return {"slips": slips}


# ------------------------------------------------------------------ go-live checklist
@router.get("/setup/readiness")
def readiness(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    _admin(user)
    r = dune.post("/readiness", _body(user, today=_today().isoformat()))
    g = signin_gaps(user, db)
    admins = db.scalars(select(User).where(User.tenant_id == user.tenant_id, User.role == "admin",
                                           User.active.is_(True))).all()
    r["signins"] = {"admins": len(admins), "teachers_without": len(g["teachers_without"]),
                    "students_without_parent": g["students_without_parent"], "never_signed_in": len(g["never_signed_in"])}
    return r
