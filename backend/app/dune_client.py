"""Thin client for the Dune engine API. One place for the key, tenant and error mapping."""
from __future__ import annotations

import httpx
from fastapi import HTTPException

from .config import get_settings
from .tenancy import current_tenant

_override: httpx.Client | None = None   # tests pass the engine's own TestClient here


def use_client(client: httpx.Client | None) -> None:
    global _override
    _override = client


def _path(p: str) -> str:
    return f"/v1/tenants/{current_tenant()}{p}"


def _handle(r: httpx.Response):
    if r.status_code >= 400:
        try:
            detail = r.json().get("detail", r.text)
        except ValueError:
            detail = r.text
        if r.status_code in (401, 500, 502, 503):
            raise HTTPException(502, "The data engine is not available right now")
        raise HTTPException(r.status_code, detail)
    return r.json()


def _request(method: str, p: str, **kw):
    s = get_settings()
    headers = {"X-Dune-Key": s.dune_key}
    try:
        if _override is not None:
            return _handle(_override.request(method, _path(p), headers=headers, **kw))
        with httpx.Client(base_url=s.dune_url, timeout=30) as c:
            return _handle(c.request(method, _path(p), headers=headers, **kw))
    except httpx.TransportError:
        raise HTTPException(502, "The data engine is not reachable")


def get(p: str, **params):
    return _request("GET", p, params=params)


def post(p: str, body: dict):
    return _request("POST", p, json=body)


def put(p: str, body: dict):
    return _request("PUT", p, json=body)


def upload(p: str, filename: str, data: bytes, form: dict):
    """Send a file on to the engine (multipart), with form fields."""
    return _request("POST", p, files={"file": (filename, data)}, data={k: str(v) for k, v in form.items() if v is not None})
