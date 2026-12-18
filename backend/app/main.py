"""dune_edu backend: sign-in, roles, and role-shaped views over the Dune engine.

dune_edu decides who the person is and what they may see; Dune enforces that scope on every query.
"""
from __future__ import annotations

import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import dune_client as dune
from .config import get_settings
from .db import create_all, get_db
from .models import School, User
from .scopes import meta, school_name, scope_for, teacher_assignments
from .security import SCHOOL_OFF, check_password, current_user, make_token
from .tenancy import TenantMiddleware, clean_code, set_tenant
from .platform import router as platform_router
from .manage import login_name
from .manage import router as manage_router
from .setup import router as setup_router


@asynccontextmanager
async def lifespan(_app):
    create_all()
    yield


app = FastAPI(title="dune_edu", version="0.1.0", lifespan=lifespan)
app.add_middleware(TenantMiddleware)
app.include_router(manage_router)
app.include_router(setup_router)
app.include_router(platform_router)


# ------------------------------------------------------------------ auth
class LoginBody(BaseModel):
    username: str
    password: str
    school: str | None = None   # school code; only needed when this install serves several schools


# Wrong tries, kept in memory in this app process. A restart clears them, which is fine.
_wrong: dict[str, deque] = defaultdict(deque)


def _paused(keys: list[str]) -> bool:
    s = get_settings()
    cutoff = time.monotonic() - s.lockout_minutes * 60
    for k in keys:
        q = _wrong[k]
        while q and q[0] < cutoff:
            q.popleft()
    # A whole staff room shares one Wi-Fi address, so an address gets far more tries than one username.
    return any(len(_wrong[k]) >= s.max_wrong_tries * (1 if k.startswith("u:") else 10) for k in keys)


def _schools(db: Session) -> list[School]:
    return list(db.scalars(select(School).where(School.active.is_(True)).order_by(School.code)).all())


@app.get("/api/public")
def public(school: str | None = None, db: Session = Depends(get_db)) -> dict:
    """What the sign-in page shows before anyone signs in. With several schools on one install, the page
    asks for a school code; a code it already knows shows that school's name."""
    live = _schools(db)
    code = clean_code(school)
    pick = next((x for x in live if x.code == code), None) if code else (live[0] if len(live) == 1 else None)
    if pick:
        set_tenant(pick.code)
    name = school_name() if pick or not live else None
    return {"school": name, "school_code": pick.code if pick else None, "multi_school": len(live) > 1,
            "demo": get_settings().demo_accounts}


def _login_school(name: str, code: str | None, db: Session) -> str:
    """Which school this sign-in is for: the code typed, or the one school where this username exists."""
    if code and code.strip():
        c = clean_code(code)
        sch = db.get(School, c) if c else None
        if sch is None:
            raise HTTPException(422, f"No school uses the code {code.strip()}. Check it with your school office.")
        if not sch.active:
            raise HTTPException(403, SCHOOL_OFF)
        return sch.code
    found = sorted(set(db.scalars(select(User.tenant_id).where(User.username == name)).all()))
    if len(found) > 1:
        raise HTTPException(422, "More than one school uses this app. Please type your school code too.")
    if found:
        return found[0]
    live = _schools(db)
    return live[0].code if len(live) == 1 else get_settings().tenant_id


@app.post("/api/auth/login")
def login(body: LoginBody, request: Request, db: Session = Depends(get_db)) -> dict:
    name = login_name(body.username)
    tenant = _login_school(name, body.school, db)
    set_tenant(tenant)
    keys = [f"u:{tenant}:{name}", f"ip:{request.client.host if request.client else '-'}"]
    s = get_settings()
    if _paused(keys):
        raise HTTPException(429, f"Too many wrong tries. Wait {s.lockout_minutes} minutes, or ask the school "
                                 "office for a new password.")
    user = db.scalar(select(User).where(User.tenant_id == tenant, User.username == name))
    sch = db.get(School, tenant)
    if sch is not None and not sch.active:
        raise HTTPException(403, SCHOOL_OFF)
    if user is None or not user.active or not check_password(body.password, user.password_hash):
        now = time.monotonic()
        _wrong[keys[0]].append(now)
        _wrong[keys[1]].append(now)
        raise HTTPException(401, "Wrong username or password")
    _wrong.pop(keys[0], None)
    user.last_login_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.commit()
    return {"token": make_token(user), "user": _me(user)}


def _me(user: User) -> dict:
    out = {"id": user.id, "username": user.username, "name": user.display_name, "role": user.role,
           "title": user.title, "school": school_name(), "school_code": user.tenant_id,
           "must_change": user.must_change}
    if user.role == "teacher":
        out["assignments"] = teacher_assignments(user)
        out["class_of"] = scope_for(user)["class_of"]
    if user.role == "parent":
        out["children"] = [c.admission_no for c in user.children]
    return out


@app.get("/api/me")
def me(user: User = Depends(current_user)) -> dict:
    return _me(user)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}


# ------------------------------------------------------------------ views
def _body(user: User, **extra) -> dict:
    return {"scope": scope_for(user), **{k: v for k, v in extra.items() if v is not None}}


@app.get("/api/meta")
def get_meta(user: User = Depends(current_user)) -> dict:
    m = meta()
    sc = scope_for(user)
    sections = m["sections"]
    if sc["role"] == "teacher":
        sections = [s for s in sections if s["section_id"] in sc["sections"]]
    elif sc["role"] == "parent":
        sections = []
    teachers = {t["staff_code"]: t["name"] for t in m["teachers"]}
    secs = {s["section_id"] for s in sections}
    out = {"academic_year": m["academic_year"], "pass_pct": m["pass_pct"], "exams": m["exams"],
           "all_exams": m.get("all_exams", m["exams"]), "subjects": m["subjects"], "sections": sections,
           "assignments": [{**a, "teacher": teachers.get(a["staff_code"])} for a in m["assignments"]
                           if sc["role"] == "admin" or a["section_id"] in secs],
           "class_teachers": [{**c, "teacher": teachers.get(c["staff_code"])} for c in m.get("class_teachers", [])
                              if sc["role"] == "admin" or c["section_id"] in secs],
           "class_of": sc.get("class_of", [])}
    if sc["role"] == "admin":
        out["teachers"] = m["teachers"]
    return out


def _pct(v) -> str:
    return "n/a" if v is None else f"{v:.1f}".rstrip("0").rstrip(".")


def _exam(code: str | None) -> str:
    return next((e["name"] for e in meta()["exams"] if e["exam_code"] == code), code or "")


def _summary(a: dict, att: list[dict], whose: str, passed_what: str = "every subject") -> list[str]:
    """A few plain sentences on what matters, written from the same numbers as the charts."""
    k = a["kpis"]
    if not k.get("students"):
        return ["No results loaded yet."]
    out = []
    line = f"{_exam(a['exam_code'])}: {whose} average is {_pct(k['avg_pct'])}%"
    if k.get("avg_change") is not None:
        ch = k["avg_change"]
        line += (f", {'up' if ch > 0 else 'down'} {_pct(abs(ch))} points since {_exam(k['prev_exam'])}"
                 if abs(ch) >= 0.05 else f", level with {_exam(k['prev_exam'])}")
    out.append(line + ".")
    passed = round((k["pass_rate"] or 0) * k["students"] / 100)
    out.append(f"{passed} of {k['students']} students passed {passed_what} ({_pct(k['pass_rate'])}%).")
    subs = a["by_subject"]
    if len(subs) > 1:
        out.append(f"Strongest subject is {subs[0]['subject_name']} at {_pct(subs[0]['avg_pct'])}%, "
                   f"weakest is {subs[-1]['subject_name']} at {_pct(subs[-1]['avg_pct'])}%.")
    secs = sorted([s for s in a["by_section"] if s["avg_pct"] is not None], key=lambda s: -s["avg_pct"])
    if len(secs) > 1:
        out.append(f"{secs[0]['section_id']} leads at {_pct(secs[0]['avg_pct'])}%, "
                   f"{secs[-1]['section_id']} is lowest at {_pct(secs[-1]['avg_pct'])}%.")
    urgent = sum(1 for x in att if x["level"] == "urgent")
    if att:
        out.append(f"{len(att)} student{'s need' if len(att) != 1 else ' needs'} attention"
                   + (f", {urgent} of them urgently." if urgent else "."))
    else:
        out.append("No student needs attention right now.")
    return out


def _subjects_phrase(user: User) -> str:
    names = {s["subject_code"]: s["name"] for s in meta()["subjects"]}
    subs = sorted({names.get(a["subject_code"], a["subject_code"]) for a in teacher_assignments(user)})
    return subs[0] if len(subs) == 1 else "all your subjects"


@app.get("/api/home")
def home(exam: str | None = None, user: User = Depends(current_user)) -> dict:
    """What each person sees first: the whole school, their own classes, or their own ward(s)."""
    if user.role in ("admin", "teacher"):
        teacher = user.role == "teacher"
        a = dune.post("/analytics", _body(user, exam=exam, teaching_only=teacher or None))
        att = dune.post("/attention", _body(user))
        out = {"kind": "teacher" if teacher else "school", "analytics": a, "attention": att,
               "summary": _summary(a, att, "your classes'" if teacher else "the school",
                                   _subjects_phrase(user) if teacher else "every subject")}
        if teacher:
            mine = teacher_assignments(user)
            classes = []
            for sec in sorted({x["section_id"] for x in mine}):
                d = dune.post(f"/sections/{sec}", _body(user, exam=exam))
                my_subjects = {x["subject_code"] for x in mine if x["section_id"] == sec}
                for s in d["subjects"]:
                    if s["subject_code"] in my_subjects:
                        classes.append({"section_id": sec, **s,
                                        "attention": sum(1 for x in att if x["section_id"] == sec)})
            out["classes"] = classes
        else:
            out["uploads"] = dune.get("/batches", limit=4)
        return out
    children = [dune.post(f"/students/{c.admission_no}", _body(user)) for c in user.children]
    return {"kind": "parent", "children": children}


@app.get("/api/analytics")
def analytics(exam: str | None = None, grade: str | None = None, stream: str | None = None,
              section: str | None = None, subject: str | None = None, mine: bool = False,
              user: User = Depends(current_user)) -> dict:
    if user.role == "parent":
        raise HTTPException(403, "Not available for parents")
    return dune.post("/analytics", _body(user, exam=exam, grade=grade, stream=stream, section_id=section,
                                         subject_code=subject, teaching_only=(mine and user.role == "teacher") or None))


@app.get("/api/attention")
def attention(section: str | None = None, user: User = Depends(current_user)) -> list:
    if user.role == "parent":
        raise HTTPException(403, "Not available for parents")
    return dune.post("/attention", _body(user, section_id=section))


@app.get("/api/teachers")
def teachers(exam: str | None = None, user: User = Depends(current_user)) -> dict:
    """Teacher standing for one exam. Principal and correspondent only."""
    if user.role != "admin":
        raise HTTPException(403, "Teacher standing is for the principal and correspondent")
    return dune.post("/teachers", _body(user, exam=exam))


@app.get("/api/school")
def school(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """Who is who: teachers and what they teach, classes, and parent sign-ins with their wards. Read-only."""
    if user.role != "admin":
        raise HTTPException(403, "Only the principal or correspondent can see this")
    m = meta()
    names = {s["subject_code"]: s["name"] for s in m["subjects"]}
    people = db.scalars(select(User).where(User.tenant_id == user.tenant_id, User.active.is_(True))).all()
    logins = {u.staff_code: u.username for u in people if u.role == "teacher" and u.staff_code}
    tname = {t["staff_code"]: t["name"] for t in m["teachers"]}
    staff: dict[str, dict] = {}
    for a in m["assignments"]:
        t = staff.setdefault(a["staff_code"], {"staff_code": a["staff_code"], "teacher": tname.get(a["staff_code"]),
                                               "username": logins.get(a["staff_code"]), "classes": []})
        t["classes"].append({"section_id": a["section_id"], "subject_code": a["subject_code"],
                             "subject_name": names.get(a["subject_code"], a["subject_code"])})
    for t in m["teachers"]:
        if t.get("active", True) and t["staff_code"] not in staff:
            staff[t["staff_code"]] = {"staff_code": t["staff_code"], "teacher": t["name"],
                                      "username": logins.get(t["staff_code"]), "classes": []}
    for t in staff.values():
        t["classes"].sort(key=lambda c: (c["subject_name"], c["section_id"]))
        t["subjects"] = sorted({c["subject_name"] for c in t["classes"]})
    roster = {s["admission_no"]: s for s in dune.post("/students", _body(user))}
    counts: dict[str, int] = {}
    for s in roster.values():
        if s.get("status") != "left":
            counts[s["section_id"]] = counts.get(s["section_id"], 0) + 1
    sections = [{**s, "students": counts.get(s["section_id"], 0),
                 "class_teacher": next((c["staff_code"] for c in m["class_teachers"] if c["section_id"] == s["section_id"]), None),
                 "teachers": sorted(({"subject_code": a["subject_code"], "subject_name": names.get(a["subject_code"], a["subject_code"]),
                                      "staff_code": a["staff_code"], "teacher": tname.get(a["staff_code"])}
                                     for a in m["assignments"] if a["section_id"] == s["section_id"]),
                                    key=lambda x: x["subject_name"])} for s in m["sections"]]
    parents = []
    for u in sorted((u for u in people if u.role == "parent"), key=lambda u: u.display_name):
        wards = [{"admission_no": c.admission_no, "name": roster.get(c.admission_no, {}).get("name", "Not found"),
                  "section_id": roster.get(c.admission_no, {}).get("section_id"), "relation": c.relation}
                 for c in u.children]
        parents.append({"name": u.display_name, "username": u.username, "wards": wards})
    admins = [{"name": u.display_name, "title": u.title, "username": u.username} for u in people if u.role == "admin"]
    return {"teachers": sorted(staff.values(), key=lambda t: t["teacher"]), "sections": sections,
            "parents": parents, "admins": admins}


@app.get("/api/overview")
def overview(exam: str | None = None, user: User = Depends(current_user)) -> dict:
    return dune.post("/overview", _body(user, exam=exam))


@app.get("/api/sections/{section_id}")
def section(section_id: str, exam: str | None = None, user: User = Depends(current_user)) -> dict:
    return dune.post(f"/sections/{section_id}", _body(user, exam=exam))


@app.get("/api/students")
def students(user: User = Depends(current_user)) -> list[dict]:
    return dune.post("/students", _body(user))


@app.get("/api/students/{admission_no}")
def student(admission_no: str, user: User = Depends(current_user)) -> dict:
    d = dune.post(f"/students/{admission_no}", _body(user))
    sc = scope_for(user)
    sec = d["student"]["section_id"]
    if sc["role"] == "admin":
        d["editable_subjects"] = sorted({m["subject_code"] for m in d["marks"]})
    elif sc["role"] == "teacher":
        d["editable_subjects"] = sorted(subj for s, subj in sc["teaches"] if s == sec)
    else:
        d["editable_subjects"] = []
    return d


@app.get("/api/students/{admission_no}/edits")
def student_edits(admission_no: str, user: User = Depends(current_user)) -> list[dict]:
    if user.role == "parent":
        raise HTTPException(403, "Not available")
    return dune.post(f"/students/{admission_no}/edits", _body(user))


@app.get("/api/at-risk")
def at_risk(section: str | None = None, subject: str | None = None, user: User = Depends(current_user)) -> list:
    return dune.post("/at-risk", _body(user, section_id=section, subject_code=subject))


@app.get("/api/subject-results")
def subject_results(section: str | None = None, subject: str | None = None, exam: str | None = None,
                    user: User = Depends(current_user)) -> dict:
    return dune.post("/subject-results", _body(user, section_id=section, subject_code=subject, exam=exam))


class MarkBody(BaseModel):
    admission_no: str
    exam_code: str
    subject_code: str
    value: str
    reason: str | None = None


@app.put("/api/marks")
def edit_mark(body: MarkBody, user: User = Depends(current_user)) -> dict:
    if user.role == "parent":
        raise HTTPException(403, "Parents cannot change marks")
    return dune.put("/marks", _body(user, **body.model_dump()))


class AskBody(BaseModel):
    question: str


@app.post("/api/ask")
def ask(body: AskBody, user: User = Depends(current_user)) -> dict:
    return dune.post("/ask", _body(user, question=body.question))


@app.get("/api/uploads")
def uploads(user: User = Depends(current_user)) -> list:
    if user.role != "admin":
        raise HTTPException(403, "Only the principal or correspondent can see uploads")
    return dune.get("/batches", limit=50)


@app.get("/api/uploads/{batch_id}")
def upload_detail(batch_id: int, user: User = Depends(current_user)) -> dict:
    if user.role != "admin":
        raise HTTPException(403, "Only the principal or correspondent can see uploads")
    return dune.get(f"/batches/{batch_id}")


# ------------------------------------------------------------------ built frontend
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        f = DIST / path
        return FileResponse(f if path and f.is_file() else DIST / "index.html")
