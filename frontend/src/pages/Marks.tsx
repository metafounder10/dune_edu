import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { Card, ErrorBox, Loading, PageHead } from "../components/ui";
import { metaBus, useMeta } from "../meta";
import { useData } from "../useData";

interface Row { admission_no: string; roll_no: string | null; name: string; value: string; attendance: string | null }
interface Sheet {
  section_id: string; exam_code: string; exam_name: string; subject_code: string; subject_name: string;
  teacher: string | null; max_marks: number; editable: boolean; students: Row[]; entered: number; total: number;
}

/** Teachers type marks for a class straight into the app, one subject and exam at a time. */
export default function MarksPage() {
  const { me } = useAuth();
  const meta = useMeta();
  const [params, setParams] = useSearchParams();
  const admin = me?.role === "admin";

  // classes and subjects this person can enter
  const pairs = useMemo(() => {
    if (!meta) return [];
    const mine = admin ? meta.assignments : meta.assignments.filter((a) => (me?.assignments ?? []).some(
      (x) => x.section_id === a.section_id && x.subject_code === a.subject_code));
    return mine;
  }, [meta, me, admin]);
  const sections = Array.from(new Set(pairs.map((p) => p.section_id))).sort();
  const exams = [...(meta?.all_exams ?? [])].sort((a, b) => a.sequence - b.sequence);

  const section = params.get("section") || sections[0] || "";
  const subjects = pairs.filter((p) => p.section_id === section);
  const subject = subjects.some((s) => s.subject_code === params.get("subject")) ? params.get("subject")! : subjects[0]?.subject_code ?? "";
  const exam = params.get("exam") || exams[exams.length - 1]?.exam_code || "";
  const pick = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    next.set(k, v);
    if (k === "section") next.delete("subject");
    setParams(next, { replace: true });
  };

  if (!meta) return <Loading />;
  if (sections.length === 0)
    return (<><PageHead title="Enter marks" /><Card><div className="empty">You have no classes assigned yet. The principal sets who teaches what on the School page.</div></Card></>);
  const subjName = (code: string) => meta.subjects.find((s) => s.subject_code === code)?.name ?? code;
  return (
    <>
      <PageHead title="Enter marks" sub={admin ? "Any class and subject. Teachers see only the classes they teach." : "Type marks for the classes you teach. Dashboards update as soon as you save."} />
      <Card>
        <div className="filters" style={{ marginBottom: 0 }}>
          <label>Exam
            <select value={exam} onChange={(e) => pick("exam", e.target.value)}>
              {exams.map((x) => <option key={x.exam_code} value={x.exam_code}>{x.name} (out of {Number(x.max_marks)})</option>)}
            </select>
          </label>
          <label>Class
            <select value={section} onChange={(e) => pick("section", e.target.value)}>
              {sections.map((s) => <option key={s} value={s}>{s} · {meta.sections.find((x) => x.section_id === s)?.stream}</option>)}
            </select>
          </label>
          <label>Subject
            <select value={subject} onChange={(e) => pick("subject", e.target.value)}>
              {subjects.map((s) => <option key={s.subject_code} value={s.subject_code}>{subjName(s.subject_code)}{admin && s.teacher ? ` · ${s.teacher}` : ""}</option>)}
            </select>
          </label>
          {admin && <span className="grow" />}
          {admin && <Link className="btn" to="/school?tab=exams">Add an exam</Link>}
        </div>
      </Card>
      <div style={{ height: 16 }} />
      {section && subject && exam && <SheetEditor key={`${section}|${subject}|${exam}`} section={section} subject={subject} exam={exam} />}
    </>
  );
}

function SheetEditor({ section, subject, exam }: { section: string; subject: string; exam: string }) {
  const { data, error, reload } = useData<Sheet>(`/mark-sheet?section=${section}&subject=${subject}&exam=${exam}`);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (data) setValues(Object.fromEntries(data.students.map((s) => [s.admission_no, s.value])));
  }, [data]);

  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const orig = Object.fromEntries(data.students.map((s) => [s.admission_no, s.value]));
  const changed = data.students.filter((s) => (values[s.admission_no] ?? "") !== (orig[s.admission_no] ?? ""));
  const filled = data.students.filter((s) => (values[s.admission_no] ?? "").trim() !== "").length;
  const absent = data.students.filter((s) => /^(AB|A|ABSENT)$/i.test((values[s.admission_no] ?? "").trim())).length;
  const nonBlank = data.students.map((s) => (values[s.admission_no] ?? "").trim()).filter((v) => v !== "" && Number.isFinite(Number(v))).map(Number);
  const avg = nonBlank.length ? nonBlank.reduce((a, b) => a + b, 0) / nonBlank.length : null;

  const set = (adm: string, v: string) => {
    setValues((x) => ({ ...x, [adm]: v }));
    if (errors[adm]) setErrors((e) => { const n = { ...e }; delete n[adm]; return n; });
    setMsg(null);
  };
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r: any = await api("/mark-sheet", { method: "PUT", body: {
        section_id: section, subject_code: subject, exam_code: exam,
        entries: changed.map((s) => ({ admission_no: s.admission_no, value: values[s.admission_no] ?? "" })) } });
      setErrors({});
      setMsg({ tone: "good", text: `Saved ${r.saved} mark${r.saved === 1 ? "" : "s"}. ${r.entered} of ${r.total} entered.` });
      reload();
      metaBus.reload();
    } catch (e: any) {
      if (e instanceof ApiError && e.detail?.errors) {
        setErrors(e.detail.errors);
        setMsg({ tone: "bad", text: `${Object.keys(e.detail.errors).length} mark(s) need a look. Nothing was saved.` });
      } else setMsg({ tone: "bad", text: e.message });
    } finally {
      setBusy(false);
    }
  };
  const next = (i: number) => inputs.current[i + 1]?.focus();

  return (
    <Card title={`${data.subject_name} · ${data.section_id} · ${data.exam_name}`}
      sub={`Out of ${Number(data.max_marks)}${data.teacher ? ` · ${data.teacher}` : ""} · type a mark, or AB for absent, ML for medical leave. Enter moves down.`}
      right={<span className="muted small">{filled} of {data.total} entered{avg !== null ? ` · class average ${avg.toFixed(1)}` : ""}{absent ? ` · ${absent} absent` : ""}</span>}>
      {!data.editable && <div className="notice" style={{ marginBottom: 12 }}>You can view these marks but not change them.</div>}
      <div className="progress" style={{ marginBottom: 14 }}><span style={{ width: `${(filled * 100) / Math.max(1, data.total)}%` }} /></div>
      <div className="table-wrap">
        <table className="entry">
          <thead><tr><th className="num">Roll</th><th>Student</th><th>Mark</th><th></th><th>Status</th></tr></thead>
          <tbody>
            {data.students.map((s, i) => {
              const v = values[s.admission_no] ?? "";
              const isAb = /^(AB|A|ABSENT)$/i.test(v.trim());
              const n = Number(v);
              const low = v.trim() !== "" && Number.isFinite(n) && (n * 100) / data.max_marks < 35;
              const dirty = v !== (orig[s.admission_no] ?? "");
              return (
                <tr key={s.admission_no} className={errors[s.admission_no] ? "row-bad" : dirty ? "row-dirty" : ""}>
                  <td className="num muted">{s.roll_no}</td>
                  <td><b>{s.name}</b><div className="muted small">{s.admission_no}</div></td>
                  <td>
                    <input ref={(el) => { inputs.current[i] = el; }} className="mark-input" value={v} disabled={!data.editable}
                      inputMode="decimal" aria-label={`Mark for ${s.name}`} placeholder="–"
                      onChange={(e) => set(s.admission_no, e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); next(i); } if (e.key === "ArrowUp") { e.preventDefault(); inputs.current[i - 1]?.focus(); } }} />
                    <span className="muted small"> / {Number(data.max_marks)}</span>
                  </td>
                  <td>{data.editable && <button className={`btn small-btn ${isAb ? "on" : ""}`} onClick={() => set(s.admission_no, isAb ? "" : "AB")}>{isAb ? "Absent" : "Mark absent"}</button>}</td>
                  <td>{errors[s.admission_no] ? <span className="chip bad">{errors[s.admission_no]}</span>
                    : dirty ? <span className="chip info">Not saved</span>
                    : isAb ? <span className="chip bad">Absent</span>
                    : /^ML$/i.test(v.trim()) ? <span className="chip warn">Medical</span>
                    : low ? <span className="chip warn">Below pass</span>
                    : v.trim() === "" ? <span className="chip gray">Not entered</span> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data.editable && (
        <div className="save-bar">
          {msg && <span className={msg.tone === "good" ? "ok-text" : "bad-text"}>{msg.text}</span>}
          <span className="grow" />
          <span className="muted small">{changed.length ? `${changed.length} change${changed.length === 1 ? "" : "s"} not saved` : "No unsaved changes"}</span>
          <button className="btn" disabled={!changed.length || busy} onClick={() => { setValues(orig); setErrors({}); setMsg(null); }}>Undo changes</button>
          <button className="btn primary" disabled={!changed.length || busy} onClick={save}>{busy ? "Saving…" : "Save marks"}</button>
        </div>
      )}
    </Card>
  );
}
