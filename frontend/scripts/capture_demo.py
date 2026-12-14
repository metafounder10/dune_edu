"""Capture a click-through preview dataset from a running dune_edu backend.

    python scripts/capture_demo.py [http://localhost:8000]   -> src/demo/data.json

The preview build (npm run build:demo) answers API calls from this file, so it can be shown
anywhere without the engine. All data is the made-up sample school.
"""
import json
import sys
from datetime import date, timedelta
from pathlib import Path

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
OUT = Path(__file__).resolve().parent.parent / "src" / "demo" / "data.json"
USERS = ["principal", "correspondent", "ganesh", "kalaiselvi", "parent1", "parent2"]
ASK = {
    "admin": ["Which teachers are doing best?", "Which teachers need support?", "How is Mr. M. Ganesh doing?",
              "Who needs attention in Maths?", "Top students in 12-A", "Pass rate in Physics",
              "Who dropped since the last exam?", "Who was absent in Quarterly?"],
    "teacher": ["Who needs attention?", "Who dropped since the last exam?", "Top students in my classes", "Who was absent?"],
    "parent": ["How is my child doing?", "How are the marks in Maths?", "Which subjects need attention?"],
}

shared: dict[str, object] = {}
users: dict[str, dict] = {}
with httpx.Client(base_url=BASE + "/api", timeout=60) as c:
    for u in USERS:
        tok = c.post("/auth/login", json={"username": u, "password": "demo123"}).json()["token"]
        h = {"Authorization": f"Bearer {tok}"}
        get = lambda p: c.get(p, headers=h).json()  # noqa: E731
        me = get("/me")
        meta = get("/meta")
        exams = [e["exam_code"] for e in meta["exams"]]
        d = {"me": me, "routes": {}, "ask": {}}
        R = d["routes"]
        R["/meta"] = meta
        R["/home"] = get("/home")
        for e in exams:
            R[f"/home?exam={e}"] = get(f"/home?exam={e}")
        if me["role"] != "parent":
            R["/overview"] = get("/overview")
            for e in exams:
                R[f"/overview?exam={e}"] = get(f"/overview?exam={e}")
            R["/students"] = get("/students")
            R["/at-risk"] = get("/at-risk")
            R["/attention"] = get("/attention")
            for s in meta["sections"]:
                for q in [""] + [f"?exam={e}" for e in exams]:
                    key = f"/sections/{s['section_id']}{q}"
                    shared.setdefault(key, get(key))
        visible = [s["admission_no"] for s in get("/students")]
        d["visible"] = visible
        for adm in visible:
            key = f"/students/{adm}"
            if key not in shared:
                det = get(key)
                det.pop("editable_subjects", None)
                shared[key] = det
            if me["role"] != "parent":
                shared.setdefault(f"{key}/edits", get(f"{key}/edits"))
        if me["role"] == "admin":
            R["/school"] = get("/school")
            R["/teachers"] = get("/teachers")
            for e in exams:
                R[f"/teachers?exam={e}"] = get(f"/teachers?exam={e}")
            R["/exams"] = get("/exams")
            R["/manage/users"] = get("/manage/users")
            if "/attendance-data" not in shared:
                # every register as one letter per student per school day: P present, A absent, L late, V leave
                ov = get("/attendance")
                code = {"present": "P", "absent": "A", "late": "L", "leave": "V"}
                days, by_student, marked = [], {}, {}
                d0, d1 = date(2026, 6, 1), date.fromisoformat(ov["day"])
                taken_days: dict[str, dict] = {}
                while d0 <= d1:
                    if d0.weekday() < 5:
                        for sec in meta["sections"]:
                            r = get(f"/register?section={sec['section_id']}&day={d0.isoformat()}")
                            if r["taken"]:
                                taken_days.setdefault(d0.isoformat(), {})[sec["section_id"]] = r
                    d0 += timedelta(days=1)
                days = sorted(taken_days)
                for i, day in enumerate(days):
                    for sec, r in taken_days[day].items():
                        marked.setdefault(sec, {})[day] = [r["marked_by"], r["marked_at"]]
                        for st in r["students"]:
                            by_student.setdefault(st["admission_no"], ["-"] * len(days))[i] = code[st["status"]]
                shared["/attendance-data"] = {"days": days, "by_student": {k: "".join(v) for k, v in by_student.items()},
                                              "marked": {s: {d: v for d, v in m.items() if d == days[-1]} for s, m in marked.items()},
                                              "min_pct": ov["min_pct"], "watch_pct": ov["watch_pct"]}
                remarks = {}
                for adm in visible:
                    rc = get(f"/students/{adm}/report")
                    if rc.get("remark"):
                        remarks[f"{adm}|{rc['exam_code']}"] = rc["remark"]
                shared["/remarks"] = remarks
            if "/setup-data" not in shared:
                cal = get("/calendar")
                shared["/setup-data"] = {"school": get("/setup/school"), "holidays": cal["holidays"],
                                         "streams": get("/setup/classes")["streams"],
                                         "never_signed_in": [u["username"] for u in get("/setup/signins")["never_signed_in"]
                                                             if u["username"] not in USERS]}
            R["/uploads"] = get("/uploads")
            for b in R["/uploads"]:
                shared.setdefault(f"/uploads/{b['batch_id']}", get(f"/uploads/{b['batch_id']}"))
        for q in ASK[me["role"]]:
            d["ask"][q] = c.post("/ask", headers=h, json={"question": q}).json()
        users[u] = d
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps({"users": users, "shared": shared}, ensure_ascii=False, separators=(",", ":")))
print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")
