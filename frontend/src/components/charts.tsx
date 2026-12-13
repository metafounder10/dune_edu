import { examName, fmtPct } from "../api";

/** Horizontal bars, 0-100, with an optional pass line. */
export function Bars({ rows, pass = 35, unit = "%" }: { rows: { label: string; value: number | null; sub?: string }[]; pass?: number; unit?: string }) {
  return (
    <div>
      {rows.map((r) => {
        const v = r.value ?? 0;
        const tone = v < pass ? "bad" : v < 60 ? "warn" : "";
        return (
          <div className="bar-row" key={r.label} title={r.sub}>
            <span className="name">{r.label}</span>
            <span className="bar">
              <span className={tone} style={{ width: `${Math.max(0, Math.min(100, v))}%` }} />
              <i className="mark" style={{ left: `${pass}%` }} />
            </span>
            <span className="val">{r.value === null ? "–" : `${v.toFixed(0)}${unit}`}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A ring showing one percentage. */
export function Ring({ pct, size = 96, label }: { pct: number | null; size?: number; label?: string }) {
  const r = size / 2 - 8;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct ?? 0));
  const color = pct === null ? "#ccc" : v < 35 ? "#c0392b" : v < 60 ? "#f6c46a" : "#2f6f73";
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${fmtPct(pct)}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eeebe4" strokeWidth="9" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"
        strokeDasharray={`${(v / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y={label ? "46%" : "54%"} textAnchor="middle" fontSize={size / 5} fontWeight="700" fill="#1d2a2c">
        {pct === null ? "–" : `${Math.round(v)}%`}
      </text>
      {label && <text x="50%" y="66%" textAnchor="middle" fontSize={size / 9} fill="#8a9597">{label}</text>}
    </svg>
  );
}

/** Line chart across exams. Each series is a list of (exam_code, pct). */
export function TrendChart({ series, exams, pass = 35, height = 200 }: {
  series: { name: string; color: string; points: { exam: string; pct: number | null }[] }[];
  exams: string[]; pass?: number; height?: number;
}) {
  const W = 560, H = height, L = 34, R = 14, T = 12, B = 28;
  const x = (i: number) => (exams.length <= 1 ? L + (W - L - R) / 2 : L + (i * (W - L - R)) / (exams.length - 1));
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Trend across exams">
      {[0, 25, 50, 75, 100].map((g) => (
        <g key={g}>
          <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke="#efece5" />
          <text x={L - 6} y={y(g) + 4} fontSize="10" textAnchor="end" fill="#8a9597">{g}</text>
        </g>
      ))}
      <line x1={L} x2={W - R} y1={y(pass)} y2={y(pass)} stroke="#c0392b" strokeDasharray="4 4" opacity="0.5" />
      <text x={W - R} y={y(pass) - 4} fontSize="10" textAnchor="end" fill="#c0392b" opacity="0.7">pass {pass}%</text>
      {exams.map((e, i) => (
        <text key={e} x={x(i)} y={H - 8} fontSize="11" textAnchor="middle" fill="#4d5b5e">{examName(e)}</text>
      ))}
      {series.map((s) => {
        const pts = s.points
          .map((p) => ({ i: exams.indexOf(p.exam), v: p.pct }))
          .filter((p) => p.i >= 0 && p.v !== null) as { i: number; v: number }[];
        pts.sort((a, b) => a.i - b.i);
        return (
          <g key={s.name}>
            <polyline fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round"
              points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} />
            {pts.map((p) => (
              <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r="4" fill="#fff" stroke={s.color} strokeWidth="2">
                <title>{`${s.name}, ${examName(exams[p.i])}: ${p.v.toFixed(1)}%`}</title>
              </circle>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

export const PALETTE = ["#2f6f73", "#e0a43a", "#7a5cc2", "#c0392b", "#3b82c4", "#2f855a", "#b05f99"];

/** Tiny column chart for a distribution of students across grade bands. */
export function Columns({ data }: { data: { label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const W = 320, H = 120, gap = 8;
  const w = (W - gap * (data.length - 1)) / data.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 18}`} width="100%" role="img" aria-label="Distribution">
      {data.map((d, i) => {
        const h = (d.value / max) * H;
        return (
          <g key={d.label}>
            <rect x={i * (w + gap)} y={H - h} width={w} height={Math.max(h, 1)} rx="4"
              fill={d.label === "Below 35" ? "#c0392b" : "#2f6f73"} opacity={d.label === "Below 35" ? 0.85 : 0.35 + (i / data.length) * 0.65}>
              <title>{`${d.label}: ${d.value}`}</title>
            </rect>
            <text x={i * (w + gap) + w / 2} y={H + 14} fontSize="10" textAnchor="middle" fill="#4d5b5e">{d.label}</text>
            {d.value > 0 && <text x={i * (w + gap) + w / 2} y={H - h - 4} fontSize="10" textAnchor="middle" fill="#1d2a2c">{d.value}</text>}
          </g>
        );
      })}
    </svg>
  );
}
