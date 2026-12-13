import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, examName, fmtDay, fmtPct } from "../api";
import { useAuth } from "../auth";
import { PALETTE, Ring, TrendChart } from "../components/charts";
import { StudentForm } from "../components/StudentForm";
import { Attendance, Card, ErrorBox, Initials, Loading, PageHead, RiskChips } from "../components/ui";
import { useMeta } from "../meta";
import { useData } from "../useData";

interface EditTarget { exam: string; subject: string; subjectName: string; current: string }

export default function StudentView() {
  const { adm = "" } = useParams();
  const { me } = useAuth();
  const meta = useMeta();
  const { data, error, reload } = useData<any>(`/students/${adm}`);
  const edits = useData<any[]>(me?.role === "parent" ? null : `/students/${adm}/edits`);
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [editDetails, setEditDetails] = useState(false);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const pass = meta?.pass_pct ?? 35;
  const s = data.student;
  const exams: string[] = data.exams.map((e: any) => e.exam_code);
  const allExams = Array.from(new Set([...exams, ...data.marks.map((m: any) => m.exam_code)]))
    .sort((a, b) => (data.marks.find((m: any) => m.exam_code === a)?.exam_seq ?? 0) - (data.marks.find((m: any) => m.exam_code === b)?.exam_seq ?? 0));
  const subjects: { code: string; name: string }[] = data.trends.map((t: any) => ({ code: t.subject_code, name: t.subject_name }));
  for (const m of data.marks) if (!subjects.some((x) => x.code === m.subject_code)) subjects.push({ code: m.subject_code, name: m.subject_name });
  const cell = (subj: string, exam: string) => data.marks.find((m: any) => m.subject_code === subj && m.exam_code === exam);
  const latest = data.exams[data.exams.length - 1];
  const editable: string[] = data.editable_subjects ?? [];
  const series = focus
    ? [{ name: subjects.find((x) => x.code === focus)?.name ?? focus, color: PALETTE[1],
         points: data.marks.filter((m: any) => m.subject_code === focus).map((m: any) => ({ exam: m.exam_code, pct: m.pct })) },
       { name: "Overall", color: PALETTE[0], points: data.exams.map((e: any) => ({ exam: e.exam_code, pct: e.pct })) }]
    : [{ name: "Overall", color: PALETTE[0], points: data.exams.map((e: any) => ({ exam: e.exam_code, pct: e.pct })) }];

  return (
    <>
      <PageHead crumbs={me?.role === "parent" ? [{ to: "/", label: "My ward" }] : [{ to: "/classes", label: "Classes" }, { to: `/classes/${s.section_id}`, label: s.section_id }]}
        title={<span className="profile"><Initials name={s.name} className="big-avatar" /><span>{s.name}<div className="meta" style={{ fontSize: 13, fontWeight: 400 }}>
          <span>Class {s.section_id}</span><span>{s.stream}</span><span>Admission {s.admission_no}</span>{s.roll_no && <span>Roll {s.roll_no}</span>}
          {s.status === "left" && <span className="chip gray">Left school</span>}</div></span></span>}
        right={<div style={{ display: "flex", gap: 8 }}>
          {me?.role === "admin" && <button className="btn" onClick={() => setEditDetails(true)}>Edit details</button>}
          <Link className="btn primary" to={`/students/${adm}/report`}>Report card</Link>
        </div>} />
      <div className="grid g-wide" style={{ marginBottom: 16 }}>
        <Card title="Progress across exams" sub={focus ? "Click the subject again to show overall only" : "Click a subject below to compare it"}>
          <TrendChart exams={allExams} pass={pass} series={series} />
        </Card>
        <Card title={latest ? examName(latest.exam_code) : "Latest"}>
          <div style={{ display: "flex", gap: 18, alignItems: "center" }}>
            <Ring pct={latest?.pct ?? null} size={110} label="overall" />
            <div className="grid" style={{ gap: 6 }}>
              <span>Rank <b>{latest?.rank_in_section ?? "–"}</b> of {data.section_size} in class</span>
              <span>Rank <b>{latest?.rank_in_grade ?? "–"}</b> in Class {s.section_id.split("-")[0]}</span>
              <span>Total <b>{latest?.total_marks ?? "–"}</b> / {latest?.total_max ?? "–"}</span>
              {latest?.subjects_failed > 0 && <span className="chip bad">{latest.subjects_failed} subject(s) below pass</span>}
            </div>
          </div>
          {data.trends.filter((t: any) => t.at_risk).length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h3 style={{ marginBottom: 6 }}>Needs attention</h3>
              {data.trends.filter((t: any) => t.at_risk).map((t: any) => (
                <div className="list-row" key={t.subject_code}><span>{t.subject_name}</span><RiskChips reasons={t.risk_reasons} /></div>
              ))}
            </div>
          )}
        </Card>
      </div>
      {data.attendance && data.attendance.days > 0 && <AttendanceCard a={data.attendance} />}
      <Card title="Marks" sub={editable.length ? `You can correct ${editable.length === subjects.length ? "any subject" : subjects.filter((x) => editable.includes(x.code)).map((x) => x.name).join(", ")} with the pencil` : "Marks out of the maximum shown"}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Subject</th>{allExams.map((e) => <th key={e} className="num">{examName(e)}</th>)}<th className="num">Change</th></tr></thead>
            <tbody>
              {subjects.map((sub) => {
                const t = data.trends.find((x: any) => x.subject_code === sub.code);
                return (
                  <tr key={sub.code} className="click" onClick={() => setFocus(focus === sub.code ? null : sub.code)}
                    style={focus === sub.code ? { background: "#eef5fe" } : undefined}>
                    <td><b>{sub.name}</b></td>
                    {allExams.map((e) => {
                      const m = cell(sub.code, e);
                      return (
                        <td key={e} className="num">
                          {m ? (m.attendance === "present"
                            ? <span className={`mark-cell ${m.passed === false ? "fail" : ""}`}><b>{Number(m.marks)}</b><small>/ {Number(m.max_marks)}</small></span>
                            : <Attendance a={m.attendance} />) : <span className="muted">–</span>}
                          {editable.includes(sub.code) && (
                            <button className="edit-btn" title="Correct this mark" onClick={(ev) => {
                              ev.stopPropagation();
                              setEditing({ exam: e, subject: sub.code, subjectName: sub.name,
                                current: m ? (m.attendance === "present" ? String(Number(m.marks)) : m.attendance === "absent" ? "AB" : m.attendance === "medical" ? "ML" : "") : "" });
                            }}>✎</button>
                          )}
                        </td>
                      );
                    })}
                    <td className="num">{t?.change_points === null || t?.change_points === undefined ? "–" :
                      <span className={t.change_points >= 0 ? "delta-up" : "delta-down"}>{t.change_points >= 0 ? "+" : ""}{Number(t.change_points).toFixed(0)}</span>}</td>
                  </tr>
                );
              })}
              <tr>
                <td><b>Overall</b></td>
                {allExams.map((e) => { const x = data.exams.find((q: any) => q.exam_code === e); return <td key={e} className="num"><b>{fmtPct(x?.pct ?? null)}</b></td>; })}
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
      {data.teachers && data.teachers.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <TeachersCard rows={data.teachers} trends={data.trends} admin={me?.role === "admin"} section={s.section_id} />
        </div>
      )}
      {edits.data && edits.data.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <Card title="Corrections" sub="Every change to a mark is kept">
            {edits.data.map((e: any, i: number) => (
              <div className="list-row" key={i}>
                <span>{examName(e.exam_code)} · {subjects.find((x) => x.code === e.subject_code)?.name ?? e.subject_code}: {e.old_attendance === "present" ? e.old_marks : e.old_attendance ?? "none"} → <b>{e.new_attendance === "present" ? e.new_marks : e.new_attendance}</b>
                  {e.reason && <span className="muted"> · “{e.reason}”</span>}</span>
                <span className="muted small">{e.edited_by} · {new Date(e.edited_at).toLocaleString()}</span>
              </div>
            ))}
          </Card>
        </div>
      )}
      {editDetails && <StudentForm initial={{ admission_no: s.admission_no, name: s.name, section_id: s.section_id, roll_no: s.roll_no, status: s.status }}
        onClose={() => setEditDetails(false)} onSaved={() => { setEditDetails(false); reload(); }} />}
      {editing && <EditModal t={editing} adm={adm} name={s.name} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); edits.reload(); }} />}
    </>
  );
}

function EditModal({ t, adm, name, onClose, onSaved }: { t: EditTarget; adm: string; name: string; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState(t.current);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api("/marks", { method: "PUT", body: { admission_no: adm, exam_code: t.exam, subject_code: t.subject, value, reason: reason || null } });
      onSaved();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Correct a mark</h2>
        <span className="muted">{name} · {t.subjectName} · {examName(t.exam)}</span>
        <label className="small">New mark (a number, or AB for absent, ML for medical)
          <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} style={{ width: "100%", marginTop: 4 }} /></label>
        <label className="small">Reason (kept with the change)
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. re-totalled the paper" style={{ width: "100%", marginTop: 4 }} /></label>
        {err && <div className="error">{err}</div>}
        <div className="actions"><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !value.trim()} onClick={save}>{busy ? "Saving…" : "Save"}</button></div>
      </div>
    </div>
  );
}

/** Who teaches this student each subject. The principal and correspondent also see how each teacher's classes are doing. */
function TeachersCard({ rows, trends, admin, section }: { rows: any[]; trends: any[]; admin: boolean; section: string }) {
  const mine = (code: string) => trends.find((t: any) => t.subject_code === code)?.latest_pct ?? null;
  if (!admin) {
    return (
      <Card title="Subject teachers" sub={`Who teaches ${section} each subject`}>
        <div className="grid g3" style={{ gap: 8 }}>
          {rows.map((r) => (
            <div className="list-row" key={r.subject_code} style={{ borderBottom: 0 }}>
              <span><span className="muted small">{r.subject_name}</span><br /><b>{r.teacher ?? "Not assigned"}</b></span>
            </div>
          ))}
        </div>
      </Card>
    );
  }
  const of = rows.find((r) => r.of)?.of;
  return (
    <Card title="Subject teachers" sub={`Facts only, from ${rows[0]?.exam_code ? examName(rows[0].exam_code) : "the latest exam"}. Rank is across all ${of ?? ""} teachers, weighing how their classes compare with other sections of the same subject and how much they improved since the last exam.`}>
      <div className="table-wrap">
        <table>
          <thead><tr>
            <th>Subject</th><th>Teacher</th><th className="num">This student</th><th className="num">{section} average</th>
            <th className="num">vs other sections</th><th className="num">Teacher's average</th><th className="num">Teacher's pass rate</th>
            <th className="num">Change since last exam</th><th className="num">Rank</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.subject_code}>
                <td><b>{r.subject_name}</b></td>
                <td>{r.teacher ?? <span className="muted">Not assigned</span>}</td>
                <td className="num">{fmtPct(mine(r.subject_code), 0)}</td>
                <td className="num">{fmtPct(r.class_avg_pct)}</td>
                <td className="num">{r.class_vs_peers === null || r.class_vs_peers === undefined ? "–" : Math.abs(r.class_vs_peers) < 0.05 ? <span className="muted">level</span> :
                  <span className={r.class_vs_peers > 0 ? "delta-up" : "delta-down"}>{r.class_vs_peers > 0 ? "+" : "−"}{Math.abs(r.class_vs_peers).toFixed(1)}</span>}</td>
                <td className="num">{fmtPct(r.teacher_avg_pct)}</td>
                <td className="num">{fmtPct(r.teacher_pass_rate, 0)}</td>
                <td className="num">{r.teacher_change === null || r.teacher_change === undefined ? "–" :
                  <span className={r.teacher_change >= 0 ? "delta-up" : "delta-down"}>{r.teacher_change >= 0 ? "+" : "−"}{Math.abs(r.teacher_change).toFixed(1)}</span>}</td>
                <td className="num">{r.rank ? <span className="teacher-rank">{r.rank}<small>/ {r.of}</small></span> : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Term attendance for one student: the headline figure, month by month, and the last few school days. */
export function AttendanceCard({ a, compact = false }: { a: any; compact?: boolean }) {
  const tone = a.pct < 75 ? "bad" : a.pct < 85 ? "warn" : "good";
  const DOT: Record<string, string> = { present: "P", absent: "A", late: "L", leave: "Lv" };
  return (
    <div style={{ marginBottom: compact ? 0 : 16 }}>
      <Card title="Attendance this term" sub={`${a.present + a.late} of ${a.days} school days in class${a.pct < 75 ? " · below the 75% minimum" : ""}`}
        right={<span className={`chip ${tone}`} style={{ fontSize: 14 }}>{fmtPct(a.pct)}</span>}>
        <div className="att-grid">
          <div className="att-nums">
            <span><b>{a.absent}</b> absent</span><span><b>{a.late}</b> late</span><span><b>{a.leave}</b> on leave</span>
          </div>
          {!compact && a.by_month?.length > 0 && (
            <div className="months">
              {a.by_month.map((m: any) => (
                <div key={m.month} className="month" title={`${m.present + m.late} of ${m.days} days`}>
                  <span className={`chip ${m.pct < 75 ? "bad" : m.pct < 85 ? "warn" : "gray"}`}>{fmtPct(m.pct, 0)}</span>
                  <small>{new Date(m.month + "-15T12:00:00Z").toLocaleDateString("en-IN", { month: "short" })}</small>
                </div>
              ))}
            </div>
          )}
          {a.recent?.length > 0 && (
            <div>
              <small className="muted">Last {a.recent.length} school days</small>
              <div className="dots">{a.recent.map((r: any) => <i key={r.day} className={r.status} title={`${fmtDay(r.day)}: ${r.status}`}>{DOT[r.status]}</i>)}</div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
