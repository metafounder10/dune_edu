"""Turn a signed-in user into the scope Dune enforces on every read."""
from __future__ import annotations

import time

from . import dune_client as dune
from .models import User
from .tenancy import current_tenant

# Kept per school: one install can serve several.
_META: dict[str, tuple[float, dict]] = {}


def meta(force: bool = False) -> dict:
    """School reference data from Dune, cached for a minute."""
    t = current_tenant()
    hit = _META.get(t)
    if force or hit is None or time.time() - hit[0] > 60:
        hit = _META[t] = (time.time(), dune.get("/meta"))
    return hit[1]


_SCHOOL: dict[str, tuple[float, dict]] = {}


def school_profile(force: bool = False) -> dict:
    """The school's own details from Dune (name, address, calendar), cached for a minute."""
    t = current_tenant()
    hit = _SCHOOL.get(t)
    if force or hit is None or time.time() - hit[0] > 60:
        hit = _SCHOOL[t] = (time.time(), dune.get("/school"))
    return hit[1]


def school_name() -> str:
    """The school's name: from its details in Dune, else the schools list, else the install's setting."""
    from .config import get_settings
    from .db import SessionLocal
    from .models import School

    try:
        name = school_profile().get("name")
    except Exception:
        name = None
    if not name:
        with SessionLocal() as db:
            sch = db.get(School, current_tenant())
            name = sch.name if sch else None
    return name or get_settings().school_name


def teacher_assignments(user: User) -> list[dict]:
    return [a for a in meta()["assignments"] if a["staff_code"] == user.staff_code]


def class_of(user: User) -> list[str]:
    return sorted(c["section_id"] for c in meta().get("class_teachers", []) if c["staff_code"] == user.staff_code)


def scope_for(user: User) -> dict:
    if user.role == "admin":
        return {"role": "admin", "user": user.display_name}
    if user.role == "teacher":
        mine = teacher_assignments(user)
        return {"role": "teacher", "user": user.display_name,
                "sections": sorted({a["section_id"] for a in mine}),
                "teaches": [[a["section_id"], a["subject_code"]] for a in mine],
                "class_of": class_of(user)}
    return {"role": "parent", "user": user.display_name, "students": [c.admission_no for c in user.children]}
