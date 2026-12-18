import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, DEMO as DEMO_BUILD, schoolStore } from "../api";
import { useAuth } from "../auth";

const DEMO = [
  { u: "principal", label: "Principal" }, { u: "correspondent", label: "Correspondent" },
  { u: "ganesh", label: "Maths teacher" }, { u: "kalaiselvi", label: "Botany & Zoology teacher" },
  { u: "parent1", label: "Parent of twins" }, { u: "parent2", label: "Parent (12-B)" },
];

type Pub = { school: string | null; school_code?: string | null; multi_school?: boolean; demo: boolean };

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [code, setCode] = useState(schoolStore.get());
  const [pub, setPub] = useState<Pub | null>(null);
  const lookUp = (c: string) => api<Pub>(`/public${c.trim() ? `?school=${encodeURIComponent(c.trim().toLowerCase())}` : ""}`)
    .then(setPub).catch(() => setPub(null));
  useEffect(() => { lookUp(code); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const showDemo = DEMO_BUILD || !!pub?.demo;
  // Several schools on one install: ask which school. A code typed before is remembered on this device.
  const askSchool = !!pub?.multi_school || !!schoolStore.get();

  const go = async (username: string, password: string) => {
    setBusy(true);
    setErr(null);
    try {
      await login(username, password, askSchool ? code : undefined);
      nav("/");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); go(u, p); };

  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="brand" style={{ padding: 0 }}>
          <span className="brand-mark"><svg width="22" height="22" viewBox="0 0 32 32"><path d="M3 22c5-7 9-7 13-3s6 2 13-3" stroke="#f6c46a" strokeWidth="3" fill="none" strokeLinecap="round" /></svg></span>
          <span><b>Dune Edu</b><small>{pub?.school || "by metadatum"}</small></span>
        </div>
        <div>
          <h1>Every mark, every class, one clear picture.</h1>
          <p>Results for Classes 11 and 12, cleaned and connected on your own servers. Principals see the school, teachers see their classes, parents see their ward.</p>
        </div>
        <svg className="dunes" viewBox="0 0 600 120" preserveAspectRatio="none">
          <path d="M0 80 C120 30 220 40 320 75 S500 110 600 60 V120 H0Z" fill="#2f6f73" opacity="0.55" />
          <path d="M0 100 C140 70 260 80 360 100 S520 120 600 95 V120 H0Z" fill="#f6c46a" opacity="0.85" />
        </svg>
      </div>
      <div className="login-form">
        <form onSubmit={submit}>
          <h2>Sign in</h2>
          {askSchool && <label>School code<input value={code} onChange={(e) => setCode(e.target.value)} onBlur={() => lookUp(code)}
            autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="from your school office" style={{ width: "100%", marginTop: 4 }} /></label>}
          {askSchool && pub?.school_code && <span className="muted small" style={{ marginTop: -6 }}>{pub.school}</span>}
          <label>Username<input value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} style={{ width: "100%", marginTop: 4 }} /></label>
          <span className="muted small" style={{ marginTop: -6 }}>Parents: your mobile number. Teachers: your staff code.</span>
          <label>Password<input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" style={{ width: "100%", marginTop: 4 }} /></label>
          {err && <div className="error">{err}</div>}
          <button className="btn primary" disabled={busy || !u || !p}>{busy ? "Signing in…" : "Sign in"}</button>
          <button type="button" className="btn link" onClick={() => setForgot(!forgot)}>Forgot your password?</button>
          {forgot && (
            <div className="notice small">
              Ask the school office. The principal can give you a new temporary password from <b>School › Sign-ins</b>,
              and you choose your own when you next sign in. For your safety, passwords are never sent by SMS or email.
            </div>
          )}
          {showDemo && <div className="demo-users">
            <span className="muted small">Demo accounts (made-up school, password demo123)</span>
            <div className="row">
              {DEMO.map((d) => (
                <button type="button" key={d.u} onClick={() => go(d.u, "demo123")}>{d.label}</button>
              ))}
            </div>
          </div>}
        </form>
      </div>
    </div>
  );
}
