import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { examName, fmtPct } from "../api";
import { useAuth } from "../auth";
import { Bars, Columns, Heatmap, PALETTE, TrendChart } from "../components/charts";
import { ExamPicker } from "../components/ExamPicker";
import { Card, Delta, ErrorBox, Kpi, Loading, PageHead } from "../components/ui";
import { streamOf, useMeta } from "../meta";
import { useData } from "../useData";

interface F { grade: string; stream: string; section: string; subject: string }
const EMPTY: F = { grade: "", stream: "", section: "", subject: "" };

export default function AnalyticsPage() {
  const { me } = useAuth();
  const meta = useMeta();
  const nav = useNavigate();
  const teacher = me?.role === "teacher";
  const [exam, setExam] = useState<string | null>(null);
  const [f, setF] = useState<F>(EMPTY);
  const [mine, setMine] = useState(true);

  // What this person may filter by: a teacher sees only the classes and subjects they teach.
  const pairs = (me?.assignments ?? []).map((a) => [a.section_id, a.subject_code] as const);
  const sections = (meta?.sections ?? []).filter((s) => !teacher || pairs.some(([sec]) => sec === s.section_id));
  const visibleSections = sections.filter((s) => (!f.grade || String(s.grade) === f.grade) && (!f.stream || s.stream === f.stream));
  const streams = Array.from(new Set(sections.map((s) => s.stream).filter(Boolean))) as string[];
  const grades = Array.from(new Set(sections.map((s) => String(s.grade))));
  const subjectCodes = new Set((meta?.assignments ?? [])
    .filter((a) => visibleSections.some((s) => s.section_id === a.section_id) && (!f.section || a.section_id === f.section))
    .filter((a) => !teacher || !mine || pairs.some(([sec, sub]) => sec === a.section_id && sub === a.subject_code))
    .map((a) => a.subject_code));
  const subjects = (meta?.subjects ?? []).filter((s) => subjectCodes.has(s.subject_code));

  const qs = new URLSearchParams();
  if (exam) qs.set("exam", exam);
  if (f.grade) qs.set("grade", f.grade);
  if (f.stream) qs.set("stream", f.stream);
  if (f.section) qs.set("section", f.section);
  if (f.subject) qs.set("subject", f.subject);
  if (teacher && mine) qs.set("mine", "1");
  const q = qs.toString();
  const { data: a, error } = useData<any>(`/analytics${q ? `?${q}` : ""}`);
  const pass = meta?.pass_pct ?? 35;

  const set = (patch: Partial<F>) => setF((old) => {
    const n = { ...old, ...patch };
    if ("grade" in patch || "stream" in patch) n.section = "";
    if ("grade" in patch || "stream" in patch || "section" in patch) {
      // keep the subject only if it is still offered
      n.subject = n.subject && (meta?.assignments ?? []).some((x) => x.subject_code === n.subject
        && (!n.section || x.section_id === n.section)) ? n.subject : "";
    }
    return n;
  });
  const subjName = (code: string) => meta?.subjects.find((s) => s.subject_code === code)?.name ?? code;
  const heat = useMemo(() => {
    if (!a) return null;
    const rows = Array.from(new Set(a.heatmap.map((h: any) => h.section_id))) as string[];
    const cols = Array.from(new Map(a.heatmap.map((h: any) => [h.subject_code, { key: h.subject_code, label: h.subject_name }])).values()) as { key: string; label: string }[];
    cols.sort((x, y) => x.label.localeCompare(y.label));
    const m = new Map(a.heatmap.map((h: any) => [`${h.section_id}|${h.subject_code}`, h.avg_pct]));
    return { rows, cols, cell: (r: string, c: string) => (m.get(`${r}|${c}`) as number | undefined) ?? null };
  }, [a]);

  const scopeText = [f.section ? `Class ${f.section}` : f.grade ? `Class ${f.grade}` : teacher ? "Your classes" : "Whole school",
    f.stream && !f.section ? f.stream : "", f.subject ? subjName(f.subject) : teacher && mine ? "your subjects" : "all subjects"]
    .filter(Boolean).join(" · ");
  const anyFilter = f.grade || f.stream || f.section || f.subject;

  return (
    <>
      <PageHead title="Analytics" sub={`${scopeText} · ${a ? examName(a.exam_code) : ""}`}
        right={<ExamPicker value={exam ?? a?.exam_code ?? null} onChange={setExam} />} />
      <div className="filters">
        <label>Class
          <select value={f.grade} onChange={(e) => set({ grade: e.target.value })}>
            <option value="">All classes</option>
            {grades.map((g) => <option key={g} value={g}>Class {g}</option>)}
          </select>
        </label>
        <label>Group
          <select value={f.stream} onChange={(e) => set({ stream: e.target.value })}>
            <option value="">All groups</option>
            {streams.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Section
          <select value={f.section} onChange={(e) => set({ section: e.target.value })}>
            <option value="">All sections</option>
            {visibleSections.map((s) => <option key={s.section_id} value={s.section_id}>{s.section_id} · {s.stream}</option>)}
          </select>
        </label>
        <label>Subject
          <select value={f.subject} onChange={(e) => set({ subject: e.target.value })}>
            <option value="">All subjects</option>
            {subjects.map((s) => <option key={s.subject_code} value={s.subject_code}>{s.name}</option>)}
          </select>
        </label>
        {teacher && (
          <label className="toggle"><input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); set({ subject: "" }); }} />
            Only the subjects I teach</label>
        )}
        <span className="grow" />
        {anyFilter && <button className="btn" onClick={() => setF(EMPTY)}>Clear filters</button>}
      </div>
      {error && <ErrorBox msg={error} />}
      {!a && !error && <Loading />}
      {a && heat && (
        a.kpis.students ? (
          <div className="grid" style={{ gap: 16 }}>
            <div className="grid g4">
              <Kpi label="Students" value={a.kpis.students} sub={`${a.by_section.length} class${a.by_section.length === 1 ? "" : "es"}`} />
              <Kpi label="Average mark" value={fmtPct(a.kpis.avg_pct)} sub={<Delta v={a.kpis.avg_change} since={a.kpis.prev_exam ? examName(a.kpis.prev_exam) : undefined} />} />
              <Kpi tone="good" label={f.subject ? `Passed ${subjName(f.subject)}` : "Passed every subject"} value={fmtPct(a.kpis.pass_rate)}
                sub={<Delta v={a.kpis.pass_change} since={a.kpis.prev_exam ? examName(a.kpis.prev_exam) : undefined} />} />
              <Kpi tone="warn" label="Need attention" value={a.kpis.attention} sub="students, latest results" />
            </div>
            <div className="grid g2">
              <Card title="Across the year" sub="Average mark and share of students passing">
                <TrendChart exams={a.trend.map((t: any) => t.exam_code)} pass={pass} series={[
                  { name: "Average mark", color: PALETTE[0], points: a.trend.map((t: any) => ({ exam: t.exam_code, pct: t.avg_pct })) },
                  { name: "Students passing", color: PALETTE[1], points: a.trend.map((t: any) => ({ exam: t.exam_code, pct: t.pass_rate })) },
                ]} />
              </Card>
              <Card title="Mark spread" sub="Students by overall mark in this view">
                <Columns data={a.distribution} />
              </Card>
              <Card title="By section" sub={f.section ? "The section you picked" : "Average mark. Click a section to drill in."}>
                <Bars pass={pass} onPick={f.section ? undefined : (id) => set({ section: id })}
                  rows={a.by_section.map((s: any) => ({ key: s.section_id, label: `${s.section_id} · ${streamOf(meta, s.section_id)}`,
                    value: s.avg_pct, sub: `${s.students} students, ${fmtPct(s.pass_rate, 0)} passing` }))} />
              </Card>
              <Card title="By subject" sub={f.subject ? "The subject you picked" : "Average mark. Click a subject to drill in."}>
                <Bars pass={pass} onPick={f.subject ? undefined : (code) => set({ subject: code })}
                  rows={a.by_subject.map((s: any) => ({ key: s.subject_code, label: s.subject_name, value: s.avg_pct,
                    sub: `${fmtPct(s.pass_rate, 0)} passing, ${s.marks} papers` }))} />
              </Card>
            </div>
            {heat.rows.length > 0 && heat.cols.length > 1 && (
              <Card title="Section by subject" sub={`Average mark in each class and subject, ${examName(a.exam_code)}`}>
                <Heatmap rows={heat.rows} cols={heat.cols} cell={heat.cell} pass={pass}
                  onPick={(r, c) => setF((o) => ({ ...o, section: r, subject: c }))} />
              </Card>
            )}
            <div className="grid g3">
              <Card title="Grade bands" sub="Papers by grade band">
                <Columns data={a.grade_bands.map((g: any) => ({ label: g.band, value: g.n }))} critical={["E", "Absent"]} unit="papers" />
              </Card>
              <RankCard title="Top 5" sub="Highest overall mark in this view" rows={a.top} onOpen={(adm) => nav(`/students/${adm}`)} />
              <RankCard title="Lowest 5" sub="Lowest overall mark in this view" rows={a.bottom} pass={pass} onOpen={(adm) => nav(`/students/${adm}`)} />
            </div>
          </div>
        ) : <Card><div className="empty">No marks match these filters.</div></Card>
      )}
    </>
  );
}

function RankCard({ title, sub, rows, onOpen, pass }: { title: string; sub: string; rows: any[]; onOpen: (adm: string) => void; pass?: number }) {
  return (
    <Card title={title} sub={sub}>
      <div className="rank-list">
        {rows.length === 0 && <div className="empty">Not enough students in this view.</div>}
        {rows.map((r, i) => (
          <div className="list-row click" key={r.admission_no} onClick={() => onOpen(r.admission_no)}>
            <span><span className="n">{i + 1}</span><b className="name">{r.student_name}</b> <span className="muted small">{r.section_id}</span></span>
            <span className={`chip ${pass !== undefined && r.pct < pass ? "bad" : "info"}`}>{fmtPct(r.pct)}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
