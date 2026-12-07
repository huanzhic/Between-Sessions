import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Role, SessionView } from "@between-sessions/contracts";
import { errorMessage, readSession, request } from "./connection-api";

export function useSession() {
  const [user, setUser] = useState<SessionView["user"] | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++sequence.current;
    try { const next = await readSession(); if (ticket === sequence.current) { setUser(next); setError(""); } }
    catch (failure) { if (ticket === sequence.current) setError(errorMessage(failure)); }
  }, []);
  const rejected = useCallback(() => { setUser(undefined); void refresh(); }, [refresh]);
  useEffect(() => {
    void refresh();
    const check = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    const timer = window.setInterval(check, 10_000);
    return () => { sequence.current++; clearInterval(timer); window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [refresh]);
  async function signIn(email: string, password: string) {
    setBusy(true); setError("");
    try { await request("/auth/sign-in/email", "POST", { email, password }); await refresh(); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  async function signOut() {
    setBusy(true); setError("");
    try { await request("/auth/sign-out", "POST", {}); sequence.current++; setUser(null); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  return { user, error, busy, refresh, rejected, signIn, signOut };
}
export function SessionGate({ session, role, children, showIdentity = true }: {
  session: ReturnType<typeof useSession>; role: Role; children: ReactNode; showIdentity?: boolean;
}) {
  if (session.user === undefined) return <>
    <h1>Between Sessions</h1>
    {session.error ? <><p role="alert" className="error">{session.error}</p><button onClick={() => void session.refresh()}>Retry connection</button></> : <p role="status">Checking your session…</p>}
  </>;
  if (!session.user) return <form className="card task-form" onSubmit={(event) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    void session.signIn(String(data.get("email")), String(data.get("password")));
  }}>
    <h1>Sign in</h1><p>{role === "therapist" ? "Therapist workspace" : "Client connection"}</p>
    <div><label htmlFor="login-email">Email</label><input id="login-email" name="email" type="email" autoComplete="username" required disabled={session.busy} /></div>
    <div><label htmlFor="login-password">Password</label><input id="login-password" name="password" type="password" autoComplete="current-password" required disabled={session.busy} /></div>
    {session.error && <p role="alert" className="error">{session.error}</p>}
    <button disabled={session.busy}>{session.busy ? "Signing in…" : "Sign in"}</button>
  </form>;
  return <>
    {(showIdentity || session.user.role !== role) && <div className="session-identity"><p>Signed in as {session.user.displayName}</p><button className="secondary" disabled={session.busy} onClick={() => void session.signOut()}>Sign out</button></div>}
    {session.error && <p role="alert" className="error">{session.error}</p>}
    {session.user.role === role ? children : <section className="card"><h1>Use a {role} account</h1><p>This page requires a {role} login. Sign out, or use the other local hostname to keep Client and therapist sessions separate.</p></section>}
  </>;
}
