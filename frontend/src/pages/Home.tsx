import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { examName, fmtPct } from "../api";
import { useAuth } from "../auth";
import { Bars, Columns, Ring, TrendChart, PALETTE } from "../components/charts";
import { ExamPicker } from "../components/ExamPicker";
import { AttentionPanel, Card, Delta, ErrorBox, Initials, Kpi, Loading, PageHead } from "../components/ui";
import { streamOf, useMeta } from "../meta";
import { useData } from "../useData";

export default function Home() {
  const { me } = useAuth();
  if (me?.role === "parent") return <ParentHome />;
  return <DashboardHome />;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/* ------------------------------------------------------------------ before any marks are in */
function FirstDays({ teacher }: { teacher: boolean }) {
  const { me } = useAuth();
  return (
    <>
      <PageHead title={`${greeting()}, ${me!.name}`} sub="No exam results yet. The dashboard fills in once the first marks are entered." />
      <div className="quick" style={{ marginBottom: 16 }}>
        {(me!.class_of ?? []).map((c) => <Link key={c} className="btn primary" to={`/attendance/${c}`}>Take today's register · {c}</Link>)}
        {me!.role === "admin" && <Link className="btn primary" to="/setup">Go-live checklist</Link>}
        <Link className="btn" to="/attendance">Attendance</Link>
        <Link className="btn" to="/marks">Enter marks</Link>
      </div>
      <Card title={teacher ? "Getting started" : "Getting the school ready"}>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
          {teacher ? <>
            <li>If you are a class teacher, take the register each morning from the button above.</li>
            <li>Marks can be entered once the principal adds the first exam.</li>
          </> : <>
            <li>Follow the go-live checklist: school details, classes, students, teachers and sign-ins.</li>
            <li>Add the first exam on School › Exams so teachers can enter marks.</li>
            <li>Results, trends and students who need attention appear here after that.</li>
          </>}
        </ul>
      </Card>
    </>
  );
}

/* ------------------------------------------------------------------ principal / correspondent / teacher */
function DashboardHome() {
  const { me } = useAuth();
  const meta = useMeta();
  const nav = useNavigate();
  const [exam, setExam] = useState<string | null>(null);
  const { data, error } = useData<any>(`/home${exam ? `?exam=${exam}` : ""}`);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const teacher = data.kind === "teacher";
  const a = data.analytics;
  if (!a.exam_code) return <FirstDays teacher={teacher} />;
  const k = a.kpis;
  const pass = meta?.pass_pct ?? 35;
  const prev = k.prev_exam ? examName(k.prev_exam) : undefined;
  const urgent = data.attention.filter((x: any) => x.level === "urgent").length;
  const exams = a.trend.map((t: any) => t.exam_code);
  const subjectNames = teacher ? Array.from(new Set(data.classes.map((c: any) => c.subject_name))).join(" & ") : "";
  const name = teacher ? me!.name : me!.name.split(" ").slice(-1)[0];
  return (
    <>
      <PageHead title={`${greeting()}, ${name}`}
        sub={teacher
          ? `${subjectNames} · ${data.classes.length} class${data.classes.length > 1 ? "es" : ""} · ${examName(a.exam_code)}`
          : `Whole school · Classes 11 and 12 · ${examName(a.exam_code)} ${meta?.academic_year ?? ""}`}
        right={<ExamPicker value={exam ?? a.exam_code} onChange={setExam} />} />
      <div className="with-rail">
        <div className="grid" style={{ gap: 16 }}>
          <div className="quick">
            {(me!.class_of ?? []).map((c) => <Link key={c} className="btn primary" to={`/attendance/${c}`}>Take today's register · {c}</Link>)}
            <Link className="btn" to="/marks">Enter marks</Link>
            <Link className="btn" to="/attendance">Attendance</Link>
            {!teacher && <Link className="btn" to="/school?tab=signins">Sign-ins</Link>}
            {me!.role === "admin" && <Link className="btn" to="/setup">Go-live checklist</Link>}
          </div>
          <Card className="summary">
            <div className="tag">{teacher ? "Your classes at a glance" : "The school at a glance"}</div>
            <ul>{data.summary.map((line: string) => <li key={line}>{line}</li>)}</ul>
          </Card>
          <div className="grid g4">
            <Kpi label={teacher ? "My students" : "Students"} value={k.students ?? "–"}
              sub={teacher ? `${data.classes.length} class${data.classes.length > 1 ? "es" : ""}` : `${a.by_section.length} classes`} />
            <Kpi label={teacher ? `Average in ${subjectNames}` : "School average"} value={fmtPct(k.avg_pct)} sub={<Delta v={k.avg_change} since={prev} />} />
            <Kpi tone="good" label={teacher ? `Passed ${subjectNames}` : "Passed every subject"} value={fmtPct(k.pass_rate)} sub={<Delta v={k.pass_change} since={prev} />} />
            <Kpi tone="warn" label="Need attention" value={data.attention.length} sub={urgent ? `${urgent} urgent` : "none urgent"} />
          </div>
          <div className="grid g2">
            <Card title="Across the year" sub="Average mark and share of students passing, by exam">
              <TrendChart exams={exams} pass={pass} series={[
                { name: "Average mark", color: PALETTE[0], points: a.trend.map((t: any) => ({ exam: t.exam_code, pct: t.avg_pct })) },
                { name: teacher ? "Students passing" : "Passing every subject", color: PALETTE[1], points: a.trend.map((t: any) => ({ exam: t.exam_code, pct: t.pass_rate })) },
              ]} />
            </Card>
            <Card title="Mark spread" sub={`Students by overall mark, ${examName(a.exam_code)}`}>
              <Columns data={a.distribution} />
            </Card>
            <Card title={teacher ? "My classes" : "Classes"} sub={`Average mark, ${examName(a.exam_code)}. Click a class to open it.`}>
              <Bars pass={pass} onPick={(id) => nav(`/classes/${id}`)}
                rows={a.by_section.map((s: any) => ({ key: s.section_id, label: `${s.section_id} · ${streamOf(meta, s.section_id)}`, value: s.avg_pct,
                  sub: `${s.students} students, ${fmtPct(s.pass_rate, 0)} passing` }))} />
            </Card>
            {teacher && data.classes.length > 0 && a.by_subject.length <= 1 ? (
              <Card title="Class by class" sub="Pass rate and students needing attention">
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Class</th><th>Subject</th><th className="num">Average</th><th className="num">Passed</th><th className="num">Attention</th></tr></thead>
                    <tbody>
                      {data.classes.map((c: any) => (
                        <tr key={c.section_id + c.subject_code} className="click" onClick={() => nav(`/classes/${c.section_id}`)}>
                          <td><b>{c.section_id}</b></td><td className="muted">{c.subject_name}</td>
                          <td className="num">{fmtPct(c.avg_pct)}</td><td className="num">{c.passed}/{c.appeared}</td>
                          <td className="num">{c.attention ? <span className="chip warn">{c.attention}</span> : <span className="muted">0</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : (
              <Card title="Subjects" sub={`Strongest to weakest, ${examName(a.exam_code)}`}>
                <Bars pass={pass} rows={a.by_subject.slice(0, 9).map((s: any) => ({ label: s.subject_name, value: s.avg_pct, sub: `${fmtPct(s.pass_rate, 0)} passing` }))} />
              </Card>
            )}
          </div>
          <div style={{ textAlign: "right" }}>
            <Link className="btn" to="/analytics">Explore more in Analytics →</Link>
          </div>
        </div>
        <AttentionPanel items={data.attention} sub="latest results" onOpen={(adm) => nav(`/students/${adm}`)} />
      </div>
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
                        {d.attendance?.days > 0 && <span>Attendance {fmtPct(d.attendance.pct)}</span>}
                        {diff !== null && <span className={diff >= 0 ? "delta-up" : "delta-down"}>{diff >= 0 ? "▲" : "▼"} {Math.abs(diff).toFixed(1)} points since {examName(prev.exam_code)}</span>}
                      </div>
                    </div>
                  </div>
                  {d.attendance?.days > 0 && d.attendance.pct < 85 && (
                    <div className="notice" style={{ marginTop: 12 }}>
                      Attendance is {fmtPct(d.attendance.pct)} this term ({d.attendance.absent} days absent). The school expects at least 75%.
                    </div>
                  )}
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
              <div style={{ marginTop: 14, display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <Link className="btn" to={`/students/${s.admission_no}`}>All marks and attendance</Link>
                <Link className="btn primary" to={`/students/${s.admission_no}/report`}>Report card</Link>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
