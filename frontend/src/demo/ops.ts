// Preview mode: the day-to-day screens (marks entry, registers, report cards, sign-ins, set-up) worked out
// in the browser from the captured sample school. Changes live only in this tab, like the rest of the preview.
import { ApiError, todayIso } from "../api";

type Dict = Record<string, any>;
interface Ctx { users: Dict; shared: Dict; me: Dict; u: Dict }

const CODE: Record<string, string> = { P: "present", A: "absent", L: "late", V: "leave" };
const STATUSES = ["present", "absent", "late", "leave"];
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const pct1 = (a: number, n: number) => (n ? r1((a * 100) / n) : null);

/* ------------------------------------------------------------------ shared helpers */
const adminMeta = (c: Ctx): Dict => {
  const admin = Object.values(c.users).find((x: any) => x.me.role === "admin") as Dict;
  return admin.routes["/meta"];
};
const allMetas = (c: Ctx): Dict[] => Object.values(c.users).map((x: any) => x.routes["/meta"]);
const detail = (c: Ctx, adm: string) => c.shared[`/students/${adm}`];
const allStudents = (c: Ctx): Dict[] =>
  Object.keys(c.shared).filter((k) => /^\/students\/[^/]+$/.test(k)).map((k) => c.shared[k]);
const roster = (c: Ctx, section: string) =>
  allStudents(c).map((d) => d.student).filter((s) => s.section_id === section && s.status === "active")
    .sort((a, b) => Number(a.roll_no ?? 999) - Number(b.roll_no ?? 999) || a.name.localeCompare(b.name));
const classOf = (c: Ctx): string[] => c.me.role === "admin" ? [] : (c.me.class_of ?? []);
const isClassTeacher = (c: Ctx, sec: string) => c.me.role === "admin" || classOf(c).includes(sec);
const inScope = (c: Ctx, sec: string) =>
  c.me.role === "admin" || (c.me.assignments ?? []).some((a: Dict) => a.section_id === sec) || classOf(c).includes(sec);
const canEdit = (c: Ctx, sec: string, subj: string) =>
  c.me.role === "admin" || (c.me.assignments ?? []).some((a: Dict) => a.section_id === sec && a.subject_code === subj);
const staff = (c: Ctx) => {
  const m = adminMeta(c);
  return m.teachers as Dict[];
};
const teacherName = (c: Ctx, code: string | null) => staff(c).find((t) => t.staff_code === code)?.name ?? null;
const classTeacher = (c: Ctx, sec: string) => adminMeta(c).class_teachers.find((x: Dict) => x.section_id === sec) ?? null;
const ensureStaff = (c: Ctx) => { if (c.me.role === "parent") throw new ApiError(403, "Not available for parents"); };
const ensureAdmin = (c: Ctx) => { if (c.me.role !== "admin") throw new ApiError(403, "Only the principal or correspondent can do this"); };

/* ------------------------------------------------------------------ attendance */
let att: { days: string[]; map: Map<string, Map<string, string>>; marked: Dict; min_pct: number; watch_pct: number } | null = null;

function attendance(c: Ctx) {
  if (!att) {
    const raw = c.shared["/attendance-data"];
    const map = new Map<string, Map<string, string>>();
    for (const [adm, codes] of Object.entries<string>(raw.by_student)) {
      const m = new Map<string, string>();
      raw.days.forEach((d: string, i: number) => { if (codes[i] && codes[i] !== "-") m.set(d, CODE[codes[i]]); });
      map.set(adm, m);
    }
    att = { days: [...raw.days], map, marked: raw.marked ?? {}, min_pct: raw.min_pct, watch_pct: raw.watch_pct };
  }
  return att;
}

function summ(statuses: string[]) {
  const n = { present: 0, absent: 0, late: 0, leave: 0 } as Record<string, number>;
  statuses.forEach((s) => { n[s] = (n[s] ?? 0) + 1; });
  return { days: statuses.length, present: n.present, absent: n.absent, late: n.late, leave: n.leave, pct: pct1(n.present + n.late, statuses.length) };
}

const statusesOf = (c: Ctx, adm: string, upto?: string) => {
  const m = attendance(c).map.get(adm);
  if (!m) return [];
  return [...m.entries()].filter(([d]) => !upto || d <= upto).sort(([a], [b]) => a.localeCompare(b)).map(([, s]) => s);
};

export function studentAttendance(c: Ctx, adm: string) {
  const m = attendance(c).map.get(adm);
  if (!m || m.size === 0) return { days: 0, present: 0, absent: 0, late: 0, leave: 0, pct: null, recent: [], by_month: [] };
  const rows = [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  const months = new Map<string, string[]>();
  rows.forEach(([d, s]) => months.set(d.slice(0, 7), [...(months.get(d.slice(0, 7)) ?? []), s]));
  return { ...summ(rows.map(([, s]) => s)), recent: rows.slice(-20).map(([day, status]) => ({ day, status })),
    by_month: [...months.entries()].map(([month, ss]) => ({ month, ...summ(ss) })) };
}

function register(c: Ctx, sec: string, day: string) {
  if (!inScope(c, sec)) throw new ApiError(404, "Class not found");
  const meta = adminMeta(c);
  const s = meta.sections.find((x: Dict) => x.section_id === sec);
  if (!s) throw new ApiError(404, "Class not found");
  const a = attendance(c);
  const today = todayIso();
  const students = roster(c, sec).map((st) => {
    const status = a.map.get(st.admission_no)?.get(day);
    return { admission_no: st.admission_no, roll_no: st.roll_no, name: st.name, status: status ?? "present", _taken: !!status,
      term_pct: summ(statusesOf(c, st.admission_no, day)).pct };
  });
  const taken = students.some((x) => x._taken);
  const ct = classTeacher(c, sec);
  const can = isClassTeacher(c, sec) && day <= today;
  const mk = a.marked[sec]?.[day];
  return { section_id: sec, stream: s.stream, day, taken, marked_by: taken ? (mk?.[0] ?? ct?.teacher ?? null) : null,
    marked_at: taken ? (mk?.[1] ?? `${day}T03:40:00+00:00`) : null, class_teacher: ct?.teacher ?? null, editable: can,
    why_not: can ? null : day > today ? "This day is in the future" : "Only the class teacher or the principal can mark this register",
    students: students.map(({ _taken, ...x }) => x), ...summ(students.map((x) => x.status)) };
}

function saveRegister(c: Ctx, body: Dict) {
  const { section_id: sec, day, marks = {} } = body;
  if (!inScope(c, sec)) throw new ApiError(404, "Class not found");
  if (!isClassTeacher(c, sec)) throw new ApiError(403, "Only the class teacher or the principal can mark this register");
  if (day > todayIso()) throw new ApiError(422, "You can't mark attendance for a future day");
  const a = attendance(c);
  const ros = roster(c, sec);
  for (const [adm, st] of Object.entries<string>(marks)) {
    if (!ros.some((s) => s.admission_no === adm)) throw new ApiError(422, `Not in ${sec}: ${adm}`);
    if (!STATUSES.includes(st)) throw new ApiError(422, `Status must be one of ${STATUSES.join(", ")}`);
  }
  for (const s of ros) {
    if (!a.map.has(s.admission_no)) a.map.set(s.admission_no, new Map());
    a.map.get(s.admission_no)!.set(day, marks[s.admission_no] ?? "present");
  }
  if (!a.days.includes(day)) { a.days.push(day); a.days.sort(); }
  (a.marked[sec] ??= {})[day] = [c.me.name, new Date().toISOString()];
  return register(c, sec, day);
}

function overview(c: Ctx, q: URLSearchParams) {
  ensureStaff(c);
  const a = attendance(c);
  const meta = adminMeta(c);
  const today = todayIso();
  const secs = meta.sections.filter((s: Dict) => inScope(c, s.section_id));
  const ids = new Set(secs.map((s: Dict) => s.section_id));
  const studs = allStudents(c).map((d) => d.student).filter((s) => ids.has(s.section_id) && s.status === "active");
  const takenOn = (d: string) => studs.some((s) => a.map.get(s.admission_no)?.has(d));
  const days = a.days.filter((d) => d <= today && takenOn(d));
  const day = q.get("day") || (takenOn(today) ? today : days[days.length - 1] ?? today);
  const onDay: string[] = [];
  const sections = secs.map((s: Dict) => {
    const ss = studs.filter((x) => x.section_id === s.section_id);
    const dayStatuses = ss.map((x) => a.map.get(x.admission_no)?.get(day)).filter(Boolean) as string[];
    onDay.push(...dayStatuses);
    const term = summ(ss.flatMap((x) => statusesOf(c, x.admission_no)));
    const d = summ(dayStatuses);
    const ct = classTeacher(c, s.section_id);
    return { section_id: s.section_id, stream: s.stream, students: ss.length, class_teacher: ct?.teacher ?? null,
      class_teacher_code: ct?.staff_code ?? null, taken: dayStatuses.length > 0, present: d.present, absent: d.absent, late: d.late,
      leave: d.leave, day_pct: d.pct, term_pct: term.pct, mine: isClassTeacher(c, s.section_id) };
  });
  const trend = days.slice(-20).map((d) => ({ day: d, pct: summ(studs.map((x) => a.map.get(x.admission_no)?.get(d)).filter(Boolean) as string[]).pct }));
  const low = studs.map((s) => ({ admission_no: s.admission_no, ...summ(statusesOf(c, s.admission_no)), student_name: s.name, section_id: s.section_id }))
    .filter((x) => x.days >= 10 && x.pct !== null && x.pct < a.watch_pct).sort((x, y) => (x.pct ?? 0) - (y.pct ?? 0) || x.student_name.localeCompare(y.student_name));
  return { day, today, school_days: days.length, registers_taken: sections.filter((s: Dict) => s.taken).length, classes: sections.length,
    on_day: summ(onDay), term: summ(studs.flatMap((x) => statusesOf(c, x.admission_no))), sections, trend,
    low: low.slice(0, 25), low_count: low.length, min_pct: a.min_pct, watch_pct: a.watch_pct };
}

/* ------------------------------------------------------------------ marks */
const show = (m: Dict | undefined) => !m ? "" : m.attendance === "present" && m.marks !== null ? String(Number(m.marks))
  : ({ absent: "AB", medical: "ML", exempt: "EX" } as Dict)[m.attendance] ?? "";
const examInfo = (c: Ctx, code: string) => adminMeta(c).all_exams.find((e: Dict) => e.exam_code === code);
const subjectName = (c: Ctx, code: string) => adminMeta(c).subjects.find((s: Dict) => s.subject_code === code)?.name ?? code;
const grade = (p: number | null, pass: number) => p === null ? null : p >= 91 ? "A1" : p >= 81 ? "A2" : p >= 71 ? "B1" : p >= 61 ? "B2"
  : p >= 51 ? "C1" : p >= 41 ? "C2" : p >= pass ? "D" : "E";

function markSheet(c: Ctx, q: URLSearchParams) {
  ensureStaff(c);
  const sec = q.get("section") ?? "", subj = q.get("subject") ?? "", exam = q.get("exam") ?? "";
  if (!canEdit(c, sec, subj)) throw new ApiError(404, "Class not found");
  const ex = examInfo(c, exam);
  if (!ex) throw new ApiError(404, "Exam not found");
  const a = adminMeta(c).assignments.find((x: Dict) => x.section_id === sec && x.subject_code === subj);
  const students = roster(c, sec).map((s) => {
    const m = detail(c, s.admission_no).marks.find((x: Dict) => x.exam_code === exam && x.subject_code === subj);
    return { admission_no: s.admission_no, roll_no: s.roll_no, name: s.name, value: show(m), attendance: m?.attendance ?? null, _max: m?.max_marks };
  });
  const max = Number(students.find((s) => s._max)?._max ?? ex.max_marks);
  return { section_id: sec, exam_code: exam, exam_name: ex.name, subject_code: subj, subject_name: subjectName(c, subj),
    staff_code: a?.staff_code ?? null, teacher: a ? teacherName(c, a.staff_code) : null, max_marks: max, editable: true,
    students: students.map(({ _max, ...s }) => s), entered: students.filter((s) => s.value !== "").length, total: students.length };
}

function recomputeExam(c: Ctx, d: Dict, exam: string) {
  const pass = adminMeta(c).pass_pct ?? 35;
  const ms = d.marks.filter((m: Dict) => m.exam_code === exam);
  let x = d.exams.find((e: Dict) => e.exam_code === exam);
  if (!x) {
    x = { exam_code: exam, exam_seq: examInfo(c, exam)?.sequence ?? 99, rank_in_section: null, rank_in_grade: null };
    d.exams.push(x);
    d.exams.sort((a: Dict, b: Dict) => a.exam_seq - b.exam_seq);
  }
  const present = ms.filter((m: Dict) => m.attendance === "present");
  x.total_marks = present.reduce((s: number, m: Dict) => s + m.marks, 0);
  x.total_max = present.reduce((s: number, m: Dict) => s + m.max_marks, 0);
  x.pct = x.total_max ? r2((x.total_marks / x.total_max) * 100) : null;
  x.subjects_failed = ms.filter((m: Dict) => m.passed === false).length;
  x.subjects_absent = ms.length - present.length;
  void pass;
}

function rerank(c: Ctx, sec: string, exam: string) {
  const rows = roster(c, sec).map((s) => detail(c, s.admission_no)).map((d) => ({ d, x: d.exams.find((e: Dict) => e.exam_code === exam) }))
    .filter((r) => r.x && r.x.pct !== null).sort((a, b) => b.x.pct - a.x.pct);
  rows.forEach((r, i) => { r.x.rank_in_section = i + 1; });
}

export const added = { marks: new Map<string, number>() };

function saveSheet(c: Ctx, body: Dict) {
  ensureStaff(c);
  const { section_id: sec, subject_code: subj, exam_code: exam, entries = [] } = body;
  if (!canEdit(c, sec, subj)) throw new ApiError(403, "You can only enter marks for the classes and subjects you teach");
  const sheet = markSheet(c, new URLSearchParams({ section: sec, subject: subj, exam }));
  const mx = Number(body.max_marks ?? sheet.max_marks);
  const pass = adminMeta(c).pass_pct ?? 35;
  const errors: Dict = {};
  const changes: [Dict, { marks: number | null; attendance: string }, string][] = [];
  for (const e of entries) {
    const st = sheet.students.find((s: Dict) => s.admission_no === e.admission_no);
    const raw = String(e.value ?? "").trim().toUpperCase();
    if (!st) { errors[e.admission_no] = "Not a student in this class"; continue; }
    if (raw === "" || raw === st.value.toUpperCase()) continue;
    let nv: { marks: number | null; attendance: string };
    if (["AB", "A", "ABSENT"].includes(raw)) nv = { marks: null, attendance: "absent" };
    else if (["ML", "MEDICAL"].includes(raw)) nv = { marks: null, attendance: "medical" };
    else if (["EX", "EXEMPT"].includes(raw)) nv = { marks: null, attendance: "exempt" };
    else {
      const n = Number(raw);
      if (!Number.isFinite(n)) { errors[e.admission_no] = `'${e.value}' is not a mark`; continue; }
      if (n < 0 || n > mx) { errors[e.admission_no] = `Mark must be between 0 and ${mx}`; continue; }
      nv = { marks: n, attendance: "present" };
    }
    changes.push([st, nv, raw]);
  }
  if (Object.keys(errors).length)
    throw new ApiError(422, `${Object.keys(errors).length} mark(s) need a look`, { message: `${Object.keys(errors).length} mark(s) need a look`, errors });
  const ex = examInfo(c, exam);
  for (const [st, nv] of changes) {
    const d = detail(c, st.admission_no);
    let m = d.marks.find((x: Dict) => x.exam_code === exam && x.subject_code === subj);
    const old = m ? { marks: m.marks, attendance: m.attendance } : null;
    if (!m) {
      m = { exam_code: exam, exam_seq: ex.sequence, subject_code: subj, subject_name: subjectName(c, subj), max_marks: mx };
      d.marks.push(m);
      added.marks.set(exam, (added.marks.get(exam) ?? 0) + 1);
    }
    const p = nv.marks === null ? null : r2((nv.marks / m.max_marks) * 100);
    Object.assign(m, nv, { pct: p, passed: nv.attendance === "present" ? (p ?? 0) >= pass : nv.attendance === "absent" ? false : null,
      grade_band: grade(p, pass) });
    const t = d.trends?.find((x: Dict) => x.subject_code === subj);
    if (t && t.latest_exam === exam) { t.latest_pct = p; t.latest_attendance = nv.attendance; }
    recomputeExam(c, d, exam);
    if (old) {
      const log = (c.shared[`/students/${st.admission_no}/edits`] ??= []);
      log.unshift({ exam_code: exam, subject_code: subj, old_marks: old.marks, old_attendance: old.attendance, new_marks: nv.marks,
        new_attendance: nv.attendance, reason: "Mark sheet", edited_by: c.me.name, edited_at: new Date().toISOString() });
    }
  }
  rerank(c, sec, exam);
  const after = markSheet(c, new URLSearchParams({ section: sec, subject: subj, exam }));
  return { saved: changes.length, entered: after.entered, total: after.total };
}

function examsList(c: Ctx) {
  ensureStaff(c);
  const base = adminMeta(c).all_exams as Dict[];
  const captured = ((Object.values(c.users).find((x: any) => x.routes["/exams"]) as Dict)?.routes["/exams"] ?? []) as Dict[];
  const expected = captured[0]?.expected ?? 0;
  return base.map((e) => {
    const cap = captured.find((x) => x.exam_code === e.exam_code);
    return { exam_code: e.exam_code, name: e.name, sequence: e.sequence, max_marks: e.max_marks,
      entered: (cap?.entered ?? 0) + (added.marks.get(e.exam_code) ?? 0), expected: cap?.expected ?? expected };
  });
}

function createExam(c: Ctx, body: Dict) {
  ensureAdmin(c);
  const name = String(body.name ?? "").trim();
  if (!name) throw new ApiError(422, "Give the exam a name");
  const code = name.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
  const metas = allMetas(c);
  if (adminMeta(c).all_exams.some((e: Dict) => e.exam_code === code || e.name.toLowerCase() === name.toLowerCase()))
    throw new ApiError(409, `There is already an exam called ${name}`);
  const seq = Math.max(...adminMeta(c).all_exams.map((e: Dict) => e.sequence)) + 1;
  const ex = { exam_code: code, name, sequence: seq, max_marks: Number(body.max_marks ?? 100) };
  for (const m of metas) if (m.all_exams && m.all_exams !== adminMeta(c).all_exams) m.all_exams.push({ ...ex });
  adminMeta(c).all_exams.push(ex);
  return ex;
}

/* ------------------------------------------------------------------ report card */
function reportCard(c: Ctx, adm: string, q: URLSearchParams) {
  if (!c.u.visible.includes(adm) || !detail(c, adm)) throw new ApiError(404, "Student not found");
  const d = detail(c, adm);
  const meta = adminMeta(c);
  if (!d.exams.length) throw new ApiError(404, "No exam results yet for this student");
  const codes = d.exams.map((e: Dict) => e.exam_code);
  const exam = q.get("exam") || codes[codes.length - 1];
  const i = codes.indexOf(exam);
  if (i < 0) throw new ApiError(404, "No results for this student in that exam");
  const cur = d.exams[i], prev = i > 0 ? d.exams[i - 1] : null;
  const name = (code: string) => meta.all_exams.find((e: Dict) => e.exam_code === code)?.name ?? code;
  const sec = d.student.section_id;
  const teachers = Object.fromEntries((d.teachers ?? []).map((t: Dict) => [t.subject_code, t.teacher]));
  const subjects = d.marks.filter((m: Dict) => m.exam_code === exam).map((m: Dict) => ({
    subject_code: m.subject_code, subject_name: m.subject_name, marks: m.marks, max_marks: m.max_marks, attendance: m.attendance,
    pct: m.pct, passed: m.passed, grade: m.grade_band, teacher: teachers[m.subject_code] ?? null }));
  const remarks = (c.shared["/remarks"] ??= {});
  const { recent, by_month, ...a } = studentAttendance(c, adm);
  void recent; void by_month;
  return { student: d.student, exam_code: exam, exam_name: name(exam), exams: codes.map((x: string) => ({ exam_code: x, name: name(x) })),
    academic_year: meta.academic_year, subjects, total_marks: cur.total_marks, total_max: cur.total_max, pct: cur.pct,
    rank_in_section: cur.rank_in_section, section_size: d.section_size, subjects_failed: cur.subjects_failed,
    result: cur.subjects_failed ? "Needs improvement" : "Pass", prev_exam: prev ? { name: name(prev.exam_code), pct: prev.pct } : null,
    attendance: a, class_teacher: classTeacher(c, sec)?.teacher ?? null, remark: remarks[`${adm}|${exam}`] ?? null,
    remark_editable: isClassTeacher(c, sec), pass_pct: meta.pass_pct, school: c.me.school };
}

function setRemark(c: Ctx, adm: string, body: Dict) {
  ensureStaff(c);
  const d = detail(c, adm);
  if (!d || !c.u.visible.includes(adm)) throw new ApiError(404, "Student not found");
  if (!isClassTeacher(c, d.student.section_id)) throw new ApiError(403, "Only the class teacher or the principal can write the remark");
  const text = String(body.remark ?? "").trim();
  if (text.length > 600) throw new ApiError(422, "Keep the remark under 600 characters");
  const remarks = (c.shared["/remarks"] ??= {});
  if (text) remarks[`${adm}|${body.exam_code}`] = text; else delete remarks[`${adm}|${body.exam_code}`];
  return { ok: true };
}

/* ------------------------------------------------------------------ students, set-up and sign-ins */
function saveStudent(c: Ctx, body: Dict, adm: string | null) {
  ensureAdmin(c);
  const meta = adminMeta(c);
  const sec = meta.sections.find((s: Dict) => s.section_id === body.section_id);
  if (!sec) throw new ApiError(422, "Choose a class");
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw new ApiError(422, "Name is required");
  const id = adm ?? String(body.admission_no ?? "").trim();
  if (!adm && detail(c, id)) throw new ApiError(409, `Admission number ${id} is already in use`);
  if (adm && !detail(c, adm)) throw new ApiError(404, "Student not found");
  let roll = (body.roll_no ?? "").toString().trim() || null;
  const others = roster(c, sec.section_id).filter((s) => s.admission_no !== id);
  if (!adm && !roll) roll = String(Math.max(0, ...others.map((s) => Number(s.roll_no) || 0)) + 1);
  const clash = roll && body.status !== "left" ? others.find((s) => s.roll_no === roll) : null;
  if (clash) throw new ApiError(409, `Roll number ${roll} in ${sec.section_id} belongs to ${clash.name}`);
  const student = { admission_no: id, roll_no: roll, name, section_id: sec.section_id, stream: sec.stream, status: body.status ?? "active" };
  if (adm) Object.assign(detail(c, adm).student, student);
  else {
    c.shared[`/students/${id}`] = { student, section_size: others.length + 1, exams: [], marks: [], trends: [],
      teachers: meta.assignments.filter((a: Dict) => a.section_id === sec.section_id)
        .map((a: Dict) => ({ subject_code: a.subject_code, subject_name: subjectName(c, a.subject_code), staff_code: a.staff_code, teacher: teacherName(c, a.staff_code) })) };
    c.shared[`/students/${id}/edits`] = [];
  }
  for (const x of Object.values(c.users) as Dict[]) {
    const list = x.routes["/students"];
    if (!list) continue;
    const sees = x.me.role === "admin" || (x.me.assignments ?? []).some((a: Dict) => a.section_id === sec.section_id);
    const i = list.findIndex((s: Dict) => s.admission_no === id);
    if (i >= 0) list[i] = { ...list[i], ...student };
    else if (sees) list.push({ ...student });
    if (sees && !x.visible.includes(id)) x.visible.push(id);
  }
  return student;
}

const school = (c: Ctx) => (Object.values(c.users).find((x: any) => x.routes["/school"]) as Dict).routes["/school"];

function setClassTeacher(c: Ctx, body: Dict) {
  ensureAdmin(c);
  const { section_id: sec, staff_code: code } = body;
  for (const m of allMetas(c)) {
    if (!m.class_teachers) continue;
    m.class_teachers = m.class_teachers.filter((x: Dict) => x.section_id !== sec);
    if (code) m.class_teachers.push({ section_id: sec, staff_code: code, teacher: teacherName(c, code) });
    m.class_teachers.sort((a: Dict, b: Dict) => a.section_id.localeCompare(b.section_id));
  }
  const s = school(c).sections.find((x: Dict) => x.section_id === sec);
  if (s) s.class_teacher = code || null;
  for (const x of Object.values(c.users) as Dict[])
    if (x.me.role === "teacher") {
      const mine = x.me.assignments?.[0]?.staff_code === code;
      x.me.class_of = [...(x.me.class_of ?? []).filter((y: string) => y !== sec), ...(mine ? [sec] : [])].sort();
    }
  return { ok: true };
}

function setAssignment(c: Ctx, body: Dict) {
  ensureAdmin(c);
  const { section_id: sec, subject_code: subj, staff_code: code } = body;
  const m = adminMeta(c);
  for (const meta of allMetas(c).filter((x) => x.assignments)) {
    const a = meta.assignments.find((x: Dict) => x.section_id === sec && x.subject_code === subj);
    if (a) { a.staff_code = code; a.teacher = teacherName(c, code); }
    else if (meta === m) meta.assignments.push({ section_id: sec, subject_code: subj, staff_code: code, teacher: teacherName(c, code) });
  }
  const s = school(c);
  const row = s.sections.find((x: Dict) => x.section_id === sec)?.teachers.find((t: Dict) => t.subject_code === subj);
  if (row) { row.staff_code = code; row.teacher = teacherName(c, code); }
  for (const t of s.teachers) t.classes = t.classes.filter((x: Dict) => !(x.section_id === sec && x.subject_code === subj));
  const t = s.teachers.find((x: Dict) => x.staff_code === code);
  if (t) t.classes.push({ section_id: sec, subject_code: subj, subject_name: subjectName(c, subj) });
  for (const x of s.teachers) x.subjects = Array.from(new Set(x.classes.map((y: Dict) => y.subject_name))).sort();
  for (const d of allStudents(c).filter((d) => d.student.section_id === sec)) {
    const r = (d.teachers ?? []).find((y: Dict) => y.subject_code === subj);
    if (r) { r.staff_code = code; r.teacher = teacherName(c, code); }
  }
  return { ok: true };
}

const usersList = (c: Ctx): Dict[] => (Object.values(c.users).find((x: any) => x.routes["/manage/users"]) as Dict).routes["/manage/users"];
const tempPassword = () => `${["mango", "river", "lotus", "tiger", "cloud", "pearl", "maple", "coral"][Math.floor(Math.random() * 8)]}-${1000 + Math.floor(Math.random() * 9000)}`;
const childRow = (c: Ctx, adm: string) => ({ admission_no: adm, relation: "parent", name: detail(c, adm)?.student.name ?? null, section_id: detail(c, adm)?.student.section_id ?? null });

function addUser(c: Ctx, body: Dict) {
  ensureAdmin(c);
  const list = usersList(c);
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw new ApiError(422, "Name is required");
  if (!["admin", "teacher", "parent"].includes(body.role)) throw new ApiError(422, "Role must be admin, teacher or parent");
  let username = String(body.username ?? "").trim().toLowerCase();
  if (username && !/^[a-z0-9._-]{3,32}$/.test(username)) throw new ApiError(422, "Username needs 3 to 32 letters, digits, dots, dashes or underscores");
  if (!username) {
    const parts = name.toLowerCase().split(/[\s.]+/).filter((p) => p && !["mr", "mrs", "ms", "dr"].includes(p));
    const base = (parts[parts.length - 1] ?? "user").replace(/[^a-z0-9]/g, "") || "user";
    username = base; let n = 1;
    while (list.some((u) => u.username === username) || c.users[username]) username = `${base}${++n}`;
  }
  if (list.some((u) => u.username === username) || c.users[username]) throw new ApiError(409, `The username ${username} is taken`);
  let staff_code: string | null = null;
  if (body.role === "teacher") {
    if (body.staff_code) {
      if (!staff(c).some((t) => t.staff_code === body.staff_code)) throw new ApiError(404, "Teacher not found in the staff list");
      if (list.some((u) => u.staff_code === body.staff_code && u.active)) throw new ApiError(409, "That teacher already has a sign-in");
      staff_code = body.staff_code;
    } else {
      const n = Math.max(...staff(c).map((t) => Number(String(t.staff_code).replace(/\D/g, "")) || 0)) + 1;
      staff_code = `T${String(n).padStart(3, "0")}`;
      for (const m of allMetas(c)) if (m.teachers) m.teachers.push({ staff_code, name, email: null, active: true });
      school(c).teachers.push({ staff_code, teacher: name, username, classes: [], subjects: [] });
    }
    const t = school(c).teachers.find((x: Dict) => x.staff_code === staff_code);
    if (t) t.username = username;
  }
  const kids: string[] = Array.from(new Set(body.role === "parent" ? body.children ?? [] : []));
  const missing = kids.filter((k) => !detail(c, k));
  if (missing.length) throw new ApiError(404, `No student with admission number ${missing.join(", ")}`);
  const user = { id: Math.max(...list.map((u) => u.id)) + 1, username, name, role: body.role,
    title: body.title || (body.role === "teacher" ? "Teacher" : body.role === "parent" ? "Parent" : "Principal"), staff_code, active: true,
    ...(body.role === "parent" ? { children: kids.map((k) => childRow(c, k)) } : {}) };
  list.push(user);
  if (body.role === "parent") school(c).parents.push({ name, username, wards: user.children!.map((k: Dict) => ({ ...k })) });
  return { user, temporary_password: tempPassword() };
}

function userById(c: Ctx, id: number) {
  const u = usersList(c).find((x) => x.id === id);
  if (!u) throw new ApiError(404, "Sign-in not found");
  return u;
}

function syncParent(c: Ctx, u: Dict) {
  const p = school(c).parents.find((x: Dict) => x.username === u.username);
  if (p) p.wards = (u.children ?? []).map((k: Dict) => ({ ...k }));
}

/* ------------------------------------------------------------------ router */
export function opsApi(c: Ctx, path: string, opts: { method?: string; body?: any }): { hit: true; value: any } | null {
  const method = opts.method ?? "GET";
  const [base, query = ""] = path.split("?");
  const q = new URLSearchParams(query);
  const body = opts.body ?? {};
  const ok = (value: any) => ({ hit: true as const, value });
  if (base === "/attendance" && method === "GET") return ok(overview(c, q));
  if (base === "/register" && method === "GET") { ensureStaff(c); return ok(register(c, q.get("section") ?? "", q.get("day") || todayIso())); }
  if (base === "/register" && method === "PUT") { ensureStaff(c); return ok(saveRegister(c, body)); }
  if (base === "/mark-sheet" && method === "GET") return ok(markSheet(c, q));
  if (base === "/mark-sheet" && method === "PUT") return ok(saveSheet(c, body));
  if (base === "/exams") return ok(examsList(c));
  if (base === "/manage/exams" && method === "POST") return ok(createExam(c, body));
  const rc = base.match(/^\/students\/([^/]+)\/(report|remark)$/);
  if (rc && rc[2] === "report") return ok(reportCard(c, rc[1], q));
  if (rc && rc[2] === "remark" && method === "PUT") return ok(setRemark(c, rc[1], body));
  if (base === "/manage/students" && method === "POST") return ok(saveStudent(c, body, null));
  const ms = base.match(/^\/manage\/students\/([^/]+)$/);
  if (ms && method === "PUT") return ok(saveStudent(c, body, ms[1]));
  if (base === "/manage/class-teacher") return ok(setClassTeacher(c, body));
  if (base === "/manage/assignments") return ok(setAssignment(c, body));
  if (base === "/manage/users" && method === "POST") return ok(addUser(c, body));
  if (base === "/manage/users") { ensureAdmin(c); return ok(usersList(c)); }
  const mu = base.match(/^\/manage\/users\/(\d+)(?:\/(reset-password|children)(?:\/([^/]+))?)?$/);
  if (mu) {
    ensureAdmin(c);
    const u = userById(c, Number(mu[1]));
    if (!mu[2] && method === "PATCH") {
      if (body.active === false && u.username === c.me.username) throw new ApiError(409, "You can't switch off your own sign-in");
      if (body.name !== undefined) u.name = String(body.name).trim();
      if (body.title !== undefined) u.title = body.title || null;
      if (body.active !== undefined) u.active = !!body.active;
      return ok(u);
    }
    if (mu[2] === "reset-password") return ok({ username: u.username, temporary_password: tempPassword() });
    if (mu[2] === "children" && method === "POST") {
      if (u.role !== "parent") throw new ApiError(422, "Only parent sign-ins can be linked to students");
      if (!detail(c, body.admission_no)) throw new ApiError(404, `No student with admission number ${body.admission_no}`);
      if ((u.children ?? []).some((k: Dict) => k.admission_no === body.admission_no)) throw new ApiError(409, "Already linked");
      u.children = [...(u.children ?? []), childRow(c, body.admission_no)];
      syncParent(c, u);
      const live = c.users[u.username];
      if (live && !live.visible.includes(body.admission_no)) live.visible.push(body.admission_no);
      return ok(u);
    }
    if (mu[2] === "children" && method === "DELETE" && mu[3]) {
      if (!(u.children ?? []).some((k: Dict) => k.admission_no === mu[3])) throw new ApiError(404, "Not linked");
      u.children = u.children.filter((k: Dict) => k.admission_no !== mu[3]);
      syncParent(c, u);
      const live = c.users[u.username];
      if (live) live.visible = live.visible.filter((a: string) => a !== mu[3]);
      return ok(u);
    }
  }
  return null;
}
