import { useMeta } from "../meta";

export function ExamPicker({ value, onChange }: { value: string | null; onChange: (v: string) => void }) {
  const meta = useMeta();
  if (!meta || meta.exams.length === 0) return null;
  const current = value ?? meta.exams[meta.exams.length - 1].exam_code;
  return (
    <div className="seg" role="tablist" aria-label="Exam">
      {meta.exams.map((e) => (
        <button key={e.exam_code} className={current === e.exam_code ? "on" : ""} onClick={() => onChange(e.exam_code)}>
          {e.name}
        </button>
      ))}
    </div>
  );
}
