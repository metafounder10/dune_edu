"""People who sign in to dune_edu. Student records live in Dune; parents' details live only here."""
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(64), index=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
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
