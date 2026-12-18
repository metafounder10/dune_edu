"""The change log: who added or changed whom, at which school. Callers commit it with the change itself."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from .models import AuditLog


def who(person) -> str:
    """'Mrs. K. Meenakshi (principal)' for a school sign-in or a super admin."""
    return f"{person.display_name} ({person.username})"


def record(db: Session, actor, action: str, *, tenant_id: str | None, target=None, detail: str | None = None,
           actor_kind: str | None = None) -> None:
    """actor: a User, a PlatformAdmin or a plain string such as 'install command'."""
    from .models import PlatformAdmin

    if isinstance(actor, str):
        kind, name = actor_kind or "system", actor
    else:
        kind, name = ("platform" if isinstance(actor, PlatformAdmin) else "school"), who(actor)
    tgt = target if isinstance(target, str) or target is None else who(target)
    db.add(AuditLog(at=datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0), actor_kind=kind, actor=name,
                    tenant_id=tenant_id, action=action, target=tgt, detail=detail))


ACTIONS = {
    "school.created": "Added the school",
    "school.renamed": "Renamed the school",
    "school.off": "Switched the school's sign-ins off",
    "school.on": "Switched the school's sign-ins back on",
    "signin.added": "Added a sign-in",
    "signin.edited": "Changed a sign-in's name or title",
    "signin.off": "Switched a sign-in off",
    "signin.on": "Switched a sign-in back on",
    "signin.reset": "Gave a new temporary password",
    "signin.imported": "Made sign-ins from a list",
    "child.linked": "Linked a child to a parent",
    "child.unlinked": "Removed a child from a parent",
    "superadmin.added": "Added a super admin",
    "superadmin.off": "Switched a super admin off",
    "superadmin.on": "Switched a super admin back on",
    "superadmin.reset": "Gave a super admin a new temporary password",
}


def out(row: AuditLog, schools: dict[str, str] | None = None) -> dict:
    return {"id": row.id, "at": row.at.isoformat() if row.at else None, "actor_kind": row.actor_kind,
            "actor": row.actor, "school": row.tenant_id, "school_name": (schools or {}).get(row.tenant_id or ""),
            "action": row.action, "what": ACTIONS.get(row.action, row.action), "target": row.target,
            "detail": row.detail}
