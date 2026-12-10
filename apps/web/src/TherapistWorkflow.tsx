import { useCallback, useRef, useState } from "react";
import { ClientProfileView, SharedReportView, type SharedReportView as Report } from "@between-sessions/contracts";
import { errorMessage, request } from "./connection-api";
import { WorkspaceDialog } from "./components/WorkspaceDialog";
import { ReportBody } from "./ReportBody";
import { useServerResource } from "./useServerResource";
import { readInbox, readTemplates } from "./workflow-api";
import { presets } from "./workspace-demo";

const workflow = "/workflow";
const profilePath = (id: string) => `${workflow}/profiles/${encodeURIComponent(id)}`;
const reportUrl = (id: string) => `#/therapist/inbox/${id}`;
const date = (value: string) => new Date(value).toLocaleString();

function ReportList({ reports }: { reports: Report[] }) {
  if (!reports.length) return <p>No shared reports yet.</p>;
  return <ul className="workflow-list">{reports.map((report) => <li key={report.id}>
    <a href={reportUrl(report.id)}><strong>{report.client.displayName}</strong> · <time dateTime={report.sentAt}>{date(report.sentAt)}</time></a>
  </li>)}</ul>;
}

export function Inbox({ onRejected }: { onRejected: () => void }) {
  const { data, error, refresh } = useServerResource(readInbox, onRejected, 4000);
  return <><div className="section-heading"><h1>Inbox</h1><button className="secondary" onClick={() => void refresh()}>Refresh</button></div>
    {error && <p className="error" role="alert">{error}</p>}
    {data ? <section className="card"><ReportList reports={data} /></section> : !error && <p role="status">Loading reports…</p>}
  </>;
}

export function ReportDetail({ id, onRejected }: { id: string; onRejected: () => void }) {
  const read = useCallback(async () => SharedReportView.parse(await request(`${workflow}/inbox/${encodeURIComponent(id)}`)), [id]);
  const { data, error, refresh } = useServerResource(read, onRejected);
  return <><a href="#/therapist/inbox">Back to Inbox</a>
    {error && <><p role="alert" className="error">{error}</p><button className="secondary" onClick={() => void refresh()}>Retry</button></>}
    {data ? <article className="card"><h1>Report from {data.client.displayName}</h1><p><time dateTime={data.sentAt}>{date(data.sentAt)}</time></p>
      <ReportBody body={data.body} sections={data.sections} label="Received report" />
      <a href={`#/therapist/clients/${encodeURIComponent(data.client.id)}`}>View client profile</a>
    </article> : !error && <p role="status">Loading report…</p>}
  </>;
}

export function ClientProfile({ id, assignOnOpen, onRejected }: {
  id: string; assignOnOpen: boolean; onRejected: () => void;
}) {
  const read = useCallback(async () => ClientProfileView.parse(await request(profilePath(id))), [id]);
  const { data, error, refresh } = useServerResource(read, onRejected, 4000);
  const [assigning, setAssigning] = useState(assignOnOpen);
  const [status, setStatus] = useState("");
  return <><a href="#/therapist/clients">Back to Clients</a>
    {error && <><p role="alert" className="error">{error}</p><button className="secondary" onClick={() => void refresh()}>Retry</button></>}
    {!data && !error && <p role="status">Loading profile…</p>}
    {data && <>
      <header><h1>{data.client.displayName}</h1><p>Connected</p></header>
      <section className="card">
        <div className="section-heading"><h2>Assigned tasks</h2><button onClick={() => setAssigning(true)}>Assign task</button></div>
        {data.tasks.length ? <ul className="workflow-list">{data.tasks.map((task) => <li key={task.id}><strong>{task.title}</strong><p>{task.category} · {date(task.assignedAt)}</p></li>)}</ul> : <p>No tasks assigned yet.</p>}
        <p role="status">{status}</p>
      </section>
      <section className="card"><h2>Shared reports</h2>
        {data.reports[0] && <ReportBody body={data.reports[0].body} sections={data.reports[0].sections} label="Latest shared report" headingLevel={3} />}
        <ReportList reports={data.reports} />
      </section>
      {assigning && <AssignDialog client={data.client} onRejected={onRejected} onClose={() => setAssigning(false)} onAssigned={() => {
        setAssigning(false);
        setStatus("Task assigned.");
        void refresh();
      }} />}
    </>}
  </>;
}

function AssignDialog({ client, onClose, onAssigned, onRejected }: {
  client: { id: string; displayName: string }; onClose: () => void; onAssigned: () => void; onRejected: () => void;
}) {
  const { data, error: loadError, refresh } = useServerResource(readTemplates, onRejected);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const operation = useRef(crypto.randomUUID());
  const choice = (data ?? []).find((template) => template.id === selected) ?? presets.find((task) => task.id === selected);
  async function assign() {
    if (!choice || busy) return;
    const id = operation.current;
    const template = data?.find((entry) => entry.id === choice.id);
    const body = template ? { id, templateId: template.id } : {
      id, preset: { title: choice.title, category: choice.category, instructions: choice.instructions },
    };
    setBusy(true);
    setError("");
    try { await request(`${profilePath(client.id)}/tasks`, "POST", body); onAssigned(); }
    catch (failure) { setError(errorMessage(failure)); setBusy(false); }
  }
  return <WorkspaceDialog title={`Assign task to ${client.displayName}`} onClose={onClose}>
    <form className="task-form" onSubmit={(event) => { event.preventDefault(); void assign(); }}>
      <div><label htmlFor="assignment-template">Task template</label>
        <select id="assignment-template" value={selected} disabled={busy} required onChange={(event) => {
          setSelected(event.target.value);
          operation.current = crypto.randomUUID();
        }}>
          <option value="">Choose a template</option>
          <optgroup label="Presets">{presets.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</optgroup>
          <optgroup label="My tasks">{data?.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</optgroup>
        </select>
      </div>
      {choice?.instructions && <p>{choice.instructions}</p>}
      {loadError && <p role="alert">{loadError} <button type="button" className="secondary" onClick={() => void refresh()}>Retry</button></p>}
      {error && <p role="alert" className="error">{error}</p>}
      <button disabled={!choice || busy}>{busy ? "Assigning…" : "Assign task"}</button>
    </form>
  </WorkspaceDialog>;
}
