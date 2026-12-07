import { useState } from "react";
import { IssuedInvitation, type InvitationView } from "@between-sessions/contracts";
import { WorkspaceDialog } from "./components/WorkspaceDialog";
import { clientInvitationUrl, errorMessage, readInvitations, request, RequestError } from "./connection-api";
import { useServerResource } from "./useServerResource";

export function TherapistClients({ onSessionRejected }: { onSessionRejected: () => void }) {
  const resource = useServerResource(readInvitations, onSessionRejected, 3000);
  const [panel, setPanel] = useState<{ kind: "new" | "invite" | "revoke"; id?: string } | null>(null);
  const [issued, setIssued] = useState<IssuedInvitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [manualLink, setManualLink] = useState(false);
  const active = resource.data?.find((row) => row.id === panel?.id);
  const shownCode = issued?.invitation.id === active?.id && active?.status === "pending" ? issued : null;
  const statuses: Record<InvitationView["status"], string> = { draft: "No invite yet", pending: "Awaiting connection", connected: "Connected", disconnected: "Disconnected", expired: "Expired", revoked: "Revoked" };
  function open(kind: NonNullable<typeof panel>["kind"], id?: string) { setPanel({ kind, id }); setError(""); setStatus(""); setManualLink(false); }
  async function run(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); }
    catch (failure) { setError(errorMessage(failure)); if (failure instanceof RequestError && [401, 403].includes(failure.status)) onSessionRejected(); }
    finally { setBusy(false); }
  }
  return <>
    <header className="section-heading"><h1>Clients</h1><div className="actions"><button className="secondary" disabled={busy} onClick={() => void resource.refresh()}>Refresh</button><button disabled={busy || !resource.data} onClick={() => open("new")}>＋ New client</button></div></header>
    <div className="client-table-wrap"><table className="client-table" aria-label="Clients">
      <thead><tr><th scope="col">Name</th><th scope="col">Status</th><th scope="col">Next appointment</th><th scope="col">Actions</th></tr></thead>
      <tbody>{resource.data?.map((row) => <tr key={row.id}><th scope="row">{row.label}{row.client && row.client.displayName !== row.label && <small className="account-name">{row.client.displayName}</small>}</th><td>{statuses[row.status]}</td><td>—</td><td>
        <details className="client-actions" onClick={(event) => { if ((event.target as HTMLElement).closest("button, a")) event.currentTarget.open = false; }} onKeyDown={(event) => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}>
          <summary aria-label={`Actions for ${row.label}`}>⋯</summary><div>
            {row.status === "connected" && row.client && <>
              <a href={`#/therapist/clients/${encodeURIComponent(row.client.id)}`}>View profile</a>
              <a href={`#/therapist/clients/${encodeURIComponent(row.client.id)}?assign=1`}>Assign task</a>
            </>}
            {["draft", "pending", "expired"].includes(row.status) && <button className="secondary" disabled={busy} onClick={() => open("invite", row.id)}>Invitation</button>}
            {["pending", "expired"].includes(row.status) && <button className="secondary" disabled={busy} onClick={() => open("revoke", row.id)}>Revoke invitation</button>}
            <button className="secondary" disabled title="Name editing is not connected to the backend yet.">Edit name</button>
            <button className="secondary" disabled title="Archiving is not connected to the backend yet.">Archive client</button>
          </div>
        </details>
      </td></tr>)}</tbody>
    </table></div>
    {resource.data?.length === 0 && <p>No clients yet. Create a client to prepare an invitation.</p>}
    {!resource.data && !resource.error && <p role="status">Loading clients…</p>}
    {resource.error && <><p role="alert" className="error">{resource.error}</p><button className="secondary" onClick={() => void resource.refresh()}>Retry loading clients</button></>}
    {!panel && error && <p className="error" role="alert">{error}</p>}
    {!panel && status && <p role="status">{status}</p>}
    {panel && <WorkspaceDialog title={panel.kind === "new" ? "New client" : panel.kind === "revoke" ? "Revoke invitation?" : `Invitation for ${active?.label ?? "client"}`} onClose={() => setPanel(null)}>
      {panel.kind === "new" && <form className="task-form" onSubmit={(event) => {
        event.preventDefault(); const form = new FormData(event.currentTarget); const label = String(form.get("label")).trim();
        if (!label) return;
        void run(async () => { await request("/invitations/drafts", "POST", { label }); await resource.refresh(); setPanel(null); setStatus("Client saved. Open Invitation to generate a code."); });
      }}><div><label htmlFor="roster-name">Client name</label><input id="roster-name" name="label" autoFocus required maxLength={100} disabled={busy} /></div><button disabled={busy}>{busy ? "Saving…" : "Create client"}</button></form>}
      {panel.kind === "invite" && active && <>
        {shownCode && <><code className="invitation-code">{shownCode.code}</code><p>Expires {new Date(shownCode.invitation.expiresAt).toLocaleString()}.</p>
          <button className="secondary" disabled={busy} onClick={async () => { try { await navigator.clipboard.writeText(clientInvitationUrl(shownCode.code)); setStatus("Invitation link copied."); } catch { setManualLink(true); setStatus("Copy the invitation link below."); } }}>Copy link</button>
          {manualLink && <input aria-label="Invitation link" value={clientInvitationUrl(shownCode.code)} readOnly onFocus={(event) => event.currentTarget.select()} />}
        </>}
        {["draft", "pending", "expired"].includes(active.status) ? <button className={shownCode ? "secondary" : ""} disabled={busy} onClick={() => void run(async () => {
          const result = IssuedInvitation.parse(await request(`/invitations/${active.id}/rotate`, "POST", {}));
          setIssued(result); setManualLink(false); await resource.refresh(); setStatus("Code saved. Any previous code no longer works.");
        })}>{busy ? "Generating…" : active.status === "draft" ? "Generate code" : "Regenerate code"}</button> : <p>This invitation is {statuses[active.status].toLowerCase()}. Refresh the client list to continue.</p>}
        <p>Share this link with the client. Email delivery is not connected.</p>
      </>}
      {panel.kind === "revoke" && active && <><p>The current code for {active.label} will stop working.</p><div className="actions"><button className="secondary" autoFocus onClick={() => setPanel(null)}>Cancel</button><button disabled={busy} onClick={() => void run(async () => { await request(`/invitations/${active.id}`, "DELETE"); setIssued(null); await resource.refresh(); setPanel(null); setStatus("Invitation revoked."); })}>Revoke invitation</button></div></>}
      {error && <p role="alert" className="error">{error}</p>}{status && <p role="status">{status}</p>}
    </WorkspaceDialog>}
  </>;
}
