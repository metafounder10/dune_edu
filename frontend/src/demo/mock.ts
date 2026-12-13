// Preview mode: answers the app's API calls from a captured snapshot of the made-up sample school,
// so the screens can be clicked through without the engine or backend. Corrections made here live
// only in this browser tab.
import { ApiError } from "../api";

type Dict = Record<string, any>;
let store: { users: Dict; shared: Dict } | null = null;
let current: string | null = "principal";

async function load() {
  if (!store) store = (await import("./data.json")).default as any;
  return store!;
}

export const demoUser = () => current;

function parseValue(raw: string, max: number) {
  const v = raw.trim().toUpperCase();
  if (v === "AB") return { attendance: "absent", marks: null };
  if (v === "ML") return { attendance: "medical", marks: null };
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new ApiError(422, `Enter a mark between 0 and ${max}, or AB / ML`);
  return { attendance: "present", marks: n };
}

function editableFor(me: Dict, detail: Dict) {
  if (me.role === "admin") return Array.from(new Set(detail.marks.map((m: Dict) => m.subject_code))).sort();
  if (me.role === "teacher")
    return (me.assignments ?? []).filter((a: Dict) => a.section_id === detail.student.section_id).map((a: Dict) => a.subject_code).sort();
  return [];
}

function recompute(detail: Dict, exam: string) {
  const ms = detail.marks.filter((m: Dict) => m.exam_code === exam);
  const x = detail.exams.find((e: Dict) => e.exam_code === exam);
  if (!x) return;
  const present = ms.filter((m: Dict) => m.attendance === "present");
  x.total_marks = present.reduce((s: number, m: Dict) => s + m.marks, 0);
  x.total_max = present.reduce((s: number, m: Dict) => s + m.max_marks, 0);
  x.pct = x.total_max ? Math.round((x.total_marks / x.total_max) * 10000) / 100 : null;
  x.subjects_failed = present.filter((m: Dict) => !m.passed).length;
  x.subjects_absent = ms.length - present.length;
}

export async function demoApi(path: string, opts: { method?: string; body?: any }): Promise<any> {
  const { users, shared } = await load();
  await new Promise((r) => setTimeout(r, 120));
  if (path === "/auth/login") {
    const u = users[opts.body?.username];
    if (!u || opts.body?.password !== "demo123") throw new ApiError(401, "Wrong username or password");
    current = opts.body.username;
    return { token: current, user: u.me };
  }
  const u = current ? users[current] : null;
  if (!u) throw new ApiError(401, "Please sign in");
  const me = u.me;
  if (path === "/me") return me;
  if (path === "/ask") {
    const q = String(opts.body?.question ?? "").trim();
    const hit = Object.keys(u.ask).find((k) => k.toLowerCase() === q.toLowerCase());
    if (hit) return u.ask[hit];
    return { answer: "This preview can answer the suggested questions only. The live app answers any question about the results you can see.", rows: [] };
  }
  if (path === "/uploads" && opts.method === "POST") throw new ApiError(400, "Uploads are switched off in the preview");
  if (path === "/marks") {
    if (me.role === "parent") throw new ApiError(403, "Parents cannot change marks");
    const { admission_no, exam_code, subject_code, value, reason } = opts.body;
    const detail = shared[`/students/${admission_no}`];
    if (!detail || !u.visible.includes(admission_no)) throw new ApiError(404, "Student not found");
    if (!editableFor(me, detail).includes(subject_code)) throw new ApiError(403, "You can only correct subjects you teach");
    const m = detail.marks.find((x: Dict) => x.exam_code === exam_code && x.subject_code === subject_code);
    if (!m) throw new ApiError(404, "No mark recorded for that exam");
    const old = { marks: m.marks, attendance: m.attendance };
    const nv = parseValue(String(value), m.max_marks);
    Object.assign(m, nv, nv.marks === null ? { pct: null, passed: false } : { pct: Math.round((nv.marks / m.max_marks) * 10000) / 100 });
    if (m.pct !== null) m.passed = m.pct >= 35;
    recompute(detail, exam_code);
    const log = (shared[`/students/${admission_no}/edits`] ??= []);
    log.unshift({ exam_code, subject_code, old_marks: old.marks, old_attendance: old.attendance,
      new_marks: nv.marks, new_attendance: nv.attendance, reason, edited_by: me.name, edited_at: new Date().toISOString() });
    return { ok: true };
  }
  if (u.routes[path] !== undefined) return u.routes[path];
  const sec = path.match(/^\/sections\/([^/?]+)/);
  if (sec) {
    const mine = me.role === "admin" || (me.assignments ?? []).some((a: Dict) => a.section_id === sec[1]);
    if (!mine || !shared[path]) throw new ApiError(404, "Class not found");
    return shared[path];
  }
  const st = path.match(/^\/students\/([^/?]+)(\/edits)?$/);
  if (st) {
    if (!u.visible.includes(st[1]) || !shared[`/students/${st[1]}`]) throw new ApiError(404, "Student not found");
    if (st[2]) return shared[path] ?? [];
    const d = shared[path];
    return { ...d, editable_subjects: editableFor(me, d) };
  }
  if (path.startsWith("/uploads/") && shared[path]) return shared[path];
  throw new ApiError(404, "Not available in the preview");
}
