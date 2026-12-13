from conftest import login


def test_login_and_wrong_password(client):
    assert client.post("/api/auth/login", json={"username": "principal", "password": "x"}).status_code == 401
    assert client.get("/api/me").status_code == 401
    me = client.get("/api/me", headers=login(client, "principal")).json()
    assert me["role"] == "admin" and me["title"] == "Principal"


def test_admin_home_is_whole_school(client):
    h = client.get("/api/home", headers=login(client, "correspondent")).json()
    assert h["kind"] == "school" and len(h["analytics"]["by_section"]) == 8 and h["summary"]
    assert len(h["analytics"]["kpis"]) and all(a["reason"] for a in h["attention"])


def test_teacher_home_is_own_classes(client):
    h = client.get("/api/home", headers=login(client, "ganesh")).json()   # Maths, 11-A 12-A 12-B
    assert h["kind"] == "teacher"
    assert {c["section_id"] for c in h["classes"]} == {"11-A", "12-A", "12-B"}
    assert all(c["subject_code"] == "MATHS" for c in h["classes"])
    assert [s["subject_code"] for s in h["analytics"]["by_subject"]] == ["MATHS"]
    assert all(a["subjects"] == ["Mathematics"] for a in h["attention"])


def test_parent_has_no_analytics(client):
    hdr = login(client, "parent1")
    assert client.get("/api/analytics", headers=hdr).status_code == 403
    assert client.get("/api/attention", headers=hdr).status_code == 403


def test_teacher_cannot_open_other_class(client):
    hdr = login(client, "ganesh")
    assert client.get("/api/sections/12-C", headers=hdr).status_code == 404
    assert client.get("/api/students/15151", headers=hdr).status_code == 404


def test_parent_sees_only_ward(client):
    hdr = login(client, "parent1")
    h = client.get("/api/home", headers=hdr).json()
    assert h["kind"] == "parent" and {c["student"]["admission_no"] for c in h["children"]} == {"15005", "15006"}
    assert client.get("/api/students/15007", headers=hdr).status_code == 404
    assert {s["admission_no"] for s in client.get("/api/students", headers=hdr).json()} == {"15005", "15006"}
    assert client.get("/api/uploads", headers=hdr).status_code == 403
    a = client.post("/api/ask", headers=hdr, json={"question": "who is the topper in the school"}).json()
    assert {r["admission_no"] for r in a["rows"]} <= {"15005", "15006"}


def test_teacher_corrects_only_own_subject(client):
    hdr = login(client, "ganesh")
    d = client.get("/api/students/15126", headers=hdr).json()
    assert d["editable_subjects"] == ["MATHS"]
    ok = client.put("/api/marks", headers=hdr, json={"admission_no": "15126", "exam_code": "PRE_BOARD_1",
                                                     "subject_code": "MATHS", "value": "58", "reason": "recheck"})
    assert ok.status_code == 200
    no = client.put("/api/marks", headers=hdr, json={"admission_no": "15126", "exam_code": "PRE_BOARD_1",
                                                     "subject_code": "PHYSICS", "value": "58"})
    assert no.status_code == 403
    assert client.put("/api/marks", headers=login(client, "parent2"),
                      json={"admission_no": "15126", "exam_code": "PRE_BOARD_1", "subject_code": "MATHS",
                            "value": "90"}).status_code == 403
