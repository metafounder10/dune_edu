import { ReactNode, useState } from "react";
import { examName, fmtPct } from "../api";

// Categorical slots, fixed order (validated palette): blue, orange, aqua.
export const PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#6a4ce2"];
const INK = "#111827", INK2 = "#4b5563", INK3 = "#8a94a6", GRID = "#e7eaf0", CRIT = "#dc3c3d";

function Tip({ x, y, children }: { x: string; y: number; children: ReactNode }) {
  return <div className="tip" style={{ left: x, top: y }}>{children}</div>;
}

/** Horizontal bars, 0-100, with the pass mark drawn as a thin line. Rows can be clickable. */
export function Bars({ rows, pass = 35, unit = "%", onPick }: {
  rows: { label: string; value: number | null; sub?: string; key?: string }[]; pass?: number; unit?: string;
  onPick?: (key: string) => void;
}) {
  return (
    <div>
      {rows.map((r) => {
        const v = r.value ?? 0;
        return (
          <div className={`bar-row ${onPick ? "click" : ""}`} key={r.key ?? r.label} title={r.sub ? `${r.label}: ${r.sub}` : undefined}
            onClick={onPick ? () => onPick(r.key ?? r.label) : undefined}>
            <span className="name">{r.label}</span>
            <span className="bar">
              <span className={unit === "%" && v < pass ? "bad" : ""} style={{ width: `${Math.max(0, Math.min(100, v))}%` }} />
              {unit === "%" && <i className="mark" style={{ left: `${pass}%` }} />}
            </span>
            <span className="val">{r.value === null ? "–" : `${v.toFixed(unit === "%" ? 1 : 0)}${unit}`}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A ring showing one percentage. */
export function Ring({ pct, size = 96, label }: { pct: number | null; size?: number; label?: string }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, pct ?? 0));
  const color = pct === null ? "#cbd2dc" : v < 35 ? CRIT : PALETTE[0];
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${fmtPct(pct)}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#edf0f5" strokeWidth="7" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
        strokeDasharray={`${(v / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y={label ? "47%" : "55%"} textAnchor="middle" fontSize={size / 5} fontWeight="700" fill={INK}>
        {pct === null ? "–" : `${Math.round(v)}%`}
      </text>
      {label && <text x="50%" y="66%" textAnchor="middle" fontSize={Math.max(9, size / 9)} fill={INK3}>{label}</text>}
    </svg>
  );
}

/** Line chart across exams with a hover crosshair. Each series is a list of (exam_code, pct). */
export function TrendChart({ series, exams, pass = 35, height = 210, min = 0 }: {
  series: { name: string; color: string; points: { exam: string; pct: number | null }[] }[];
  exams: string[]; pass?: number; height?: number; min?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 560, H = height, L = 34, R = 16, T = 14, B = 28;
  const step = (W - L - R) / Math.max(1, exams.length - 1);
  const x = (i: number) => (exams.length <= 1 ? L + (W - L - R) / 2 : L + i * step);
  const y = (v: number) => T + (1 - (v - min) / (100 - min)) * (H - T - B);
  const ticks = min === 0 ? [0, 25, 50, 75, 100] : [min, (min + 100) / 2, 100];
  const val = (s: (typeof series)[number], e: string) => s.points.find((p) => p.exam === e)?.pct ?? null;
  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Trend across exams" onMouseLeave={() => setHover(null)}>
        {ticks.map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke={GRID} />
            <text x={L - 6} y={y(g) + 4} fontSize="10" textAnchor="end" fill={INK3}>{g}</text>
          </g>
        ))}
        {pass >= min && <>
          <line x1={L} x2={W - R} y1={y(pass)} y2={y(pass)} stroke={CRIT} strokeDasharray="4 4" opacity="0.6" />
          <text x={W - R} y={y(pass) - 4} fontSize="10" textAnchor="end" fill={INK2}>pass mark {pass}%</text>
        </>}
        {exams.map((e, i) => (
          <text key={e} x={x(i)} y={H - 8} fontSize="11" textAnchor="middle" fill={INK2}>{examName(e)}</text>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke={INK3} strokeWidth="1" />}
        {series.map((s) => {
          const pts = s.points
            .map((p) => ({ i: exams.indexOf(p.exam), v: p.pct }))
            .filter((p) => p.i >= 0 && p.v !== null) as { i: number; v: number }[];
          pts.sort((a, b) => a.i - b.i);
          return (
            <g key={s.name}>
              <polyline fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
                points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} />
              {pts.map((p) => (
                <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={hover === p.i ? 5.5 : 4} fill={s.color} stroke="#fff" strokeWidth="2" />
              ))}
            </g>
          );
        })}
        {exams.map((e, i) => (
          <rect key={e} x={x(i) - step / 2} y={0} width={exams.length <= 1 ? W : step} height={H} fill="transparent"
            onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && (
        <Tip x={`${(x(hover) / W) * 100}%`} y={30}>
          <b>{examName(exams[hover])}</b>
          {series.map((s) => (
            <div key={s.name}><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: s.color, marginRight: 6 }} />
              {s.name}: {fmtPct(val(s, exams[hover]))}</div>
          ))}
        </Tip>
      )}
      {series.length > 1 && (
        <div className="legend">
          {series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}
        </div>
      )}
    </div>
  );
}

/** Vertical columns, e.g. students per score band. Bands below the pass mark are drawn in the critical colour. */
export function Columns({ data, critical = ["Below 35"], unit = "students", height = 150 }: {
  data: { label: string; value: number }[]; critical?: string[]; unit?: string; height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((a, d) => a + d.value, 0);
  const W = 360, H = height, gap = 6, top = 16;
  const w = (W - gap * (data.length - 1)) / data.length;
  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H + 20}`} width="100%" role="img" aria-label="Distribution" onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={H} y2={H} stroke={GRID} />
        {data.map((d, i) => {
          const h = (d.value / max) * (H - top);
          const bx = i * (w + gap);
          const crit = critical.includes(d.label);
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)}>
              <rect x={bx} y={0} width={w} height={H} fill="transparent" />
              <path d={roundedTop(bx, H - Math.max(h, 1), w, Math.max(h, 1), 4)} fill={crit ? CRIT : PALETTE[0]}
                opacity={hover === null || hover === i ? 1 : 0.55} />
              <text x={bx + w / 2} y={H + 14} fontSize="10" textAnchor="middle" fill={INK2}>{d.label}</text>
              {d.value > 0 && <text x={bx + w / 2} y={H - h - 4} fontSize="10" textAnchor="middle" fill={INK}>{d.value}</text>}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tip x={`${((hover * (w + gap) + w / 2) / W) * 100}%`} y={20}>
          <b>{data[hover].label}</b><div>{data[hover].value} {unit} ({total ? Math.round((data[hover].value * 100) / total) : 0}%)</div>
        </Tip>
      )}
    </div>
  );
}

function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

// Sequential blue ramp (light -> dark) for the heatmap.
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
function rampColor(v: number, lo: number, hi: number) {
  const t = hi === lo ? 0.5 : Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  return RAMP[Math.round(t * (RAMP.length - 1))];
}

/** Class x subject grid of averages. Darker blue = higher average; cells below the pass mark get a red outline. */
export function Heatmap({ rows, cols, cell, pass = 35, onPick }: {
  rows: string[]; cols: { key: string; label: string }[]; cell: (row: string, col: string) => number | null;
  pass?: number; onPick?: (row: string, col: string) => void;
}) {
  const vals = rows.flatMap((r) => cols.map((c) => cell(r, c.key))).filter((v): v is number => v !== null);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  return (
    <div style={{ overflowX: "auto" }}>
      <div className="heat" style={{ gridTemplateColumns: `52px repeat(${cols.length}, minmax(46px, 1fr))` }}>
        <span />
        {cols.map((c) => <span className="h" key={c.key} title={c.label}>{c.label}</span>)}
        {rows.map((r) => (
          <HeatRow key={r} r={r} cols={cols} cell={cell} lo={lo} hi={hi} pass={pass} onPick={onPick} />
        ))}
      </div>
      {vals.length > 0 && (
        <div className="scale"><span>{lo.toFixed(0)}%</span><span className="ramp" /><span>{hi.toFixed(0)}%</span>
          <span style={{ marginLeft: 8 }}>Darker means a higher average. Click a cell to drill in.</span></div>
      )}
    </div>
  );
}

function HeatRow({ r, cols, cell, lo, hi, pass, onPick }: {
  r: string; cols: { key: string; label: string }[]; cell: (row: string, col: string) => number | null;
  lo: number; hi: number; pass: number; onPick?: (row: string, col: string) => void;
}) {
  return (
    <>
      <span className="rowh">{r}</span>
      {cols.map((c) => {
        const v = cell(r, c.key);
        if (v === null) return <span className="cell empty" key={c.key}>–</span>;
        const bg = rampColor(v, lo, hi);
        const dark = RAMP.indexOf(bg) >= 3;
        return (
          <span key={c.key} className={`cell ${onPick ? "click" : ""}`} title={`${r} · ${c.label}: ${v.toFixed(1)}%`}
            style={{ background: bg, color: dark ? "#fff" : INK, boxShadow: v < pass ? `inset 0 0 0 2px ${CRIT}` : undefined }}
            onClick={onPick ? () => onPick(r, c.key) : undefined}>{Math.round(v)}</span>
        );
      })}
    </>
  );
}
