import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { StudentForm } from "../components/StudentForm";
import { Card, ErrorBox, Level, Loading, PageHead } from "../components/ui";
import { useMeta } from "../meta";
import { useData } from "../useData";

export default function StudentsPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get("risk") ? "risk" : "all");
  const [q, setQ] = useState("");
  const [sec, setSec] = useState("");
  const meta = useMeta();
  const nav = useNavigate();
  const { me } = useAuth();
  const [adding, setAdding] = useState(false);
  const all = useData<any[]>("/students");
  const risk = useData<any[]>("/attention");
  const byAdm = useMemo(() => new Map((risk.data ?? []).map((r) => [r.admission_no, r])), [risk.data]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (all.data ?? []).filter((s) => (!sec || s.section_id === sec) &&
      (!needle || s.name.toLowerCase().includes(needle) || s.admission_no.includes(needle)));
  }, [all.data, q, sec]);
  const riskRows = useMemo(() => (risk.data ?? []).filter((r) => !sec || r.section_id === sec), [risk.data, sec]);

  if (all.error) return <ErrorBox msg={all.error} />;
  if (!all.data) return <Loading />;
  return (
    <>
      <PageHead title="Students" sub={`${all.data.length} students you can see`}
        right={<div style={{ display: "flex", gap: 8 }}>{me?.role === "admin" && <button className="btn primary" onClick={() => setAdding(true)}>Add a student</button>}<div className="seg"><button className={tab === "all" ? "on" : ""} onClick={() => setTab("all")}>All students</button>
          <button className={tab === "risk" ? "on" : ""} onClick={() => setTab("risk")}>Needs attention ({risk.data?.length ?? "…"})</button></div></div>} />
      {adding && <StudentForm onClose={() => setAdding(false)} onSaved={(r: any) => { setAdding(false); nav(`/students/${r.admission_no}`); }} />}
      <Card>
        <div style={{ display: "flex", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
          {tab === "all" && <input placeholder="Search by name or admission number" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 220 }} />}
          <select value={sec} onChange={(e) => setSec(e.target.value)}>
            <option value="">All classes</option>
            {(meta?.sections ?? []).map((s) => <option key={s.section_id} value={s.section_id}>{s.section_id} · {s.stream}</option>)}
          </select>
        </div>
        <div className="table-wrap">
          {tab === "all" ? (
            <table>
              <thead><tr><th>Name</th><th>Admission no</th><th>Class</th><th>Group</th><th className="num">Roll</th><th>Status</th><th>Attention</th></tr></thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.admission_no} className="click" onClick={() => nav(`/students/${s.admission_no}`)}>
                    <td><b>{s.name}</b></td><td className="muted">{s.admission_no}</td><td>{s.section_id}</td><td className="muted">{s.stream}</td>
                    <td className="num">{s.roll_no}</td><td>{s.status === "left" ? <span className="chip gray">Left</span> : <span className="chip good">Active</span>}</td>
                    <td>{byAdm.get(s.admission_no) ? <Level level={byAdm.get(s.admission_no).level} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table>
              <thead><tr><th className="num">#</th><th>Name</th><th>Class</th><th>Level</th><th>Why</th><th>Subjects</th></tr></thead>
              <tbody>
                {riskRows.map((r, i) => (
                  <tr key={r.admission_no} className="click" onClick={() => nav(`/students/${r.admission_no}`)}>
                    <td className="num muted">{i + 1}</td><td><b>{r.student_name}</b><div className="muted small">{r.admission_no}</div></td>
                    <td>{r.section_id}</td><td><Level level={r.level} /></td><td>{r.reason}</td>
                    <td><span className="chips">{r.subjects.map((x: string) => <span key={x} className="chip gray">{x}</span>)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(tab === "all" ? rows : riskRows).length === 0 && <div className="empty">Nothing to show.</div>}
        </div>
      </Card>
    </>
  );
}
