"""Sign-in hardening: usernames people can remember, lockout after wrong tries, signing out old sessions,
the forgot-password path, and the Excel templates. Made-up data only."""
import io

from conftest import login


def _tok(r):
    return {"Authorization": "Bearer " + r.json()["token"]}


def test_public_page_and_login_by_mobile(client):
    pub = client.get("/api/public").json()
    assert pub["school"] and pub["demo"] is False
    hdr = login(client, "principal")
    u = client.post("/api/manage/users", headers=hdr, json={"role": "parent", "name": "Mrs. R. Example",
                                                            "phone": "+91 94440 12345", "children": ["15030"]}).json()
    assert u["user"]["username"] == "9444012345"
    # A parent may type the mobile any way they like.
    for typed in ("9444012345", "+91 94440 12345", "094440-12345"):
        r = client.post("/api/auth/login", json={"username": typed, "password": u["temporary_password"]})
        assert r.status_code == 200, typed
    # The same mobile can't get a second sign-in; link the child instead.
    again = client.post("/api/manage/users", headers=hdr, json={"role": "parent", "name": "Mr. R. Example",
                                                                "phone": "9444012345", "children": ["15031"]})
    assert again.status_code == 409
    bad = client.post("/api/manage/users", headers=hdr, json={"role": "parent", "name": "X", "phone": "12345",
                                                              "children": ["15031"]})
    assert bad.status_code == 422
    nophone = client.post("/api/manage/users", headers=hdr, json={"role": "parent", "name": "அம்மா",
                                                                  "children": ["15031"]}).json()
    assert nophone["user"]["username"] == "p15031" and nophone["user"]["name"] == "அம்மா"


def test_teacher_username_is_staff_code(client):
    hdr = login(client, "principal")
    t = client.post("/api/manage/users", headers=hdr, json={"role": "teacher", "name": "Mr. S. Example"}).json()
    code = t["user"]["staff_code"]
    assert t["user"]["username"] == code.lower()


def test_wrong_tries_pause_sign_in(client):
    hdr = login(client, "principal")
    u = client.post("/api/manage/users", headers=hdr, json={"role": "parent", "name": "Mrs. L. Example",
                                                            "phone": "9555512345", "children": ["15032"]}).json()
    for _ in range(5):
        assert client.post("/api/auth/login", json={"username": "9555512345", "password": "nope"}).status_code == 401
    r = client.post("/api/auth/login", json={"username": "9555512345", "password": u["temporary_password"]})
    assert r.status_code == 429 and "school office" in r.json()["detail"]
    # Someone else on the same Wi-Fi can still sign in.
    assert client.post("/api/auth/login", json={"username": "ganesh", "password": "demo123"}).status_code == 200
    from app import main
    main._wrong.clear()


def test_reset_and_switch_off_sign_out_old_sessions(client):
    hdr = login(client, "principal")
    u = client.post("/api/manage/users", headers=hdr, json={"role": "parent", "name": "Mr. K. Example",
                                                            "phone": "9666612345", "children": ["15033"]}).json()
    uid = u["user"]["id"]
    old = _tok(client.post("/api/auth/login", json={"username": "9666612345", "password": u["temporary_password"]}))
    assert client.get("/api/me", headers=old).status_code == 200
    import time
    time.sleep(1.1)
    pw = client.post(f"/api/manage/users/{uid}/reset-password", headers=hdr).json()["temporary_password"]
    assert client.get("/api/me", headers=old).status_code == 401           # lost phone: old session ends
    new = _tok(client.post("/api/auth/login", json={"username": "9666612345", "password": pw}))
    assert client.get("/api/me", headers=new).json()["must_change"]
    client.patch(f"/api/manage/users/{uid}", headers=hdr, json={"active": False})
    assert client.get("/api/me", headers=new).status_code == 401
    assert client.post("/api/auth/login", json={"username": "9666612345", "password": pw}).status_code == 401
    client.patch(f"/api/manage/users/{uid}", headers=hdr, json={"active": True})
    assert client.post("/api/auth/login", json={"username": "9666612345", "password": pw}).status_code == 200
    # Only the principal or correspondent manages sign-ins.
    t = login(client, "ganesh")
    assert client.post(f"/api/manage/users/{uid}/reset-password", headers=t).status_code == 403
    assert client.get("/api/manage/users", headers=t).status_code == 403


def test_forgotten_principal_password_reset_on_the_server(client, capsys):
    from app import first_admin
    assert first_admin.main(["--reset", "principal"]) == 0
    out = capsys.readouterr().out
    pw = out.split(": ")[-1].split()[0]
    r = client.post("/api/auth/login", json={"username": "principal", "password": pw})
    assert r.status_code == 200 and r.json()["user"]["must_change"]
    assert first_admin.main(["--reset", "ganesh"]) == 1                  # teachers are reset in the app
    # Put the demo password back for the other tests.
    from sqlalchemy import select
    from app.db import SessionLocal
    from app.models import User
    from app.security import hash_password
    with SessionLocal() as db:
        u = db.scalar(select(User).where(User.username == "principal"))
        u.password_hash, u.must_change = hash_password("demo123"), False
        db.commit()


def test_parent_list_groups_by_mobile_and_links_later_siblings(client):
    hdr = login(client, "principal")
    f = ("Parent Name,Admission No,Relation,Mobile\n"
         "Mrs. V. Example,15040,Mother,98400 11111\n"
         "V. Example,15041,Mother,+919840011111\n"       # same mobile, name spelt differently: one sign-in
         "Mr. W. Example,15042,Father,12345\n"            # not a mobile: username p15042
         "Mr. W. Example,15042,Father,12345\n").encode()  # same child twice
    chk = client.post("/api/setup/import/parents", headers=hdr, files={"file": ("p.csv", f)},
                      data={"check": "true"}).json()
    assert chk["parents"] == 2 and chk["rows_warned"] == 2 and chk["rows_skipped"] == 1
    saved = client.post("/api/setup/import/parents", headers=hdr, files={"file": ("p.csv", f)},
                        data={"check": "false"}).json()
    names = {s["username"]: s for s in saved["slips"]}
    assert set(names) == {"9840011111", "p15042"} and names["9840011111"]["detail"].count("(") == 2
    later = b"Parent Name,Admission No,Mobile\nMrs. V. Example,15043,9840011111\n"
    r = client.post("/api/setup/import/parents", headers=hdr, files={"file": ("p2.csv", later)},
                    data={"check": "false"}).json()
    assert r["slips"] == [] and r["children_added"] == 1
    users = client.get("/api/manage/users", headers=hdr).json()
    v = next(u for u in users if u["username"] == "9840011111")
    assert sorted(c["admission_no"] for c in v["children"]) == ["15040", "15041", "15043"]


def test_excel_templates(client):
    import openpyxl
    hdr = login(client, "principal")
    for kind, first in [("students", "Admission No"), ("teachers", "Staff Code"),
                        ("subject-teachers", "Staff Code"), ("parents", "Parent Name")]:
        r = client.get(f"/api/setup/templates/{kind}", headers=hdr)
        assert r.status_code == 200 and "spreadsheet" in r.headers["content-type"]
        wb = openpyxl.load_workbook(io.BytesIO(r.content))
        assert wb.worksheets[0]["A1"].value == first and wb.sheetnames[1] == "How to fill"
    assert client.get("/api/setup/templates/marks", headers=hdr).status_code == 404
    assert client.get("/api/setup/templates/students", headers=login(client, "ganesh")).status_code == 403
