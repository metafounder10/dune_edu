import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, examName, fmtPct } from "../api";
import { useAuth } from "../auth";
import { ExamPicker } from "../components/ExamPicker";
import { Card, Delta, ErrorBox, Initials, Kpi, Loading, PageHead } from "../components/ui";
import { metaBus, useMeta } from "../meta";
import { useData } from "../useData";
import { Change, ChangeTable } from "./Platform";

type Tab = "teachers" | "classes" | "exams" | "signins" | "changes";
const TABS: [Tab, string][] = [["teachers", "Teachers"], ["classes", "Classes"], ["exams", "Exams"], ["signins", "Sign-ins"],
  ["changes", "Change log"]];

/** The principal's and correspondent's set-up page: who teaches what, exams, and who can sign in. */
export default function SchoolPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "teachers";
  const school = useData<any>("/school");
  if (school.error) return <ErrorBox msg={school.error} />;
  if (!school.data) return <Loading />;
  const s = school.data;
  const students = s.sections.reduce((n: number, x: any) => n + x.students, 0);
  const wards = s.parents.reduce((n: number, x: any) => n + x.wards.length, 0);
  return (
    <>
      <PageHead title="School" sub="Teachers, classes, exams and sign-ins. Changes here apply straight away." />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Teachers" value={s.teachers.length} sub={`${s.teachers.filter((t: any) => t.username).length} can sign in`} />
        <Kpi label="Classes" value={s.sections.length} sub="Class 11 and 12" />
        <Kpi label="Students" value={students} sub="currently enrolled" />
        <Kpi label="Parent sign-ins" value={s.parents.length} sub={`linked to ${wards} student${wards === 1 ? "" : "s"}`} />
      </div>
      <div className="seg" style={{ marginBottom: 14 }}>
        {TABS.map(([k, label]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setParams({ tab: k }, { replace: true })}>{label}</button>)}
      </div>
      {tab === "teachers" && <TeachersTab s={s} />}
      {tab === "classes" && <ClassesTab s={s} reload={school.reload} />}
      {tab === "exams" && <ExamsTab />}
      {tab === "signins" && <SignInsTab reloadSchool={school.reload} />}
      {tab === "changes" && <ChangesTab />}
    </>
  );
}

function TeachersTab({ s }: { s: any }) {
  const [exam, setExam] = useState<string | null>(null);
  const perf = useData<any>(`/teachers${exam ? `?exam=${exam}` : ""}`);
  if (perf.error) return <ErrorBox msg={perf.error} />;
  if (!perf.data) return <Loading />;
  const p = perf.data;
  const byStaff = new Map(p.teachers.map((t: any) => [t.staff_code, t]));
  const teachers = [...s.teachers].sort((a: any, b: any) =>
    ((byStaff.get(a.staff_code) as any)?.rank ?? 99) - ((byStaff.get(b.staff_code) as any)?.rank ?? 99));
  return (
    <Card title="Teachers" sub={`Ranked on ${examName(p.exam_code)}: results against other sections of the same subject, change since the last exam, and class average`}
      right={<ExamPicker value={exam ?? p.exam_code} onChange={setExam} />}>
      <div className="table-wrap">
        <table>
          <thead><tr><th className="num">Rank</th><th>Teacher</th><th>Teaches</th><th className="num">Students</th><th className="num">Average</th>
            <th className="num">Passed</th><th className="num">vs other sections</th><th className="num">Change</th><th>Sign-in</th></tr></thead>
          <tbody>
            {teachers.map((t: any) => {
              const r: any = byStaff.get(t.staff_code);
              return (
                <tr key={t.staff_code}>
                  <td className="num">{r ? <span className="teacher-rank">{r.rank}<small>/{p.count}</small></span> : "–"}</td>
                  <td><div className="profile" style={{ gap: 10 }}><Initials name={t.teacher} /><div><b>{t.teacher}</b><div className="muted small">{t.subjects.join(", ") || "No classes yet"}</div></div></div></td>
                  <td><span className="chips">{t.classes.map((c: any) => (
                    <Link key={c.section_id + c.subject_code} className="chip info" to={`/classes/${c.section_id}`} title={c.subject_name}>
                      {c.section_id}{t.subjects.length > 1 ? ` ${c.subject_name}` : ""}</Link>))}</span></td>
                  <td className="num">{r?.students ?? "–"}</td>
                  <td className="num">{fmtPct(r?.avg_pct ?? null)}</td>
                  <td className="num">{fmtPct(r?.pass_rate ?? null, 0)}</td>
                  <td className="num">{r ? (Math.abs(r.vs_peers) < 0.5 ? <span className="muted">level</span>
                    : <span className={r.vs_peers > 0 ? "delta-up" : "delta-down"}>{r.vs_peers > 0 ? "+" : "−"}{Math.abs(r.vs_peers).toFixed(1)}</span>) : "–"}</td>
                  <td className="num"><Delta v={r?.change} /></td>
                  <td>{t.username ? <code>{t.username}</code> : <span className="muted">none yet</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function ClassesTab({ s, reload }: { s: any; reload: () => void }) {
  const meta = useMeta();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const teachers = (meta?.teachers ?? []).filter((t) => t.active).sort((a, b) => a.name.localeCompare(b.name));
  const change = async (key: string, path: string, body: any, done: string) => {
    setBusy(key);
    setMsg(null);
    try {
      await api(path, { method: "PUT", body });
      setMsg({ tone: "good", text: done });
      reload();
      metaBus.reload();
    } catch (e: any) {
      setMsg({ tone: "bad", text: e.message });
    } finally {
      setBusy(null);
    }
  };
  const name = (code: string | null) => teachers.find((t) => t.staff_code === code)?.name ?? "";
  return (
    <>
      {msg && <div className={msg.tone === "good" ? "okbox" : "error"} style={{ marginBottom: 12 }}>{msg.text}</div>}
      <div className="grid g2">
        {s.sections.map((c: any) => (
          <Card key={c.section_id} title={`Class ${c.section_id}`} sub={`${c.stream} · ${c.students} students`}
            right={<Link className="btn" to={`/classes/${c.section_id}`}>Open</Link>}>
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr>
                    <td className="muted"><b>Class teacher</b><div className="small">takes the daily register</div></td>
                    <td><select value={c.class_teacher ?? ""} disabled={busy !== null}
                      onChange={(e) => change(`${c.section_id}|ct`, "/manage/class-teacher", { section_id: c.section_id, staff_code: e.target.value || null },
                        e.target.value ? `${name(e.target.value)} is now class teacher of ${c.section_id}.` : `${c.section_id} has no class teacher now.`)}>
                      <option value="">Not set</option>
                      {teachers.map((t) => <option key={t.staff_code} value={t.staff_code}>{t.name}</option>)}
                    </select></td>
                  </tr>
                  {c.teachers.map((t: any) => (
                    <tr key={t.subject_code}>
                      <td className="muted">{t.subject_name}</td>
                      <td><select value={t.staff_code ?? ""} disabled={busy !== null}
                        onChange={(e) => change(`${c.section_id}|${t.subject_code}`, "/manage/assignments",
                          { section_id: c.section_id, subject_code: t.subject_code, staff_code: e.target.value || null },
                          `${name(e.target.value) || "No one"} now teaches ${t.subject_name} in ${c.section_id}.`)}>
                        {!t.staff_code && <option value="">Not assigned</option>}
                        {teachers.map((x) => <option key={x.staff_code} value={x.staff_code}>{x.name}</option>)}
                      </select></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}

function ExamsTab() {
  const exams = useData<any[]>("/exams");
  const [name, setName] = useState("");
  const [max, setMax] = useState("100");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  if (exams.error) return <ErrorBox msg={exams.error} />;
  if (!exams.data) return <Loading />;
  const add = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r: any = await api("/manage/exams", { method: "POST", body: { name: name.trim(), max_marks: Number(max) } });
      setMsg({ tone: "good", text: `${r.name} added. Teachers can now enter marks for it.` });
      setName("");
      exams.reload();
      metaBus.reload();
    } catch (e: any) {
      setMsg({ tone: "bad", text: e.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid g-wide">
      <Card title="Exams this year" sub="How many marks teachers have entered for each exam">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Exam</th><th className="num">Out of</th><th>Marks entered</th><th /></tr></thead>
            <tbody>
              {[...exams.data].sort((a, b) => a.sequence - b.sequence).map((e) => {
                const pct = e.expected ? (e.entered * 100) / e.expected : 0;
                return (
                  <tr key={e.exam_code}>
                    <td><b>{e.name}</b></td>
                    <td className="num">{Number(e.max_marks)}</td>
                    <td style={{ minWidth: 220 }}>
                      <div className="progress"><span style={{ width: `${Math.min(100, pct)}%` }} className={pct >= 99.5 ? "done" : ""} /></div>
                      <span className="muted small">{e.entered} of {e.expected} {pct >= 99.5 ? "· complete" : e.entered === 0 ? "· not started" : `· ${pct.toFixed(0)}%`}</span>
                    </td>
                    <td className="num"><Link className="btn link" to={`/marks?exam=${e.exam_code}`}>Enter marks</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Add an exam" sub="It appears for every class straight away">
        <div className="form">
          <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pre-Board 2" /></label>
          <label>Marks out of<input value={max} onChange={(e) => setMax(e.target.value)} inputMode="numeric" /></label>
          {msg && <div className={msg.tone === "good" ? "okbox" : "error"}>{msg.text}</div>}
          <button className="btn primary" disabled={busy || !name.trim() || !(Number(max) > 0)} onClick={add}>{busy ? "Adding…" : "Add exam"}</button>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ sign-ins */
interface UserRow {
  id: number; username: string; name: string; role: "admin" | "teacher" | "parent"; title: string | null;
  staff_code: string | null; active: boolean; children?: { admission_no: string; name: string | null; section_id: string | null }[];
  phone?: string | null; last_login_at?: string | null;
}

function SignInsTab({ reloadSchool }: { reloadSchool: () => void }) {
  const { me } = useAuth();
  const nav = useNavigate();
  const users = useData<UserRow[]>("/manage/users");
  const [filter, setFilter] = useState<"all" | "admin" | "teacher" | "parent">("all");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState<UserRow | null>(null);
  const [secret, setSecret] = useState<{ who: string; username: string; password: string } | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  if (users.error) return <ErrorBox msg={users.error} />;
  if (!users.data) return <Loading />;
  const needle = q.trim().toLowerCase();
  const rows = users.data.filter((u) => (filter === "all" || u.role === filter) && (!needle ||
    [u.name, u.username, u.staff_code ?? "", ...(u.children ?? []).flatMap((c) => [c.name ?? "", c.admission_no])]
      .some((x) => x.toLowerCase().includes(needle))));
  const done = (text: string) => { setMsg({ tone: "good", text }); users.reload(); reloadSchool(); };
  const fail = (e: any) => setMsg({ tone: "bad", text: e.message });
  const toggle = (u: UserRow) => api(`/manage/users/${u.id}`, { method: "PATCH", body: { active: !u.active } })
    .then(() => done(u.active ? `${u.name} can no longer sign in.` : `${u.name} can sign in again.`)).catch(fail);
  const reset = (u: UserRow) => api<any>(`/manage/users/${u.id}/reset-password`, { method: "POST" })
    .then((r) => { setSecret({ who: u.name, username: r.username, password: r.temporary_password }); setMsg(null); }).catch(fail);
  const unlink = (u: UserRow, adm: string) => api(`/manage/users/${u.id}/children/${adm}`, { method: "DELETE" })
    .then(() => done(`Unlinked ${adm} from ${u.name}.`)).catch(fail);
  const ROLE = { admin: "Principal / correspondent", teacher: "Teacher", parent: "Parent" };
  return (
    <>
      <Card title="Sign-ins" sub="Everyone who can open Dune Edu. Teachers see their own classes; parents see only the students linked to them."
        right={<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a name, username or student" aria-label="Find a sign-in" />
          <select value={filter} onChange={(e) => setFilter(e.target.value as any)}>
            <option value="all">Everyone ({users.data.length})</option>
            <option value="admin">Principal and correspondent</option>
            <option value="teacher">Teachers</option>
            <option value="parent">Parents</option>
          </select>
          <button className="btn primary" onClick={() => setAdding(true)}>Add a sign-in</button>
        </div>}>
        {msg && <div className={msg.tone === "good" ? "okbox" : "error"} style={{ marginBottom: 12 }}>{msg.text}</div>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Sees</th><th>Status</th><th /></tr></thead>
            {rows.length === 0 && <tbody><tr><td colSpan={6} className="muted">No sign-ins match.</td></tr></tbody>}
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className={u.active ? "" : "row-off"}>
                  <td><b>{u.name}</b>{u.title && u.role !== "parent" && <div className="muted small">{u.title}</div>}</td>
                  <td><code>{u.username}</code></td>
                  <td>{ROLE[u.role]}</td>
                  <td>{u.role === "admin" ? <span className="muted">Whole school</span>
                    : u.role === "teacher" ? <span className="muted">Classes they teach</span>
                    : <span className="chips">
                        {(u.children ?? []).map((c) => (
                          <span key={c.admission_no} className="chip info">
                            <button className="chip-btn" onClick={() => nav(`/students/${c.admission_no}`)}>{c.name ?? c.admission_no} · {c.section_id ?? "not found"}</button>
                            <button className="chip-x" title="Unlink" aria-label={`Unlink ${c.name}`} onClick={() => unlink(u, c.admission_no)}>×</button>
                          </span>))}
                        <button className="btn link small" onClick={() => setLinking(u)}>+ Link a student</button>
                      </span>}</td>
                  <td>{u.active ? <span className="chip good">Active</span> : <span className="chip gray">Switched off</span>}
                    {u.active && <div className="muted small">{u.last_login_at ? `Last in ${new Date(u.last_login_at + "Z").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : "Not signed in yet"}</div>}</td>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>
                    <button className="btn link" onClick={() => setEditing(u)}>Edit</button>
                    <button className="btn link" onClick={() => reset(u)}>Reset password</button>
                    {u.id !== me?.id && <button className="btn link" onClick={() => toggle(u)}>{u.active ? "Switch off" : "Switch on"}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {adding && <AddUserModal onClose={() => setAdding(false)} onDone={(r) => {
        setAdding(false);
        setSecret({ who: r.user.name, username: r.user.username, password: r.temporary_password });
        setMsg(null); users.reload(); reloadSchool(); metaBus.reload();
      }} />}
      {editing && <EditUserModal user={editing} onClose={() => setEditing(null)} onDone={(t) => { setEditing(null); done(t); }} />}
      {linking && <LinkModal user={linking} onClose={() => setLinking(null)} onDone={(t) => { setLinking(null); done(t); }} />}
      {secret && (
        <div className="modal-bg" onClick={() => setSecret(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Sign-in details for {secret.who}</h2>
            <span className="muted">Share these with them in person or by phone. The password is shown only once; they can change it after signing in.</span>
            <div className="secret"><span>Username</span><code>{secret.username}</code><span>Temporary password</span><code>{secret.password}</code></div>
            <div className="actions"><button className="btn primary" onClick={() => setSecret(null)}>Done</button></div>
          </div>
        </div>
      )}
    </>
  );
}

function StudentPicker({ picked, onPick }: { picked: string[]; onPick: (s: any) => void }) {
  const [q, setQ] = useState("");
  const all = useData<any[]>("/students");
  const hits = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (n.length < 2) return [];
    return (all.data ?? []).filter((s) => s.status !== "left" && !picked.includes(s.admission_no) &&
      (s.name.toLowerCase().includes(n) || s.admission_no.includes(n))).slice(0, 8);
  }, [q, picked, all.data]);
  return (
    <div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a student's name or admission number" style={{ width: "100%" }} />
      {hits.length > 0 && (
        <div className="pick-list">
          {hits.map((s) => <button key={s.admission_no} onClick={() => { onPick(s); setQ(""); }}><b>{s.name}</b> <span className="muted">{s.section_id} · {s.admission_no}</span></button>)}
        </div>
      )}
    </div>
  );
}

function AddUserModal({ onClose, onDone }: { onClose: () => void; onDone: (r: any) => void }) {
  const [role, setRole] = useState<"teacher" | "parent" | "admin">("parent");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [title, setTitle] = useState("");
  const [staff, setStaff] = useState("");
  const [kids, setKids] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const school = useData<any>("/school");
  const noLogin = (school.data?.teachers ?? []).filter((t: any) => !t.username);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api("/manage/users", { method: "POST", body: {
        role, name: name.trim(), username: username.trim() || null, title: title.trim() || null,
        phone: role === "parent" ? phone.trim() || null : null,
        staff_code: role === "teacher" && staff ? staff : null, children: role === "parent" ? kids.map((k) => k.admission_no) : [] } });
      onDone(r);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Add a sign-in</h2>
        <div className="seg">
          {(["parent", "teacher", "admin"] as const).map((r) => (
            <button key={r} className={role === r ? "on" : ""} onClick={() => { setRole(r); setErr(null); setStaff(""); }}>{r === "admin" ? "Principal / correspondent" : r === "teacher" ? "Teacher" : "Parent"}</button>))}
        </div>
        {role === "teacher" && noLogin.length > 0 && (
          <label className="small">Teacher already on the staff list
            <select value={staff} onChange={(e) => { setStaff(e.target.value); const t = noLogin.find((x: any) => x.staff_code === e.target.value); setName(t ? t.teacher : ""); }} style={{ width: "100%", marginTop: 4 }}>
              <option value="">A new teacher</option>
              {noLogin.map((t: any) => <option key={t.staff_code} value={t.staff_code}>{t.teacher}</option>)}
            </select></label>
        )}
        <label className="small">Full name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={role === "parent" ? "e.g. Mrs. K. Lakshmi" : "e.g. Ms. R. Priya"} style={{ width: "100%", marginTop: 4 }} disabled={role === "teacher" && !!staff} /></label>
        {role === "parent" && <label className="small">Mobile <span className="muted">(becomes their username)</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="10-digit mobile number" style={{ width: "100%", marginTop: 4 }} /></label>}
        {role !== "parent" && <label className="small">Username <span className="muted">({role === "teacher" ? "leave blank to use their staff code" : "leave blank to use their title, e.g. principal"})</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="lowercase, no spaces" autoCapitalize="none" style={{ width: "100%", marginTop: 4 }} /></label>}
        {role === "admin" && <label className="small">Title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Principal, Correspondent, Vice Principal" style={{ width: "100%", marginTop: 4 }} /></label>}
        {role === "teacher" && !staff && <span className="muted small">A new teacher is added to the staff list. Give them classes on the Classes tab.</span>}
        {role === "parent" && (
          <div className="small">Their children
            <div className="chips" style={{ margin: "6px 0" }}>
              {kids.map((k) => <span key={k.admission_no} className="chip info">{k.name} · {k.section_id}
                <button className="chip-x" onClick={() => setKids(kids.filter((x) => x !== k))} aria-label={`Remove ${k.name}`}>×</button></span>)}
              {kids.length === 0 && <span className="muted">None yet. A parent sees only the students linked here.</span>}
            </div>
            <StudentPicker picked={kids.map((k) => k.admission_no)} onPick={(s) => setKids([...kids, s])} />
          </div>
        )}
        {err && <div className="error">{err}</div>}
        <div className="actions"><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !name.trim() || (role === "parent" && kids.length === 0)} onClick={save}>{busy ? "Adding…" : "Add and show password"}</button></div>
      </div>
    </div>
  );
}

function EditUserModal({ user, onClose, onDone }: { user: UserRow; onClose: () => void; onDone: (text: string) => void }) {
  const [name, setName] = useState(user.name);
  const [title, setTitle] = useState(user.title ?? "");
  const [err, setErr] = useState<string | null>(null);
  const save = () => api(`/manage/users/${user.id}`, { method: "PATCH", body: { name, title: user.role === "parent" ? undefined : title } })
    .then(() => onDone(`Saved ${name.trim()}.`)).catch((e) => setErr(e.message));
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Edit {user.name}</h2>
        <span className="muted">Username <code>{user.username}</code> stays the same.</span>
        <label className="small">Full name<input value={name} onChange={(e) => setName(e.target.value)} style={{ width: "100%", marginTop: 4 }} /></label>
        {user.role !== "parent" && <label className="small">Title<input value={title} onChange={(e) => setTitle(e.target.value)} style={{ width: "100%", marginTop: 4 }} /></label>}
        {err && <div className="error">{err}</div>}
        <div className="actions"><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!name.trim()} onClick={save}>Save</button></div>
      </div>
    </div>
  );
}

function LinkModal({ user, onClose, onDone }: { user: UserRow; onClose: () => void; onDone: (text: string) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const link = (s: any) => api(`/manage/users/${user.id}/children`, { method: "POST", body: { admission_no: s.admission_no } })
    .then(() => onDone(`${s.name} is now linked to ${user.name}.`)).catch((e) => setErr(e.message));
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Link a student to {user.name}</h2>
        <span className="muted">They will see this student's marks, attendance and report cards.</span>
        <StudentPicker picked={(user.children ?? []).map((c) => c.admission_no)} onPick={link} />
        {err && <div className="error">{err}</div>}
        <div className="actions"><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

function ChangesTab() {
  const log = useData<Change[]>("/manage/changes");
  return (
    <Card title="Change log" sub="Who added, switched off or reset which sign-in, newest first. Changes made by metadatum show here too.">
      {log.error ? <ErrorBox msg={log.error} /> : log.data ? <ChangeTable rows={log.data} /> : <Loading />}
    </Card>
  );
}
