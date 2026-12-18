"""metadatum super admin: schools, their admin sign-ins, the change log, and no access to school records."""
from conftest import login

PLATFORM = "/api/platform"


def _pa(client, username="metadatum", password="demo123"):
    r = client.post(f"{PLATFORM}/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


def _login(client, username, password, school=None):
    return client.post("/api/auth/login", json={"username": username, "password": password, "school": school})


def _h(r):
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


def test_super_admin_cannot_open_school_records(client):
    pa = _pa(client)
    assert client.get(f"{PLATFORM}/me", headers=pa).json()["role"] == "superadmin"
    for path in ["/api/me", "/api/meta", "/api/manage/users", "/api/students", "/api/home", "/api/exams",
                 "/api/manage/changes", "/api/setup/school"]:
        r = client.get(path, headers=pa)
        assert r.status_code == 403, (path, r.status_code)
        assert "super admin" in r.json()["detail"]
    for path, body in [("/api/mark-sheet", {"section_id": "11-A", "subject_code": "MATH", "exam_code": "x", "entries": []}),
                       ("/api/manage/students", {"admission_no": "1", "name": "x", "section_id": "11-A"})]:
        assert client.request("PUT" if "mark" in path else "POST", path, json=body, headers=pa).status_code == 403
    # And the other way: a principal can't use the super admin console.
    pr = login(client, "principal")
    assert client.get(f"{PLATFORM}/schools", headers=pr).status_code == 403
    assert _login(client, "metadatum", "demo123").status_code == 401   # not a school sign-in
    assert client.post(f"{PLATFORM}/login", json={"username": "principal", "password": "demo123"}).status_code == 401


def test_add_a_school_and_its_sign_ins(client):
    pa = _pa(client)
    before = {s["code"]: s for s in client.get(f"{PLATFORM}/schools", headers=pa).json()}
    assert before["edu-test"]["signins"]["admin"] >= 2 and before["edu-test"]["signins"]["teacher"] > 5
    bad = client.post(f"{PLATFORM}/schools", headers=pa, json={"code": "Bad Code!", "name": "X", "principal_name": "Y"})
    assert bad.status_code == 422
    assert client.post(f"{PLATFORM}/schools", headers=pa, json={"code": "edu-test", "name": "X",
                                                                "principal_name": "Y"}).status_code == 409
    r = client.post(f"{PLATFORM}/schools", headers=pa, json={
        "code": "hill-view", "name": "Hill View Higher Secondary School", "principal_name": "Mrs. P. Lakshmi",
        "correspondent_name": "Mr. V. Ravi"})
    assert r.status_code == 200, r.text
    slips = {s["title"]: s for s in r.json()["slips"]}
    # Same usernames as the first school: they are unique per school, and the school code tells them apart.
    assert slips["Principal"]["username"] == "principal" and slips["Correspondent"]["username"] == "correspondent"
    assert r.json()["school"]["signins"]["admin"] == 2

    # Two schools now have a "principal", so the sign-in page needs the school code.
    amb = _login(client, "principal", slips["Principal"]["password"])
    assert amb.status_code == 422 and "school code" in amb.json()["detail"]
    assert _login(client, "principal", "demo123", "no-such").status_code == 422
    hv = _h(_login(client, "principal", slips["Principal"]["password"], "Hill-View "))
    me = client.get("/api/me", headers=hv).json()
    assert me["must_change"] and me["school_code"] == "hill-view" and me["school"].startswith("Hill View")
    # The new school is empty: none of the first school's classes, students or sign-ins.
    assert client.get("/api/meta", headers=hv).json()["sections"] == []
    assert client.get("/api/students", headers=hv).json() == []
    assert {u["username"] for u in client.get("/api/manage/users", headers=hv).json()} == {"principal", "correspondent"}
    # The first school is untouched.
    pr = login(client, "principal")
    assert len(client.get("/api/students", headers=pr).json()) >= 200
    assert client.get("/api/me", headers=pr).json()["school_code"] == "edu-test"

    # The sign-in page shows the school once it knows the code.
    pub = client.get("/api/public").json()
    assert pub["multi_school"] and pub["school"] is None
    assert client.get("/api/public", params={"school": "hill-view"}).json()["school"].startswith("Hill View")

    # A username taken in one school is free in another.
    t = client.post("/api/manage/users", headers=hv, json={"role": "admin", "name": "Mr. K. Ganesh", "username": "ganesh"})
    assert t.status_code == 200, t.text
    # A principal can't reach another school's sign-ins by id.
    other = next(u for u in client.get("/api/manage/users", headers=pr).json() if u["username"] == "ganesh")
    assert client.patch(f"/api/manage/users/{other['id']}", headers=hv, json={"active": False}).status_code == 404


def test_signins_list_and_change_log(client):
    pa = _pa(client)
    rows = client.get(f"{PLATFORM}/schools/edu-test/signins", headers=pa).json()["signins"]
    parent = next(u for u in rows if u["username"] == "parent1")
    assert parent["children"] == 2   # a count only: no admission numbers or names leave the school
    assert "admission_no" not in str(rows)

    log = client.get(f"{PLATFORM}/audit", headers=pa).json()
    created = next(e for e in log if e["action"] == "school.created" and e["school"] == "hill-view")
    assert created["actor_kind"] == "platform" and "metadatum" in created["actor"] and "principal" in created["detail"]
    added = next(e for e in log if e["action"] == "signin.added" and e["school"] == "hill-view")
    assert added["actor_kind"] == "school" and "principal" in added["actor"] and "ganesh" in added["target"]
    only = client.get(f"{PLATFORM}/audit", params={"school": "hill-view"}, headers=pa).json()
    assert only and all(e["school"] == "hill-view" for e in only)
    # Each school sees its own changes only.
    pr = login(client, "principal")
    mine = client.get("/api/manage/changes", headers=pr).json()
    assert all(e["school"] == "edu-test" for e in mine)
    # Changes the school makes itself are logged too: reset, switch off and on.
    ganesh = next(u for u in client.get("/api/manage/users", headers=pr).json() if u["username"] == "kalaiselvi")
    client.post(f"/api/manage/users/{ganesh['id']}/reset-password", headers=pr)
    client.patch(f"/api/manage/users/{ganesh['id']}", headers=pr, json={"active": False})
    client.patch(f"/api/manage/users/{ganesh['id']}", headers=pr, json={"active": True})
    acts = [e["action"] for e in client.get("/api/manage/changes", headers=pr).json()[:3]]
    assert acts == ["signin.on", "signin.off", "signin.reset"]


def test_reset_and_switch_off(client):
    pa = _pa(client)
    rows = client.get(f"{PLATFORM}/schools/hill-view/signins", headers=pa).json()["signins"]
    p = next(u for u in rows if u["username"] == "principal")
    c = next(u for u in rows if u["username"] == "correspondent")
    teacherish = next(u for u in client.get(f"{PLATFORM}/schools/edu-test/signins", headers=pa).json()["signins"]
                      if u["role"] == "teacher")
    assert client.post(f"{PLATFORM}/schools/edu-test/signins/{teacherish['id']}/reset-password",
                       headers=pa).status_code == 409
    # Another school's sign-in id under the wrong school code is not found.
    assert client.post(f"{PLATFORM}/schools/edu-test/signins/{p['id']}/reset-password", headers=pa).status_code == 404

    slip = client.post(f"{PLATFORM}/schools/hill-view/signins/{p['id']}/reset-password", headers=pa).json()["slip"]
    hv = _h(_login(client, "principal", slip["password"], "hill-view"))
    assert client.get("/api/me", headers=hv).status_code == 200
    slip2 = client.post(f"{PLATFORM}/schools/hill-view/signins/{p['id']}/reset-password", headers=pa).json()["slip"]
    assert client.get("/api/me", headers=hv).status_code == 401     # the reset ended the old sign-in
    hv = _h(_login(client, "principal", slip2["password"], "hill-view"))

    # Switch admins off one by one: the last one left can't be switched off.
    g = next(u for u in rows if u["username"] == "ganesh")
    for other in (c, g):
        assert client.patch(f"{PLATFORM}/schools/hill-view/signins/{other['id']}", headers=pa,
                            json={"active": False}).json()["active"] is False
    r = client.patch(f"{PLATFORM}/schools/hill-view/signins/{p['id']}", headers=pa, json={"active": False})
    assert r.status_code == 409
    # Add a further admin from the console.
    r = client.post(f"{PLATFORM}/schools/hill-view/signins", headers=pa, json={"name": "Ms. R. Devi", "title": "Office admin"})
    assert r.status_code == 200 and r.json()["slip"]["username"] == "officeadmin"

    # Switch the whole school off: nobody there can sign in, and sign-ins already open stop working.
    assert client.patch(f"{PLATFORM}/schools/hill-view", headers=pa, json={"active": False}).json()["active"] is False
    assert client.get("/api/me", headers=hv).status_code == 403
    assert _login(client, "principal", slip2["password"], "hill-view").status_code == 403
    assert client.get("/api/me", headers=login(client, "principal")).status_code == 200   # the other school is fine
    client.patch(f"{PLATFORM}/schools/hill-view", headers=pa, json={"active": True, "name": "Hill View HSS"})
    assert client.get("/api/me", headers=hv).status_code == 200
    acts = [e["action"] for e in client.get(f"{PLATFORM}/audit", params={"school": "hill-view"}, headers=pa).json()]
    assert {"school.off", "school.on", "school.renamed", "signin.reset", "signin.off"} <= set(acts)


def test_super_admin_accounts(client):
    pa = _pa(client)
    r = client.post(f"{PLATFORM}/admins", headers=pa, json={"name": "Ms. G. Priya", "username": "priya"})
    assert r.status_code == 200
    pw = r.json()["temporary_password"]
    me = _h(client.post(f"{PLATFORM}/login", json={"username": "priya", "password": pw}))
    assert client.get(f"{PLATFORM}/me", headers=me).json()["must_change"]
    assert client.put(f"{PLATFORM}/me/password", headers=me, json={"new": "short"}).status_code == 422
    new = client.put(f"{PLATFORM}/me/password", headers=me, json={"new": "a-long-new-pass"})
    assert new.status_code == 200
    me = {"Authorization": "Bearer " + new.json()["token"]}
    mine = client.get(f"{PLATFORM}/me", headers=me).json()
    assert client.patch(f"{PLATFORM}/admins/{mine['id']}", headers=me, json={"active": False}).status_code == 409
    # Another super admin switches priya off; her sign-in stops working.
    assert client.patch(f"{PLATFORM}/admins/{mine['id']}", headers=pa, json={"active": False}).status_code == 200
    assert client.get(f"{PLATFORM}/me", headers=me).status_code == 401
    log = client.get(f"{PLATFORM}/audit", headers=pa).json()
    assert {"superadmin.added", "superadmin.off"} <= {e["action"] for e in log}


def test_bootstrap_command(client, capsys):
    from app import platform_admin

    assert platform_admin.main(["Iniyan M", "--username", "ini"]) == 0
    out = capsys.readouterr().out
    pw = out.split("temporary password: ")[1].split()[0]
    assert client.post(f"{PLATFORM}/login", json={"username": "ini", "password": pw}).status_code == 200
    assert platform_admin.main(["Iniyan M", "--username", "ini"]) == 1
    assert platform_admin.main(["--reset", "ini"]) == 0
    assert client.post(f"{PLATFORM}/login", json={"username": "ini", "password": pw}).status_code == 401
