import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { examName, fmtPct } from "../api";
import { Bars, Columns, Ring, TrendChart, PALETTE } from "../components/charts";
import { ExamPicker } from "../components/ExamPicker";
import { AttentionPanel, Card, Delta, ErrorBox, Kpi, Level, Loading, PageHead, PctChip } from "../components/ui";
import { useAuth } from "../auth";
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
  const { me } = useAuth();
  const meta = useMeta();
  const nav = useNavigate();
  const admin = me?.role === "admin";
  const [exam, setExam] = useState<string | null>(null);
  const q = exam ? `exam=${exam}` : "";
  const sec = useData<any>(`/sections/${id}${q ? `?${q}` : ""}`);
  const an = useData<any>(`/analytics?section=${id}${q ? `&${q}` : ""}`);
  const att = useData<any[]>(`/attention?section=${id}`);
  const tp = useData<any>(admin ? `/teachers${q ? `?${q}` : ""}` : null);
  const err = sec.error || an.error || att.error;
  if (err) return <ErrorBox msg={err} />;
  if (!sec.data || !an.data || !att.data || (admin && !tp.data && !tp.error)) return <Loading />;
  const data = sec.data, a = an.data, k = a.kpis, attention = att.data;
  const pass = meta?.pass_pct ?? 35;
  const prev = k.prev_exam ? examName(k.prev_exam) : undefined;
  const names = Object.fromEntries((meta?.assignments ?? []).filter((x) => x.section_id === id).map((x) => [x.subject_code, x.teacher]));
  const standing = new Map<string, any>();
  for (const t of tp.data?.teachers ?? [])
    for (const c of t.classes) if (c.section_id === id) standing.set(c.subject_code, { ...c, rank: t.rank, of: tp.data.count });
  const byAdm = new Map(attention.map((x: any) => [x.admission_no, x]));
  const subjects = [...data.subjects].sort((x: any, y: any) => (y.avg_pct ?? -1) - (x.avg_pct ?? -1));
  const urgent = attention.filter((x: any) => x.level === "urgent").length;
  const allClear = data.students.filter((s: any) => s.pct !== null && s.subjects_failed === 0 && s.subjects_absent === 0).length;
  const top = data.students.find((s: any) => s.pct !== null);
  const summary = [
    `Class average ${fmtPct(k.avg_pct)} in ${examName(data.exam_code)}` + (k.avg_change === null || k.avg_change === undefined ? "." :
      Math.abs(k.avg_change) < 0.05 ? `, the same as ${prev}.` : `, ${k.avg_change > 0 ? "up" : "down"} ${Math.abs(k.avg_change).toFixed(1)} points since ${prev}.`),
    `${allClear} of ${data.students.length} students passed every subject${top ? `, led by ${top.student_name} at ${fmtPct(top.pct)}` : ""}.`,
    subjects.length > 1 ? `Strongest subject is ${subjects[0].subject_name} (${fmtPct(subjects[0].avg_pct, 0)}); weakest is ${subjects[subjects.length - 1].subject_name} (${fmtPct(subjects[subjects.length - 1].avg_pct, 0)}).` : null,
    attention.length ? `${attention.length} student${attention.length > 1 ? "s need" : " needs"} attention${admin ? "" : " in your subject"}${urgent ? `, ${urgent} urgently` : ""}.`
      : `No student in this class needs attention${admin ? "" : " in your subject"} right now.`,
  ].filter(Boolean) as string[];
  const exams = a.trend.map((t: any) => t.exam_code);
  return (
    <>
      <PageHead crumbs={[{ to: "/classes", label: "Classes" }, { to: `/classes/${id}`, label: id }]}
        title={`Class ${id}`} sub={`${streamOf(meta, id)} · ${data.students.length} students · ${examName(data.exam_code)}`}
        right={<ExamPicker value={exam ?? data.exam_code} onChange={setExam} />} />
      <div className="with-rail">
        <div className="grid" style={{ gap: 16 }}>
          <Card className="summary">
            <div className="tag">This class at a glance</div>
            <ul>{summary.map((line) => <li key={line}>{line}</li>)}</ul>
          </Card>
          <div className="grid g4">
            <Kpi label="Class average" value={fmtPct(k.avg_pct)} sub={<Delta v={k.avg_change} since={prev} />} />
            <Kpi tone="good" label="Passed every subject" value={fmtPct(k.pass_rate)} sub={<Delta v={k.pass_change} since={prev} />} />
            <Kpi label="Top of the class" value={fmtPct(top?.pct ?? null)} sub={top?.student_name ?? "–"} />
            <Kpi tone="warn" label="Need attention" value={attention.length} sub={`${urgent ? `${urgent} urgent` : "none urgent"}${admin ? "" : ", your subject"}`} />
          </div>
          <div className="grid g2">
            <Card title="Across the year" sub="Class average and share passing every subject, by exam">
              <TrendChart exams={exams} pass={pass} series={[
                { name: "Average mark", color: PALETTE[0], points: a.trend.map((t: any) => ({ exam: t.exam_code, pct: t.avg_pct })) },
                { name: "Passing every subject", color: PALETTE[1], points: a.trend.map((t: any) => ({ exam: t.exam_code, pct: t.pass_rate })) },
              ]} />
            </Card>
            <Card title="Mark spread" sub={`Students by overall mark, ${examName(data.exam_code)}`}>
              <Columns data={a.distribution} />
            </Card>
          </div>
          <Card title="Subjects and teachers" sub={admin
            ? `${examName(data.exam_code)}. Teacher rank is across all ${tp.data?.count ?? ""} teachers; "vs other sections" compares this class with the same subject in other sections of Class ${id.split("-")[0]}.`
            : `${examName(data.exam_code)}, strongest to weakest`}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Subject</th><th>Teacher</th><th className="num">Average</th><th className="num">Passed</th><th className="num">Median</th><th className="num">High</th>
                  {admin && <><th className="num">vs other sections</th><th className="num">Change</th><th className="num">Teacher rank</th></>}</tr></thead>
                <tbody>
                  {subjects.map((s: any) => {
                    const t = standing.get(s.subject_code);
                    return (
                      <tr key={s.subject_code}>
                        <td><b>{s.subject_name}</b>{s.absent ? <div className="muted small">{s.absent} absent</div> : null}</td>
                        <td>{names[s.subject_code] ?? "–"}</td>
                        <td className="num"><PctChip pct={s.avg_pct} pass={pass} /></td>
                        <td className="num">{s.passed}/{s.appeared}</td>
                        <td className="num">{fmtPct(s.median_pct, 0)}</td><td className="num">{fmtPct(s.top_pct, 0)}</td>
                        {admin && <>
                          <td className="num">{t?.vs_peers === null || t?.vs_peers === undefined ? <span className="muted">only section</span>
                            : Math.abs(t.vs_peers) < 0.5 ? <span className="muted">level</span>
                            : <span className={t.vs_peers > 0 ? "delta-up" : "delta-down"}>{t.vs_peers > 0 ? "+" : "−"}{Math.abs(t.vs_peers).toFixed(1)}</span>}</td>
                          <td className="num"><Delta v={t?.change} /></td>
                          <td className="num">{t ? <span className="teacher-rank">{t.rank}<small>/{t.of}</small></span> : "–"}</td>
                        </>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <div className="grid g-wide">
            <Card title="Students" sub="Ranked by overall mark. Click a row for the full report.">
              <div className="table-wrap">
                <table>
                  <thead><tr><th className="num">#</th><th>Name</th><th className="num">Overall</th><th className="num">Fails</th><th>Attention</th></tr></thead>
                  <tbody>
                    {data.students.map((s: any) => {
                      const x: any = byAdm.get(s.admission_no);
                      return (
                        <tr key={s.admission_no} className="click" onClick={() => nav(`/students/${s.admission_no}`)}>
                          <td className="num muted">{s.rank_in_section ?? "–"}</td>
                          <td><b>{s.student_name}</b><div className="muted small">{s.admission_no}</div></td>
                          <td className="num"><PctChip pct={s.pct} pass={pass} /></td>
                          <td className="num">{s.subjects_failed || ""}{s.subjects_absent ? <span className="muted small"> ({s.subjects_absent} absent)</span> : ""}</td>
                          <td>{x ? <><Level level={x.level} /><div className="muted small">{x.reason}</div></> : null}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card title="Subject averages" sub="Line marks the pass mark">
              <Bars pass={pass} rows={subjects.map((s: any) => ({ label: s.subject_name, value: s.avg_pct, sub: `${fmtPct(s.pass_rate, 0)} passing` }))} />
            </Card>
          </div>
        </div>
        <AttentionPanel items={attention} sub={admin ? "latest results in this class" : "your subject, latest results"} onOpen={(adm) => nav(`/students/${adm}`)} />
      </div>
    </>
  );
}
