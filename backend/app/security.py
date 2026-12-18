import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .models import PlatformAdmin, School, User
from .tenancy import set_tenant

bearer = HTTPBearer(auto_error=False)


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def check_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except ValueError:
        return False


def make_token(user: User) -> str:
    s = get_settings()
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user.id), "role": user.role, "tid": user.tenant_id, "iat": int(now.timestamp()),
               "sk": user.session_key or "", "exp": now + timedelta(hours=s.jwt_hours)}
    return jwt.encode(payload, s.jwt_secret, algorithm="HS256")


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    if creds is None:
        raise HTTPException(401, "Please sign in")
    try:
        data = jwt.decode(creds.credentials, get_settings().jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Your session has ended; please sign in again")
    if data.get("scope") == "platform":
        # A super admin's sign-in manages schools and sign-ins. It never opens student records or marks.
        raise HTTPException(403, "A metadatum super admin sign-in can't open school records")
    user = db.get(User, int(data["sub"]))
    if user is None or not user.active or data.get("tid", user.tenant_id) != user.tenant_id:
        raise HTTPException(401, "Account not found")
    if data.get("sk", "") != (user.session_key or ""):
        raise HTTPException(401, "Your password was changed; please sign in again")
    school = db.get(School, user.tenant_id)
    if school is not None and not school.active:
        raise HTTPException(403, SCHOOL_OFF)
    set_tenant(user.tenant_id)
    return user


SCHOOL_OFF = "Sign-in for this school is switched off. Please contact metadatum."


# ------------------------------------------------------------------ metadatum super admins
def make_platform_token(admin: PlatformAdmin) -> str:
    s = get_settings()
    now = datetime.now(timezone.utc)
    payload = {"sub": f"p{admin.id}", "scope": "platform", "iat": int(now.timestamp()),
               "sk": admin.session_key or "", "exp": now + timedelta(hours=min(s.jwt_hours, 8))}
    return jwt.encode(payload, s.jwt_secret, algorithm="HS256")


def current_platform(creds: HTTPAuthorizationCredentials | None = Depends(bearer),
                     db: Session = Depends(get_db)) -> PlatformAdmin:
    if creds is None:
        raise HTTPException(401, "Please sign in")
    try:
        data = jwt.decode(creds.credentials, get_settings().jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Your session has ended; please sign in again")
    if data.get("scope") != "platform":
        raise HTTPException(403, "Only a metadatum super admin can do this")
    admin = db.get(PlatformAdmin, int(str(data["sub"]).lstrip("p")))
    if admin is None or not admin.active:
        raise HTTPException(401, "Account not found")
    if data.get("sk", "") != (admin.session_key or ""):
        raise HTTPException(401, "Your password was changed; please sign in again")
    return admin


def password_changed(user: User | PlatformAdmin) -> None:
    """Record a new or reset password. Earlier sign-ins on other phones and computers stop working."""
    user.pw_changed_at = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
    user.session_key = secrets.token_hex(8)   # every earlier token carries the old key, so they stop working
