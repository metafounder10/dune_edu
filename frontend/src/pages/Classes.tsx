import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { examName, fmtPct } from "../api";
import { Bars, Ring } from "../components/charts";
import { ExamPicker } from "../components/ExamPicker";
import { Card, ErrorBox, Kpi, Loading, PageHead, PctChip } from "../components/ui";
import { streamOf, useMeta } from "../meta";
import { useData } from "../useData";

export function ClassesPage() {
  const meta = useMeta();
  const [exam, setExam] = useState<string | null>(null);
  const { data, error } = useData<any>(`/overview${exam ? `?exam=${exam}` : ""}`);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const grades = [11, 12].filter((g) => data.sections.some((s: any) => s.section_id.startsWith(`${g}-`)));
  return (
    <>
      <PageHead title="Classes" sub={`${examName(data.exam_code)} results by class`} right={<ExamPicker value={exam ?? data.exam_code} onChange={setExam} />} />
      {grades.map((g) => (
        <div key={g} style={{ marginBottom: 22 }}>
          <h2 style={{ marginBottom: 12 }}>Class {g}</h2>
          <div className="grid g4">
            {data.sections.filter((s: any) => s.section_id.startsWith(`${g}-`)).map((s: any) => (
              <Link key={s.section_id} to={`/classes/${s.section_id}`} className="card class-card">
                <div className="top">
                  <div><div className="sec">{s.section_id}</div><div className="stream">{streamOf(meta, s.section_id)}</div></div>
                  <Ring pct={s.avg_pct} size={62} />
                </div>
                <div className="stats">
                  <span><b>{s.students}</b>students</span>
                  <span><b>{fmtPct(s.all_pass_rate, 0)}</b>all clear</span>
                  <span><b>{s.with_fails}</b>with a fail</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

export function ClassView() {
  const { id = "" } = useParams();
  const meta = useMeta();
  const nav = useNavigate();
  const [exam, setExam] = useState<string | null>(null);
  const { data, error } = useData<any>(`/sections/${id}${exam ? `?exam=${exam}` : ""}`);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const pass = meta?.pass_pct ?? 35;
  const teachers = Object.fromEntries((meta?.assignments ?? []).filter((a) => a.section_id === id).map((a) => [a.subject_code, a.teacher]));
  const scored = data.students.filter((s: any) => s.pct !== null);
  const avg = scored.reduce((a: number, s: any) => a + s.pct, 0) / Math.max(1, scored.length);
  const flagged = data.students.filter((s: any) => s.risk_subjects.length > 0).length;
  return (
    <>
      <PageHead crumbs={[{ to: "/classes", label: "Classes" }, { to: `/classes/${id}`, label: id }]}
        title={`Class ${id}`} sub={`${streamOf(meta, id)} · ${data.students.length} students · ${examName(data.exam_code)}`}
        right={<ExamPicker value={exam ?? data.exam_code} onChange={setExam} />} />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi tone="accent" label="Class average" value={fmtPct(avg)} sub={examName(data.exam_code)} />
        <Kpi label="Top score" value={fmtPct(scored[0]?.pct ?? null)} sub={scored[0]?.student_name} />
        <Kpi label="Passed every subject" value={data.students.filter((s: any) => s.subjects_failed === 0).length} sub={`of ${data.students.length}`} />
        <Kpi tone="warn" label="Need attention" value={flagged} sub="students with a flag" />
      </div>
      <div className="grid g-wide">
        <Card title="Students" sub="Ranked by overall %, click a row for the full report">
          <div className="table-wrap">
            <table>
              <thead><tr><th className="num">#</th><th>Name</th><th className="num">Overall</th><th className="num">Fails</th><th>Flags</th></tr></thead>
              <tbody>
                {data.students.map((s: any) => (
                  <tr key={s.admission_no} className="click" onClick={() => nav(`/students/${s.admission_no}`)}>
                    <td className="num muted">{s.rank_in_section ?? "–"}</td>
                    <td><b>{s.student_name}</b><div className="muted small">{s.admission_no}</div></td>
                    <td className="num"><PctChip pct={s.pct} pass={pass} /></td>
                    <td className="num">{s.subjects_failed || ""}{s.subjects_absent ? <span className="muted small"> ({s.subjects_absent} absent)</span> : ""}</td>
                    <td><span className="chips">{s.risk_subjects.map((r: string) => <span key={r} className="chip warn">{r}</span>)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="grid" style={{ alignContent: "start" }}>
          <Card title="Subject averages" sub="Line marks the pass mark">
            <Bars pass={pass} rows={data.subjects.map((s: any) => ({ label: s.subject_name, value: s.avg_pct }))} />
          </Card>
          <Card title="Subject results">
            <div className="table-wrap">
              <table>
                <thead><tr><th>Subject</th><th className="num">Pass</th><th className="num">Median</th><th className="num">High</th></tr></thead>
                <tbody>
                  {data.subjects.map((s: any) => (
                    <tr key={s.subject_code}>
                      <td><b>{s.subject_name}</b><div className="muted small">{teachers[s.subject_code] ?? ""}{s.absent ? ` · ${s.absent} absent` : ""}</div></td>
                      <td className="num">{fmtPct(s.pass_rate, 0)}</td><td className="num">{fmtPct(s.median_pct, 0)}</td><td className="num">{fmtPct(s.top_pct, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
