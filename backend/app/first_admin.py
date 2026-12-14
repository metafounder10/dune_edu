"""Make the first sign-in for a new school: the principal or correspondent who sets everything else up.

    python -m app.first_admin "Mrs. K. Meenakshi" --title Principal [--username principal]

Prints a temporary password once. The person picks their own password at first sign-in.
Refuses if the school already has a principal or correspondent sign-in, unless --another is given.
"""
from __future__ import annotations

import argparse
import re
import sys

from sqlalchemy import select

from .config import get_settings
from .db import SessionLocal, create_all
from .manage import _suggest, _temp_password
from .models import User
from .security import hash_password, password_changed


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("name", nargs="?")
    ap.add_argument("--title", default="Principal")
    ap.add_argument("--username")
    ap.add_argument("--another", action="store_true", help="add a further principal or correspondent")
    ap.add_argument("--reset", metavar="USERNAME",
                    help="a principal or correspondent who forgot their password: give them a new temporary one")
    a = ap.parse_args(argv)
    s = get_settings()
    create_all()
    if a.reset:
        with SessionLocal() as db:
            u = db.scalar(select(User).where(User.username == a.reset.strip().lower(), User.tenant_id == s.tenant_id))
            if u is None or u.role != "admin":
                print(f"No principal or correspondent signs in as {a.reset}. Teachers and parents are reset in the "
                      "app, on School > Sign-ins.")
                return 1
            pw = _temp_password()
            u.password_hash, u.must_change, u.active = hash_password(pw), True, True
            password_changed(u)
            db.commit()
        print(f"New temporary password for {u.display_name} ({u.username}): {pw}\n"
              "They choose their own password when they next sign in.")
        return 0
    if not a.name:
        ap.error("give the person's name, or --reset USERNAME")
    with SessionLocal() as db:
        if not a.another and db.scalar(select(User).where(User.tenant_id == s.tenant_id, User.role == "admin")):
            print("This school already has a principal or correspondent sign-in. Use --another to add one more.")
            return 1
        title_name = re.sub(r"[^a-z]", "", a.title.lower())
        free_title = title_name and not db.scalar(select(User).where(User.username == title_name))
        username = (a.username or (title_name if free_title else _suggest(a.name, db))).strip().lower()
        if not re.fullmatch(r"[a-z0-9._-]{3,32}", username) or db.scalar(select(User).where(User.username == username)):
            print(f"The username {username} can't be used; pick another with --username.")
            return 1
        pw = _temp_password()
        db.add(User(tenant_id=s.tenant_id, username=username, password_hash=hash_password(pw), role="admin",
                    display_name=re.sub(r"\s+", " ", a.name).strip(), title=a.title, must_change=True))
        db.commit()
    print(f"Sign-in made for {a.name} ({a.title})\n  username: {username}\n  temporary password: {pw}\n"
          "They choose their own password the first time they sign in.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
