"""dune_edu settings, read from environment variables prefixed EDU_."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="EDU_", env_file=".env", extra="ignore")

    # dune_edu's own database: users, logins and parent-child links. Never sent to Dune.
    database_url: str = "sqlite:///./dune_edu.db"
    dune_url: str = "http://localhost:8100"
    dune_key: str = "dev-dune-edu-key"
    tenant_id: str = "demo-school"
    school_name: str = "Sunrise Matriculation Higher Secondary School"
    jwt_secret: str = "dev-only-secret-change-me-before-any-real-use"
    jwt_hours: int = 12
    # Password given to every seeded demo account. Demo only.
    demo_password: str = "demo123"
    # Show the demo-account buttons on the sign-in page. Only for the made-up demo school, never an install.
    demo_accounts: bool = False
    # Wrong passwords allowed per username (and per address) before sign-in pauses for lockout_minutes.
    max_wrong_tries: int = 5
    lockout_minutes: int = 15


@lru_cache
def get_settings() -> Settings:
    return Settings()
