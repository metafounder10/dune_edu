import { FormEvent, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";

/** Shown straight after someone signs in with a temporary password from a sign-in slip. */
export default function FirstPassword() {
  const { me, setMe, logout } = useAuth();
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!me) return null;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (p1 !== p2) { setErr("The two passwords don't match"); return; }
    setBusy(true);
    setErr(null);
    try {
      await api("/me/password", { method: "PUT", body: { new: p1 } });
      setMe({ ...me, must_change: false });
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="brand" style={{ padding: 0 }}>
          <span className="brand-mark"><svg width="22" height="22" viewBox="0 0 32 32"><path d="M3 22c5-7 9-7 13-3s6 2 13-3" stroke="#f6c46a" strokeWidth="3" fill="none" strokeLinecap="round" /></svg></span>
          <span><b>Dune Edu</b><small>{me.school}</small></span>
        </div>
        <div>
          <h1>Welcome, {me.name}.</h1>
          <p>You signed in with the temporary password from your slip. Pick your own password to carry on. Only you will know it.</p>
        </div>
        <span />
      </div>
      <div className="login-form">
        <form onSubmit={submit}>
          <h2>Choose your password</h2>
          <span className="muted small">Username <code>{me.username}</code>. Use at least 8 characters.</span>
          <label>New password<input type="password" value={p1} onChange={(e) => setP1(e.target.value)} autoComplete="new-password" style={{ width: "100%", marginTop: 4 }} /></label>
          <label>Type it again<input type="password" value={p2} onChange={(e) => setP2(e.target.value)} autoComplete="new-password" style={{ width: "100%", marginTop: 4 }} /></label>
          {err && <div className="error">{err}</div>}
          <button className="btn primary" disabled={busy || p1.length < 8 || !p2}>{busy ? "Saving…" : "Save and continue"}</button>
          <button type="button" className="btn link" onClick={logout}>Sign out</button>
        </form>
      </div>
    </div>
  );
}
