"""Role-by-role check of a running Dune Edu, with the made-up sample school loaded.

    python scripts/role_check.py [http://localhost:8000]

Walks what the principal, correspondent, a teacher and a parent do, and what each must NOT be able to do,
then prints PASS/FAIL per step. It changes data (adds people, imports lists), so run it on the sample
school only, then re-seed. Needs httpx and openpyxl.
"""
import io
import sys
import time

import httpx
import openpyxl

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000").rstrip("/") + "/api"
c = httpx.Client(base_url=BASE, timeout=60)
results: list[tuple[str, str, bool, str]] = []
role = "-"


def check(step: str, ok: bool, got=""):
    results.append((role, step, bool(ok), "" if ok else str(got)[:300]))
    print(("PASS " if ok else "FAIL ") + f"[{role}] {step}" + ("" if ok else f"  -> {str(got)[:300]}"))


def login(username: str, password: str = "demo123") -> dict:
    r = c.post("/auth/login", json={"username": username, "password": password})
    return {"Authorization": f"Bearer {r.json()['token']}"} if r.status_code == 200 else {}


def xlsx(kind: str, hdr: dict, rows: list[list]) -> bytes:
    """Fill the school's own downloadable template, as an office clerk would."""
    r = c.get(f"/setup/templates/{kind}", headers=hdr)
    wb = openpyxl.load_workbook(io.BytesIO(r.content))
    ws = wb.worksheets[0]
    ws.delete_rows(2, ws.max_row)
    for row in rows:
        ws.append(row)
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def upload(kind: str, hdr: dict, data: bytes, save: bool, name="list.xlsx"):
    return c.post(f"/setup/import/{kind}", headers=hdr, files={"file": (name, data)},
                  data={"check": "false" if save else "true"})


def issues(r: dict) -> list[str]:
    return [f"row {x['row']} {x['status']}: " + "; ".join(i["message"] for i in x["issues"]) for x in r.get("rows", [])]


# ------------------------------------------------------------------ anyone
role = "anyone"
pub = c.get("/public").json()
check("sign-in page shows the school name", bool(pub.get("school")), pub)
check("wrong password is refused", c.post("/auth/login", json={"username": "principal", "password": "nope"}).status_code == 401)
check("no sign-in, no data", c.get("/home").status_code == 401)
for _ in range(5):
    c.post("/auth/login", json={"username": "kalaiselvi", "password": "wrong"})
r = c.post("/auth/login", json={"username": "kalaiselvi", "password": "demo123"})
check("5 wrong tries pause that username, even with the right password", r.status_code == 429, r.status_code)
check("others still sign in during that pause", bool(login("ganesh")))

# ------------------------------------------------------------------ principal
role = "principal"
P = login("principal")
check("signs in", bool(P))
me = c.get("/me", headers=P).json()
check("lands on the school dashboard", me["role"] == "admin" and c.get("/home", headers=P).status_code == 200, me)
check("school page lists teachers, classes and parents", all(k in c.get("/school", headers=P).json() for k in ("teachers", "sections", "parents")))
users = c.get("/manage/users", headers=P).json()
check("user list shows everyone with last sign-in", len(users) > 10 and all("last_login_at" in u for u in users), len(users))

# templates
for kind in ("teachers", "students", "subject-teachers", "parents"):
    r = c.get(f"/setup/templates/{kind}", headers=P)
    ok = r.status_code == 200 and r.headers["content-type"].startswith("application/vnd.openxmlformats")
    check(f"downloads the {kind} Excel template", ok, r.status_code)

# teachers list: clean, then messy
d = xlsx("teachers", P, [["T201", "Mrs. R. Kavitha", "kavitha@example.com"], ["T202", "திரு. சு. அருண்", ""]])
r = upload("teachers", P, d, save=True).json()
check("teachers file (clean, with a Tamil name) saves", r["status"] == "accepted" and r["records_written"] == 2, r)
d = xlsx("teachers", P, [["T203", "Mr. New", "not-an-email"], ["", "No Code"], ["T201", "Mrs. R. Kavitha", ""]])
r = upload("teachers", P, d, save=False).json()
check("messy teachers file: blank code refused, bad email flagged, nothing saved on check", r["status"].startswith("checked_") and r["rows_rejected"] >= 1, issues(r))

# students
d = xlsx("students", P, [["19301", "கா. முத்து", "XI A", ""], ["19302", "B. Two", "12-b", "40"]])
r = upload("students", P, d, save=True).json()
check("students file (clean; 'XI A' and '12-b' understood) saves", r["status"] == "accepted" and r["records_written"] == 2, issues(r))
st = c.get("/students/19301", headers=P).json()["student"]
check("Tamil student name kept exactly and class read as 11-A", st["name"] == "கா. முத்து" and st["section_id"] == "11-A", st)
d = xlsx("students", P, [["19303", "C. Three", "11-Z", ""], ["19304", "D. Four", "12-C", ""], ["19304", "D. Four", "12-C", ""],
                         ["19305", "E. Five", "12-C", ""], ["19305", "E. Fyve", "12-D", ""], ["", "No Number", "11-A", ""], ["19306", "", "11-A", ""]])
r = upload("students", P, d, save=False).json()
iss = issues(r)
check("messy students: 11-Z refused (class not set up)", any("11-Z" in i and "rejected" in i for i in iss), iss)
check("messy students: exact duplicate row skipped", r.get("rows_skipped", 0) >= 1, iss)
check("messy students: same number with different details refused", sum("rejected" in i for i in iss) >= 3, iss)
check("messy students: check-only saves nothing", c.get("/students/19304", headers=P).status_code == 404)

# subject teachers
d = xlsx("subject-teachers", P, [["T201", "11-C", "Tamil"]])
r = upload("subject-teachers", P, d, save=True).json()
check("subject-teachers file (clean) saves", r["status"] == "accepted", issues(r))
d = xlsx("subject-teachers", P, [["T201", "11-A", "Accountancy"], ["T999", "11-B", "Physics"], ["T202", "11-Q", "Tamil"]])
r = upload("subject-teachers", P, d, save=False).json()
iss = issues(r)
check("messy subject-teachers: wrong-group subject, unknown teacher, unknown class all refused", r["rows_rejected"] == 3, iss)

# parents
d = xlsx("parents", P, [["Mrs. K. Lakshmi", "19301", "Mother", "+91 98400 11111"], ["Mrs. K. Lakshmi", "19302", "Mother", "09840011111"],
                        ["திரு. அ. ராஜா", "15040", "Father", ""]])
r = upload("parents", P, d, save=True).json()
slips = {s["username"]: s for s in r.get("slips", [])}
check("parents file (clean): one sign-in for two children on the same mobile", "9840011111" in slips and len(r["slips"]) == 2, r.get("slips"))
check("parent with no mobile gets p + admission number", "p15040" in slips, list(slips))
d = xlsx("parents", P, [["Mrs. K. Lakshmi", "15041", "Mother", "9840011111"], ["Mr. Bad", "15042", "Father", "12345"],
                        ["Mr. Bad", "15042", "Father", "12345"], ["Ghost", "99999", "Father", "9840022222"]])
r = upload("parents", P, d, save=False).json()
iss = issues(r)
check("messy parents: later sibling joins the existing mobile sign-in", r.get("children_added") == 1, r)
check("messy parents: bad mobile flagged, duplicate skipped, unknown student refused",
      any("12345" in i for i in iss) and r.get("rows_skipped", 0) >= 1 and any("99999" in i for i in iss), iss)

# a new parent's first day
pw = slips["9840011111"]["password"]
r = c.post("/auth/login", json={"username": "+91 98400-11111", "password": pw})
check("parent signs in with the mobile written any way", r.status_code == 200 and r.json()["user"].get("must_change"), r.text)
NP = {"Authorization": f"Bearer {r.json()['token']}"}
r = c.put("/me/password", headers=NP, json={"new": "lakshmi-2026"})
check("first sign-in: picks own password", r.status_code == 200 and r.json().get("token"), r.text)
check("old session ends after the password change", c.get("/me", headers=NP).status_code == 401)
NP = login("9840011111", "lakshmi-2026")
kids = {k["student"]["admission_no"] for k in c.get("/home", headers=NP).json()["children"]}
check("new parent sees exactly their two children", kids == {"19301", "19302"}, kids)

# user list management
uid = next(u["id"] for u in c.get("/manage/users", headers=P).json() if u["username"] == "9840011111")
r = c.post(f"/manage/users/{uid}/children", headers=P, json={"admission_no": "15041"})
check("links a third child", r.status_code == 200, r.text)
check("unlinks it again", c.delete(f"/manage/users/{uid}/children/15041", headers=P).status_code == 200)
check("edits the parent's name", c.patch(f"/manage/users/{uid}", headers=P, json={"name": "Mrs. K. Lakshmi Devi"}).json()["name"] == "Mrs. K. Lakshmi Devi")
check("switches the sign-in off", c.patch(f"/manage/users/{uid}", headers=P, json={"active": False}).json()["active"] is False)
check("switched-off parent can't sign in", not login("9840011111", "lakshmi-2026"))
check("switched-off parent's open session stops", c.get("/me", headers=NP).status_code == 401)
c.patch(f"/manage/users/{uid}", headers=P, json={"active": True})
tmp = c.post(f"/manage/users/{uid}/reset-password", headers=P).json()["temporary_password"]
check("forgot password: principal gives a new temporary one, which works", bool(login("9840011111", tmp)))
r = c.post("/manage/users", headers=P, json={"role": "parent", "name": "Dup", "phone": "9840011111", "children": ["15043"]})
check("can't add a second sign-in on the same mobile", r.status_code == 409, r.text)
r = c.post("/manage/users", headers=P, json={"role": "teacher", "name": "Mrs. Fresh Teacher"})
check("new teacher's username is their staff code", r.status_code == 200 and r.json()["user"]["username"] == r.json()["user"]["staff_code"].lower(), r.text)
me = c.get("/me", headers=P).json()
check("can't switch off own sign-in", c.patch(f"/manage/users/{me['id']}", headers=P, json={"active": False}).status_code == 409)

# students
NEW_ADM = str(30000 + int(time.time()) % 60000)
check("adds a student", c.post("/manage/students", headers=P, json={"admission_no": NEW_ADM, "name": "New Pupil", "section_id": "11-B"}).status_code == 200)
r = c.put(f"/manage/students/{NEW_ADM}", headers=P, json={"admission_no": NEW_ADM, "name": "New Pupil", "section_id": "11-C", "status": "active"})
check("moves the student to another class", r.status_code == 200, r.text)
r = c.put(f"/manage/students/{NEW_ADM}", headers=P, json={"admission_no": NEW_ADM, "name": "New Pupil", "section_id": "11-C", "status": "left"})
check("marks the student as left", r.status_code == 200, r.text)

# everyday views
check("attendance overview for all classes", len(c.get("/attendance", headers=P).json()["sections"]) >= 8)
check("go-live checklist loads", c.get("/setup/readiness", headers=P).status_code == 200)
check("report card for any student", c.get("/students/15005/report", headers=P).status_code == 200)

# ------------------------------------------------------------------ correspondent
role = "correspondent"
C = login("correspondent")
check("signs in and sees the whole school", bool(C) and c.get("/home", headers=C).status_code == 200)
pid = next(u["id"] for u in c.get("/manage/users", headers=C).json() if u["username"] == "principal")
tmp = c.post(f"/manage/users/{pid}/reset-password", headers=C).json()["temporary_password"]
check("can reset the principal's password (principal forgot it)", bool(login("principal", tmp)))
check("principal's old session ends after that reset", c.get("/me", headers=P).status_code == 401)

# ------------------------------------------------------------------ teacher
role = "teacher (Ganesh, class teacher of 11-A)"
T = login("ganesh")
me = c.get("/me", headers=T).json()
check("signs in to own classes page", me["role"] == "teacher" and me["class_of"] == ["11-A"], me)
reg = c.get("/register", params={"section": "11-A", "day": "2026-12-11"}, headers=T).json()
adm = reg["students"][0]["admission_no"]
check("takes attendance for own class", c.put("/register", headers=T, json={"section_id": "11-A", "day": "2026-12-11", "marks": {adm: "absent"}}).status_code == 200)
check("can't take attendance for a class he doesn't keep", c.put("/register", headers=T, json={"section_id": "12-A", "day": "2026-12-11", "marks": {}}).status_code == 403)
r = c.put("/mark-sheet", headers=T, json={"section_id": "11-A", "subject_code": "MATHS", "exam_code": "QUARTERLY",
                                          "entries": [{"admission_no": adm, "value": "88"}]})
check("enters marks for own subject", r.status_code == 200, r.text)
r = c.put("/mark-sheet", headers=T, json={"section_id": "11-A", "subject_code": "MATHS", "exam_code": "QUARTERLY",
                                          "entries": [{"admission_no": adm, "value": "250"}]})
check("mark above the maximum refused", r.status_code == 422)
check("can't open another teacher's subject", c.get("/mark-sheet", params={"section": "12-C", "subject": "BOTANY", "exam": "QUARTERLY"}, headers=T).status_code in (403, 404))
check("writes a report-card remark for own class", c.put(f"/students/{adm}/remark", headers=T, json={"exam_code": "QUARTERLY", "remark": "Steady work."}).status_code == 200)
for what, call in [("user list", lambda: c.get("/manage/users", headers=T)), ("imports", lambda: upload("students", T, b"x", False, "a.csv")),
                   ("templates", lambda: c.get("/setup/templates/students", headers=T)), ("add student", lambda: c.post("/manage/students", headers=T, json={"admission_no": "1", "name": "x", "section_id": "11-A"})),
                   ("password resets", lambda: c.post(f"/manage/users/{pid}/reset-password", headers=T))]:
    check(f"blocked from {what}", call().status_code == 403)
r = c.put("/me/password", headers=T, json={"current": "demo123", "new": "ganesh-new-1"})
check("changes own password (needs the current one)", r.status_code == 200 and bool(login("ganesh", "ganesh-new-1")), r.text)

# ------------------------------------------------------------------ parent
role = "parent (parent1, twins in 11-A)"
PA = login("parent1")
h = c.get("/home", headers=PA).json()
kids = {k["student"]["admission_no"] for k in h["children"]}
check("sees only own children", kids == {"15005", "15006"}, kids)
check("opens own child's report card", c.get("/students/15005/report", headers=PA).status_code == 200)
check("another child's page is not found", c.get("/students/15126", headers=PA).status_code == 404)
check("another child's report card is not found", c.get("/students/15126/report", headers=PA).status_code == 404)
for what, call in [("marks entry", lambda: c.get("/mark-sheet", params={"section": "11-A", "subject": "MATHS", "exam": "QUARTERLY"}, headers=PA)),
                   ("school analytics", lambda: c.get("/analytics", headers=PA)), ("user list", lambda: c.get("/manage/users", headers=PA)),
                   ("attendance register", lambda: c.get("/register", params={"section": "11-A"}, headers=PA)),
                   ("remarks", lambda: c.put("/students/15005/remark", headers=PA, json={"exam_code": "QUARTERLY", "remark": "x"}))]:
    check(f"blocked from {what}", call().status_code == 403)

# ------------------------------------------------------------------ summary
fails = [r for r in results if not r[2]]
print(f"\n{len(results) - len(fails)} of {len(results)} passed")
for r in fails:
    print("FAIL", r)
sys.exit(1 if fails else 0)
