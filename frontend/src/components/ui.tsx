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

export function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "accent" | "warn" }) {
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
