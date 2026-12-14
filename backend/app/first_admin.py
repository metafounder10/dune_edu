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
from .security import hash_password


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("name")
    ap.add_argument("--title", default="Principal")
    ap.add_argument("--username")
    ap.add_argument("--another", action="store_true", help="add a further principal or correspondent")
    a = ap.parse_args(argv)
    s = get_settings()
    create_all()
    with SessionLocal() as db:
        if not a.another and db.scalar(select(User).where(User.tenant_id == s.tenant_id, User.role == "admin")):
            print("This school already has a principal or correspondent sign-in. Use --another to add one more.")
            return 1
        username = (a.username or _suggest(a.name, db)).strip().lower()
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
