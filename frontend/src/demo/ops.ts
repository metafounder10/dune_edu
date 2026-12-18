// Preview mode: the day-to-day screens (marks entry, registers, report cards, sign-ins, set-up) worked out
// in the browser from the captured sample school. Changes live only in this tab, like the rest of the preview.
import { ApiError, todayIso } from "../api";
import { HOME, changes, initPlatform, record, who } from "./platform";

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
  const closed = taken ? null : closedReason(c, day);
  const can = isClassTeacher(c, sec) && day <= today && !closed;
  const mk = a.marked[sec]?.[day];
  return { section_id: sec, stream: s.stream, day, taken, marked_by: taken ? (mk?.[0] ?? ct?.teacher ?? null) : null,
    marked_at: taken ? (mk?.[1] ?? `${day}T03:40:00+00:00`) : null, class_teacher: ct?.teacher ?? null, editable: can, closed,
    why_not: can ? null : closed ? closed : day > today ? "This day is in the future" : "Only the class teacher or the principal can mark this register",
    students: students.map(({ _taken, ...x }) => x), ...summ(students.map((x) => x.status)) };
}

function saveRegister(c: Ctx, body: Dict) {
  const { section_id: sec, day, marks = {} } = body;
  if (!inScope(c, sec)) throw new ApiError(404, "Class not found");
  if (!isClassTeacher(c, sec)) throw new ApiError(403, "Only the class teacher or the principal can mark this register");
  if (day > todayIso()) throw new ApiError(422, "You can't mark attendance for a future day");
  const a = attendance(c);
  const shut = closedReason(c, day);
  if (shut && !a.marked[sec]?.[day]) throw new ApiError(422, `No school that day (${shut})`);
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
    closed: sections.some((s: Dict) => s.taken) ? null : closedReason(c, day),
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
    remark_editable: isClassTeacher(c, sec), pass_pct: meta.pass_pct, school: setupData(c)?.school.name ?? c.me.school, school_address: setupData(c)?.school.address ?? null };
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

/** Indian mobile: 10 digits starting 6-9, after dropping +91 / 91 / a leading 0 and any spaces or dashes. */
export const mobile = (raw: string): string | null => {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
};
export const usersList = (c: Ctx): Dict[] => (Object.values(c.users).find((x: any) => x.routes["/manage/users"]) as Dict).routes["/manage/users"];
const tempPassword = () => `${["mango", "river", "lotus", "tiger", "cloud", "pearl", "maple", "coral"][Math.floor(Math.random() * 8)]}-${1000 + Math.floor(Math.random() * 9000)}`;
const childRow = (c: Ctx, adm: string) => ({ admission_no: adm, relation: "parent", name: detail(c, adm)?.student.name ?? null, section_id: detail(c, adm)?.student.section_id ?? null });

function addUser(c: Ctx, body: Dict) {
  ensureAdmin(c);
  const list = usersList(c);
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw new ApiError(422, "Name is required");
  if (!["admin", "teacher", "parent"].includes(body.role)) throw new ApiError(422, "Role must be admin, teacher or parent");
  const taken = (n: string) => list.some((u) => u.username === n) || !!c.users[n];
  const free = (base: string) => { let n = base, i = 1; while (taken(n)) n = `${base}-${++i}`; return n; };
  let phone: string | null = null;
  if (body.phone) {
    phone = mobile(String(body.phone));
    if (!phone) throw new ApiError(422, "The mobile number should have 10 digits and start with 6, 7, 8 or 9");
    if (list.some((u) => u.phone === phone || u.username === phone)) throw new ApiError(409, `The mobile ${phone} already signs in. Link the child to that sign-in instead.`);
  }
  let username = String(body.username ?? "").trim().toLowerCase();
  if (username && !/^[a-z0-9._-]{3,32}$/.test(username)) throw new ApiError(422, "Username needs 3 to 32 letters, digits, dots, dashes or underscores");
  if (!username && body.role === "teacher" && body.staff_code) username = free(String(body.staff_code).toLowerCase());
  if (!username && body.role === "parent") username = free(phone ?? `p${String((body.children ?? [])[0] ?? "arent").toLowerCase()}`);
  if (!username) {
    const parts = name.toLowerCase().split(/[\s.]+/).map((p) => p.replace(/[^a-z0-9]/g, "")).filter((p) => p.length >= 3 && !["mrs"].includes(p));
    username = free(parts.sort((a, b) => b.length - a.length)[0] ?? "staff");
  }
  if (taken(username)) throw new ApiError(409, `The username ${username} is taken`);
  let staff_code: string | null = null;
  if (body.role === "teacher") {
    if (body.staff_code) {
      if (!staff(c).some((t) => t.staff_code === body.staff_code)) throw new ApiError(404, "Teacher not found in the staff list");
      if (list.some((u) => u.staff_code === body.staff_code && u.active)) throw new ApiError(409, "That teacher already has a sign-in");
      staff_code = body.staff_code;
    } else {
      const n = Math.max(...staff(c).map((t) => Number(String(t.staff_code).replace(/\D/g, "")) || 0)) + 1;
      staff_code = `T${String(n).padStart(3, "0")}`;
      if (!body.username) username = free(staff_code.toLowerCase());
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
    title: body.title || (body.role === "teacher" ? "Teacher" : body.role === "parent" ? "Parent" : "Principal"), staff_code, phone, active: true, last_login_at: null,
    ...(body.role === "parent" ? { children: kids.map((k) => childRow(c, k)) } : {}) };
  list.push(user);
  record(who(c.me), "signin.added", HOME, who(user), user.title);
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

/* ------------------------------------------------------------------ set-up (school, calendar, classes, imports, sign-ins) */
const setupData = (c: Ctx): Dict => c.shared["/setup-data"];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const isoDow = (day: string) => ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const WEEKDAY = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function closedReason(c: Ctx, day: string): string | null {
  const sd = setupData(c);
  if (!sd) return null;
  const h = sd.holidays.find((x: Dict) => x.day === day);
  if (h) return `Holiday: ${h.name}`;
  if (sd.school.year_start && day < sd.school.year_start) return "Before the school year starts";
  if (sd.school.year_end && day > sd.school.year_end) return "After the school year ends";
  if (!sd.school.working_days.includes(isoDow(day))) return `${WEEKDAY[isoDow(day)]} is not a working day`;
  return null;
}

function saveSchool(c: Ctx, body: Dict) {
  ensureAdmin(c);
  const name = String(body.name ?? "").trim();
  if (!name) throw new ApiError(422, "School name is required");
  if (body.year_start && body.year_end && body.year_end <= body.year_start) throw new ApiError(422, "The last school day must be after the first");
  const days = Array.from(new Set((body.working_days ?? []).map(Number).filter((d: number) => d >= 1 && d <= 7))).sort() as number[];
  if (!days.length) throw new ApiError(422, "Pick at least one working day");
  const email = String(body.email ?? "").trim() || null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError(422, "That email address doesn't look right");
  const sd = setupData(c);
  Object.assign(sd.school, { name, address: body.address || null, phone: body.phone || null, email, board: body.board || "Tamil Nadu State Board",
    year_start: body.year_start || null, year_end: body.year_end || null, working_days: days });
  for (const x of Object.values(c.users) as Dict[]) x.me.school = name;
  c.me.school = name;
  return { ...sd.school };
}

function calendarOut(c: Ctx) {
  const sd = setupData(c);
  const today = todayIso();
  return { working_days: sd.school.working_days, year_start: sd.school.year_start, year_end: sd.school.year_end,
    holidays: [...sd.holidays].sort((a: Dict, b: Dict) => a.day.localeCompare(b.day)), today, today_closed: closedReason(c, today) };
}

function addHolidays(c: Ctx, body: Dict) {
  ensureAdmin(c);
  const name = String(body.name ?? "").trim();
  if (!name) throw new ApiError(422, "Give the holiday a name");
  const start = body.start, end = body.end || body.start;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw new ApiError(422, "Pick a date");
  if (end < start) throw new ApiError(422, "The last day must be on or after the first");
  const days: string[] = [];
  for (let d = new Date(`${start}T00:00:00Z`); iso(d) <= end; d.setUTCDate(d.getUTCDate() + 1)) days.push(iso(d));
  if (days.length > 62) throw new ApiError(422, "A holiday can be at most 62 days long");
  const a = attendance(c);
  const taken = days.filter((d) => a.days.includes(d));
  if (taken.length) throw new ApiError(409, `Registers were already taken on ${taken.map((d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })).join(", ")}`);
  const sd = setupData(c);
  sd.holidays = [...sd.holidays.filter((h: Dict) => !days.includes(h.day)), ...days.map((day) => ({ day, name }))];
  return calendarOut(c).holidays;
}

function streams(c: Ctx): Dict[] { return setupData(c).streams; }

function classSubjects(c: Ctx) {
  const m = adminMeta(c);
  return school(c).sections.map((s: Dict) => {
    const st = streams(c).find((x) => x.stream === s.stream);
    const codes = Array.from(new Set([...(st?.subjects ?? []).map((x: Dict) => x.subject_code),
      ...m.assignments.filter((a: Dict) => a.section_id === s.section_id).map((a: Dict) => a.subject_code)]));
    return { section_id: s.section_id, grade: s.grade, stream: s.stream, subjects: codes.map((code) => {
      const a = m.assignments.find((x: Dict) => x.section_id === s.section_id && x.subject_code === code && x.staff_code);
      return { subject_code: code, subject_name: subjectName(c, code), staff_code: a?.staff_code ?? null, teacher: a ? teacherName(c, a.staff_code) : null };
    }) };
  }).sort((a: Dict, b: Dict) => a.section_id.localeCompare(b.section_id));
}

function addSection(c: Ctx, body: Dict) {
  ensureAdmin(c);
  const grade = Number(body.grade), letter = String(body.letter ?? "").trim().toUpperCase();
  if (![11, 12].includes(grade)) throw new ApiError(422, "The pilot covers Class 11 and 12");
  if (!/^[A-Z]$/.test(letter)) throw new ApiError(422, "Use one letter for the section, like A or E");
  const st = streams(c).find((x) => x.stream === body.stream);
  if (!st) throw new ApiError(422, "Pick a group");
  const id = `${grade}-${letter}`;
  if (school(c).sections.some((s: Dict) => s.section_id === id)) throw new ApiError(409, `Class ${id} already exists`);
  for (const m of allMetas(c)) {
    if (m.subjects) for (const sb of st.subjects) if (!m.subjects.some((x: Dict) => x.subject_code === sb.subject_code)) m.subjects.push({ ...sb });
  }
  for (const x of Object.values(c.users) as Dict[]) if (x.me.role === "admin") {
    const m = x.routes["/meta"];
    m.sections.push({ section_id: id, grade, stream: st.stream });
    m.sections.sort((a: Dict, b: Dict) => a.section_id.localeCompare(b.section_id));
  }
  school(c).sections.push({ section_id: id, grade, stream: st.stream, students: 0, class_teacher: null,
    teachers: st.subjects.map((sb: Dict) => ({ subject_code: sb.subject_code, subject_name: sb.name, staff_code: null, teacher: null })) });
  school(c).sections.sort((a: Dict, b: Dict) => a.section_id.localeCompare(b.section_id));
  return { section_id: id, grade, stream: st.stream };
}

function removeSection(c: Ctx, id: string) {
  ensureAdmin(c);
  const s = school(c).sections.find((x: Dict) => x.section_id === id);
  if (!s) throw new ApiError(404, "Class not found");
  if (allStudents(c).some((d) => d.student.section_id === id)) throw new ApiError(409, `Class ${id} has students. Move them to another class first.`);
  const a = attendance(c);
  if (a.marked[id] && Object.keys(a.marked[id]).length) throw new ApiError(409, `Registers were taken for ${id}, so it can't be removed`);
  school(c).sections = school(c).sections.filter((x: Dict) => x.section_id !== id);
  for (const m of allMetas(c)) {
    if (m.sections) m.sections = m.sections.filter((x: Dict) => x.section_id !== id);
    if (m.assignments) m.assignments = m.assignments.filter((x: Dict) => x.section_id !== id);
    if (m.class_teachers) m.class_teachers = m.class_teachers.filter((x: Dict) => x.section_id !== id);
  }
  return { ok: true };
}

/* imports: the preview reads CSV in the browser and runs the same checks the installed app runs */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
const ROMAN: Record<string, string> = { XII: "12", XI: "11", X: "10" };
/** '12A', 'XII-A', 'xi a', '11 / b' -> '12-A' style; anything else comes back cleaned so the error can quote it. */
const sectionOf = (raw: string) => {
  const t = String(raw ?? "").toUpperCase().trim();
  const m = t.match(/^(?:STD\s*)?(XII|XI|X|\d{1,2})\s*[-/ ._]*\s*(?:SEC\s*)?([A-Z])\s*$/);
  return m ? `${ROMAN[m[1]] ?? Number(m[1])}-${m[2]}` : t.replace(/\s+/g, "");
};
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, "");
const ALIASES: Record<string, string[]> = {
  admission_no: ["admissionno", "admissionnumber", "admno", "admnno", "adm", "admission", "studentadmissionno"],
  name: ["name", "studentname", "nameofthestudent", "student", "studentsname"],
  section: ["section", "class", "classsection", "std", "standard", "div", "division"],
  roll_no: ["rollno", "rollnumber", "roll"],
  staff_code: ["staffcode", "staffid", "teachercode", "teacherid", "empid", "employeeid", "empcode"],
  teacher_name: ["teachername", "teacher", "staffname", "nameoftheteacher"],
  email: ["email", "emailid", "mail"],
  subject: ["subject", "subjectname", "paper"],
  parent_name: ["parentname", "parent", "guardian", "guardianname", "fathername", "mothername", "parentguardianname"],
  relation: ["relation", "relationship"],
  phone: ["phone", "mobile", "mobileno", "phoneno", "contact", "contactno"],
};
const NEED: Record<string, string[]> = {
  students: ["admission_no", "name", "section"], teachers: ["staff_code", "teacher_name"],
  "subject-teachers": ["staff_code", "section", "subject"], parents: ["parent_name", "admission_no"],
};
const LABEL: Record<string, string> = { admission_no: "admission number", name: "student name", section: "class", staff_code: "staff code",
  teacher_name: "teacher name", subject: "subject", parent_name: "parent name" };

async function importList(c: Ctx, kind: string, body: any) {
  ensureAdmin(c);
  if (!NEED[kind]) throw new ApiError(404, "Pick students, teachers, subject-teachers or parents");
  const file: File | null = body?.get?.("file") ?? null;
  const check = String(body?.get?.("check") ?? "true") !== "false";
  if (!file) throw new ApiError(422, "Choose a file");
  if (!/\.(csv|txt)$/i.test(file.name)) throw new ApiError(422, "The preview reads CSV files only. The installed app also reads Excel (.xlsx).");
  const text: string = typeof (file as any).text === "function" ? await file.text()
    : await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsText(file); });
  const cells = parseCsv(text);
  let hi = -1, cols: Record<string, number> = {};
  for (let i = 0; i < Math.min(cells.length, 15) && hi < 0; i++) {
    const found: Record<string, number> = {};
    cells[i].forEach((h, j) => { for (const [canon, names] of Object.entries(ALIASES)) if (names.includes(norm(h)) && !(canon in found)) found[canon] = j; });
    if (kind === "teachers" && found.name !== undefined && found.teacher_name === undefined) found.teacher_name = found.name;
    if (NEED[kind].every((k) => k in found)) { hi = i; cols = found; }
  }
  if (hi < 0) throw new ApiError(422, `Missing required column(s): ${NEED[kind].map((k) => LABEL[k]).join(", ")}`);
  const recs = cells.slice(hi + 1).map((r, n) => ({ row: hi + n + 2, v: Object.fromEntries(Object.entries(cols).map(([k, j]) => [k, (r[j] ?? "").trim()])) as Dict }));
  const rows: Dict[] = [];
  const issue = (row: number, status: string, level: string, message: string) => {
    let r = rows.find((x) => x.row === row);
    if (!r) rows.push(r = { row, status, issues: [] });
    if (status === "rejected") r.status = "rejected";
    r.issues.push({ level, message });
  };
  const apply: (() => void)[] = [];
  const secs = school(c).sections;
  let parentsOut: Dict | null = null;
  if (kind === "students") {
    const seen = new Map<string, string>();
    for (const { row, v } of recs) {
      const errs: string[] = [];
      if (!v.admission_no) errs.push("Admission number is blank");
      if (!v.name) errs.push("Student name is blank");
      const sec = sectionOf(v.section);
      const grade = Number(sec.split("-")[0]);
      if (!v.section) errs.push("Class is blank");
      else if (![11, 12].includes(grade)) errs.push(`Class ${v.section} is outside Class 11 and 12`);
      else if (!secs.some((s: Dict) => s.section_id === sec)) errs.push(`Class ${sec} is not set up yet. Add it on the Classes tab first.`);
      const prev = v.admission_no ? seen.get(v.admission_no) : undefined;
      if (prev !== undefined && prev === `${v.name}|${sec}`) { issue(row, "skipped", "info", "Same row twice in this file"); continue; }
      if (prev !== undefined) errs.push("Same admission number twice in this file with different details");
      if (errs.length) { errs.forEach((e) => issue(row, "rejected", "error", e)); continue; }
      seen.set(v.admission_no, `${v.name}|${sec}`);
      const old = detail(c, v.admission_no)?.student;
      if (old && old.name !== v.name) issue(row, "warned", "warning", `Name changed from '${old.name}' to '${v.name}'`);
      if (old && old.section_id !== sec) issue(row, "warned", "warning", `Moves from ${old.section_id} to ${sec}`);
      let roll: string | null = v.roll_no || null;
      const clash = roll ? roster(c, sec).find((s) => s.roll_no === roll && s.admission_no !== v.admission_no) : null;
      if (clash) { issue(row, "warned", "warning", `Roll number ${roll} in ${sec} belongs to ${clash.name}; a new one will be given`); roll = null; }
      apply.push(() => saveStudent(c, { admission_no: v.admission_no, name: v.name, section_id: sec, roll_no: roll ?? (old?.section_id === sec ? old.roll_no : null), status: "active" }, old ? v.admission_no : null));
    }
  } else if (kind === "teachers") {
    const seenT = new Map<string, string>();
    for (const { row, v } of recs) {
      const errs: string[] = [];
      v.staff_code = String(v.staff_code ?? "").toUpperCase();
      if (!v.staff_code) errs.push("Staff code is blank");
      if (!v.teacher_name) errs.push("Teacher name is blank");
      const was = v.staff_code ? seenT.get(v.staff_code) : undefined;
      if (was !== undefined && was === v.teacher_name) { issue(row, "skipped", "info", "Same row twice in this file"); continue; }
      if (was !== undefined) errs.push("Same staff code twice in this file with different names");
      if (errs.length) { errs.forEach((e) => issue(row, "rejected", "error", e)); continue; }
      seenT.set(v.staff_code, v.teacher_name);
      if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) { issue(row, "warned", "warning", `Email '${v.email}' doesn't look right and will be left blank`); v.email = ""; }
      const old = staff(c).find((t) => t.staff_code === v.staff_code);
      if (old && old.name !== v.teacher_name) issue(row, "warned", "warning", `Name changed from '${old.name}' to '${v.teacher_name}'`);
      apply.push(() => {
        if (old) { for (const m of allMetas(c)) for (const t of m.teachers ?? []) if (t.staff_code === v.staff_code) t.name = v.teacher_name; return; }
        for (const m of allMetas(c)) if (m.teachers) m.teachers.push({ staff_code: v.staff_code, name: v.teacher_name, email: v.email || null, active: true });
        school(c).teachers.push({ staff_code: v.staff_code, teacher: v.teacher_name, username: null, classes: [], subjects: [] });
      });
    }
  } else if (kind === "subject-teachers") {
    for (const { row, v } of recs) {
      const sec = sectionOf(v.section);
      const s = secs.find((x: Dict) => x.section_id === sec);
      const st = s ? streams(c).find((x) => x.stream === s.stream) : null;
      const sb = st?.subjects.find((x: Dict) => norm(x.name) === norm(v.subject) || norm(x.subject_code) === norm(v.subject));
      const errs: string[] = [];
      if (!staff(c).some((t) => t.staff_code === v.staff_code)) errs.push(`No teacher with staff code ${v.staff_code || "(blank)"}`);
      if (!s) errs.push(`Class ${v.section || "(blank)"} is not set up`);
      else if (!sb) errs.push(`${v.subject || "(blank)"} is not a subject of ${sec} (${s.stream})`);
      if (errs.length) { errs.forEach((e) => issue(row, "rejected", "error", e)); continue; }
      const cur = s.teachers.find((t: Dict) => t.subject_code === sb.subject_code);
      if (cur?.staff_code && cur.staff_code !== v.staff_code) issue(row, "warned", "warning", `${sb.name} in ${sec} moves from ${cur.teacher} to ${teacherName(c, v.staff_code)}`);
      apply.push(() => setAssignment(c, { section_id: sec, subject_code: sb.subject_code, staff_code: v.staff_code }));
    }
  } else {
    const users = usersList(c);
    const linked = new Set(users.filter((u) => u.role === "parent").flatMap((u) => (u.children ?? []).map((k: Dict) => `${u.name.toLowerCase()}|${k.admission_no}`)));
    const byPhone = new Map(users.filter((u) => u.role === "parent" && u.phone).map((u) => [u.phone, u]));
    const groups = new Map<string, Dict>();
    for (const { row, v } of recs) {
      const name = String(v.parent_name ?? "").replace(/\s+/g, " ").trim();
      const st = v.admission_no ? detail(c, v.admission_no)?.student : null;
      const errs: string[] = [];
      if (!name) errs.push("Parent name is blank");
      if (!v.admission_no) errs.push("Admission number is blank");
      else if (!st) errs.push(`No student with admission number ${v.admission_no}`);
      else if (st.status === "left") errs.push(`${st.name} has left the school`);
      if (errs.length) { errs.forEach((e) => issue(row, "rejected", "error", e)); continue; }
      const ph = v.phone ? mobile(v.phone) : null;
      const existing = ph ? byPhone.get(ph) : null;
      if (existing && (existing.children ?? []).some((k: Dict) => k.admission_no === v.admission_no)) { issue(row, "skipped", "info", `${existing.name} already signs in for ${st.name}`); continue; }
      if (!ph && linked.has(`${name.toLowerCase()}|${v.admission_no}`)) { issue(row, "skipped", "info", `${name} already signs in for ${st.name}`); continue; }
      const key = ph ? `m|${ph}` : `n|${name.toLowerCase()}`;
      const g = groups.get(key) ?? { name, phone: ph, existing, children: [] as Dict[], username: existing?.username ?? (ph ?? `p${v.admission_no.toLowerCase()}`) };
      if (g.children.some((k: Dict) => k.admission_no === v.admission_no)) { issue(row, "skipped", "info", "Same child listed twice"); continue; }
      groups.set(key, g);
      if (v.phone && !ph) issue(row, "warned", "warning", `Mobile '${v.phone}' doesn't look right; their username will be p${v.admission_no.toLowerCase()} instead`);
      if (ph && g.name.toLowerCase() !== name.toLowerCase()) issue(row, "warned", "warning", `Same mobile as ${g.name}; ${name} will share that one sign-in`);
      g.children.push({ admission_no: v.admission_no, name: st.name, section_id: st.section_id });
    }
    const fresh = [...groups.values()].filter((g) => !g.existing);
    parentsOut = { parents: fresh.length, children_added: [...groups.values()].filter((g) => g.existing).reduce((n, g) => n + g.children.length, 0),
      preview: [...groups.values()].slice(0, 8).map((g) => ({ name: g.name, username: g.username, children: g.children })) };
    apply.push(() => {
      for (const g of groups.values()) if (g.existing) {
        for (const k of g.children) {
          g.existing.children = [...(g.existing.children ?? []), childRow(c, k.admission_no)];
          const live = c.users[g.existing.username];
          if (live && !live.visible.includes(k.admission_no)) live.visible.push(k.admission_no);
        }
        syncParent(c, g.existing);
      }
      parentsOut!.slips = fresh.map((g) => {
        const r = addUser(c, { role: "parent", name: g.name, phone: g.phone, children: g.children.map((k: Dict) => k.admission_no) });
        setupData(c).never_signed_in.push(r.user.username);
        return { name: g.name, role: "parent", username: r.user.username, password: r.temporary_password,
          detail: g.children.map((k: Dict) => `${k.name} (${k.section_id})`).join(", "), section_id: g.children[0]?.section_id ?? null };
      });
    });
  }
  rows.sort((a, b) => a.row - b.row);
  const rejected = rows.filter((r) => r.status === "rejected").length;
  const warned = rows.filter((r) => r.status === "warned").length;
  const skipped = rows.filter((r) => r.status === "skipped").length;
  const okRows = recs.length - rejected - warned - skipped;
  const usable = kind === "parents" ? parentsOut!.parents + parentsOut!.children_added : okRows + warned;
  const status = !usable ? "rejected" : rejected ? "partial" : "accepted";
  const out: Dict = { batch_id: null, dataset: kind, filename: file.name, rows_total: recs.length, rows_ok: okRows, rows_warned: warned,
    rows_rejected: rejected, rows_skipped: skipped, file_issues: [], rows, ...(kind === "parents" ? { parents: parentsOut!.parents, children_added: parentsOut!.children_added } : {}) };
  if (check) return { ...out, status: `checked_${status}`, ...(kind === "parents" ? { preview: parentsOut!.preview } : {}) };
  if (usable) apply.forEach((f) => f());
  return { ...out, status, records_written: kind === "parents" ? parentsOut!.slips?.length ?? 0 : usable, ...(kind === "parents" ? { slips: parentsOut!.slips ?? [] } : {}) };
}

function signinGaps(c: Ctx) {
  ensureAdmin(c);
  const users = usersList(c);
  const have = new Set(users.filter((u) => u.role === "teacher" && u.active).map((u) => u.staff_code));
  const covered = new Set(users.filter((u) => u.role === "parent" && u.active).flatMap((u) => (u.children ?? []).map((k: Dict) => k.admission_no)));
  const studs = allStudents(c).map((d) => d.student).filter((s) => s.status !== "left");
  const never = new Set(setupData(c).never_signed_in);
  return { teachers_without: staff(c).filter((t) => t.active !== false && !have.has(t.staff_code)),
    students_without_parent: studs.filter((s) => !covered.has(s.admission_no)).length, students: studs.length,
    never_signed_in: users.filter((u) => u.active && never.has(u.username)).map((u) => ({ name: u.name, username: u.username, role: u.role })) };
}

function teacherSignins(c: Ctx, body: Dict) {
  const gaps = new Map(signinGaps(c).teachers_without.map((t) => [t.staff_code, t]));
  const pick = (body.staff_codes ?? [...gaps.keys()]).filter((k: string) => gaps.has(k));
  return { slips: pick.map((code: string) => {
    const t = gaps.get(code)!;
    const r = addUser(c, { role: "teacher", name: t.name, staff_code: code });
    setupData(c).never_signed_in.push(r.user.username);
    const classes = Array.from(new Set(adminMeta(c).assignments.filter((a: Dict) => a.staff_code === code).map((a: Dict) => a.section_id))).sort();
    return { name: t.name, role: "teacher", username: r.user.username, password: r.temporary_password, detail: classes.join(", ") || "No classes yet", section_id: null };
  }) };
}

function readiness(c: Ctx) {
  ensureAdmin(c);
  const sd = setupData(c);
  const cls = classSubjects(c);
  const studs = allStudents(c).map((d) => d.student).filter((s) => s.status === "active");
  const g = signinGaps(c);
  const today = todayIso();
  const cts = new Set(adminMeta(c).class_teachers.map((x: Dict) => x.section_id));
  return { school: { name: sd.school.name, dates: !!(sd.school.year_start && sd.school.year_end), working_days: sd.school.working_days },
    classes: cls.length, classes_empty: cls.filter((s: Dict) => !studs.some((x) => x.section_id === s.section_id)).map((s: Dict) => s.section_id),
    students: studs.length, teachers: staff(c).filter((t) => t.active !== false).length,
    subject_slots: cls.reduce((n: number, s: Dict) => n + s.subjects.length, 0),
    subject_slots_open: cls.flatMap((s: Dict) => s.subjects.filter((x: Dict) => !x.staff_code).map((x: Dict) => `${s.section_id} ${x.subject_name}`)),
    class_teachers_missing: cls.filter((s: Dict) => !cts.has(s.section_id)).map((s: Dict) => s.section_id),
    exams: adminMeta(c).exams.length, holidays_ahead: sd.holidays.filter((h: Dict) => h.day >= today).length,
    signins: { admins: usersList(c).filter((u) => u.role === "admin" && u.active).length, teachers_without: g.teachers_without.length,
      students_without_parent: g.students_without_parent, never_signed_in: g.never_signed_in.length } };
}

function setupRoutes(c: Ctx, base: string, method: string, body: any): { hit: true; value: any } | null {
  const ok = (value: any) => ({ hit: true as const, value });
  if (!setupData(c)) return null;
  if (base === "/setup/school" && method === "GET") return ok({ ...setupData(c).school });
  if (base === "/setup/school" && method === "PUT") return ok(saveSchool(c, body));
  if (base === "/calendar") { ensureStaff(c); return ok(calendarOut(c)); }
  if (base === "/setup/holidays" && method === "POST") return ok(addHolidays(c, body));
  const hd = base.match(/^\/setup\/holidays\/(\d{4}-\d{2}-\d{2})$/);
  if (hd && method === "DELETE") { ensureAdmin(c); const sd = setupData(c); sd.holidays = sd.holidays.filter((h: Dict) => h.day !== hd[1]); return ok(calendarOut(c).holidays); }
  if (base === "/setup/classes" && method === "GET") { ensureAdmin(c); return ok({ classes: classSubjects(c), streams: streams(c) }); }
  if (base === "/setup/classes" && method === "POST") return ok(addSection(c, body));
  const sc = base.match(/^\/setup\/classes\/([^/]+)$/);
  if (sc && method === "DELETE") return ok(removeSection(c, sc[1]));
  const im = base.match(/^\/setup\/import\/([a-z-]+)$/);
  if (im && method === "POST") return ok(importList(c, im[1], body));
  if (base === "/setup/signins" && method === "GET") return ok(signinGaps(c));
  if (base === "/setup/signins/teachers" && method === "POST") { ensureAdmin(c); return ok(teacherSignins(c, body)); }
  if (base === "/setup/readiness") return ok(readiness(c));
  return null;
}

/* ------------------------------------------------------------------ router */
export function opsApi(c: Ctx, path: string, opts: { method?: string; body?: any }): { hit: true; value: any } | null {
  const method = opts.method ?? "GET";
  const [base, query = ""] = path.split("?");
  const q = new URLSearchParams(query);
  const body = opts.body ?? {};
  const ok = (value: any) => ({ hit: true as const, value });
  if (base.startsWith("/setup") || base === "/calendar") return setupRoutes(c, base, method, opts.body);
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
  if (base === "/manage/changes") { ensureAdmin(c); initPlatform(c.shared["/setup-data"]?.school?.name ?? "Sample school"); return ok(changes(HOME, Math.min(Number(q.get("limit") || 200), 500))); }
  const mu = base.match(/^\/manage\/users\/(\d+)(?:\/(reset-password|children)(?:\/([^/]+))?)?$/);
  if (mu) {
    ensureAdmin(c);
    const u = userById(c, Number(mu[1]));
    if (!mu[2] && method === "PATCH") {
      if (body.active === false && u.username === c.me.username) throw new ApiError(409, "You can't switch off your own sign-in");
      const was = `${u.name}|${u.title}`;
      if (body.name !== undefined) u.name = String(body.name).trim();
      if (body.title !== undefined) u.title = body.title || null;
      if (`${u.name}|${u.title}` !== was) record(who(c.me), "signin.edited", HOME, who(u));
      if (body.active !== undefined && !!body.active !== u.active) {
        u.active = !!body.active;
        record(who(c.me), u.active ? "signin.on" : "signin.off", HOME, who(u));
      }
      return ok(u);
    }
    if (mu[2] === "reset-password") record(who(c.me), "signin.reset", HOME, who(u));
    if (mu[2] === "reset-password") return ok({ username: u.username, temporary_password: tempPassword() });
    if (mu[2] === "children" && method === "POST") {
      if (u.role !== "parent") throw new ApiError(422, "Only parent sign-ins can be linked to students");
      if (!detail(c, body.admission_no)) throw new ApiError(404, `No student with admission number ${body.admission_no}`);
      if ((u.children ?? []).some((k: Dict) => k.admission_no === body.admission_no)) throw new ApiError(409, "Already linked");
      u.children = [...(u.children ?? []), childRow(c, body.admission_no)];
      record(who(c.me), "child.linked", HOME, who(u), body.admission_no);
      syncParent(c, u);
      const live = c.users[u.username];
      if (live && !live.visible.includes(body.admission_no)) live.visible.push(body.admission_no);
      return ok(u);
    }
    if (mu[2] === "children" && method === "DELETE" && mu[3]) {
      if (!(u.children ?? []).some((k: Dict) => k.admission_no === mu[3])) throw new ApiError(404, "Not linked");
      u.children = u.children.filter((k: Dict) => k.admission_no !== mu[3]);
      record(who(c.me), "child.unlinked", HOME, who(u), mu[3]);
      syncParent(c, u);
      const live = c.users[u.username];
      if (live) live.visible = live.visible.filter((a: string) => a !== mu[3]);
      return ok(u);
    }
  }
  return null;
}
