import { FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { PageHead } from "../components/ui";

interface Msg { who: "me" | "dune"; text: string; rows?: any[] }

const SUGGEST = {
  admin: ["Which teachers are doing best?", "Which teachers need support?", "How is Mr. M. Ganesh doing?", "Who needs attention in Maths?", "Top students in 12-A", "Pass rate in Physics", "Who dropped since the last exam?", "Who was absent in Quarterly?"],
  teacher: ["Who needs attention?", "Who dropped since the last exam?", "Top students in my classes", "Who was absent?"],
  parent: ["How is my child doing?", "How are the marks in Maths?", "Which subjects need attention?"],
};

export default function AskPage() {
  const { me } = useAuth();
  const [log, setLog] = useState<Msg[]>([{ who: "dune", text: me?.role === "parent"
    ? "Hello! Ask me about your ward's marks, subjects or progress."
    : "Hello! Ask me about results, students who need attention, toppers, pass rates or absences." }]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ behavior: "smooth" }), [log]);

  const ask = async (question: string) => {
    if (!question.trim()) return;
    setLog((l) => [...l, { who: "me", text: question }]);
    setQ("");
    setBusy(true);
    try {
      const r = await api<any>("/ask", { body: { question } });
      setLog((l) => [...l, { who: "dune", text: r.answer, rows: r.rows }]);
    } catch (e: any) {
      setLog((l) => [...l, { who: "dune", text: e.message }]);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); ask(q); };
  const people = (rows?: any[]) => {
    const seen = new Map<string, string>();
    (rows ?? []).forEach((r) => r.admission_no && r.student_name && seen.set(r.admission_no, r.student_name));
    return Array.from(seen.entries()).slice(0, 12);
  };
  return (
    <>
      <PageHead title="Ask Dune" sub="Answers come only from the results you are allowed to see" />
      <div className="card ask-panel">
        <div className="ask-log">
          {log.map((m, i) => (
            <div key={i} className={`bubble ${m.who}`}>
              {m.text}
              {m.who === "dune" && people(m.rows).length > 0 && (
                <div className="chips" style={{ marginTop: 8 }}>
                  {people(m.rows).map(([adm, name]) => <Link key={adm} to={`/students/${adm}`} className="chip info">{name}</Link>)}
                </div>
              )}
            </div>
          ))}
          {busy && <div className="bubble dune muted">Thinking…</div>}
          <div ref={end} />
        </div>
        <div className="suggest">{(SUGGEST[(me?.role === "superadmin" ? "admin" : me?.role ?? "admin") as "admin"] ?? []).map((s: string) => <button key={s} className={/teacher|Ganesh/.test(s) ? "feature" : ""} onClick={() => ask(s)}>{s}</button>)}</div>
        <form className="ask-form" onSubmit={submit}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a question…" />
          <button className="btn primary" disabled={busy || !q.trim()}>Ask</button>
        </form>
      </div>
    </>
  );
}
