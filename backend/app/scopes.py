"""Turn a signed-in user into the scope Dune enforces on every read."""
from __future__ import annotations

import time

from . import dune_client as dune
from .models import User

_META: tuple[float, dict] | None = None


def meta(force: bool = False) -> dict:
    """School reference data from Dune, cached for a minute."""
    global _META
    if force or _META is None or time.time() - _META[0] > 60:
        _META = (time.time(), dune.get("/meta"))
    return _META[1]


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
