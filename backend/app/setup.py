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
from .audit import record
from .manage import _admin, _body, _roster, _staff, _temp_password, _today, mobile, parent_username, teacher_username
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
    existing = set(db.scalars(select(User.username).where(User.tenant_id == user.tenant_id)).all())
    parents = db.scalars(select(User).where(User.tenant_id == user.tenant_id, User.role == "parent")).all()
    linked = {(u.display_name.lower(), c.admission_no) for u in parents for c in u.children}
    by_phone = {u.phone or u.username: u for u in parents if (u.phone or mobile(u.username))}
    groups: "OrderedDict[tuple, dict]" = OrderedDict()
    issues, ok, rejected, skipped, warned_rows = [], 0, 0, 0, set()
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
        phone_raw = (r.get("phone") or "").strip()
        phone = mobile(phone_raw)
        known = by_phone.get(phone) if phone else None
        if (name.lower(), adm) in linked or (known and adm in [c.admission_no for c in known.children]):
            skipped += 1
            issues.append({"row": n, "status": "skipped",
                           "issues": [{"level": "info", "message": f"{name} already signs in for {roster[adm]['name']}"}]})
            continue
        # One sign-in per mobile: mother and father sharing a phone, or the same parent spelt two ways.
        key = ("m", phone) if phone else ("n", name.lower())
        if key in groups and adm in [c["admission_no"] for c in groups[key]["children"]]:
            skipped += 1
            issues.append({"row": n, "status": "skipped", "issues": [{"level": "info", "message": "Same child listed twice"}]})
            continue
        if phone_raw and not phone:
            warned_rows.add(n)
            issues.append({"row": n, "status": "warned", "issues": [{"level": "warning", "message":
                           f"Mobile '{phone_raw}' isn't a 10-digit number; their username will be p{adm} instead"}]})
        g = groups.setdefault(key, {"name": name, "phone": phone, "username": r.get("username") or None,
                                    "existing": known, "children": [], "rows": []})
        if phone and g["name"].lower() != name.lower() and n not in warned_rows:
            warned_rows.add(n)
            issues.append({"row": n, "status": "warned", "issues": [{"level": "warning", "message":
                           f"Mobile {phone} is also listed for {g['name']}; they share one sign-in"}]})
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
    warned = len(warned_rows & {n for g in groups.values() for n in g["rows"]})
    out = {"dataset": "parents", "columns": columns, "rows_total": len(rows), "rows_ok": ok - warned,
           "rows_rejected": rejected, "rows_skipped": skipped, "rows_warned": warned,
           "rows": sorted(issues, key=lambda x: x["row"]),
           "parents": len([g for g in groups.values() if not g["existing"]]), "file_issues": [],
           "children_added": sum(len(g["children"]) for g in groups.values() if g["existing"])}
    out["status"] = ("rejected" if not groups else "partial" if rejected else "accepted")
    if not save:
        out["status"] = "checked_" + out["status"]
        out["preview"] = [{"name": g["name"], "children": g["children"], "username": g["username"] or
                           (g["existing"].username if g["existing"] else None) or g["phone"] or
                           f"p{g['children'][0]['admission_no']}"} for g in list(groups.values())[:8]]
        return out
    slips, added = [], 0
    for g in groups.values():
        if g["existing"]:
            # A brother or sister joined later: link them to the sign-in the parent already has.
            g["existing"].children.extend(GuardianLink(admission_no=c["admission_no"], relation=c["relation"])
                                          for c in g["children"])
            added += len(g["children"])
            continue
        pw = _temp_password()
        uname = g["username"] or parent_username(g["phone"], g["children"][0]["admission_no"], db)
        u = User(tenant_id=user.tenant_id, username=uname, password_hash=hash_password(pw), role="parent",
                 display_name=g["name"], title="Parent", must_change=True, phone=g["phone"])
        u.children = [GuardianLink(admission_no=c["admission_no"], relation=c["relation"]) for c in g["children"]]
        db.add(u)
        db.flush()
        slips.append(_slip(u, pw, g["children"]))
    if slips or added:
        record(db, user, "signin.imported", tenant_id=user.tenant_id, target=filename[:160],
               detail=f"{len(slips)} parent sign-ins made, {added} children linked to existing sign-ins")
    db.commit()
    out["slips"] = slips
    out["records_written"] = len(slips)
    out["children_added"] = added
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
        u = User(tenant_id=user.tenant_id, username=teacher_username(code, db), password_hash=hash_password(pw),
                 role="teacher", display_name=t["name"], title="Teacher", staff_code=code, must_change=True)
        db.add(u)
        db.flush()
        slips.append(_slip(u, pw, detail=", ".join(sorted(classes.get(code, []))) or "No classes yet"))
    if slips:
        record(db, user, "signin.imported", tenant_id=user.tenant_id, target="Teacher sign-in slips",
               detail=f"{len(slips)} teacher sign-ins made: " + ", ".join(s["username"] for s in slips)[:300])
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


# ------------------------------------------------------------------ Excel templates
# column, required, what goes in it, example rows (made-up)
TEMPLATES: dict[str, dict] = {
    "teachers": {"title": "Teachers", "columns": [
        ("Staff Code", True, "The school's own code for the teacher. Unique. It becomes their username."),
        ("Teacher Name", True, "As the school writes it. Tamil script is fine."),
        ("Email", False, "Optional.")],
        "rows": [["T101", "Mrs. A. Example", ""], ["T102", "Mr. B. Example", ""]]},
    "students": {"title": "Students", "columns": [
        ("Admission No", True, "From the admission register. One row per student."),
        ("Student Name", True, "As the school writes it. Tamil script is fine."),
        ("Class", True, "A class already set up, written 11-A, 11A or XI-A."),
        ("Roll No", False, "Optional."),
        ("Status", False, "Leave blank. Write Left or TC for a student who has left.")],
        "rows": [["16001", "A. Example", "11-A", "1", ""], ["16002", "B. Example", "11-A", "2", ""]]},
    "subject-teachers": {"title": "Subject teachers", "columns": [
        ("Staff Code", True, "A teacher already in the teachers list."),
        ("Class", True, "A class already set up, written 11-A."),
        ("Subject", True, "One of that class's group subjects. Short forms like Maths, Phy or Accts are fine.")],
        "rows": [["T101", "11-A", "Physics"], ["T102", "11-A", "Chemistry"]]},
    "parents": {"title": "Parents", "columns": [
        ("Parent Name", True, "One row per child. A parent with two children gets one sign-in."),
        ("Admission No", True, "The child's admission number, as in the students list."),
        ("Relation", False, "Mother, Father or Guardian."),
        ("Mobile", False, "10 digits. It becomes their username. Without one, the username is p and the "
                          "admission number.")],
        "rows": [["Mrs. A. Example", "16001", "Mother", "9000000001"],
                 ["Mrs. A. Example", "16002", "Mother", "9000000001"]]},
}


@router.get("/setup/templates/{kind}")
def template(kind: str, user: User = Depends(current_user)):
    """A ready-to-fill Excel file: the columns on the first sheet, what goes in each on the second."""
    _admin(user)
    t = TEMPLATES.get(kind.removesuffix(".xlsx"))
    if t is None:
        raise HTTPException(404, "Pick students, teachers, subject-teachers or parents")
    import openpyxl
    from fastapi.responses import Response
    from openpyxl.styles import Font, PatternFill

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = t["title"]
    ws.append([c[0] for c in t["columns"]])
    for cell, col in zip(ws[1], t["columns"]):
        cell.font = Font(bold=True)
        cell.fill = PatternFill("solid", fgColor="F6C46A" if col[1] else "EEEEEE")
    for r in t["rows"]:
        ws.append(r)
    for i, col in enumerate(t["columns"], start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = max(14, len(col[0]) + 4)
        # Keep admission numbers, codes and mobiles as text, so Excel doesn't drop leading zeros.
        for row in ws.iter_rows(min_row=2, max_row=500, min_col=i, max_col=i):
            row[0].number_format = "@"
    ws.freeze_panes = "A2"
    how = wb.create_sheet("How to fill")
    how.append(["Column", "Needed?", "What goes in it"])
    for c in how[1]:
        c.font = Font(bold=True)
    for name, req, note in t["columns"]:
        how.append([name, "Yes" if req else "Optional", note])
    how.append([])
    how.append(["", "", "Replace the two example rows. Keep the first row as it is. Upload on Set up > Import lists: "
                        "the app checks every row and saves nothing until you press Save."])
    how.column_dimensions["A"].width, how.column_dimensions["B"].width, how.column_dimensions["C"].width = 16, 10, 90
    buf = io.BytesIO()
    wb.save(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{kind.removesuffix(".xlsx")}-template.xlsx"'})
