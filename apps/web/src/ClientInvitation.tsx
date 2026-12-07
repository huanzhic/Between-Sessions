import { useState } from "react";
import { InvitationPreview, type PersonRef } from "@between-sessions/contracts";
import { errorMessage, request, RequestError } from "./connection-api";

export function ClientInvitation({ invitedCode, onSessionRejected, onConnected, canCancel }: {
  invitedCode: string; onSessionRejected: () => void; onConnected: (therapist: PersonRef) => Promise<void>; canCancel: boolean;
}) {
  const [code, setCode] = useState(invitedCode);
  const [preview, setPreview] = useState<{ therapist: PersonRef; code: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); }
    catch (failure) { setError(errorMessage(failure)); if (failure instanceof RequestError && [401, 403].includes(failure.status)) onSessionRejected(); }
    finally { setBusy(false); }
  }
  return <>
    <div><h1>Connect with your therapist</h1><p className="lead">Use the code your therapist gave you to connect your account.</p></div>
    {preview ? <section className="card" aria-label="Confirm therapist connection"><h2>{preview.therapist.displayName}</h2>
      <button disabled={busy} onClick={() => void run(async () => {
        const result = InvitationPreview.parse(await request("/invitations/redeem", "POST", { code: preview.code }));
        await onConnected(result.therapist);
      })}>{busy ? "Connecting…" : "Confirm connection"}</button>
      <button className="secondary" disabled={busy} onClick={() => { setPreview(null); setError(""); }}>Use a different code</button>
    </section> : <form className="card task-form" onSubmit={(event) => {
      event.preventDefault();
      if (!code.trim()) { setError("Enter the code from your therapist."); return; }
      void run(async () => { const result = InvitationPreview.parse(await request("/invitations/preview", "POST", { code })); setPreview({ therapist: result.therapist, code }); });
    }}>
      <div><label htmlFor="home-code">Connection code</label><input id="home-code" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={64} value={code} disabled={busy} aria-invalid={!!error} aria-describedby="code-error" onChange={(event) => { setCode(event.target.value); setError(""); }} /></div>
      <button disabled={busy}>{busy ? "Checking…" : "Check code"}</button>
      {canCancel && <a className="button secondary" href="#/client">Cancel</a>}
    </form>}
    <p id="code-error" className="error" role="alert">{error}</p>
    <details><summary>Where do I get a code?</summary><p>Ask your therapist for a Between Sessions connection code.</p></details>
  </>;
}
