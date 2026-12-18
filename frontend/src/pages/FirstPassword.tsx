import { FormEvent, useState } from "react";
import { api, tokenStore } from "../api";
import { useAuth } from "../auth";

/** Shown straight after someone signs in with a temporary password from a sign-in slip, and when someone
 * signed in asks to change their password (then the current one is asked for too). */
export default function FirstPassword({ change, onDone }: { change?: boolean; onDone?: () => void }) {
  const { me, setMe, logout } = useAuth();
  const [cur, setCur] = useState("");
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!me) return null;
  const platform = me.role === "superadmin";
  const min = platform ? 10 : 8;   // a super admin reaches every school, so a longer password
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (p1 !== p2) { setErr("The two passwords don't match"); return; }
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ token?: string }>(platform ? "/platform/me/password" : "/me/password", { method: "PUT", body: change ? { current: cur, new: p1 } : { new: p1 } });
      if (r.token) tokenStore.set(r.token, platform ? "platform" : "school");
      setMe({ ...me, must_change: false });
      onDone?.();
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
          <h1>{change ? "Change your password" : `Welcome, ${me.name}.`}</h1>
          <p>{change ? "Other phones and computers signed in as you will be signed out."
            : "You signed in with the temporary password from your slip. Pick your own password to carry on. Only you will know it."}</p>
        </div>
        <span />
      </div>
      <div className="login-form">
        <form onSubmit={submit}>
          <h2>Choose your password</h2>
          <span className="muted small">Username <code>{me.username}</code>. Use at least {min} characters.</span>
          {change && <label>Current password<input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" style={{ width: "100%", marginTop: 4 }} /></label>}
          <label>New password<input type="password" value={p1} onChange={(e) => setP1(e.target.value)} autoComplete="new-password" style={{ width: "100%", marginTop: 4 }} /></label>
          <label>Type it again<input type="password" value={p2} onChange={(e) => setP2(e.target.value)} autoComplete="new-password" style={{ width: "100%", marginTop: 4 }} /></label>
          {err && <div className="error">{err}</div>}
          <button className="btn primary" disabled={busy || p1.length < min || !p2 || (change && !cur)}>{busy ? "Saving…" : "Save and continue"}</button>
          {change ? <button type="button" className="btn link" onClick={onDone}>Cancel</button>
            : <button type="button" className="btn link" onClick={logout}>Sign out</button>}
        </form>
      </div>
    </div>
  );
}
