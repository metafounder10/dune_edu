"""Which school a request is for. One dune_edu install can serve several schools.

Each school is a tenant in the Dune engine. A school sign-in's token carries its school code (`tid`);
the middleware below reads it before any endpoint runs, so every call to the engine goes to that school.
With no token (the sign-in page) the request uses the install's default school until login picks one.
"""
from __future__ import annotations

import re
from contextvars import ContextVar

import jwt

from .config import get_settings

_tenant: ContextVar[str | None] = ContextVar("dune_edu_tenant", default=None)

CODE_RE = re.compile(r"[a-z0-9][a-z0-9-]{2,31}")


def current_tenant() -> str:
    return _tenant.get() or get_settings().tenant_id


def set_tenant(tenant_id: str | None) -> None:
    """Point the rest of this request (or this command) at one school."""
    _tenant.set(tenant_id)


def clean_code(raw: str | None) -> str | None:
    c = (raw or "").strip().lower()
    return c if CODE_RE.fullmatch(c) else None


class TenantMiddleware:
    """Pure ASGI, so the school is set in the context that every endpoint and its threads inherit."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        tid = None
        for k, v in scope.get("headers") or []:
            if k == b"authorization" and v[:7].lower() == b"bearer ":
                try:
                    data = jwt.decode(v[7:].decode(), get_settings().jwt_secret, algorithms=["HS256"])
                    tid = data.get("tid")
                except jwt.PyJWTError:
                    pass   # current_user turns this into a clear "please sign in"
                break
        token = _tenant.set(tid)
        try:
            await self.app(scope, receive, send)
        finally:
            _tenant.reset(token)
