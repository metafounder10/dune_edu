import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { fmtPct, riskLabel } from "../api";

export function Card({ title, sub, right, children, className = "" }:
  { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <small>{sub}</small>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "accent" | "warn" | "good" }) {
  return (
    <div className={`card kpi ${tone ?? ""}`}>
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {sub && <span className="sub">{sub}</span>}
    </div>
  );
}

export function PageHead({ title, sub, crumbs, right }:
  { title: ReactNode; sub?: ReactNode; crumbs?: { to: string; label: string }[]; right?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {crumbs && (
          <div className="crumbs">
            {crumbs.map((c, i) => (
              <span key={c.to}>
                <Link to={c.to}>{c.label}</Link>
                {i < crumbs.length - 1 ? " / " : ""}
              </span>
            ))}
          </div>
        )}
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function RiskChips({ reasons }: { reasons: string[] }) {
  return (
    <span className="chips">
      {reasons.map((r) => (
        <span key={r} className={`chip ${r === "big_drop" ? "warn" : "bad"}`}>{riskLabel(r)}</span>
      ))}
    </span>
  );
}

export function PctChip({ pct, pass = 35 }: { pct: number | null; pass?: number }) {
  if (pct === null || pct === undefined) return <span className="chip gray">–</span>;
  const tone = pct < pass ? "bad" : pct < 50 ? "warn" : pct >= 85 ? "good" : "info";
  return <span className={`chip ${tone}`}>{fmtPct(pct)}</span>;
}

export function Initials({ name, className = "avatar" }: { name: string; className?: string }) {
  const parts = name.replace(/^(Mr|Mrs|Ms|Dr)\.?\s+/i, "").split(/[\s.]+/).filter((p) => p.length > 1);
  const txt = (parts[0]?.[0] ?? name[0] ?? "?") + (parts[1]?.[0] ?? "");
  return <span className={className}>{txt.toUpperCase()}</span>;
}

export function Loading() {
  return <div className="loading">Loading…</div>;
}

export function ErrorBox({ msg }: { msg: string }) {
  return <div className="error">{msg}</div>;
}

export function Attendance({ a }: { a: string }) {
  const map: Record<string, [string, string]> = {
    absent: ["Absent", "bad"], medical: ["Medical", "warn"], exempt: ["Exempt", "gray"], pending: ["Pending", "gray"],
  };
  const [label, tone] = map[a] ?? [a, "gray"];
  return <span className={`chip ${tone}`}>{label}</span>;
}

export interface AttentionItem {
  admission_no: string; student_name: string; section_id: string; score: number;
  level: "urgent" | "high" | "watch"; subjects: string[]; reason: string;
}

const LEVEL_LABEL = { urgent: "Urgent", high: "High", watch: "Watch" } as const;

export function Level({ level }: { level: AttentionItem["level"] }) {
  return <span className={`level ${level}`}><i />{LEVEL_LABEL[level]}</span>;
}

/** Ranked list of students who need attention, each with a one-line reason. Click opens the student. */
export function AttentionPanel({ items, sub, onOpen }: { items: AttentionItem[]; sub: string; onOpen: (adm: string) => void }) {
  const urgent = items.filter((i) => i.level === "urgent").length;
  return (
    <aside className="rail">
      <section className="card">
        <div className="card-head">
          <div>
            <h2>Needs attention</h2>
            <small>{items.length === 0 ? sub : `${items.length} student${items.length > 1 ? "s" : ""}${urgent ? `, ${urgent} urgent` : ""} · ${sub}`}</small>
          </div>
        </div>
        <div className="rail-list">
          {items.length === 0 && <div className="empty">No one needs attention right now.</div>}
          {items.map((a, i) => (
            <div className="att-row" key={a.admission_no} onClick={() => onOpen(a.admission_no)} role="button" tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && onOpen(a.admission_no)}>
              <span className="rank">{i + 1}</span>
              <div>
                <div className="top"><span><b>{a.student_name}</b><span className="sec">{a.section_id}</span></span><Level level={a.level} /></div>
                <div className="why">{a.reason}</div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </aside>
  );
}

export function Delta({ v, unit = " pts", since }: { v: number | null | undefined; unit?: string; since?: string }) {
  if (v === null || v === undefined) return <span className="muted">no earlier exam</span>;
  const r = Math.round(v * 10) / 10;
  if (r === 0) return <span className="muted">no change{since ? ` since ${since}` : ""}</span>;
  return <span className={r > 0 ? "delta-up" : "delta-down"}>{r > 0 ? "▲" : "▼"} {Math.abs(r).toFixed(1)}{unit}{since ? <span className="muted" style={{ fontWeight: 400 }}> since {since}</span> : null}</span>;
}
