"""dune_edu backend: sign-in, roles, and role-shaped views over the Dune engine.

dune_edu decides who the person is and what they may see; Dune enforces that scope on every query.
"""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import dune_client as dune
from .config import get_settings
from .db import create_all, get_db
from .models import User
from .scopes import meta, scope_for, teacher_assignments
from .security import check_password, current_user, make_token


@asynccontextmanager
async def lifespan(_app):
    create_all()
    yield


app = FastAPI(title="dune_edu", version="0.1.0", lifespan=lifespan)


# ------------------------------------------------------------------ auth
class LoginBody(BaseModel):
    username: str
    password: str


@app.post("/api/auth/login")
def login(body: LoginBody, db: Session = Depends(get_db)) -> dict:
    user = db.scalar(select(User).where(User.username == body.username.strip().lower()))
    if user is None or not user.active or not check_password(body.password, user.password_hash):
        raise HTTPException(401, "Wrong username or password")
    return {"token": make_token(user), "user": _me(user)}


def _me(user: User) -> dict:
    out = {"id": user.id, "username": user.username, "name": user.display_name, "role": user.role,
           "title": user.title, "school": get_settings().school_name}
    if user.role == "teacher":
        out["assignments"] = teacher_assignments(user)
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
    return {"academic_year": m["academic_year"], "pass_pct": m["pass_pct"], "exams": m["exams"],
            "subjects": m["subjects"], "sections": sections,
            "assignments": [{**a, "teacher": teachers.get(a["staff_code"])} for a in m["assignments"]
                            if sc["role"] == "admin" or a["section_id"] in {s["section_id"] for s in sections}]}


@app.get("/api/home")
def home(exam: str | None = None, user: User = Depends(current_user)) -> dict:
    """What each person sees first: the whole school, their own classes, or their own ward(s)."""
    if user.role == "admin":
        ov = dune.post("/overview", _body(user, exam=exam))
        risk = dune.post("/at-risk", _body(user))
        uploads = dune.get("/batches", limit=6)
        return {"kind": "school", "overview": ov, "at_risk": risk[:12], "at_risk_total": len(risk),
                "uploads": uploads}
    if user.role == "teacher":
        ov = dune.post("/overview", _body(user, exam=exam))
        mine = teacher_assignments(user)
        classes = []
        for sec in sorted({a["section_id"] for a in mine}):
            d = dune.post(f"/sections/{sec}", _body(user, exam=exam))
            my_subjects = {a["subject_code"] for a in mine if a["section_id"] == sec}
            classes.append({"section_id": sec, "students": len(d["students"]),
                            "subjects": [s for s in d["subjects"] if s["subject_code"] in my_subjects],
                            "at_risk": sum(1 for s in d["students"] if s["risk_subjects"])})
        risk = [r for r in dune.post("/at-risk", _body(user))
                if [r["section_id"], r["subject_code"]] in scope_for(user)["teaches"]]
        return {"kind": "teacher", "overview": ov, "classes": classes, "at_risk": risk}
    children = [dune.post(f"/students/{c.admission_no}", _body(user)) for c in user.children]
    return {"kind": "parent", "children": children}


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
