import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, fmtDay, fmtPct, todayIso } from "../api";
import { useAuth } from "../auth";
import { Card, ErrorBox, Kpi, Loading, PageHead } from "../components/ui";
import { useData } from "../useData";

export const STATUS = [
  { key: "present", short: "P", label: "Present" },
  { key: "absent", short: "A", label: "Absent" },
  { key: "late", short: "L", label: "Late" },
  { key: "leave", short: "Lv", label: "Leave" },
] as const;

/** A day's attendance across the school (principal) or across a teacher's own classes. */
export default function AttendancePage() {
  const { me } = useAuth();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const day = params.get("day");
  const { data, error } = useData<any>(`/attendance${day ? `?day=${day}` : ""}`);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const admin = me?.role === "admin";
  const mine = data.sections.filter((s: any) => s.mine);
  const notToday = data.day !== data.today;
  return (
    <>
      <PageHead title="Attendance" sub={admin ? "Daily registers taken by class teachers, and attendance across the term" : "Your classes. You take the register for the class you are class teacher of."}
        right={<label className="small muted">Day&nbsp;
          <input type="date" value={data.day} max={data.today} onChange={(e) => e.target.value && setParams({ day: e.target.value }, { replace: true })} /></label>} />
      {!admin && mine.length > 0 && (
        <div className="grid g2" style={{ marginBottom: 16 }}>
          {mine.map((s: any) => (
            <Card key={s.section_id} title={`Class ${s.section_id} register`} sub={`You are the class teacher · ${s.students} students`}
              right={<Link className="btn primary" to={`/attendance/${s.section_id}`}>Take today's register</Link>}>
              <span className="muted">{s.taken ? `${fmtDay(data.day)}: ${s.present + s.late} of ${s.students} in class` : `No register for ${fmtDay(data.day)} yet`} · term {fmtPct(s.term_pct)}</span>
            </Card>
          ))}
        </div>
      )}
      {data.closed && <div className="notice" style={{ marginBottom: 14 }}>No school on {fmtDay(data.day)} ({data.closed}). Registers can't be taken that day.</div>}
      {notToday && data.day === (day ?? data.day) && !day && (
        <div className="notice" style={{ marginBottom: 14 }}>No registers have been taken today ({fmtDay(data.today)}) yet. Showing the last school day, {fmtDay(data.day)}.</div>
      )}
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label={`In class · ${fmtDay(data.day)}`} value={fmtPct(data.on_day.pct)} tone="accent"
          sub={data.on_day.days ? `${data.on_day.absent} absent, ${data.on_day.late} late, ${data.on_day.leave} on leave` : "no registers taken"} />
        <Kpi label="Registers taken" value={`${data.registers_taken} / ${data.classes}`} tone={data.registers_taken < data.classes ? "warn" : "good"}
          sub={data.registers_taken < data.classes ? `${data.classes - data.registers_taken} class(es) still to mark` : "every class marked"} />
        <Kpi label="Term attendance" value={fmtPct(data.term.pct)} sub={`${data.school_days} school days so far`} />
        <Kpi label={`Below ${data.watch_pct}%`} value={data.low_count} tone={data.low_count ? "warn" : "good"} sub={`${data.low.filter((l: any) => l.pct < data.min_pct).length} below the ${data.min_pct}% minimum`} />
      </div>
      <div className="grid g-wide" style={{ marginBottom: 16 }}>
        <Card title="By class" sub={`Register for ${fmtDay(data.day, { weekday: "long", day: "numeric", month: "long" })}`}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Class</th><th>Class teacher</th><th>Register</th><th className="num">Absent</th><th className="num">Late</th><th className="num">Leave</th>
                <th className="num">That day</th><th className="num">Term</th><th /></tr></thead>
              <tbody>
                {data.sections.map((s: any) => (
                  <tr key={s.section_id} className="click" onClick={() => nav(`/attendance/${s.section_id}?day=${data.day}`)}>
                    <td><b>{s.section_id}</b><div className="muted small">{s.stream}</div></td>
                    <td>{s.class_teacher ?? <span className="muted">Not set</span>}</td>
                    <td>{s.taken ? <span className="chip good">Taken</span> : <span className="chip warn">Not taken</span>}</td>
                    <td className="num">{s.taken ? s.absent : "–"}</td>
                    <td className="num">{s.taken ? s.late : "–"}</td>
                    <td className="num">{s.taken ? s.leave : "–"}</td>
                    <td className="num">{s.taken ? fmtPct(s.day_pct) : "–"}</td>
                    <td className="num"><b>{fmtPct(s.term_pct)}</b></td>
                    <td className="num"><span className="btn link">{s.mine && !admin ? "Take register" : "Open"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Last 20 school days" sub="Share of students in class each day">
          <DayBars rows={data.trend} pick={data.day} onPick={(d) => setParams({ day: d }, { replace: true })} />
        </Card>
      </div>
      <Card title={`Students below ${data.watch_pct}% this term`} sub={`Below ${data.min_pct}% is shown in red. These students also appear under Needs attention.`}>
        {data.low.length === 0 ? <div className="empty">Everyone is above {data.watch_pct}%.</div> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Student</th><th>Class</th><th className="num">Days</th><th className="num">Absent</th><th className="num">Late</th><th className="num">Leave</th><th className="num">Attendance</th></tr></thead>
              <tbody>
                {data.low.map((l: any) => (
                  <tr key={l.admission_no} className="click" onClick={() => nav(`/students/${l.admission_no}`)}>
                    <td><b>{l.student_name}</b><div className="muted small">{l.admission_no}</div></td><td>{l.section_id}</td>
                    <td className="num">{l.days}</td><td className="num">{l.absent}</td><td className="num">{l.late}</td><td className="num">{l.leave}</td>
                    <td className="num"><span className={`chip ${l.pct < data.min_pct ? "bad" : "warn"}`}>{fmtPct(l.pct)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function DayBars({ rows, pick, onPick }: { rows: { day: string; pct: number }[]; pick?: string; onPick?: (d: string) => void }) {
  if (!rows.length) return <div className="empty">No registers yet.</div>;
  const lo = Math.min(80, ...rows.map((r) => r.pct));
  return (
    <div className="day-bars">
      {rows.map((r) => (
        <button key={r.day} className={`db ${r.day === pick ? "on" : ""}`} title={`${fmtDay(r.day)}: ${fmtPct(r.pct)}`} onClick={() => onPick?.(r.day)}>
          <span className="v" style={{ height: `${Math.max(4, ((r.pct - lo) / (100 - lo)) * 100)}%` }} />
          <small>{fmtDay(r.day, { day: "numeric" })}</small>
        </button>
      ))}
      <div className="db-axis"><span>100%</span><span>{lo}%</span></div>
    </div>
  );
}

/** One class's register for one day. The class teacher (or the principal) marks it. */
export function RegisterPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const day = params.get("day") || todayIso();
  const { data, error, reload } = useData<any>(`/register?section=${id}&day=${day}`);
  const cal = useData<any>("/calendar");
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  useEffect(() => {
    if (data) setMarks(Object.fromEntries(data.students.map((s: any) => [s.admission_no, s.status ?? "present"])));
  }, [data]);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const counts = Object.fromEntries(STATUS.map((s) => [s.key, data.students.filter((x: any) => marks[x.admission_no] === s.key).length]));
  const orig = Object.fromEntries(data.students.map((s: any) => [s.admission_no, s.status ?? "present"]));
  const changed = data.students.filter((s: any) => marks[s.admission_no] !== orig[s.admission_no]).length;
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api("/register", { method: "PUT", body: { section_id: id, day, marks } });
      setMsg({ tone: "good", text: `Register saved for ${fmtDay(day)}.` });
      reload();
    } catch (e: any) {
      setMsg({ tone: "bad", text: e.message });
    } finally {
      setBusy(false);
    }
  };
  const shift = (n: number) => {
    // Step to the previous or next school day: a working day that isn't a holiday.
    const c = cal.data;
    const work: number[] = c?.working_days ?? [1, 2, 3, 4, 5];
    const off = new Set<string>((c?.holidays ?? []).map((h: any) => h.day));
    const d = new Date(day + "T12:00:00Z");
    let iso = day;
    for (let i = 0; i < 60; i++) {
      d.setUTCDate(d.getUTCDate() + n);
      iso = d.toISOString().slice(0, 10);
      if (c?.year_start && iso < c.year_start && n < 0) return;
      if (work.includes(((d.getUTCDay() + 6) % 7) + 1) && !off.has(iso)) break;
    }
    if (iso <= todayIso()) setParams({ day: iso }, { replace: true });
  };
  return (
    <>
      <PageHead crumbs={[{ to: "/attendance", label: "Attendance" }]} title={`Class ${id} register`}
        sub={`${data.stream} · class teacher ${data.class_teacher ?? "not set"}`}
        right={<div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button className="btn" onClick={() => shift(-1)} aria-label="Previous school day">‹</button>
          <input type="date" value={day} max={todayIso()} onChange={(e) => e.target.value && setParams({ day: e.target.value }, { replace: true })} />
          <button className="btn" onClick={() => shift(1)} disabled={day >= todayIso()} aria-label="Next school day">›</button>
        </div>} />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Present" value={counts.present} tone="good" sub={`of ${data.students.length}`} />
        <Kpi label="Absent" value={counts.absent} tone={counts.absent ? "warn" : undefined} />
        <Kpi label="Late" value={counts.late} />
        <Kpi label="On leave" value={counts.leave} />
      </div>
      <Card title={fmtDay(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        sub={data.taken ? `Taken${data.marked_by ? ` by ${data.marked_by}` : ""}${data.marked_at ? ` at ${new Date(data.marked_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : ""}`
          : data.editable ? "Not taken yet. Everyone starts as present; tap the students who are not." : data.closed ? "No school this day." : "Not taken yet."}
        right={data.editable ? <button className="btn" onClick={() => setMarks(Object.fromEntries(data.students.map((s: any) => [s.admission_no, "present"])))}>Mark all present</button> : undefined}>
        {!data.editable && data.why_not && <div className="notice" style={{ marginBottom: 12 }}>{data.why_not}</div>}
        <div className="table-wrap">
          <table>
            <thead><tr><th className="num">Roll</th><th>Student</th><th>Today</th><th className="num">Term so far</th></tr></thead>
            <tbody>
              {data.students.map((s: any) => (
                <tr key={s.admission_no} className={marks[s.admission_no] !== orig[s.admission_no] ? "row-dirty" : ""}>
                  <td className="num muted">{s.roll_no}</td>
                  <td><Link to={`/students/${s.admission_no}`}><b>{s.name}</b></Link></td>
                  <td>
                    <div className={`status-seg ${data.editable ? "" : "ro"}`} role="radiogroup" aria-label={`Attendance for ${s.name}`}>
                      {STATUS.map((st) => (
                        <button key={st.key} role="radio" aria-checked={marks[s.admission_no] === st.key} disabled={!data.editable}
                          className={`${st.key} ${marks[s.admission_no] === st.key ? "on" : ""}`}
                          onClick={() => { setMarks((m) => ({ ...m, [s.admission_no]: st.key })); setMsg(null); }}>{st.label}</button>
                      ))}
                    </div>
                  </td>
                  <td className="num">{s.term_pct === null ? "–" : <span className={`chip ${s.term_pct < 75 ? "bad" : s.term_pct < 85 ? "warn" : "gray"}`}>{fmtPct(s.term_pct)}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.editable && (
          <div className="save-bar">
            {msg && <span className={msg.tone === "good" ? "ok-text" : "bad-text"}>{msg.text}</span>}
            <span className="grow" />
            {data.taken && <span className="muted small">{changed ? `${changed} change${changed === 1 ? "" : "s"} not saved` : "Saved"}</span>}
            <button className="btn primary" disabled={busy || (data.taken && !changed)} onClick={save}>{busy ? "Saving…" : data.taken ? "Save changes" : "Save register"}</button>
          </div>
        )}
      </Card>
    </>
  );
}
