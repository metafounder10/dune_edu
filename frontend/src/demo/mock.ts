// Preview mode: answers the app's API calls from a captured snapshot of the made-up sample school,
// so the screens can be clicked through without the engine or backend. Corrections made here live
// only in this browser tab.
import { ApiError } from "../api";
import { opsApi, studentAttendance, usersList } from "./ops";
import { HOME, endPlatform, platformApi, platformSession, schoolOff } from "./platform";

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

const r2 = (v: number) => Math.round(v * 100) / 100;
const avg = (xs: number[]) => (xs.length ? r2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const BANDS = ["Below 35", "35-50", "50-60", "60-75", "75-90", "90+"];
const band = (p: number) => (p < 35 ? BANDS[0] : p < 50 ? BANDS[1] : p < 60 ? BANDS[2] : p < 75 ? BANDS[3] : p < 90 ? BANDS[4] : BANDS[5]);

/** Same figures as the engine's /analytics, worked out from the captured students so every filter works offline. */
function analytics(u: Dict, shared: Dict, q: URLSearchParams) {
  const me = u.me;
  const meta = u.routes["/meta"];
  const exams: Dict[] = [...meta.exams].sort((a: Dict, b: Dict) => a.sequence - b.sequence);
  const exam = q.get("exam") || exams[exams.length - 1].exam_code;
  const [grade, stream, section, subject] = ["grade", "stream", "section", "subject"].map((k) => q.get(k) || null);
  if (section && !meta.sections.some((x: Dict) => x.section_id === section)) throw new ApiError(404, "Class not found");
  const pairs = me.role === "teacher" && q.get("mine") ? new Set((me.assignments ?? []).map((a: Dict) => `${a.section_id}|${a.subject_code}`)) : null;
  const facts: Dict[] = [];
  for (const adm of u.visible) {
    const d = shared[`/students/${adm}`];
    if (!d) continue;
    const st = d.student;
    if (grade && st.section_id.split("-")[0] !== grade) continue;
    if (stream && st.stream !== stream) continue;
    if (section && st.section_id !== section) continue;
    for (const m of d.marks) {
      if (subject && m.subject_code !== subject) continue;
      if (pairs && !pairs.has(`${st.section_id}|${m.subject_code}`)) continue;
      facts.push({ ...m, adm, name: st.name, section: st.section_id });
    }
  }
  const perStudent = new Map<string, Dict>();
  for (const f of facts) {
    const key = `${f.exam_code}|${f.adm}`;
    const x = perStudent.get(key) ?? { exam: f.exam_code, adm: f.adm, name: f.name, section: f.section, got: 0, max: 0, passed: null as boolean | null };
    if (f.attendance === "present") { x.got += f.marks; x.max += f.max_marks; }
    if (f.passed !== null) x.passed = (x.passed ?? true) && f.passed;
    perStudent.set(key, x);
  }
  const ps: Dict[] = Array.from(perStudent.values()).map((x) => ({ ...x, pct: x.max ? (x.got * 100) / x.max : null }));
  const summarise = (rows: Dict[]) => ({ students: rows.length, avg_pct: avg(rows.filter((r) => r.pct !== null).map((r) => r.pct)),
    pass_rate: rows.length ? r2((rows.filter((r) => r.passed === true).length * 100) / rows.length) : null });
  const trend = exams.filter((e) => ps.some((r) => r.exam === e.exam_code))
    .map((e) => ({ exam_code: e.exam_code, exam_seq: e.sequence, ...summarise(ps.filter((r) => r.exam === e.exam_code)) }));
  const i = trend.findIndex((t) => t.exam_code === exam);
  const cur = i >= 0 ? trend[i] : null, prev = i > 0 ? trend[i - 1] : null;
  const now = ps.filter((r) => r.exam === exam);
  const fx = facts.filter((f) => f.exam_code === exam);
  const group = <T,>(xs: T[], k: (x: T) => string) => xs.reduce((m, x) => m.set(k(x), [...(m.get(k(x)) ?? []), x]), new Map<string, T[]>());
  const by_section = Array.from(group(now, (r) => r.section).entries()).sort(([a], [b]) => a.localeCompare(b))
    .map(([sec, rows]) => ({ section_id: sec, ...summarise(rows) }));
  const by_subject = Array.from(group(fx, (f) => f.subject_code).values()).map((rows) => ({
    subject_code: rows[0].subject_code, subject_name: rows[0].subject_name, marks: rows.length,
    avg_pct: avg(rows.filter((f) => f.pct !== null).map((f) => f.pct)),
    pass_rate: r2((rows.filter((f) => f.passed === true).length * 100) / rows.length) }))
    .sort((a, b) => (b.avg_pct ?? 0) - (a.avg_pct ?? 0));
  const heatmap = Array.from(group(fx, (f) => `${f.section}|${f.subject_code}`).values()).map((rows) => ({
    section_id: rows[0].section, subject_code: rows[0].subject_code, subject_name: rows[0].subject_name,
    avg_pct: avg(rows.filter((f) => f.pct !== null).map((f) => f.pct)) }));
  const ranked = now.filter((r) => r.pct !== null).sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name))
    .map((r) => ({ admission_no: r.adm, student_name: r.name, section_id: r.section, pct: r2(r.pct) }));
  const gb = group(fx, (f) => f.grade_band ?? "Absent");
  const secs = new Set(by_section.map((b) => b.section_id));
  const subjName = subject ? by_subject[0]?.subject_name : null;
  const att = (u.routes["/attention"] ?? []).filter((a: Dict) => secs.has(a.section_id) && (!subjName || a.subjects.includes(subjName)));
  return {
    exam_code: exam, filters: { grade, stream, section_id: section, subject_code: subject },
    kpis: { students: cur?.students ?? null, avg_pct: cur?.avg_pct ?? null, pass_rate: cur?.pass_rate ?? null, attention: att.length,
      avg_change: cur && prev && cur.avg_pct !== null && prev.avg_pct !== null ? r2(cur.avg_pct - prev.avg_pct) : null,
      pass_change: cur && prev && cur.pass_rate !== null && prev.pass_rate !== null ? r2(cur.pass_rate - prev.pass_rate) : null,
      prev_exam: prev?.exam_code ?? null },
    trend, by_section, by_subject, heatmap,
    distribution: BANDS.map((b) => ({ label: b, value: now.filter((r) => r.pct !== null && band(r.pct) === b).length })),
    grade_bands: Array.from(gb.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([b, rows]) => ({ band: b, n: rows.length })),
    top: ranked.slice(0, 5), bottom: ranked.length > 5 ? ranked.slice(-5).reverse() : [],
  };
}

export async function demoApi(path: string, opts: { method?: string; body?: any }): Promise<any> {
  const { users, shared } = await load();
  await new Promise((r) => setTimeout(r, 120));
  const homeName = shared["/setup-data"]?.school?.name ?? "Sample school";
  if (path.startsWith("/public")) return { school: homeName, school_code: HOME, multi_school: false, demo: true };
  if (path.startsWith("/platform/")) {
    const r = platformApi(path, opts, () => usersList({ users, shared } as any), homeName);
    if (path === "/platform/login") current = null;
    return r;
  }
  if (path === "/auth/login") {
    opts.body = { ...opts.body, username: String(opts.body?.username ?? "").trim().toLowerCase() };
    const u = users[opts.body?.username];
    const made = Object.values(users).flatMap((x: any) => x.routes["/manage/users"] ?? []).find((x: any) => x.username === opts.body?.username && !users[x.username]);
    if (made) throw new ApiError(401, "New sign-ins work in the live app. The preview signs in only the sample people listed below.");
    const off = Object.values(users).flatMap((x: any) => x.routes["/manage/users"] ?? []).find((x: any) => x.username === opts.body?.username && !x.active);
    if (off) throw new ApiError(401, "This sign-in has been switched off by the school");
    if (!u || opts.body?.password !== "demo123") throw new ApiError(401, "Wrong username or password");
    if (schoolOff(HOME)) throw new ApiError(403, "Sign-in for this school is switched off. Please contact metadatum.");
    current = opts.body.username;
    endPlatform();
    return { token: current, user: u.me };
  }
  if (platformSession()) throw new ApiError(403, "A metadatum super admin sign-in can't open school records");
  const u = current ? users[current] : null;
  if (!u) throw new ApiError(401, "Please sign in");
  if (schoolOff(HOME)) throw new ApiError(403, "Sign-in for this school is switched off. Please contact metadatum.");
  const me = u.me;
  if (path === "/me") return me;
  if (path === "/me/password") {
    if (opts.body?.current !== undefined && opts.body.current !== "demo123") throw new ApiError(400, "Your current password is not right");
    if (String(opts.body?.new ?? "").length < 8) throw new ApiError(422, "Use at least 8 characters");
    return { ok: true, token: current, note: "The preview keeps demo123 so the sample sign-ins keep working." };
  }
  if (path === "/ask") {
    const q = String(opts.body?.question ?? "").trim();
    const hit = Object.keys(u.ask).find((k) => k.toLowerCase() === q.toLowerCase());
    if (hit) return u.ask[hit];
    return { answer: "This preview can answer the suggested questions only. The live app answers any question about the results you can see.", rows: [] };
  }
  const op = opsApi({ users, shared, me, u }, path, opts);
  if (op) return op.value;
  if (path === "/home" && me.role === "parent") {
    const h = u.routes["/home"];
    return { ...h, children: h.children.map((d: Dict) => ({ ...shared[`/students/${d.student.admission_no}`] ?? d, ...d,
      exams: shared[`/students/${d.student.admission_no}`]?.exams ?? d.exams, attendance: studentAttendance({ users, shared, me, u } as any, d.student.admission_no) }))
      .filter((d: Dict) => u.visible.includes(d.student.admission_no)) };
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
  const [base, query = ""] = path.split("?");
  if (base === "/analytics" || base === "/attention") {
    if (me.role === "parent") throw new ApiError(403, "Not available for parents");
    const q = new URLSearchParams(query);
    if (base === "/analytics") return analytics(u, shared, q);
    const sec = q.get("section");
    return (u.routes["/attention"] ?? []).filter((a: Dict) => !sec || a.section_id === sec);
  }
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
    // Teacher rankings are for the principal and correspondent only; others see who teaches each subject.
    const teachers = me.role === "admin" ? d.teachers
      : (d.teachers ?? []).map((t: Dict) => ({ subject_code: t.subject_code, subject_name: t.subject_name, staff_code: t.staff_code, teacher: t.teacher }));
    return { ...d, teachers, editable_subjects: editableFor(me, d), attendance: studentAttendance({ users, shared, me, u } as any, st[1]) };
  }
  if (path.startsWith("/uploads/") && shared[path]) return shared[path];
  throw new ApiError(404, "Not available in the preview");
}
