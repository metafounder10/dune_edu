"""Make or reset a metadatum super admin. Run once on a new install, on the install machine itself:

    python -m app.platform_admin "Iniyan Manimaran" --username ini
    python -m app.platform_admin --reset ini

Prints a temporary password once; the person picks their own (10 characters or more) at first sign-in.
After the first one, super admins add each other from the console, so this is only for the very first
account or when every super admin is locked out.
"""
from __future__ import annotations

import argparse
import re
import sys

from sqlalchemy import select

from .audit import record
from .db import SessionLocal, create_all
from .manage import _temp_password
from .models import PlatformAdmin
from .security import hash_password, password_changed


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("name", nargs="?")
    ap.add_argument("--username")
    ap.add_argument("--reset", metavar="USERNAME", help="a super admin who forgot their password")
    a = ap.parse_args(argv)
    create_all()
    with SessionLocal() as db:
        if a.reset:
            p = db.scalar(select(PlatformAdmin).where(PlatformAdmin.username == a.reset.strip().lower()))
            if p is None:
                print(f"No super admin signs in as {a.reset}.")
                return 1
            pw = _temp_password()
            p.password_hash, p.must_change, p.active = hash_password(pw), True, True
            password_changed(p)
            record(db, "install command", "superadmin.reset", tenant_id=None, target=p)
            db.commit()
            print(f"New temporary password for {p.display_name} ({p.username}): {pw}")
            return 0
        if not a.name or not a.username:
            ap.error("give the person's name and --username, or --reset USERNAME")
        uname = a.username.strip().lower()
        if not re.fullmatch(r"[a-z0-9._-]{3,32}", uname):
            print("Username needs 3 to 32 letters, digits, dots, dashes or underscores.")
            return 1
        if db.scalar(select(PlatformAdmin).where(PlatformAdmin.username == uname)):
            print(f"The super admin {uname} already exists. Use --reset {uname} for a new password.")
            return 1
        pw = _temp_password()
        p = PlatformAdmin(username=uname, display_name=re.sub(r"\s+", " ", a.name).strip(),
                          password_hash=hash_password(pw), must_change=True)
        db.add(p)
        db.flush()
        record(db, "install command", "superadmin.added", tenant_id=None, target=p)
        db.commit()
    print(f"Super admin made for {a.name}\n  username: {uname}\n  temporary password: {pw}\n"
          "Sign in at /platform. They choose their own password the first time.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
