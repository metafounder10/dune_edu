"""People who sign in to dune_edu, the schools they belong to, and metadatum's own super admins.

Student records live in Dune; parents' details, sign-ins and the change log live only here.
"""
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class User(Base):
    __tablename__ = "users"
    # Usernames are unique inside one school: two schools can each have a "principal".
    __table_args__ = (UniqueConstraint("tenant_id", "username", name="ux_users_tenant_username"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), index=True)
    username: Mapped[str] = mapped_column(String(64), index=True)
    password_hash: Mapped[str] = mapped_column(String(128))
    role: Mapped[str] = mapped_column(String(16))          # admin | teacher | parent
    display_name: Mapped[str] = mapped_column(String(128))
    title: Mapped[str | None] = mapped_column(String(64))  # Principal, Correspondent, Maths teacher, Parent
    staff_code: Mapped[str | None] = mapped_column(String(32))   # teachers: links to Dune's teacher record
    active: Mapped[bool] = mapped_column(default=True)
    # True after the school gives out a temporary password: the person picks their own at first sign-in.
    must_change: Mapped[bool] = mapped_column(default=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # When the password last changed or was reset. Sign-ins made before this stop working.
    pw_changed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Changes whenever the password is set or reset; tokens carry it, so older sign-ins stop working.
    session_key: Mapped[str | None] = mapped_column(String(16), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(16))   # parents: 10-digit mobile, also their username
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    children: Mapped[list["GuardianLink"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class GuardianLink(Base):
    """A parent's link to one child, by the school's admission number."""
    __tablename__ = "guardian_links"
    __table_args__ = (UniqueConstraint("user_id", "admission_no"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    admission_no: Mapped[str] = mapped_column(String(32))
    relation: Mapped[str] = mapped_column(String(32), default="parent")

    user: Mapped[User] = relationship(back_populates="children")


class School(Base):
    """A school on this install. Its code is also its tenant id in the Dune engine and its sign-in code."""
    __tablename__ = "schools"

    code: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    # Switched off by a super admin: nobody at the school can sign in until it is switched back on.
    active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    created_by: Mapped[str | None] = mapped_column(String(64))


class PlatformAdmin(Base):
    """metadatum's super admins. Kept apart from school sign-ins: they belong to no school, sign in on their
    own page, and their tokens are refused by every endpoint that reads school records."""
    __tablename__ = "platform_admins"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(128))
    password_hash: Mapped[str] = mapped_column(String(128))
    active: Mapped[bool] = mapped_column(default=True)
    must_change: Mapped[bool] = mapped_column(default=False)
    session_key: Mapped[str | None] = mapped_column(String(16), nullable=True)
    pw_changed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class AuditLog(Base):
    """Who added or changed whom. Written in the same commit as the change; never edited."""
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), index=True)
    actor_kind: Mapped[str] = mapped_column(String(16))        # school | platform | system
    actor: Mapped[str] = mapped_column(String(160))            # "Mrs. K. Meenakshi (principal)"
    tenant_id: Mapped[str | None] = mapped_column(String(64), index=True)
    action: Mapped[str] = mapped_column(String(48))            # e.g. signin.added, signin.reset, school.created
    target: Mapped[str | None] = mapped_column(String(160))
    detail: Mapped[str | None] = mapped_column(Text)
