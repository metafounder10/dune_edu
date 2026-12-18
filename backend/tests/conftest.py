"""Tests run the real Dune engine in-process against a test Postgres database.

Set DUNE_V1_PATH to a dune_v1 checkout and DUNE_DATABASE_URL to an empty test database.
"""
import os
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
DUNE_V1 = Path(os.environ.get("DUNE_V1_PATH", HERE.parents[2] / "dune_v1"))
os.environ.setdefault("DUNE_DATABASE_URL", "postgresql+psycopg://postgres@localhost:5433/dune_test")
os.environ["EDU_DATABASE_URL"] = "sqlite:///" + str(HERE / "test_edu.db")
os.environ["EDU_TENANT_ID"] = "edu-test"


@pytest.fixture(scope="session")
def client(tmp_path_factory):
    if not (DUNE_V1 / "dune").exists():
        pytest.skip("dune_v1 checkout not found; set DUNE_V1_PATH")
    sys.path.insert(0, str(DUNE_V1))
    import importlib.util

    from fastapi.testclient import TestClient
    from sqlalchemy import text

    from dune.api.main import app as engine_app
    from dune.db import get_engine, init_schema

    eng = get_engine()
    with eng.begin() as c:
        c.execute(text("DROP SCHEMA IF EXISTS raw, core, mart, vec CASCADE"))
    init_schema(eng)
    out = tmp_path_factory.mktemp("sample")
    for name in ("make_sample_data", "load_sample"):
        spec = importlib.util.spec_from_file_location(name, DUNE_V1 / "scripts" / f"{name}.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        if name == "make_sample_data":
            mod.main(out)
        else:
            mod.main("edu-test", out, verbose=False)

    from app import dune_client
    from app.main import app
    from app.seed import seed

    dune_client.use_client(TestClient(engine_app))
    (HERE / "test_edu.db").unlink(missing_ok=True)
    seed()
    with TestClient(app) as c:
        yield c
    (HERE / "test_edu.db").unlink(missing_ok=True)


def login(client, username, school="edu-test"):
    r = client.post("/api/auth/login", json={"username": username, "password": "demo123", "school": school})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


@pytest.fixture(autouse=True)
def _fresh_tries():
    """Every test starts with no wrong sign-in tries counted (they all come from the same test address)."""
    from app import main
    main._wrong.clear()
    yield
