from conftest import login


def test_meta_tells_teacher_which_class_they_keep(client):
    me = client.get("/api/me", headers=login(client, "ganesh")).json()
    assert me["class_of"] == ["11-A"]
    m = client.get("/api/meta", headers=login(client, "principal")).json()
    assert len(m["class_teachers"]) == 8 and m["all_exams"] and m["teachers"]


def test_mark_sheet_entry_by_subject_teacher(client):
    hdr = login(client, "ganesh")
    sheet = client.get("/api/mark-sheet", params={"section": "11-A", "subject": "MATHS", "exam": "QUARTERLY"},
                       headers=hdr).json()
    assert sheet["editable"] and sheet["students"]
    first = sheet["students"][0]["admission_no"]
    r = client.put("/api/mark-sheet", headers=hdr, json={"section_id": "11-A", "subject_code": "MATHS",
                                                        "exam_code": "QUARTERLY", "entries": [{"admission_no": first, "value": "150"}]})
    assert r.status_code == 422 and first in r.json()["detail"]["errors"]
    r = client.put("/api/mark-sheet", headers=hdr, json={"section_id": "11-A", "subject_code": "MATHS",
                                                        "exam_code": "QUARTERLY", "entries": [{"admission_no": first, "value": "77"}]})
    assert r.status_code == 200, r.text
    # not his subject or class
    assert client.get("/api/mark-sheet", params={"section": "12-C", "subject": "BOTANY", "exam": "QUARTERLY"},
                      headers=hdr).status_code == 404
    assert client.get("/api/mark-sheet", params={"section": "11-A", "subject": "MATHS", "exam": "QUARTERLY"},
                      headers=login(client, "parent1")).status_code == 403


def test_register_only_for_class_teacher(client):
    hdr = login(client, "ganesh")
    reg = client.get("/api/register", params={"section": "11-A", "day": "2026-12-11"}, headers=hdr).json()
    assert reg["editable"] and len(reg["students"]) == 25
    adm = reg["students"][0]["admission_no"]
    r = client.put("/api/register", headers=hdr, json={"section_id": "11-A", "day": "2026-12-11", "marks": {adm: "absent"}})
    assert r.status_code == 200, r.text
    # Ganesh teaches 12-A but is not its class teacher
    r = client.put("/api/register", headers=hdr, json={"section_id": "12-A", "day": "2026-12-11", "marks": {}})
    assert r.status_code == 403
    ov = client.get("/api/attendance", headers=login(client, "principal")).json()
    assert len(ov["sections"]) == 8 and ov["school_days"] > 100


def test_report_card_for_parent_and_remark_rules(client):
    rc = client.get("/api/students/15005/report", headers=login(client, "parent1")).json()
    assert rc["subjects"] and rc["attendance"]["days"] and rc["school"]
    assert client.get("/api/students/15126/report", headers=login(client, "parent1")).status_code == 404
    assert client.put("/api/students/15005/remark", headers=login(client, "parent1"),
                      json={"exam_code": rc["exam_code"], "remark": "x"}).status_code == 403
    r = client.put("/api/students/15005/remark", headers=login(client, "ganesh"),
                   json={"exam_code": rc["exam_code"], "remark": "Steady work this term."})
    assert r.status_code == 200, r.text


def test_principal_manages_sign_ins(client):
    hdr = login(client, "principal")
    assert client.get("/api/manage/users", headers=login(client, "ganesh")).status_code == 403
    r = client.post("/api/manage/users", headers=hdr, json={"role": "parent", "name": "Meena Ravi", "children": ["15020"]})
    assert r.status_code == 200, r.text
    new, pw = r.json()["user"], r.json()["temporary_password"]
    assert new["children"][0]["admission_no"] == "15020"
    r = client.post("/api/auth/login", json={"username": new["username"], "password": pw})
    assert r.status_code == 200
    phdr = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.get("/api/students/15020", headers=phdr).status_code == 200
    assert client.get("/api/students/15021", headers=phdr).status_code == 404
    # new teacher gets a staff code in the school's list
    t = client.post("/api/manage/users", headers=hdr, json={"role": "teacher", "name": "Anitha Joseph"}).json()
    assert t["user"]["staff_code"]
    # switch off, then sign-in fails; reset gives a new password
    assert client.patch(f"/api/manage/users/{new['id']}", headers=hdr, json={"active": False}).status_code == 200
    assert client.post("/api/auth/login", json={"username": new["username"], "password": pw}).status_code == 401
    me = client.get("/api/me", headers=hdr).json()
    assert client.patch(f"/api/manage/users/{me['id']}", headers=hdr, json={"active": False}).status_code == 409
    rp = client.post(f"/api/manage/users/{t['user']['id']}/reset-password", headers=hdr).json()
    assert client.post("/api/auth/login", json={"username": t["user"]["username"],
                                                "password": rp["temporary_password"]}).status_code == 200


def test_add_student_and_exam_admin_only(client):
    hdr = login(client, "principal")
    body = {"admission_no": "19001", "name": "Test Pupil", "section_id": "11-B"}
    assert client.post("/api/manage/students", headers=login(client, "ganesh"), json=body).status_code == 403
    assert client.post("/api/manage/students", headers=hdr, json=body).status_code == 200
    assert client.post("/api/manage/students", headers=hdr, json=body).status_code == 409
    r = client.post("/api/manage/exams", headers=hdr, json={"name": "Revision Test", "max_marks": 50})
    assert r.status_code == 200, r.text
    assert any(e["exam_code"] == "REVISION_TEST" for e in client.get("/api/exams", headers=hdr).json())
