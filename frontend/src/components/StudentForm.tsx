import { useState } from "react";
import { api } from "../api";
import { useMeta } from "../meta";

export interface StudentDraft { admission_no: string; name: string; section_id: string; roll_no: string | null; status: string }

/** Add a student, or change a student's name, class, roll number or status. Principal and correspondent only. */
export function StudentForm({ initial, onClose, onSaved }: { initial?: StudentDraft; onClose: () => void; onSaved: (s: any) => void }) {
  const meta = useMeta();
  const editing = !!initial;
  const [f, setF] = useState<StudentDraft>(initial ?? { admission_no: "", name: "", section_id: meta?.sections[0]?.section_id ?? "", roll_no: "", status: "active" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof StudentDraft, v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = { ...f, name: f.name.trim(), admission_no: f.admission_no.trim(), roll_no: (f.roll_no ?? "").trim() || null };
      const r = editing
        ? await api(`/manage/students/${initial!.admission_no}`, { method: "PUT", body })
        : await api("/manage/students", { method: "POST", body });
      onSaved(r);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{editing ? `Edit ${initial!.name}` : "Add a student"}</h2>
        <label className="small">Admission number
          <input value={f.admission_no} disabled={editing} onChange={(e) => set("admission_no", e.target.value)} placeholder="e.g. 15201" style={{ width: "100%", marginTop: 4 }} /></label>
        <label className="small">Full name
          <input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. K. Priya" style={{ width: "100%", marginTop: 4 }} /></label>
        <div style={{ display: "flex", gap: 10 }}>
          <label className="small" style={{ flex: 2 }}>Class
            <select value={f.section_id} onChange={(e) => set("section_id", e.target.value)} style={{ width: "100%", marginTop: 4 }}>
              {(meta?.sections ?? []).map((s) => <option key={s.section_id} value={s.section_id}>{s.section_id} · {s.stream}</option>)}
            </select></label>
          <label className="small" style={{ flex: 1 }}>Roll no
            <input value={f.roll_no ?? ""} onChange={(e) => set("roll_no", e.target.value)} placeholder="next free" style={{ width: "100%", marginTop: 4 }} /></label>
        </div>
        {editing && (
          <label className="small">Status
            <select value={f.status} onChange={(e) => set("status", e.target.value)} style={{ width: "100%", marginTop: 4 }}>
              <option value="active">Studying here</option>
              <option value="left">Left the school</option>
            </select></label>
        )}
        {editing && f.section_id !== initial!.section_id && <div className="notice">Moving class changes which teachers see this student. Marks already entered stay with the student.</div>}
        {err && <div className="error">{err}</div>}
        <div className="actions"><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !f.name.trim() || !f.admission_no.trim() || !f.section_id} onClick={save}>{busy ? "Saving…" : editing ? "Save" : "Add student"}</button></div>
      </div>
    </div>
  );
}
