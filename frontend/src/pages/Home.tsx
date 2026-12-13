import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { examName, fmtPct } from "../api";
import { useAuth } from "../auth";
import { Bars, Columns, Ring, TrendChart, PALETTE } from "../components/charts";
import { ExamPicker } from "../components/ExamPicker";
import { Card, ErrorBox, Kpi, Loading, PageHead, PctChip, RiskChips, Initials } from "../components/ui";
import { streamOf, useMeta } from "../meta";
import { useData } from "../useData";

export default function Home() {
  const { me } = useAuth();
  if (me?.role === "parent") return <ParentHome />;
  if (me?.role === "teacher") return <TeacherHome />;
  return <SchoolHome />;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/* ------------------------------------------------------------------ principal / correspondent */
function SchoolHome() {
  const { me } = useAuth();
  const meta = useMeta();
  const nav = useNavigate();
  const [exam, setExam] = useState<string | null>(null);
  const { data, error } = useData<any>(`/home${exam ? `?exam=${exam}` : ""}`);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const ov = data.overview;
  const pass = meta?.pass_pct ?? 35;
  const allPass = ov.sections.reduce((a: number, s: any) => a + s.all_clear, 0);
  return (
    <>
      <PageHead title={`${greeting()}, ${me!.name.split(" ").slice(-1)[0]}`}
        sub={`Whole-school view · Classes 11 and 12 · ${examName(ov.exam_code)} ${meta?.academic_year ?? ""}`}
        right={<ExamPicker value={exam ?? ov.exam_code} onChange={setExam} />} />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi tone="accent" label="Students" value={ov.students} sub={`${ov.sections.length} classes`} />
        <Kpi label="School average" value={fmtPct(ov.avg_pct)} sub={examName(ov.exam_code)} />
        <Kpi label="Passed every subject" value={`${allPass}`} sub={`${fmtPct((allPass * 100) / Math.max(1, ov.students), 0)} of students`} />
        <Kpi tone="warn" label="Need attention" value={data.at_risk_total} sub="subject flags across the school" />
      </div>
      <div className="grid g-wide" style={{ marginBottom: 16 }}>
        <Card title="Classes" sub="Average score and how many students passed every subject">
          <div className="grid g4">
            {ov.sections.map((s: any) => (
              <Link to={`/classes/${s.section_id}`} key={s.section_id} className="card class-card" style={{ padding: 14, boxShadow: "none" }}>
                <div className="top">
                  <div><div className="sec">{s.section_id}</div><div className="stream">{streamOf(meta, s.section_id)}</div></div>
                  <Ring pct={s.avg_pct} size={54} />
                </div>
                <div className="stats">
                  <span><b>{s.students}</b>students</span>
                  <span><b>{fmtPct(s.all_pass_rate, 0)}</b>all clear</span>
                </div>
              </Link>
            ))}
          </div>
        </Card>
        <Card title="Score spread" sub={`Students by overall %, ${examName(ov.exam_code)}`}>
          <Columns data={ov.distribution} />
        </Card>
      </div>
      <div className="grid g2">
        <Card title="Subjects" sub="Average % across the school (line marks the pass mark)">
          <Bars pass={pass} rows={ov.subjects.map((s: any) => ({ label: s.subject_name, value: s.avg_pct, sub: `Pass rate ${fmtPct(s.pass_rate)}` }))} />
        </Card>
        <Card title="Needs attention" sub="Latest mark below pass, a drop of 15+ points, or absent"
          right={<Link className="btn" to="/students?risk=1">See all</Link>}>
          {data.at_risk.length === 0 && <div className="empty">No one is flagged. 🎉</div>}
          {data.at_risk.map((r: any, i: number) => (
            <div className="list-row" key={i} onClick={() => nav(`/students/${r.admission_no}`)} style={{ cursor: "pointer" }}>
              <span>
                <b className="name">{r.student_name}</b> <span className="muted small">{r.section_id} · {r.subject_name}</span>
              </span>
              <span className="chips"><PctChip pct={r.latest_pct} pass={pass} /><RiskChips reasons={r.risk_reasons} /></span>
            </div>
          ))}
        </Card>
      </div>
      <div style={{ marginTop: 16 }}>
        <Card title="Latest data uploads" sub="Every upload is checked; problems are listed row by row"
          right={<Link className="btn" to="/uploads">Open</Link>}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>File</th><th>Type</th><th>Status</th><th className="num">Rows used</th><th className="num">Rejected</th></tr></thead>
              <tbody>
                {data.uploads.map((b: any) => (
                  <tr key={b.batch_id} className="click" onClick={() => nav(`/uploads/${b.batch_id}`)}>
                    <td>{b.filename}</td><td className="muted">{b.dataset}</td>
                    <td><span className={`chip ${b.status === "accepted" ? "good" : b.status === "partial" ? "warn" : "bad"}`}>{b.status}</span></td>
                    <td className="num">{b.rows_ok + b.rows_warned}</td><td className="num">{b.rows_rejected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ teacher */
function TeacherHome() {
  const { me } = useAuth();
  const meta = useMeta();
  const nav = useNavigate();
  const [exam, setExam] = useState<string | null>(null);
  const { data, error } = useData<any>(`/home${exam ? `?exam=${exam}` : ""}`);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const pass = meta?.pass_pct ?? 35;
  return (
    <>
      <PageHead title={`${greeting()}, ${me!.name}`} sub={`${me!.title} · ${data.classes.length} classes · ${examName(data.overview.exam_code)}`}
        right={<ExamPicker value={exam ?? data.overview.exam_code} onChange={setExam} />} />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi tone="accent" label="My students" value={data.overview.students} sub={`${data.classes.length} classes`} />
        <Kpi label="Average in my classes" value={fmtPct(data.overview.avg_pct)} sub="all subjects" />
        <Kpi label="Flags in my subjects" value={data.at_risk.length} tone="warn" sub="students to follow up" />
        <Kpi label="Exams loaded" value={data.overview.exams.length} sub={data.overview.exams.map((e: any) => e.name).join(", ")} />
      </div>
      <h2 style={{ margin: "6px 0 12px" }}>My classes</h2>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        {data.classes.map((c: any) => (
          <Link to={`/classes/${c.section_id}`} key={c.section_id} className="card class-card">
            <div className="top">
              <div><div className="sec">{c.section_id}</div><div className="stream">{streamOf(meta, c.section_id)} · {c.students} students</div></div>
              {c.at_risk > 0 && <span className="chip warn">{c.at_risk} flagged</span>}
            </div>
            {c.subjects.map((s: any) => (
              <div key={s.subject_code} style={{ marginTop: 12 }}>
                <div className="muted small" style={{ marginBottom: 2 }}>{s.subject_name}</div>
                <Bars pass={pass} rows={[{ label: "Average", value: s.avg_pct }, { label: "Pass rate", value: s.pass_rate }]} />
              </div>
            ))}
          </Link>
        ))}
      </div>
      <Card title="Students to follow up in my subjects" sub="Click a name to open the student and correct a mark if needed">
        {data.at_risk.length === 0 && <div className="empty">No one is flagged in your subjects.</div>}
        <div className="table-wrap">
          <table>
            {data.at_risk.length > 0 && <thead><tr><th>Student</th><th>Class</th><th>Subject</th><th className="num">Before</th><th className="num">Latest</th><th>Why</th></tr></thead>}
            <tbody>
              {data.at_risk.map((r: any, i: number) => (
                <tr key={i} className="click" onClick={() => nav(`/students/${r.admission_no}`)}>
                  <td><b>{r.student_name}</b></td><td>{r.section_id}</td><td>{r.subject_name}</td>
                  <td className="num">{fmtPct(r.prev_pct, 0)}</td><td className="num"><PctChip pct={r.latest_pct} pass={pass} /></td>
                  <td><RiskChips reasons={r.risk_reasons} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

/* ------------------------------------------------------------------ parent */
function ParentHome() {
  const { me } = useAuth();
  const meta = useMeta();
  const { data, error } = useData<any>("/home");
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const pass = meta?.pass_pct ?? 35;
  const plural = data.children.length > 1;
  return (
    <>
      <PageHead title={`${greeting()}, ${me!.name}`} sub={plural ? "Here is how your children are doing" : "Here is how your ward is doing"} />
      <div className="grid" style={{ gap: 18 }}>
        {data.children.map((d: any) => {
          const s = d.student;
          const latest = d.exams[d.exams.length - 1];
          const prev = d.exams[d.exams.length - 2];
          const diff = latest && prev && latest.pct !== null && prev.pct !== null ? latest.pct - prev.pct : null;
          const exams = d.exams.map((e: any) => e.exam_code);
          const risky = d.trends.filter((t: any) => t.at_risk);
          return (
            <Card key={s.admission_no}>
              <div className="ward">
                <Ring pct={latest?.pct ?? null} size={120} label={latest ? examName(latest.exam_code) : ""} />
                <div>
                  <div className="profile" style={{ gap: 12 }}>
                    <Initials name={s.name} className="big-avatar" />
                    <div>
                      <h2 style={{ fontSize: 22 }}>{s.name}</h2>
                      <div className="meta">
                        <span>Class {s.section_id}</span><span>{s.stream}</span>
                        {latest?.rank_in_section && <span>Rank {latest.rank_in_section} of {d.section_size}</span>}
                        {diff !== null && <span className={diff >= 0 ? "delta-up" : "delta-down"}>{diff >= 0 ? "▲" : "▼"} {Math.abs(diff).toFixed(1)} points since {examName(prev.exam_code)}</span>}
                      </div>
                    </div>
                  </div>
                  {risky.length > 0 && (
                    <div className="notice" style={{ marginTop: 12 }}>
                      Worth a conversation: {risky.map((t: any) => t.subject_name).join(", ")}. Teachers flag a subject when the latest mark is below pass, drops by 15 or more points, or a paper was missed.
                    </div>
                  )}
                </div>
              </div>
              <div className="grid g2" style={{ marginTop: 18 }}>
                <div>
                  <h3 style={{ marginBottom: 8 }}>Overall across exams</h3>
                  <TrendChart exams={exams} pass={pass} series={[{ name: "Overall", color: PALETTE[0], points: d.exams.map((e: any) => ({ exam: e.exam_code, pct: e.pct })) }]} />
                </div>
                <div>
                  <h3 style={{ marginBottom: 8 }}>Subjects, {latest ? examName(latest.exam_code) : ""}</h3>
                  <Bars pass={pass} rows={d.trends.map((t: any) => ({ label: t.subject_name, value: t.latest_pct }))} />
                </div>
              </div>
              <div style={{ marginTop: 14, textAlign: "right" }}>
                <Link className="btn primary" to={`/students/${s.admission_no}`}>Full report</Link>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
