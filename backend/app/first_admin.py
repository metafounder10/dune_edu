"""Make the first sign-in for a new school: the principal or correspondent who sets everything else up.

    python -m app.first_admin "Mrs. K. Meenakshi" --title Principal [--username principal]

Prints a temporary password once. The person picks their own password at first sign-in.
Refuses if the school already has a principal or correspondent sign-in, unless --another is given.

The usual way is the super admin console (/platform), which adds a school with its principal and
correspondent sign-ins. This command stays as a fallback on the install machine. --school picks the school
by its code; without it, the install's own school (EDU_TENANT_ID).
"""
from __future__ import annotations

import argparse
import re
import sys

from sqlalchemy import select

from .config import get_settings
from .db import SessionLocal, create_all
from .manage import _suggest, _temp_password, taken
from .audit import record
from .models import School, User
from .security import hash_password, password_changed
from .tenancy import clean_code, set_tenant


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("name", nargs="?")
    ap.add_argument("--title", default="Principal")
    ap.add_argument("--username")
    ap.add_argument("--school", help="school code, when this install serves several schools")
    ap.add_argument("--another", action="store_true", help="add a further principal or correspondent")
    ap.add_argument("--reset", metavar="USERNAME",
                    help="a principal or correspondent who forgot their password: give them a new temporary one")
    a = ap.parse_args(argv)
    s = get_settings()
    create_all()
    tenant = clean_code(a.school) if a.school else s.tenant_id
    if not tenant:
        print(f"{a.school} isn't a school code.")
        return 1
    set_tenant(tenant)
    if a.reset:
        with SessionLocal() as db:
            u = db.scalar(select(User).where(User.username == a.reset.strip().lower(), User.tenant_id == tenant))
            if u is None or u.role != "admin":
                print(f"No principal or correspondent signs in as {a.reset}. Teachers and parents are reset in the "
                      "app, on School > Sign-ins.")
                return 1
            pw = _temp_password()
            u.password_hash, u.must_change, u.active = hash_password(pw), True, True
            password_changed(u)
            record(db, "install command", "signin.reset", tenant_id=tenant, target=u)
            db.commit()
        print(f"New temporary password for {u.display_name} ({u.username}): {pw}\n"
              "They choose their own password when they next sign in.")
        return 0
    if not a.name:
        ap.error("give the person's name, or --reset USERNAME")
    with SessionLocal() as db:
        if not a.another and db.scalar(select(User).where(User.tenant_id == tenant, User.role == "admin")):
            print("This school already has a principal or correspondent sign-in. Use --another to add one more.")
            return 1
        title_name = re.sub(r"[^a-z]", "", a.title.lower())
        free_title = title_name and not taken(title_name, db)
        username = (a.username or (title_name if free_title else _suggest(a.name, db))).strip().lower()
        if not re.fullmatch(r"[a-z0-9._-]{3,32}", username) or taken(username, db):
            print(f"The username {username} can't be used; pick another with --username.")
            return 1
        pw = _temp_password()
        if db.get(School, tenant) is None:
            db.add(School(code=tenant, name=s.school_name if tenant == s.tenant_id else tenant,
                          created_by="install command"))
        u = User(tenant_id=tenant, username=username, password_hash=hash_password(pw), role="admin",
                 display_name=re.sub(r"\s+", " ", a.name).strip(), title=a.title, must_change=True)
        db.add(u)
        db.flush()
        record(db, "install command", "signin.added", tenant_id=tenant, target=u, detail=a.title)
        db.commit()
    print(f"Sign-in made for {a.name} ({a.title})\n  username: {username}\n  temporary password: {pw}\n"
          "They choose their own password the first time they sign in.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
