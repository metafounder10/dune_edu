import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Card, ErrorBox, Loading, PageHead, PctChip, RiskChips } from "../components/ui";
import { useMeta } from "../meta";
import { useData } from "../useData";

export default function StudentsPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get("risk") ? "risk" : "all");
  const [q, setQ] = useState("");
  const [sec, setSec] = useState("");
  const meta = useMeta();
  const nav = useNavigate();
  const all = useData<any[]>("/students");
  const risk = useData<any[]>("/at-risk");
  const pass = meta?.pass_pct ?? 35;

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
        right={<div className="seg"><button className={tab === "all" ? "on" : ""} onClick={() => setTab("all")}>All students</button>
          <button className={tab === "risk" ? "on" : ""} onClick={() => setTab("risk")}>Needs attention ({risk.data?.length ?? "…"})</button></div>} />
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
              <thead><tr><th>Name</th><th>Admission no</th><th>Class</th><th>Group</th><th className="num">Roll</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.admission_no} className="click" onClick={() => nav(`/students/${s.admission_no}`)}>
                    <td><b>{s.name}</b></td><td className="muted">{s.admission_no}</td><td>{s.section_id}</td><td className="muted">{s.stream}</td>
                    <td className="num">{s.roll_no}</td><td>{s.status === "left" ? <span className="chip gray">Left</span> : <span className="chip good">Active</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table>
              <thead><tr><th>Name</th><th>Class</th><th>Subject</th><th className="num">Before</th><th className="num">Latest</th><th>Why</th></tr></thead>
              <tbody>
                {riskRows.map((r, i) => (
                  <tr key={i} className="click" onClick={() => nav(`/students/${r.admission_no}`)}>
                    <td><b>{r.student_name}</b></td><td>{r.section_id}</td><td>{r.subject_name}</td>
                    <td className="num muted">{r.prev_pct === null ? "–" : `${Math.round(r.prev_pct)}%`}</td>
                    <td className="num"><PctChip pct={r.latest_pct} pass={pass} /></td><td><RiskChips reasons={r.risk_reasons} /></td>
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
