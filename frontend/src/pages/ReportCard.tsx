import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { api, fmtPct } from "../api";
import { useAuth } from "../auth";
import { Attendance, ErrorBox, Loading, PageHead } from "../components/ui";
import { useData } from "../useData";

const GRADES = "A1 91–100 · A2 81–90 · B1 71–80 · B2 61–70 · C1 51–60 · C2 41–50 · D 35–40 · E below 35";

/** One student's report card for one exam: printable, and saveable as a PDF from the browser's print dialog. */
export default function ReportCardPage() {
  const { adm = "" } = useParams();
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const exam = params.get("exam");
  const { data, error, reload } = useData<any>(`/students/${adm}/report${exam ? `?exam=${exam}` : ""}`);
  const [remark, setRemark] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (data) { setRemark(data.remark ?? ""); setEditing(false); } }, [data]);
  if (error && error.startsWith("No exam results")) return (
    <div><div className="page-head"><h1>Report card</h1><p>No marks have been entered for this student yet.</p></div>
      <div className="card"><p>The report card appears once any exam has marks for this student. Teachers enter marks on the Enter marks page.</p>
        <button className="btn" onClick={() => history.back()}>Back</button></div></div>);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const s = data.student;
  const saveRemark = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/students/${adm}/remark`, { method: "PUT", body: { exam_code: data.exam_code, remark } });
      reload();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const att = data.attendance;
  return (
    <>
      <div className="no-print">
        <PageHead crumbs={me?.role === "parent" ? [{ to: "/", label: "My ward" }, { to: `/students/${adm}`, label: s.name }]
          : [{ to: `/students/${adm}`, label: s.name }]}
          title="Report card" sub="Choose an exam. Print or save as PDF from your browser."
          right={<div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <div className="seg">{data.exams.map((e: any) => (
              <button key={e.exam_code} className={e.exam_code === data.exam_code ? "on" : ""} onClick={() => setParams({ exam: e.exam_code }, { replace: true })}>{e.name}</button>))}</div>
            <button className="btn primary" onClick={() => window.print()}>Print or save PDF</button>
          </div>} />
      </div>
      <article className="report">
        <header className="rc-head">
          <div className="rc-brand"><span className="brand-mark"><svg width="22" height="22" viewBox="0 0 32 32"><path d="M3 22c5-7 9-7 13-3s6 2 13-3" stroke="#ffffff" strokeWidth="3" fill="none" strokeLinecap="round" /></svg></span>
            <div><b>{data.school}</b>{data.school_address && <small>{data.school_address}</small>}<small>Progress report · {data.exam_name} · {data.academic_year}</small></div></div>
          <span className={`chip ${data.result === "Pass" ? "good" : "warn"}`}>{data.result}</span>
        </header>
        <div className="rc-facts">
          <div><small>Student</small><b>{s.name}</b></div>
          <div><small>Class</small><b>{s.section_id} · {s.stream}</b></div>
          <div><small>Admission no</small><b>{s.admission_no}</b></div>
          <div><small>Roll no</small><b>{s.roll_no ?? "–"}</b></div>
          <div><small>Class teacher</small><b>{data.class_teacher ?? "–"}</b></div>
        </div>
        {data.subjects.length === 0 ? <div className="empty">No marks have been entered for this exam yet.</div> : (
          <div className="rc-scroll">
          <table className="rc-table">
            <thead><tr><th>Subject</th><th>Teacher</th><th className="num">Marks</th><th className="num">Out of</th><th className="num">%</th><th>Grade</th></tr></thead>
            <tbody>
              {data.subjects.map((m: any) => (
                <tr key={m.subject_code}>
                  <td><b>{m.subject_name}</b></td>
                  <td className="muted">{m.teacher ?? "–"}</td>
                  <td className="num">{m.attendance === "present" ? <b className={m.passed === false ? "bad-text" : ""}>{Number(m.marks)}</b> : <Attendance a={m.attendance} />}</td>
                  <td className="num muted">{Number(m.max_marks)}</td>
                  <td className="num">{fmtPct(m.pct, 0)}</td>
                  <td>{m.grade ? <span className={`grade g-${m.grade[0]}`}>{m.grade}</span> : "–"}</td>
                </tr>
              ))}
              <tr className="rc-total">
                <td colSpan={2}><b>Total</b></td>
                <td className="num"><b>{data.total_marks === null ? "–" : Number(data.total_marks)}</b></td>
                <td className="num">{data.total_max === null ? "–" : Number(data.total_max)}</td>
                <td className="num"><b>{fmtPct(data.pct)}</b></td>
                <td />
              </tr>
            </tbody>
          </table>
          </div>
        )}
        <div className="rc-summary">
          <div><small>Rank in class</small><b>{data.rank_in_section ?? "–"}</b><span className="muted"> of {data.section_size}</span></div>
          <div><small>Since {data.prev_exam?.name ?? "last exam"}</small>
            {data.prev_exam && data.pct !== null ? <b className={data.pct >= data.prev_exam.pct ? "ok-text" : "bad-text"}>{data.pct >= data.prev_exam.pct ? "▲" : "▼"} {Math.abs(data.pct - data.prev_exam.pct).toFixed(1)} pts</b> : <b>–</b>}
            {data.prev_exam && <span className="muted"> from {fmtPct(data.prev_exam.pct)}</span>}</div>
          <div><small>Attendance this term</small><b>{fmtPct(att?.pct)}</b><span className="muted"> · {att ? `${att.present + att.late} of ${att.days} days` : "–"}</span></div>
          <div><small>Subjects below pass</small><b>{data.subjects_failed}</b></div>
        </div>
        <section className="rc-remark">
          <small>Class teacher's remark</small>
          {editing ? (
            <>
              <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} maxLength={600} autoFocus
                placeholder="A short note for the parent about this exam" />
              {err && <div className="error">{err}</div>}
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }} className="no-print">
                <button className="btn" onClick={() => { setRemark(data.remark ?? ""); setEditing(false); }}>Cancel</button>
                <button className="btn primary" disabled={busy} onClick={saveRemark}>{busy ? "Saving…" : "Save remark"}</button>
              </div>
            </>
          ) : (
            <p>{data.remark || <span className="muted">No remark yet.</span>}
              {data.remark_editable && <button className="btn link no-print" onClick={() => setEditing(true)}>{data.remark ? "Edit" : "Write a remark"}</button>}</p>
          )}
        </section>
        <div className="rc-sign">
          <span>Class teacher</span><span>Principal</span><span>Parent</span>
        </div>
        <footer className="rc-foot">Grades: {GRADES}. Pass mark {data.pass_pct}%. Made-up sample data for the pilot.</footer>
      </article>
    </>
  );
}
