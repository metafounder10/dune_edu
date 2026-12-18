"""Create the demo accounts. Everything here is made up.

    python -m app.seed          (from the backend folder, with the Dune engine running and loaded)

Every account gets the demo password from EDU_DEMO_PASSWORD (default demo123). Demo use only.
"""
from __future__ import annotations

import re

from sqlalchemy import delete, select

from . import dune_client as dune
from .config import get_settings
from .db import SessionLocal, create_all
from .models import GuardianLink, PlatformAdmin, School, User
from .scopes import meta
from .security import hash_password

ADMINS = [("principal", "Mrs. K. Meenakshi", "Principal"), ("correspondent", "Mr. R. Sundaram", "Correspondent")]


def _username(name: str) -> str:
    parts = [p for p in re.split(r"[\s.]+", name) if p and p.lower() not in {"mr", "mrs", "ms", "dr"}]
    return parts[-1].lower() if parts else name.lower()


def seed() -> list[dict]:
    s = get_settings()
    create_all()
    m = meta(force=True)
    roster = {r["admission_no"]: r for r in dune.post("/students", {"scope": {"role": "admin"}})}
    pw = hash_password(s.demo_password)
    made = []
    with SessionLocal() as db:
        mine = select(User.id).where(User.tenant_id == s.tenant_id)
        db.execute(delete(GuardianLink).where(GuardianLink.user_id.in_(mine)))
        db.execute(delete(User).where(User.tenant_id == s.tenant_id))
        if db.get(School, s.tenant_id) is None:
            db.add(School(code=s.tenant_id, name=s.school_name, created_by="demo seed"))
        # A demo super admin, for the made-up demo only. A real install makes its first one with
        # python -m app.platform_admin.
        if not db.scalar(select(PlatformAdmin).where(PlatformAdmin.username == "metadatum")):
            db.add(PlatformAdmin(username="metadatum", display_name="metadatum Super Admin", password_hash=pw))
            made.append({"username": "metadatum", "role": "superadmin", "name": "metadatum Super Admin"})
        for username, name, title in ADMINS:
            db.add(User(tenant_id=s.tenant_id, username=username, password_hash=pw, role="admin",
                        display_name=name, title=title))
            made.append({"username": username, "role": "admin", "name": name})
        subjects = {x["subject_code"]: x["name"] for x in m["subjects"]}
        for t in m["teachers"]:
            mine = sorted({subjects.get(a["subject_code"], a["subject_code"])
                           for a in m["assignments"] if a["staff_code"] == t["staff_code"]})
            if not mine:
                continue
            u = _username(t["name"])
            db.add(User(tenant_id=s.tenant_id, username=u, password_hash=pw, role="teacher", display_name=t["name"],
                        title=" & ".join(mine) + " teacher", staff_code=t["staff_code"]))
            made.append({"username": u, "role": "teacher", "name": t["name"]})
        # Parents: twins in 11-A, a 12-B student whose Maths dropped, a 12-A student, a Tamil-script name.
        families = [("parent1", "Mr. A. Arumugam", ["15005", "15006"]),
                    ("parent2", "Mrs. N. Kala", ["15126"]),
                    ("parent3", "Mr. S. Rajesh", ["15110"]),
                    ("parent4", "Mrs. M. Selvi", ["15161"])]
        for username, name, kids in families:
            kids = [k for k in kids if k in roster]
            if not kids:
                continue
            u = User(tenant_id=s.tenant_id, username=username, password_hash=pw, role="parent",
                     display_name=name, title="Parent of " + " and ".join(roster[k]["name"] for k in kids))
            u.children = [GuardianLink(admission_no=k) for k in kids]
            db.add(u)
            made.append({"username": username, "role": "parent", "name": name, "children": kids})
        db.commit()
    return made


if __name__ == "__main__":
    for row in seed():
        print(row)
