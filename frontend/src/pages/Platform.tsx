import { FormEvent, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { Card, ErrorBox, Kpi, Loading, PageHead } from "../components/ui";
import { useData } from "../useData";

/* metadatum's super admin console. It manages schools and the people who sign in to them.
 * It never shows students, marks or attendance: the backend refuses those to a super admin. */

type School = {
  code: string; name: string; active: boolean; created_at: string | null; created_by: string | null;
  signins: { admin: number; teacher: number; parent: number; off: number }; last_sign_in: string | null;
};
type Signin = {
  id: number; username: string; name: string; role: "admin" | "teacher" | "parent"; title: string | null;
  active: boolean; must_change: boolean; phone: string | null; children: number | null; last_login_at: string | null;
};
type Slip = { name: string; title: string | null; username: string; password: string; school: string; school_code: string };
export type Change = {
  id: number; at: string | null; actor_kind: string; actor: string; school: string | null; school_name?: string | null;
  action: string; what: string; target: string | null; detail: string | null;
};

const when = (iso: string | null, withTime = true) => iso
  ? new Date(iso + "Z").toLocaleString("en-IN", withTime
    ? { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }
    : { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
  : "–";

const ROLE = { admin: "Principal / correspondent", teacher: "Teacher", parent: "Parent" };

// ------------------------------------------------------------------ sign-in
export function PlatformLogin() {
  const { platformLogin } = useAuth();
  const nav = useNavigate();
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try { await platformLogin(u, p); nav("/"); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="brand" style={{ padding: 0 }}>
          <span className="brand-mark"><svg width="22" height="22" viewBox="0 0 32 32"><path d="M3 22c5-7 9-7 13-3s6 2 13-3" stroke="#f6c46a" strokeWidth="3" fill="none" strokeLinecap="round" /></svg></span>
          <span><b>Dune Edu</b><small>metadatum console</small></span>
        </div>
        <div>
          <h1>Schools and the people who sign in to them.</h1>
          <p>For metadatum's super admins: add schools, give principals their first sign-in, and see who changed what. Student records stay with each school.</p>
        </div>
        <span />
      </div>
      <div className="login-form">
        <form onSubmit={submit}>
          <h2>Super admin sign-in</h2>
          <label>Username<input value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} style={{ width: "100%", marginTop: 4 }} /></label>
          <label>Password<input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" style={{ width: "100%", marginTop: 4 }} /></label>
          {err && <div className="error">{err}</div>}
          <button className="btn primary" disabled={busy || !u || !p}>{busy ? "Signing in…" : "Sign in"}</button>
          <span className="muted small">School staff and parents sign in at the <a href="/">school sign-in page</a>.</span>
        </form>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ schools
export function SchoolsPage() {
  const nav = useNavigate();
  const schools = useData<School[]>("/platform/schools");
  const [adding, setAdding] = useState(false);
  const [slips, setSlips] = useState<Slip[] | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  if (schools.error) return <ErrorBox msg={schools.error} />;
  if (!schools.data) return <Loading />;
  const xs = schools.data;
  const sum = (k: keyof School["signins"]) => xs.filter((s) => s.active).reduce((n, s) => n + s.signins[k], 0);
  const toggle = (s: School) => {
    if (s.active && !window.confirm(`Switch off sign-in for everyone at ${s.name}? Nobody there can sign in until you switch it back on. Their records stay as they are.`)) return;
    api(`/platform/schools/${s.code}`, { method: "PATCH", body: { active: !s.active } })
      .then(() => { setMsg({ tone: "good", text: s.active ? `${s.name} is switched off.` : `${s.name} can sign in again.` }); schools.reload(); })
      .catch((e) => setMsg({ tone: "bad", text: e.message }));
  };
  return (
    <>
      <PageHead title="Schools" sub="Every school on this install. You manage who signs in; each school keeps its own students and marks."
        right={<button className="btn primary" onClick={() => setAdding(true)}>Add a school</button>} />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Schools" value={xs.length} sub={`${xs.filter((s) => !s.active).length} switched off`} />
        <Kpi label="Principals and correspondents" value={sum("admin")} sub="can sign in" />
        <Kpi label="Teachers" value={sum("teacher")} sub="can sign in" />
        <Kpi label="Parents" value={sum("parent")} sub="can sign in" />
      </div>
      {msg && <div className={msg.tone === "good" ? "okbox" : "error"} style={{ marginBottom: 12 }}>{msg.text}</div>}
      <Card title="All schools">
        <div className="table-wrap">
          <table>
            <thead><tr><th>School</th><th>Code</th><th className="num">Admins</th><th className="num">Teachers</th><th className="num">Parents</th><th>Last sign-in</th><th>Status</th><th /></tr></thead>
            <tbody>
              {xs.length === 0 && <tr><td colSpan={8} className="muted">No schools yet. Add the first one.</td></tr>}
              {xs.map((s) => (
                <tr key={s.code} className={s.active ? "" : "row-off"}>
                  <td><button className="btn link" style={{ padding: 0, fontWeight: 600 }} onClick={() => nav(`/schools/${s.code}`)}>{s.name}</button>
                    <div className="muted small">Added {when(s.created_at, false)}</div></td>
                  <td><code>{s.code}</code></td>
                  <td className="num">{s.signins.admin}</td>
                  <td className="num">{s.signins.teacher}</td>
                  <td className="num">{s.signins.parent}</td>
                  <td>{when(s.last_sign_in)}</td>
                  <td>{s.active ? <span className="chip good">Active</span> : <span className="chip gray">Switched off</span>}</td>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>
                    <button className="btn link" onClick={() => nav(`/schools/${s.code}`)}>Sign-ins</button>
                    <button className="btn link" onClick={() => toggle(s)}>{s.active ? "Switch off" : "Switch on"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {adding && <AddSchoolModal onClose={() => setAdding(false)} onDone={(r) => { setAdding(false); setSlips(r.slips); schools.reload(); }} />}
      {slips && <SlipsModal slips={slips} onClose={() => setSlips(null)} />}
    </>
  );
}

function AddSchoolModal({ onClose, onDone }: { onClose: () => void; onDone: (r: { slips: Slip[] }) => void }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [touched, setTouched] = useState(false);
  const [principal, setPrincipal] = useState("");
  const [corr, setCorr] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const suggest = (n: string) => n.toLowerCase().replace(/\b(the|school|higher|secondary|matriculation|hss|hr|sec)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      onDone(await api("/platform/schools", { method: "POST", body: { name: name.trim(), code: code.trim().toLowerCase(),
        principal_name: principal.trim(), correspondent_name: corr.trim() || null } }));
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Add a school</h2>
        <span className="muted">The school starts empty. Its principal signs in with the slip you get next and fills in classes, teachers and students at Set up.</span>
        <label className="small">School name<input value={name} onChange={(e) => { setName(e.target.value); if (!touched) setCode(suggest(e.target.value)); }}
          placeholder="e.g. Hill View Higher Secondary School" style={{ width: "100%", marginTop: 4 }} /></label>
        <label className="small">School code <span className="muted">(staff and parents type it at sign-in; small letters, digits and dashes)</span>
          <input value={code} onChange={(e) => { setCode(e.target.value); setTouched(true); }} autoCapitalize="none" spellCheck={false}
            placeholder="e.g. hillview-vellore" style={{ width: "100%", marginTop: 4 }} /></label>
        <label className="small">Principal's name<input value={principal} onChange={(e) => setPrincipal(e.target.value)} placeholder="e.g. Mrs. P. Lakshmi" style={{ width: "100%", marginTop: 4 }} /></label>
        <label className="small">Correspondent's name <span className="muted">(optional)</span><input value={corr} onChange={(e) => setCorr(e.target.value)} placeholder="e.g. Mr. V. Ravi" style={{ width: "100%", marginTop: 4 }} /></label>
        {err && <div className="error">{err}</div>}
        <div className="actions"><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !name.trim() || !code.trim() || !principal.trim()} onClick={save}>{busy ? "Adding…" : "Add school and make sign-ins"}</button></div>
      </div>
    </div>
  );
}

function SlipsModal({ slips, onClose }: { slips: Slip[]; onClose: () => void }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Sign-in slips</h2>
        <span className="muted">Give these in person or by phone. Each password is shown only once, and the person picks their own the first time they sign in. Never send them by SMS or email.</span>
        {slips.map((s) => (
          <div key={s.username} className="secret">
            <span>Name</span><b>{s.name}{s.title ? ` · ${s.title}` : ""}</b>
            <span>School code</span><code>{s.school_code}</code>
            <span>Username</span><code>{s.username}</code>
            <span>Temporary password</span><code>{s.password}</code>
          </div>
        ))}
        <div className="actions"><button className="btn" onClick={() => window.print()}>Print</button>
          <button className="btn primary" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ one school's sign-ins
export function PlatformSchoolPage() {
  const { code = "" } = useParams();
  const d = useData<{ school: School; signins: Signin[] }>(`/platform/schools/${code}/signins`);
  const log = useData<Change[]>(`/platform/audit?school=${code}&limit=20`);
  const [filter, setFilter] = useState<"all" | "admin" | "teacher" | "parent">("all");
  const [slips, setSlips] = useState<Slip[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  if (d.error) return <ErrorBox msg={d.error} />;
  if (!d.data) return <Loading />;
  const { school, signins } = d.data;
  const done = (text: string) => { setMsg({ tone: "good", text }); d.reload(); log.reload(); };
  const fail = (e: any) => setMsg({ tone: "bad", text: e.message });
  const reset = (u: Signin) => api<{ slip: Slip }>(`/platform/schools/${code}/signins/${u.id}/reset-password`, { method: "POST" })
    .then((r) => { setSlips([r.slip]); setMsg(null); d.reload(); log.reload(); }).catch(fail);
  const toggle = (u: Signin) => api(`/platform/schools/${code}/signins/${u.id}`, { method: "PATCH", body: { active: !u.active } })
    .then(() => done(u.active ? `${u.name} can no longer sign in.` : `${u.name} can sign in again.`)).catch(fail);
  const rows = signins.filter((u) => filter === "all" || u.role === filter);
  return (
    <>
      <PageHead title={school.name} crumbs={[{ to: "/", label: "Schools" }, { to: `/schools/${school.code}`, label: school.code }]}
        sub={school.active ? "Who can sign in to this school." : "Sign-in is switched off for this whole school."}
        right={<button className="btn primary" onClick={() => setAdding(true)}>Add a principal or office admin</button>} />
      <div className="notice small" style={{ marginBottom: 14 }}>
        You see who can sign in and when they last did. Students, marks and attendance stay with the school.
        Teachers and parents get new passwords from their own school office.
      </div>
      {msg && <div className={msg.tone === "good" ? "okbox" : "error"} style={{ marginBottom: 12 }}>{msg.text}</div>}
      <Card title="Sign-ins" sub={`${signins.filter((u) => u.active).length} active, ${signins.filter((u) => !u.active).length} switched off`}
        right={<select value={filter} onChange={(e) => setFilter(e.target.value as any)} aria-label="Show">
          <option value="all">Everyone ({signins.length})</option>
          <option value="admin">Principal and correspondent</option>
          <option value="teacher">Teachers</option>
          <option value="parent">Parents</option>
        </select>}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={5} className="muted">No sign-ins.</td></tr>}
              {rows.map((u) => (
                <tr key={u.id} className={u.active ? "" : "row-off"}>
                  <td><b>{u.name}</b><div className="muted small">{u.role === "parent" ? `${u.children} child${u.children === 1 ? "" : "ren"} linked` : u.title}</div></td>
                  <td><code>{u.username}</code></td>
                  <td>{ROLE[u.role]}</td>
                  <td>{u.active ? <span className="chip good">Active</span> : <span className="chip gray">Switched off</span>}
                    <div className="muted small">{u.must_change ? "Has a temporary password" : u.last_login_at ? `Last in ${when(u.last_login_at)}` : "Not signed in yet"}</div></td>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>
                    {u.role === "admin" ? <>
                      <button className="btn link" onClick={() => reset(u)}>New password</button>
                      <button className="btn link" onClick={() => toggle(u)}>{u.active ? "Switch off" : "Switch on"}</button>
                    </> : <>
                      <span className="muted small">School office resets</span>
                      <button className="btn link" onClick={() => toggle(u)}>{u.active ? "Switch off" : "Switch on"}</button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div style={{ height: 16 }} />
      <Card title="Recent changes at this school" right={<Link to={`/changes?school=${code}`} className="btn link">All changes</Link>}>
        {log.data ? <ChangeTable rows={log.data} /> : <Loading />}
      </Card>
      {adding && <AddAdminModal code={code} onClose={() => setAdding(false)} onDone={(s) => { setAdding(false); setSlips([s]); d.reload(); log.reload(); }} />}
      {slips && <SlipsModal slips={slips} onClose={() => setSlips(null)} />}
    </>
  );
}

function AddAdminModal({ code, onClose, onDone }: { code: string; onClose: () => void; onDone: (s: Slip) => void }) {
  const [name, setName] = useState("");
  const [title, setTitle] = useState("Principal");
  const [err, setErr] = useState<string | null>(null);
  const save = () => api<{ slip: Slip }>(`/platform/schools/${code}/signins`, { method: "POST", body: { name: name.trim(), title: title.trim() } })
    .then((r) => onDone(r.slip)).catch((e) => setErr(e.message));
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Add a principal or office admin</h2>
        <span className="muted">They see and manage the whole school. Teachers and parents are added by the school itself.</span>
        <label className="small">Full name<input value={name} onChange={(e) => setName(e.target.value)} style={{ width: "100%", marginTop: 4 }} /></label>
        <label className="small">Title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Principal, Correspondent, Office admin" style={{ width: "100%", marginTop: 4 }} /></label>
        {err && <div className="error">{err}</div>}
        <div className="actions"><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!name.trim()} onClick={save}>Add and show password</button></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ change log
export function ChangeTable({ rows, showSchool }: { rows: Change[]; showSchool?: boolean }) {
  if (rows.length === 0) return <div className="muted">No changes yet.</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>When</th><th>Who</th><th>What</th><th>Whom</th>{showSchool && <th>School</th>}</tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td style={{ whiteSpace: "nowrap" }}>{when(c.at)}</td>
              <td>{c.actor}{c.actor_kind === "platform" && <div className="muted small">metadatum</div>}</td>
              <td>{c.what}{c.detail && <div className="muted small">{c.detail}</div>}</td>
              <td>{c.target ?? "–"}</td>
              {showSchool && <td>{c.school_name ?? c.school ?? <span className="muted">metadatum</span>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChangesPage() {
  const [params, setParams] = useSearchParams();
  const school = params.get("school") ?? "";
  const setSchool = (c: string) => setParams(c ? { school: c } : {}, { replace: true });
  const schools = useData<School[]>("/platform/schools");
  const log = useData<Change[]>(`/platform/audit${school ? `?school=${school}` : ""}`);
  return (
    <>
      <PageHead title="Change log" sub="Who added or changed whom, at every school and here. Kept for good; nobody can edit it." />
      <Card title="Changes" right={<select value={school} onChange={(e) => setSchool(e.target.value)} aria-label="School">
        <option value="">All schools</option>
        {(schools.data ?? []).map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
      </select>}>
        {log.error ? <ErrorBox msg={log.error} /> : log.data ? <ChangeTable rows={log.data} showSchool /> : <Loading />}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ super admins
type PA = { id: number; username: string; name: string; active: boolean; must_change: boolean; last_login_at: string | null };

export function AdminsPage() {
  const { me } = useAuth();
  const xs = useData<PA[]>("/platform/admins");
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ who: string; username: string; password: string } | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  if (xs.error) return <ErrorBox msg={xs.error} />;
  if (!xs.data) return <Loading />;
  const fail = (e: any) => setMsg({ tone: "bad", text: e.message });
  const toggle = (a: PA) => api(`/platform/admins/${a.id}`, { method: "PATCH", body: { active: !a.active } })
    .then(() => { setMsg({ tone: "good", text: a.active ? `${a.name} can no longer sign in.` : `${a.name} can sign in again.` }); xs.reload(); }).catch(fail);
  const reset = (a: PA) => api<any>(`/platform/admins/${a.id}/reset-password`, { method: "POST" })
    .then((r) => { setSecret({ who: a.name, username: r.username, password: r.temporary_password }); xs.reload(); }).catch(fail);
  return (
    <>
      <PageHead title="Super admins" sub="metadatum people who can use this console. Keep this list short."
        right={<button className="btn primary" onClick={() => setAdding(true)}>Add a super admin</button>} />
      {msg && <div className={msg.tone === "good" ? "okbox" : "error"} style={{ marginBottom: 12 }}>{msg.text}</div>}
      <Card title="Super admins">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Username</th><th>Status</th><th /></tr></thead>
            <tbody>
              {xs.data.map((a) => (
                <tr key={a.id} className={a.active ? "" : "row-off"}>
                  <td><b>{a.name}</b>{a.id === me?.id && <span className="muted small"> (you)</span>}</td>
                  <td><code>{a.username}</code></td>
                  <td>{a.active ? <span className="chip good">Active</span> : <span className="chip gray">Switched off</span>}
                    <div className="muted small">{a.must_change ? "Has a temporary password" : a.last_login_at ? `Last in ${when(a.last_login_at)}` : "Not signed in yet"}</div></td>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>
                    {a.id !== me?.id && <><button className="btn link" onClick={() => reset(a)}>New password</button>
                      <button className="btn link" onClick={() => toggle(a)}>{a.active ? "Switch off" : "Switch on"}</button></>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {adding && <AddPAModal onClose={() => setAdding(false)} onDone={(r) => { setAdding(false); setSecret({ who: r.admin.name, username: r.admin.username, password: r.temporary_password }); xs.reload(); }} />}
      {secret && (
        <div className="modal-bg" onClick={() => setSecret(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Sign-in details for {secret.who}</h2>
            <span className="muted">Give these in person. The password is shown only once; they choose their own (10 characters or more) at first sign-in.</span>
            <div className="secret"><span>Username</span><code>{secret.username}</code><span>Temporary password</span><code>{secret.password}</code></div>
            <div className="actions"><button className="btn primary" onClick={() => setSecret(null)}>Done</button></div>
          </div>
        </div>
      )}
    </>
  );
}

function AddPAModal({ onClose, onDone }: { onClose: () => void; onDone: (r: any) => void }) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const save = () => api("/platform/admins", { method: "POST", body: { name: name.trim(), username: username.trim().toLowerCase() } })
    .then(onDone).catch((e) => setErr(e.message));
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Add a super admin</h2>
        <span className="muted">They can add schools, switch sign-ins off and see the change log for every school.</span>
        <label className="small">Full name<input value={name} onChange={(e) => setName(e.target.value)} style={{ width: "100%", marginTop: 4 }} /></label>
        <label className="small">Username<input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" style={{ width: "100%", marginTop: 4 }} /></label>
        {err && <div className="error">{err}</div>}
        <div className="actions"><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!name.trim() || !username.trim()} onClick={save}>Add and show password</button></div>
      </div>
    </div>
  );
}
