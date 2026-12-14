import { ReactNode, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { api, DEMO, tokenStore } from "../api";
import { Card, ErrorBox, Kpi, Loading, PageHead } from "../components/ui";
import { metaBus } from "../meta";
import { useData } from "../useData";

type Tab = "checklist" | "school" | "calendar" | "classes" | "import" | "signins";
const TABS: [Tab, string][] = [["checklist", "Go-live checklist"], ["school", "School details"], ["calendar", "Calendar"],
  ["classes", "Classes and subjects"], ["import", "Import lists"], ["signins", "Sign-ins"]];
type Msg = { tone: "good" | "bad"; text: string } | null;
export interface Slip { name: string; role: string; username: string; password: string; detail: string; section_id: string | null }

const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [7, "Sun"]] as const;
const fmtDay = (d: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" }) : "–";

/** Everything the principal does once, before the school starts using Dune Edu. */
export default function SetupPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "checklist";
  const go = (t: Tab, extra: Record<string, string> = {}) => setParams({ tab: t, ...extra }, { replace: true });
  return (
    <>
      <PageHead title="Set up the school" sub="School details, calendar, classes, starting lists and sign-ins. Do these once before going live." />
      <div className="seg" style={{ marginBottom: 14, flexWrap: "wrap" }}>
        {TABS.map(([k, label]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => go(k)}>{label}</button>)}
      </div>
      {tab === "checklist" && <ChecklistTab go={go} />}
      {tab === "school" && <SchoolTab />}
      {tab === "calendar" && <CalendarTab />}
      {tab === "classes" && <ClassesTab />}
      {tab === "import" && <ImportTab initial={(params.get("kind") as Kind) || "teachers"} />}
      {tab === "signins" && <SignInsTab go={go} />}
    </>
  );
}

/* ------------------------------------------------------------------ checklist */
function ChecklistTab({ go }: { go: (t: Tab, extra?: Record<string, string>) => void }) {
  const r = useData<any>("/setup/readiness");
  if (r.error) return <ErrorBox msg={r.error} />;
  if (!r.data) return <Loading />;
  const d = r.data;
  const s = d.signins;
  const items: { done: boolean; optional?: boolean; title: string; detail: string; action: ReactNode }[] = [
    { done: !!d.school.name && d.school.dates, title: "School details and school year",
      detail: d.school.dates ? `${d.school.name}. Working days ${dayNames(d.school.working_days)}.` : "Add the first and last day of the school year.",
      action: <button className="btn" onClick={() => go("school")}>School details</button> },
    { done: d.holidays_ahead > 0, optional: true, title: "Holidays for the year",
      detail: d.holidays_ahead ? `${d.holidays_ahead} holiday${d.holidays_ahead === 1 ? "" : "s"} still to come. The register stays closed on those days.` : "No holidays added yet. Registers can be taken every working day.",
      action: <button className="btn" onClick={() => go("calendar")}>Calendar</button> },
    { done: d.classes > 0 && d.classes_empty.length === 0, title: "Classes and groups",
      detail: d.classes === 0 ? "No classes yet." : d.classes_empty.length ? `${d.classes} classes; ${d.classes_empty.join(", ")} ha${d.classes_empty.length === 1 ? "s" : "ve"} no students yet.` : `${d.classes} classes, each with its group's subjects.`,
      action: <button className="btn" onClick={() => go("classes")}>Classes</button> },
    { done: d.students > 0, title: "Student list",
      detail: d.students ? `${d.students} students on the roll.` : "Import the student list, or add students one by one.",
      action: <button className="btn" onClick={() => go("import", { kind: "students" })}>Import students</button> },
    { done: d.teachers > 0 && d.subject_slots_open.length === 0, title: "Teachers for every subject",
      detail: d.subject_slots_open.length ? `${d.subject_slots_open.length} of ${d.subject_slots} subjects have no teacher: ${short(d.subject_slots_open)}.` : `${d.teachers} teachers cover all ${d.subject_slots} subjects.`,
      action: <Link className="btn" to="/school?tab=classes">Assign teachers</Link> },
    { done: d.classes > 0 && d.class_teachers_missing.length === 0, title: "Class teachers",
      detail: d.class_teachers_missing.length ? `No class teacher yet for ${d.class_teachers_missing.join(", ")}. They take the daily register.` : "Every class has a class teacher to take the register.",
      action: <Link className="btn" to="/school?tab=classes">Class teachers</Link> },
    { done: d.exams > 0, title: "Exams for the year",
      detail: d.exams ? `${d.exams} exam${d.exams === 1 ? "" : "s"} set up for marks entry.` : "Add at least the first exam so teachers can enter marks.",
      action: <Link className="btn" to="/school?tab=exams">Exams</Link> },
    { done: s.teachers_without === 0 && d.teachers > 0, title: "Teacher sign-ins",
      detail: s.teachers_without ? `${s.teachers_without} teacher${s.teachers_without === 1 ? "" : "s"} can't sign in yet.` : "Every teacher has a sign-in.",
      action: <button className="btn" onClick={() => go("signins")}>Sign-ins</button> },
    { done: s.students_without_parent === 0 && d.students > 0, optional: true, title: "Parent sign-ins",
      detail: s.students_without_parent ? `${s.students_without_parent} of ${d.students} students have no parent sign-in yet.` : "Every student has a parent who can sign in.",
      action: <button className="btn" onClick={() => go("import", { kind: "parents" })}>Import parents</button> },
  ];
  const must = items.filter((i) => !i.optional);
  const done = must.filter((i) => i.done).length;
  return (
    <div className="grid g-wide">
      <Card title="Before going live" sub={done === must.length ? "Everything needed is in place. The school can start using Dune Edu." : `${done} of ${must.length} needed steps done`}
        right={<button className="btn link" onClick={r.reload}>Check again</button>}>
        <div className="progress" style={{ marginBottom: 14 }}><span style={{ width: `${(done * 100) / must.length}%` }} className={done === must.length ? "done" : ""} /></div>
        <div className="checklist">
          {items.map((i) => (
            <div key={i.title} className={`check-row ${i.done ? "ok" : i.optional ? "soft" : "todo"}`}>
              <span className="tick">{i.done ? "✓" : i.optional ? "–" : "!"}</span>
              <div><b>{i.title}</b>{i.optional && !i.done && <span className="chip gray" style={{ marginLeft: 6 }}>can wait</span>}<div className="muted small">{i.detail}</div></div>
              <div>{i.action}</div>
            </div>
          ))}
        </div>
      </Card>
      <div className="grid" style={{ alignContent: "start" }}>
        <Kpi label="Students" value={d.students} sub={`in ${d.classes} classes`} />
        <Kpi label="Teachers" value={d.teachers} sub={`${s.teachers_without} without a sign-in`} tone={s.teachers_without ? "warn" : undefined} />
        <Kpi label="Not signed in yet" value={s.never_signed_in} sub="people with a sign-in who haven't used it" />
        <Card title="On the first day" sub="A simple order that works">
          <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
            <li>Hand teachers their sign-in slips at the staff meeting.</li>
            <li>Class teachers take the morning register in the app.</li>
            <li>Send parent slips home with students, in a sealed envelope.</li>
            <li>Check this page at the end of the week to see who hasn't signed in.</li>
          </ol>
        </Card>
      </div>
    </div>
  );
}
const dayNames = (ds: number[]) => DAYS.filter(([n]) => ds.includes(n)).map(([, l]) => l).join(", ");
const short = (xs: string[]) => (xs.length > 4 ? `${xs.slice(0, 4).join(", ")} and ${xs.length - 4} more` : xs.join(", "));

/* ------------------------------------------------------------------ school details */
function SchoolTab() {
  const s = useData<any>("/setup/school");
  const [f, setF] = useState<any>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (s.data) setF({ ...s.data }); }, [s.data]);
  if (s.error) return <ErrorBox msg={s.error} />;
  if (!f) return <Loading />;
  const set = (k: string, v: any) => { setF({ ...f, [k]: v }); setMsg(null); };
  const toggle = (n: number) => set("working_days", f.working_days.includes(n) ? f.working_days.filter((x: number) => x !== n) : [...f.working_days, n].sort());
  const save = async () => {
    setBusy(true);
    try {
      const r = await api("/setup/school", { method: "PUT", body: f });
      setF({ ...r });
      setMsg({ tone: "good", text: "Saved. Report cards and the register use these details from now on." });
      metaBus.reload();
    } catch (e: any) {
      setMsg({ tone: "bad", text: e.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid g-wide">
      <Card title="School details" sub="Printed at the top of report cards and sign-in slips">
        <div className="form">
          <label>School name<input value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} /></label>
          <label>Address<input value={f.address ?? ""} onChange={(e) => set("address", e.target.value)} /></label>
          <div className="grid g2">
            <label>Office phone<input value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} /></label>
            <label>Office email<input value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} /></label>
          </div>
          <label>Board<input value={f.board ?? ""} onChange={(e) => set("board", e.target.value)} /></label>
        </div>
      </Card>
      <Card title="School year" sub={`Academic year ${f.academic_year}`}>
        <div className="form">
          <label>First school day<input type="date" value={f.year_start ?? ""} onChange={(e) => set("year_start", e.target.value || null)} /></label>
          <label>Last school day<input type="date" value={f.year_end ?? ""} onChange={(e) => set("year_end", e.target.value || null)} /></label>
          <label>Working days
            <span className="day-picks">{DAYS.map(([n, l]) => (
              <button key={n} type="button" className={f.working_days.includes(n) ? "on" : ""} onClick={() => toggle(n)}>{l}</button>))}</span>
          </label>
          <span className="muted small">The register can't be taken on other days, on holidays, or outside the school year.</span>
          {msg && <div className={msg.tone === "good" ? "okbox" : "error"}>{msg.text}</div>}
          <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save school details"}</button>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ calendar */
interface Holiday { day: string; name: string }
function groupHolidays(hs: Holiday[]) {
  const out: { start: string; end: string; name: string; days: string[] }[] = [];
  for (const h of [...hs].sort((a, b) => a.day.localeCompare(b.day))) {
    const last = out[out.length - 1];
    const next = last && new Date(Date.parse(`${last.end}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    if (last && last.name === h.name && next === h.day) { last.end = h.day; last.days.push(h.day); }
    else out.push({ start: h.day, end: h.day, name: h.name, days: [h.day] });
  }
  return out;
}

function CalendarTab() {
  const cal = useData<any>("/calendar");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  if (cal.error) return <ErrorBox msg={cal.error} />;
  if (!cal.data) return <Loading />;
  const c = cal.data;
  const groups = groupHolidays(c.holidays);
  const add = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api("/setup/holidays", { method: "POST", body: { start, end: end || null, name: name.trim() } });
      setMsg({ tone: "good", text: `${name.trim()} added. The register is closed ${end && end !== start ? `from ${fmtDay(start)} to ${fmtDay(end)}` : `on ${fmtDay(start)}`}.` });
      setStart(""); setEnd(""); setName("");
      cal.reload();
    } catch (e: any) {
      setMsg({ tone: "bad", text: e.message });
    } finally {
      setBusy(false);
    }
  };
  const remove = async (g: { name: string; days: string[] }) => {
    setMsg(null);
    try {
      for (const d of g.days) await api(`/setup/holidays/${d}`, { method: "DELETE" });
      setMsg({ tone: "good", text: `${g.name} removed. Those days are school days again.` });
      cal.reload();
    } catch (e: any) {
      setMsg({ tone: "bad", text: e.message });
    }
  };
  return (
    <div className="grid g-wide">
      <Card title="Holidays" sub={`School year ${fmtDay(c.year_start)} to ${fmtDay(c.year_end)} · working days ${dayNames(c.working_days)}`}>
        {c.today_closed && <div className="notice" style={{ marginBottom: 12 }}>No school today: {c.today_closed}.</div>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Holiday</th><th>When</th><th className="num">School days</th><th /></tr></thead>
            <tbody>
              {groups.length === 0 && <tr><td colSpan={4} className="muted">No holidays added yet.</td></tr>}
              {groups.map((g) => {
                const past = g.end < c.today;
                const wd = g.days.filter((d) => c.working_days.includes(((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1)).length;
                return (
                  <tr key={g.start} className={past ? "row-off" : ""}>
                    <td><b>{g.name}</b>{past && <span className="muted small"> · past</span>}</td>
                    <td>{g.start === g.end ? fmtDay(g.start, { weekday: "short", day: "numeric", month: "short" })
                      : `${fmtDay(g.start, { day: "numeric", month: "short" })} – ${fmtDay(g.end, { day: "numeric", month: "short" })}`}</td>
                    <td className="num">{wd}</td>
                    <td className="num">{!past && <button className="btn link" onClick={() => remove(g)}>Remove</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Add a holiday" sub="One day, or a range such as term holidays">
        <div className="form">
          <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pongal, or Quarterly holidays" /></label>
          <div className="grid g2">
            <label>From<input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label>To <span className="muted">(for a range)</span><input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></label>
          </div>
          {msg && <div className={msg.tone === "good" ? "okbox" : "error"}>{msg.text}</div>}
          <button className="btn primary" disabled={busy || !start || !name.trim()} onClick={add}>{busy ? "Adding…" : "Add holiday"}</button>
          <span className="muted small">A day that already has a register taken can't be made a holiday.</span>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ classes */
function ClassesTab() {
  const cls = useData<any>("/setup/classes");
  const [grade, setGrade] = useState("11");
  const [letter, setLetter] = useState("");
  const [stream, setStream] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  if (cls.error) return <ErrorBox msg={cls.error} />;
  if (!cls.data) return <Loading />;
  const { classes, streams } = cls.data;
  const picked = streams.find((s: any) => s.stream === stream);
  const done = (text: string) => { setMsg({ tone: "good", text }); cls.reload(); metaBus.reload(); };
  const add = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const id = `${grade}-${letter.trim().toUpperCase()}`;
      await api("/setup/classes", { body: { grade: Number(grade), letter: letter.trim().toUpperCase(), stream } });
      setLetter("");
      done(`Class ${id} (${stream}) added with its ${picked?.subjects.length ?? 6} subjects. Give it teachers next.`);
    } catch (e: any) {
      setMsg({ tone: "bad", text: e.message });
    } finally {
      setBusy(false);
    }
  };
  const remove = (id: string) => api(`/setup/classes/${id}`, { method: "DELETE" })
    .then(() => done(`Class ${id} removed.`)).catch((e) => setMsg({ tone: "bad", text: e.message }));
  return (
    <div className="grid g-wide">
      <Card title="Classes" sub="Each class follows its group's subjects. Teachers are given on School › Classes."
        right={<Link className="btn" to="/school?tab=classes">Assign teachers</Link>}>
        {msg && <div className={msg.tone === "good" ? "okbox" : "error"} style={{ marginBottom: 12 }}>{msg.text}</div>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Class</th><th>Group</th><th>Subjects and teachers</th><th /></tr></thead>
            <tbody>
              {classes.length === 0 && <tr><td colSpan={4} className="muted">No classes yet. Add the first one on the right.</td></tr>}
              {classes.map((c: any) => (
                <tr key={c.section_id}>
                  <td><b>{c.section_id}</b></td>
                  <td>{c.stream}</td>
                  <td><span className="chips">{c.subjects.map((s: any) => (
                    <span key={s.subject_code} className={`chip ${s.teacher ? "info" : "warn"}`} title={s.teacher ?? "No teacher yet"}>
                      {s.subject_name}{s.teacher ? "" : " · no teacher"}</span>))}</span></td>
                  <td className="num"><button className="btn link" onClick={() => remove(c.section_id)} title="Only a class with no students and no registers can be removed">Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Add a class" sub="Class 11 or 12, with a section letter and group">
        <div className="form">
          <div className="grid g2">
            <label>Class<select value={grade} onChange={(e) => setGrade(e.target.value)}><option value="11">11</option><option value="12">12</option></select></label>
            <label>Section<input value={letter} maxLength={1} onChange={(e) => setLetter(e.target.value.replace(/[^a-z]/gi, ""))} placeholder="e.g. E" /></label>
          </div>
          <label>Group<select value={stream} onChange={(e) => setStream(e.target.value)}>
            <option value="">Pick a group</option>
            {streams.map((s: any) => <option key={s.stream} value={s.stream}>{s.stream}</option>)}
          </select></label>
          {picked && <span className="chips">{picked.subjects.map((s: any) => <span key={s.subject_code} className="chip gray">{s.name}</span>)}</span>}
          {msg?.tone === "bad" && <div className="error">{msg.text}</div>}
          <button className="btn primary" disabled={busy || !letter || !stream} onClick={add}>{busy ? "Adding…" : `Add class ${grade}-${(letter || "?").toUpperCase()}`}</button>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ import */
type Kind = "students" | "teachers" | "subject-teachers" | "parents";
type Col = [name: string, required: boolean, note: string];
// Same columns as the Excel templates the server makes (backend app/setup.py TEMPLATES).
const KINDS: Record<Kind, { label: string; about: string; columns: Col[] }> = {
  teachers: { label: "Teachers", about: "The staff list. Each teacher's staff code becomes their username.", columns: [
    ["Staff Code", true, "The school's own code. Unique. It becomes their username."],
    ["Teacher Name", true, "As the school writes it. Tamil script is fine."],
    ["Email", false, "Optional."]] },
  students: { label: "Students", about: "One row per student, in classes already set up.", columns: [
    ["Admission No", true, "From the admission register. One row per student."],
    ["Student Name", true, "As the school writes it. Tamil script is fine."],
    ["Class", true, "A class already set up: 11-A, 11A or XI-A."],
    ["Roll No", false, "Optional."],
    ["Status", false, "Leave blank. Left or TC for a student who has left."]] },
  "subject-teachers": { label: "Subject teachers", about: "Who teaches which subject in which class.", columns: [
    ["Staff Code", true, "A teacher already in the teachers list."],
    ["Class", true, "A class already set up, written 11-A."],
    ["Subject", true, "One of that class's group subjects. Maths, Phy or Accts are fine."]] },
  parents: { label: "Parents", about: "One row per child. A parent with two children gets one sign-in for both.", columns: [
    ["Parent Name", true, "One row per child."],
    ["Admission No", true, "The child's admission number, as in the students list."],
    ["Relation", false, "Mother, Father or Guardian."],
    ["Mobile", false, "10 digits. It becomes their username; without one it is p + admission number."]] },
};

// Preview only: a small made-up file for each list, with the mistakes schools really make, so the check has
// something to show: blank cells, a class typed wrong, the same row twice, Tamil script, a short mobile number.
const SAMPLE_FILE: Record<Kind, string> = {
  teachers: "Staff Code,Teacher Name,Email\nT101,Mrs. A. Example,\nT102,,\nT103,திருமதி இ. எடுத்துக்காட்டு,not-an-email\nT101,Mrs. A. Example,\n",
  students: "Admission No,Student Name,Class,Roll No\n19101,S. Example One,11-A,\n19102,,11-A,\n19103,T. Example,11-Z,\n19104,U. Example,xi b,1\n19105,வ. எடுத்துக்காட்டு,11-B,2\n19104,U. Example,xi b,1\n",
  "subject-teachers": "Staff Code,Class,Subject\nT008,11-B,Mathematics\nT999,11-A,Chemistry\nT008,11-A,Accountancy\nT008,11-Q,Physics\n",
  parents: "Parent Name,Admission No,Relation,Mobile\nMrs. P. Example,15020,Mother,90000 00001\nP. Example,15021,Mother,+91 9000000001\nMr. Q. Example,99999,Father,\n,15022,,\nMr. R. Example,15023,Father,12345\n",
};

async function downloadTemplate(kind: Kind) {
  const t = tokenStore.get();
  const r = await fetch(`/api/setup/templates/${kind}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
  if (!r.ok) throw new Error("Could not make the template");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await r.blob());
  a.download = `${kind}-template.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function ColumnsGuide({ kind }: { kind: Kind }) {
  return (
    <div className="table-wrap" style={{ margin: "4px 0 12px" }}>
      <table>
        <thead><tr><th>Column</th><th>Needed?</th><th>What goes in it</th></tr></thead>
        <tbody>{KINDS[kind].columns.map(([n, req, note]) => (
          <tr key={n}><td><b>{n}</b></td><td>{req ? <span className="chip info">Yes</span> : <span className="muted">Optional</span>}</td><td className="small">{note}</td></tr>))}</tbody>
      </table>
    </div>
  );
}

function ImportTab({ initial }: { initial: Kind }) {
  const [kind, setKind] = useState<Kind>(initial);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<any>(null);
  const [saved, setSaved] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [slips, setSlips] = useState<Slip[] | null>(null);
  const reset = () => { setReport(null); setSaved(null); setErr(null); };
  const send = async (check: boolean, f = file) => {
    if (!f) return;
    setBusy(true);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("file", f, f.name);
      fd.append("check", check ? "true" : "false");
      const r = await api(`/setup/import/${kind}`, { method: "POST", body: fd });
      if (check) setReport(r);
      else { setSaved(r); setReport(null); metaBus.reload(); if (r.slips?.length) setSlips(r.slips); }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const k = KINDS[kind];
  const good = report ? report.rows_ok + report.rows_warned : 0;
  const what = kind === "parents" ? (n: number) => `${n} parent sign-in${n === 1 ? "" : "s"}` : (n: number) => `${n} row${n === 1 ? "" : "s"}`;
  return (
    <div className="grid g-wide">
      <Card title="Import a starting list" sub="Check the file first. Nothing is saved until you press Save.">
        <div className="seg" style={{ marginBottom: 12 }}>
          {(Object.keys(KINDS) as Kind[]).map((x) => <button key={x} className={kind === x ? "on" : ""} onClick={() => { setKind(x); setFile(null); reset(); }}>{KINDS[x].label}</button>)}
        </div>
        <p className="small" style={{ marginTop: 0 }}>{k.about} The first row of the file holds the column names.</p>
        <ColumnsGuide kind={kind} />
        <div className="form">
          <label>Excel or CSV file
            <input type="file" accept=".xlsx,.xlsm,.xls,.csv,.txt" onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset(); }} /></label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn primary" disabled={busy || !file} onClick={() => send(true)}>{busy && !report ? "Checking…" : "Check file"}</button>
            {!DEMO && <button className="btn" onClick={() => downloadTemplate(kind).catch((e) => setErr(e.message))}>Download Excel template</button>}
            {DEMO && <button className="btn" disabled={busy} onClick={() => {
              const f = new File([SAMPLE_FILE[kind]], `sample-${kind}.csv`, { type: "text/csv" });
              setFile(f); reset(); send(true, f);
            }}>Try a sample file</button>}
          </div>
          {err && <div className="error">{err}</div>}
        </div>
        {report && (
          <div style={{ marginTop: 16 }}>
            <div className="grid g4" style={{ marginBottom: 12 }}>
              <Kpi label="Rows read" value={report.rows_total} />
              <Kpi label="Ready" value={report.rows_ok} tone="good" />
              <Kpi label="With a warning" value={report.rows_warned} tone={report.rows_warned ? "warn" : undefined} />
              <Kpi label="Will be skipped" value={report.rows_rejected + (report.rows_skipped ?? 0)} tone={report.rows_rejected ? "warn" : undefined} />
            </div>
            {report.file_issues?.map((i: any, n: number) => <div key={n} className="notice" style={{ marginBottom: 8 }}>{i.message}</div>)}
            {report.rows.length > 0 && (
              <div className="table-wrap" style={{ maxHeight: 280, overflow: "auto", marginBottom: 12 }}>
                <table>
                  <thead><tr><th className="num">Row</th><th>What happens</th><th>Why</th></tr></thead>
                  <tbody>{report.rows.map((r: any) => (
                    <tr key={r.row}>
                      <td className="num">{r.row}</td>
                      <td><span className={`chip ${r.status === "rejected" ? "bad" : r.status === "warned" ? "warn" : "gray"}`}>
                        {r.status === "rejected" ? "Skipped, needs fixing" : r.status === "warned" ? "Saved, check this" : "Skipped"}</span></td>
                      <td className="small">{r.issues.map((i: any) => i.message).join("; ")}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            )}
            {report.preview?.length > 0 && (
              <div className="small" style={{ marginBottom: 12 }}><b>Parents who will get a sign-in</b>
                <ul style={{ margin: "6px 0", paddingLeft: 18 }}>{report.preview.map((p: any) => (
                  <li key={p.name}>{p.name} <span className="muted">(username <code>{p.username}</code>)</span>: {p.children.map((c: any) => `${c.name} (${c.section_id})`).join(", ")}</li>))}
                  {report.parents > report.preview.length && <li className="muted">and {report.parents - report.preview.length} more</li>}</ul></div>
            )}
            {good > 0
              ? <button className="btn primary" disabled={busy} onClick={() => send(false)}>{busy ? "Saving…" : `Save ${what(kind === "parents" ? report.parents : good)}`}</button>
              : report.rows_rejected === 0 && report.rows_skipped > 0
                ? <div className="okbox">Everything in this file is already saved. Nothing new to add.</div>
                : <div className="error">Nothing in this file can be saved. Fix the rows above and check it again.</div>}
            {report.rows_rejected > 0 && good > 0 && <span className="muted small" style={{ marginLeft: 10 }}>Rows that need fixing are left out. You can import them later.</span>}
          </div>
        )}
        {saved && (
          <div className="okbox" style={{ marginTop: 14 }}>
            Saved {what(kind === "parents" ? saved.records_written ?? 0 : saved.rows_ok + saved.rows_warned)} from {file?.name}.
            {saved.children_added > 0 && <> Also linked {saved.children_added} more child{saved.children_added === 1 ? "" : "ren"} to parents who already sign in.</>}
            {saved.slips?.length > 0 && <> <button className="btn link" onClick={() => setSlips(saved.slips)}>Print sign-in slips again</button></>}
          </div>
        )}
      </Card>
      <Card title="Tips" sub="So the check goes smoothly">
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
          <li>The first row should be the column names. Common spellings like "Adm No" or "Std" are understood.</li>
          <li>Import in this order: teachers, students, subject teachers, then parents.</li>
          <li>Importing the same file twice is safe. Existing rows are updated, not doubled.</li>
          <li>Parents' passwords appear only once, on the slips. Print them straight away.</li>
        </ul>
      </Card>
      {slips && <SlipSheet slips={slips} onClose={() => setSlips(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ sign-ins in bulk */
function SignInsTab({ go }: { go: (t: Tab, extra?: Record<string, string>) => void }) {
  const gaps = useData<any>("/setup/signins");
  const [pick, setPick] = useState<string[] | null>(null);
  const [slips, setSlips] = useState<Slip[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const teachers: any[] = gaps.data?.teachers_without ?? [];
  const chosen = useMemo(() => pick ?? teachers.map((t) => t.staff_code), [pick, teachers]);
  if (gaps.error) return <ErrorBox msg={gaps.error} />;
  if (!gaps.data) return <Loading />;
  const g = gaps.data;
  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<any>("/setup/signins/teachers", { body: { staff_codes: chosen } });
      setSlips(r.slips);
      setPick(null);
      gaps.reload();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid g2">
      <Card title="Teachers without a sign-in" sub="Make them all at once and print a slip for each">
        {teachers.length === 0 ? <div className="okbox">Every teacher on the staff list can sign in.</div> : (
          <>
            <div className="table-wrap"><table><tbody>{teachers.map((t) => (
              <tr key={t.staff_code}>
                <td style={{ width: 28 }}><input type="checkbox" checked={chosen.includes(t.staff_code)}
                  onChange={() => setPick(chosen.includes(t.staff_code) ? chosen.filter((c) => c !== t.staff_code) : [...chosen, t.staff_code])} /></td>
                <td><b>{t.name}</b> <span className="muted small">{t.staff_code}</span></td>
              </tr>))}</tbody></table></div>
            {err && <div className="error" style={{ marginTop: 10 }}>{err}</div>}
            <button className="btn primary" style={{ marginTop: 12 }} disabled={busy || chosen.length === 0} onClick={create}>
              {busy ? "Creating…" : `Create ${chosen.length} sign-in${chosen.length === 1 ? "" : "s"} and print slips`}</button>
          </>
        )}
      </Card>
      <Card title="Parents" sub={`${g.students - g.students_without_parent} of ${g.students} students have a parent who can sign in`}>
        <div className="progress" style={{ marginBottom: 10 }}><span style={{ width: `${g.students ? ((g.students - g.students_without_parent) * 100) / g.students : 0}%` }} /></div>
        <p className="small">Import the parents list from the admission register. Each parent gets one sign-in for all their children, and a slip to send home.</p>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn primary" onClick={() => go("import", { kind: "parents" })}>Import parents</button>
          <Link className="btn" to="/school?tab=signins">Add one by hand</Link>
        </div>
      </Card>
      <Card title="Not signed in yet" sub="People who have a sign-in but haven't used it" className="span2">
        {g.never_signed_in.length === 0 ? <div className="okbox">Everyone has signed in at least once.</div> : (
          <span className="chips">{g.never_signed_in.map((u: any) => (
            <span key={u.username} className={`chip ${u.role === "parent" ? "gray" : "info"}`}>{u.name} · {u.username}</span>))}</span>
        )}
        <p className="muted small" style={{ marginBottom: 0 }}>Lost a slip? Reset that person's password on School › Sign-ins to print a new one.</p>
      </Card>
      {slips && <SlipSheet slips={slips} onClose={() => setSlips(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ printable slips */
export function SlipSheet({ slips, onClose }: { slips: Slip[]; onClose: () => void }) {
  const school = useData<any>("/setup/school");
  useEffect(() => {
    document.body.classList.add("printing-slips");
    return () => document.body.classList.remove("printing-slips");
  }, []);
  const name = school.data?.name ?? "";
  const ROLE: Record<string, string> = { teacher: "Teacher", parent: "Parent", admin: "Principal / correspondent" };
  return createPortal(
    <div className="slip-sheet">
      <div className="slip-bar no-print">
        <div><b>{slips.length} sign-in slip{slips.length === 1 ? "" : "s"}</b>
          <div className="muted small">Print these now. The passwords are shown only once and can't be seen again.</div></div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn primary" onClick={() => window.print()}>Print slips</button>
          <button className="btn" onClick={onClose}>Done</button>
        </div>
      </div>
      <div className="slips">
        {slips.map((s) => (
          <div key={s.username} className="slip">
            <div className="slip-head"><b>{name}</b><span>Dune Edu sign-in</span></div>
            <div className="slip-who"><b>{s.name}</b><span>{ROLE[s.role] ?? s.role}{s.detail ? ` · ${s.detail}` : ""}</span></div>
            <div className="secret"><span>Username</span><code>{s.username}</code><span>Temporary password</span><code>{s.password}</code></div>
            <div className="slip-foot">{s.role === "parent" && /^\d{10}$/.test(s.username) ? "Your username is your mobile number. " : ""}Sign in at the school's Dune Edu address. You'll be asked to choose your own password straight away. Keep this slip private.</div>
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}
