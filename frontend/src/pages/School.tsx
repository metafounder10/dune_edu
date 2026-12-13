import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { examName, fmtPct } from "../api";
import { ExamPicker } from "../components/ExamPicker";
import { Card, Delta, ErrorBox, Initials, Kpi, Loading, PageHead } from "../components/ui";
import { useData } from "../useData";

/** Who is who in the school, for the principal and correspondent. Read-only in this phase. */
export default function SchoolPage() {
  const [tab, setTab] = useState<"teachers" | "classes" | "parents">("teachers");
  const [exam, setExam] = useState<string | null>(null);
  const nav = useNavigate();
  const school = useData<any>("/school");
  const perf = useData<any>(`/teachers${exam ? `?exam=${exam}` : ""}`);
  if (school.error || perf.error) return <ErrorBox msg={(school.error || perf.error)!} />;
  if (!school.data || !perf.data) return <Loading />;
  const s = school.data, p = perf.data;
  const byStaff = new Map(p.teachers.map((t: any) => [t.staff_code, t]));
  const teachers = [...s.teachers].sort((a: any, b: any) =>
    ((byStaff.get(a.staff_code) as any)?.rank ?? 99) - ((byStaff.get(b.staff_code) as any)?.rank ?? 99));
  const students = s.sections.reduce((n: number, x: any) => n + x.students, 0);
  const wards = s.parents.reduce((n: number, x: any) => n + x.wards.length, 0);
  return (
    <>
      <PageHead title="School" sub="Teachers, classes and parent sign-ins. View only for now."
        right={tab === "teachers" ? <ExamPicker value={exam ?? p.exam_code} onChange={setExam} /> : undefined} />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi label="Teachers" value={s.teachers.length} sub={`${s.teachers.filter((t: any) => t.username).length} can sign in`} />
        <Kpi label="Classes" value={s.sections.length} sub="Class 11 and 12" />
        <Kpi label="Students" value={students} sub="currently enrolled" />
        <Kpi label="Parent sign-ins" value={s.parents.length} sub={`linked to ${wards} student${wards === 1 ? "" : "s"}`} />
      </div>
      <div className="seg" style={{ marginBottom: 14 }}>
        <button className={tab === "teachers" ? "on" : ""} onClick={() => setTab("teachers")}>Teachers</button>
        <button className={tab === "classes" ? "on" : ""} onClick={() => setTab("classes")}>Classes</button>
        <button className={tab === "parents" ? "on" : ""} onClick={() => setTab("parents")}>Parent sign-ins</button>
      </div>
      {tab === "teachers" && (
        <Card title="Teachers" sub={`Ranked on ${examName(p.exam_code)}: results against other sections of the same subject, change since the last exam, and class average`}>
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
                      <td><div className="profile" style={{ gap: 10 }}><Initials name={t.teacher} /><div><b>{t.teacher}</b><div className="muted small">{t.subjects.join(", ")}</div></div></div></td>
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
      )}
      {tab === "classes" && (
        <div className="grid g2">
          {s.sections.map((c: any) => (
            <Card key={c.section_id} title={`Class ${c.section_id}`} sub={`${c.stream} · ${c.students} students`}
              right={<Link className="btn" to={`/classes/${c.section_id}`}>Open</Link>}>
              <div className="table-wrap">
                <table>
                  <tbody>
                    {c.teachers.map((t: any) => (
                      <tr key={t.subject_name}><td className="muted">{t.subject_name}</td><td><b>{t.teacher ?? "–"}</b></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}
      {tab === "parents" && (
        <Card title="Parent sign-ins" sub="Each parent sees only the students linked here. Click a student to open their report.">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Parent</th><th>Sign-in</th><th>Linked students</th></tr></thead>
              <tbody>
                {s.parents.map((x: any) => (
                  <tr key={x.username}>
                    <td><b>{x.name}</b></td>
                    <td><code>{x.username}</code></td>
                    <td><span className="chips">{x.wards.map((w: any) => (
                      <button key={w.admission_no} className="chip info" style={{ border: 0, cursor: "pointer" }} onClick={() => nav(`/students/${w.admission_no}`)}>
                        {w.name} · {w.section_id ?? "not found"}</button>))}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {s.parents.length === 0 && <div className="empty">No parent sign-ins yet.</div>}
          </div>
          <div className="muted small" style={{ marginTop: 10 }}>
            Staff sign-ins: {s.admins.map((a: any) => `${a.name} (${a.title})`).join(", ")}. Adding or changing sign-ins comes in a later step.
          </div>
        </Card>
      )}
    </>
  );
}
