import { useNavigate, useParams } from "react-router-dom";
import { Card, ErrorBox, Kpi, Loading, PageHead } from "../components/ui";
import { useData } from "../useData";

const tone = (s: string) => (s === "accepted" ? "good" : s === "partial" ? "warn" : s === "rejected" ? "bad" : "gray");

export function UploadsPage() {
  const nav = useNavigate();
  const { data, error } = useData<any[]>("/uploads");
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHead title="Excel upload" sub="Optional. Staff normally enter marks and attendance in the app; use this to bring in a whole sheet at once, for example last year's results. Each file is checked row by row before anything reaches the dashboards." />
      <Card>
        <div className="table-wrap">
          <table>
            <thead><tr><th>File</th><th>Type</th><th>Status</th><th className="num">Rows</th><th className="num">Used</th><th className="num">With warnings</th><th className="num">Rejected</th><th>When</th></tr></thead>
            <tbody>
              {data.map((b) => (
                <tr key={b.batch_id} className="click" onClick={() => nav(`/uploads/${b.batch_id}`)}>
                  <td><b>{b.filename}</b></td><td className="muted">{b.dataset}</td><td><span className={`chip ${tone(b.status)}`}>{b.status}</span></td>
                  <td className="num">{b.rows_total}</td><td className="num">{b.rows_ok + b.rows_warned}</td><td className="num">{b.rows_warned}</td>
                  <td className="num">{b.rows_rejected}</td><td className="muted small">{new Date(b.uploaded_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

export function UploadDetail() {
  const { id = "" } = useParams();
  const { data, error } = useData<any>(`/uploads/${id}`);
  if (error) return <ErrorBox msg={error} />;
  if (!data) return <Loading />;
  const b = data.batch;
  return (
    <>
      <PageHead crumbs={[{ to: "/uploads", label: "Excel upload" }]} title={b.filename} sub={`${b.dataset} · ${b.layout ?? ""} layout`} />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi tone="accent" label="Rows in file" value={b.rows_total} />
        <Kpi label="Used as is" value={b.rows_ok} />
        <Kpi label="Used with a warning" value={b.rows_warned} />
        <Kpi tone="warn" label="Rejected" value={b.rows_rejected} />
      </div>
      {b.file_issues.length > 0 && (
        <Card title="About the whole file">
          {b.file_issues.map((i: any, k: number) => (
            <div className="list-row" key={k}><span>{i.message}</span><span className={`chip ${i.level === "error" ? "bad" : i.level === "warning" ? "warn" : "info"}`}>{i.level}</span></div>
          ))}
        </Card>
      )}
      <div style={{ marginTop: 16 }}>
        <Card title="Rows with something to look at" sub="Row numbers match the file as you see it in Excel">
          {data.rows.length === 0 && <div className="empty">Every row was clean.</div>}
          <div className="table-wrap">
            <table>
              {data.rows.length > 0 && <thead><tr><th className="num">Row</th><th>Status</th><th>What we found</th></tr></thead>}
              <tbody>
                {data.rows.map((r: any) => (
                  <tr key={r.row_no}>
                    <td className="num">{r.row_no}</td><td><span className={`chip ${tone(r.status === "ok" ? "accepted" : r.status === "warned" ? "partial" : r.status)}`}>{r.status}</span></td>
                    <td>{r.issues.filter((i: any) => i.level !== "info" || r.status === "skipped").map((i: any, k: number) => <div key={k}>{i.message}</div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
