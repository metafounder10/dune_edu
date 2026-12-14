"""Pilot set-up: school details, calendar, classes, starting lists, sign-ins in bulk, first sign-in."""
from conftest import login


def test_school_details_and_calendar(client):
    hdr = login(client, "principal")
    s = client.get("/api/setup/school", headers=hdr).json()
    assert s["name"].startswith("Sunrise") and s["working_days"] == [1, 2, 3, 4, 5]
    assert client.put("/api/setup/school", headers=login(client, "ganesh"), json={"name": "X"}).status_code == 403
    s = client.put("/api/setup/school", headers=hdr, json={**s, "address": "1 New Street"}).json()
    assert s["address"] == "1 New Street"
    assert client.get("/api/me", headers=hdr).json()["school"].startswith("Sunrise")
    hol = client.post("/api/setup/holidays", headers=hdr, json={"start": "2027-03-01", "name": "Annual day"}).json()
    assert any(h["name"] == "Annual day" for h in hol)
    assert not any(h["day"] == "2027-03-01" for h in client.delete("/api/setup/holidays/2027-03-01", headers=hdr).json())
    cal = client.get("/api/calendar", headers=login(client, "ganesh")).json()
    assert cal["working_days"] == [1, 2, 3, 4, 5] and cal["holidays"]
    rep = client.get("/api/students/15005/report", headers=login(client, "parent1")).json()
    assert rep["school_address"] == "1 New Street"


def test_classes_and_readiness(client):
    hdr = login(client, "principal")
    c = client.get("/api/setup/classes", headers=hdr).json()
    assert len(c["classes"]) == 8 and {s["stream"] for s in c["streams"]} >= {"Maths-Bio", "Commerce"}
    new = client.post("/api/setup/classes", headers=hdr, json={"grade": 12, "letter": "E", "stream": "Maths-CS"})
    assert new.status_code == 200, new.text
    r = client.get("/api/setup/readiness", headers=hdr).json()
    assert r["classes"] == 9 and "12-E" in r["classes_empty"] and "12-E" in r["class_teachers_missing"]
    assert r["signins"]["admins"] == 2 and r["signins"]["students_without_parent"] > 0
    assert client.delete("/api/setup/classes/12-E", headers=hdr).json() == {"removed": "12-E"}
    assert client.get("/api/setup/readiness", headers=login(client, "ganesh")).status_code == 403


def test_import_students_check_then_save(client):
    hdr = login(client, "principal")
    f = b"admission_no,name,section\n19101,Test One,11-A\n19102,Test Two,11-Z\n"
    chk = client.post("/api/setup/import/students", headers=hdr, files={"file": ("s.csv", f)}, data={"check": "true"}).json()
    assert chk["status"] == "checked_partial" and chk["rows_ok"] == 1 and chk["rows_rejected"] == 1
    assert any("11-Z is not set up" in i["message"] for r in chk["rows"] for i in r["issues"])
    assert "19101" not in {s["admission_no"] for s in client.get("/api/students", headers=hdr).json()}
    saved = client.post("/api/setup/import/students", headers=hdr, files={"file": ("s.csv", f)}, data={"check": "false"}).json()
    assert saved["status"] == "partial"
    assert "19102" not in {s["admission_no"] for s in client.get("/api/students", headers=hdr).json()}
    assert "19101" in {s["admission_no"] for s in client.get("/api/students", headers=hdr).json()}
    assert client.post("/api/setup/import/students", headers=hdr, files={"file": ("s.pdf", f)}).status_code == 422


def test_import_parents_makes_signins_and_slips(client):
    hdr = login(client, "principal")
    f = (b"Sl No,Parent / Guardian Name,Admission No,Relation,Mobile\n"
         b"1,Mrs. P. Lakshmi,15020,Mother,9000000001\n2,Mrs. P. Lakshmi,15021,Mother,9000000001\n"
         b"3,Mr. Q. Ravi,99999,Father,\n4,,15022,,\n")
    chk = client.post("/api/setup/import/parents", headers=hdr, files={"file": ("p.csv", f)}, data={"check": "true"}).json()
    assert chk["status"] == "checked_partial" and chk["parents"] == 1 and chk["rows_ok"] == 2 and chk["rows_rejected"] == 2
    assert len(chk["preview"][0]["children"]) == 2
    saved = client.post("/api/setup/import/parents", headers=hdr, files={"file": ("p.csv", f)}, data={"check": "false"}).json()
    slip = saved["slips"][0]
    assert slip["role"] == "parent" and slip["password"] and "11-A" in slip["detail"]
    again = client.post("/api/setup/import/parents", headers=hdr, files={"file": ("p.csv", f)}, data={"check": "true"}).json()
    assert again["rows_skipped"] == 2 and again["parents"] == 0
    # First sign-in: must pick a new password, without typing the temporary one again.
    r = client.post("/api/auth/login", json={"username": slip["username"], "password": slip["password"]}).json()
    assert r["user"]["must_change"]
    h = {"Authorization": f"Bearer {r['token']}"}
    assert client.put("/api/me/password", headers=h, json={"new": slip["password"]}).status_code == 422
    r = client.put("/api/me/password", headers=h, json={"new": "a-new-password"})
    assert r.status_code == 200
    # The old sign-in stops working; the fresh one handed back keeps this person signed in.
    assert client.get("/api/me", headers=h).status_code == 401
    assert not client.get("/api/me", headers={"Authorization": f"Bearer {r.json()['token']}"}).json()["must_change"]
    h = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.put("/api/me/password", headers=h, json={"new": "another-one-1"}).status_code == 403
    assert slip["username"] == "9000000001"


def test_teacher_signins_in_bulk(client):
    hdr = login(client, "principal")
    t = client.post("/api/manage/users", headers=hdr, json={"role": "teacher", "name": "Ms. Bulk Test"}).json()
    # Teachers on the staff list with no sign-in: the new one already has one, so make a staff-only teacher via import.
    f = b"staff_code,teacher_name\nT901,Mr. Import Teacher\n"
    client.post("/api/setup/import/teachers", headers=hdr, files={"file": ("t.csv", f)}, data={"check": "false"})
    gaps = client.get("/api/setup/signins", headers=hdr).json()
    codes = [x["staff_code"] for x in gaps["teachers_without"]]
    assert "T901" in codes and t["user"]["staff_code"] not in codes
    slips = client.post("/api/setup/signins/teachers", headers=hdr, json={"staff_codes": ["T901"]}).json()["slips"]
    assert len(slips) == 1 and slips[0]["username"] and slips[0]["detail"] == "No classes yet"
    assert "T901" not in [x["staff_code"] for x in client.get("/api/setup/signins", headers=hdr).json()["teachers_without"]]


def test_first_admin_command(client, capsys):
    from app.first_admin import main
    assert main(["Mrs. New Head"]) == 1
    assert main(["Mrs. New Head", "--title", "Vice Principal", "--another"]) == 0
    assert "temporary password" in capsys.readouterr().out
