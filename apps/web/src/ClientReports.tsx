import { useCallback, useEffect, useState } from "react";
import { ReportDraftView, SharedReportView, hasReportContent, reportActivityDetails, reportNoteLimit, summarySectionTitles, taskCompletionLabel, type PersonRef } from "@between-sessions/contracts";
import { clientWorkflowUrl, readClientWorkspace, readSentReport, readSentReports } from "./client-data";
import { composeUrl, reportActivityUrl, reviewReportUrl, sentUrl } from "./client-navigation";
import { errorMessage, request } from "./connection-api";
import { useServerResource } from "./useServerResource";
import { ReportBody } from "./ReportBody";
import { VoiceNoteDialog } from "./components/VoiceNoteDialog";

export type ClientDraft = { note: string; generated?: ReportDraftView & { id: string } };
export type ClientDrafts = Record<string, ClientDraft>;
export const emptyDraft: ClientDraft = { note: "" };
export const hasClientDraft = (draft?: ClientDraft) => !!(draft?.note.trim() || draft?.generated);
const formattedDate = (date: string) => new Date(date).toLocaleString();

export function ClientReports({ therapists, drafts, onRejected }: {
  therapists: PersonRef[]; drafts: ClientDrafts; onRejected: () => void;
}) {
  const { data, error, refresh } = useServerResource(readSentReports, onRejected);
  return <>
    <header><h1>Reports</h1><p>Prepare an update for your therapist.</p></header>
    <section className="card">
      <h2>{therapists.length > 1 ? "Choose a therapist" : "Your update"}</h2>
      {therapists.map((therapist) => {
        const draft = drafts[therapist.id];
        const hasDraft = hasClientDraft(draft);
        return <a className="button" key={therapist.id} href={composeUrl(therapist.id)}>
          {hasDraft ? "Continue draft" : "New update"}{therapists.length > 1 && ` · ${therapist.displayName}`}
        </a>;
      })}
    </section>
    <section className="card">
      <h2>Sent reports</h2>
      {error && <><p className="error" role="alert">{error}</p><button className="secondary" onClick={() => void refresh()}>Retry</button></>}
      {data ? data.length ? <ul className="workflow-list">{data.map((report) => <li key={report.id}>
        <a href={sentUrl(report.id)}>To {report.therapist.displayName} · <time dateTime={report.sentAt}>{formattedDate(report.sentAt)}</time></a>
      </li>)}</ul> : <p>You haven’t sent a report yet.</p> : !error && <p role="status">Loading reports…</p>}
    </section>
  </>;
}

export function ClientReportEditor({ therapist, draft, update, onRejected }: {
  therapist: PersonRef; draft: ClientDraft; update: (change: (value: ClientDraft) => ClientDraft) => void; onRejected: () => void;
}) {
  const read = useCallback(() => readClientWorkspace(therapist.id), [therapist.id]);
  const { data, error: loadError, refresh } = useServerResource(read, onRejected);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recordingNote, setRecordingNote] = useState(false);
  const separator = draft.note ? "\n\n" : "";
  const remaining = reportNoteLimit - draft.note.length - separator.length;
  const [reviewId, setReviewId] = useState<string>();
  useEffect(() => {
    if (reviewId && draft.generated?.id === reviewId && window.location.hash === composeUrl(therapist.id)) {
      window.location.hash = reviewReportUrl(therapist.id);
    }
  }, [draft.generated?.id, reviewId, therapist.id]);
  async function generate() {
    setBusy(true);
    setError("");
    try {
      const result = ReportDraftView.parse(await request(`${clientWorkflowUrl(therapist.id)}/summary`, "POST", { note: draft.note }));
      if (!hasReportContent(result.sections)) {
        setError(draft.note.trim() ? "Add more detail to your notes, then try again."
          : "Add a note to generate an update when you have no assigned tasks.");
        return;
      }
      const generated = { ...result, id: crypto.randomUUID() };
      update((current) => current === draft ? { ...current, generated } : current);
      setReviewId(generated.id);
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  return <><header><h1>Write an update</h1><p>To {therapist.displayName}</p></header>
    <section className="card">
      <div><div className="section-heading notes-entry-heading">
        <label htmlFor="summary-note">Notes for AI (optional)</label>
        {data?.voiceAvailable && <button type="button" className="secondary" disabled={busy || remaining <= 0} onClick={() => setRecordingNote(true)}>
          <span className="notes-microphone" aria-hidden="true" /> Voice input
        </button>}
      </div><textarea id="summary-note" rows={5} maxLength={reportNoteLimit}
        value={draft.note} disabled={busy} aria-describedby="summary-note-help" onChange={(event) => {
          const note = event.target.value;
          setError("");
          update(() => ({ note }));
        }} /></div>
      <p id="summary-note-help">DeepSeek uses your task names, saved statuses, check-in answers and any notes you add. You can mention meals, a small habit, or a change you feel ready to make.</p>
      {data && !data.aiAvailable && <p role="status">AI analysis is unavailable. Leave notes blank to draft from saved tasks.</p>}
      {loadError && <><p className="error" role="alert">{loadError}</p><button className="secondary" onClick={() => void refresh()}>Retry</button></>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        {draft.generated && !busy && <a className="button" href={reviewReportUrl(therapist.id)}>Review draft</a>}
        <button className={draft.generated ? "secondary" : undefined} disabled={busy || !data} onClick={() => void generate()}>
          {busy ? "Generating…" : draft.generated ? "Regenerate draft" : "Generate AI draft"}
        </button>
      </div>
    </section>
    <section className="card">
      <h2>{summarySectionTitles.activity_completion}</h2>
      <p>Review the saved tasks and statuses included when you generate a draft.</p>
      <a className="button secondary" href={reportActivityUrl(therapist.id)}>View activity completion</a>
    </section>
    {recordingNote && <VoiceNoteDialog endpoint={`${clientWorkflowUrl(therapist.id)}/transcription`} remaining={remaining}
      onClose={() => setRecordingNote(false)} onInsert={(text) => {
        setError("");
        update((current) => ({ note: `${current.note}${current.note ? "\n\n" : ""}${text}` }));
        setRecordingNote(false);
        window.requestAnimationFrame(() => document.getElementById("summary-note")?.focus());
      }} />}
  </>;
}

export function ClientReportActivity({ therapist, onRejected }: { therapist: PersonRef; onRejected: () => void }) {
  const read = useCallback(() => readClientWorkspace(therapist.id), [therapist.id]);
  const { data, error, refresh } = useServerResource(read, onRejected);
  return <>
    <header><h1>{summarySectionTitles.activity_completion}</h1><p>Tasks from {therapist.displayName}</p></header>
    {error && <><p className="error" role="alert">{error}</p><button className="secondary" onClick={() => void refresh()}>Retry</button></>}
    {data ? <section className="card" aria-label="Saved task statuses">
      {data.tasks.length ? <ul className="workflow-list">{data.tasks.map((task) => <li key={task.id}>
        <strong>{task.title}</strong>
        <p>{taskCompletionLabel(task.completed)}</p>
        {task.responses.length > 0 && <p>{reportActivityDetails(task).join(" · ")}</p>}
      </li>)}</ul> : <p>No tasks assigned yet.</p>}
    </section> : !error && <p role="status">Loading tasks…</p>}
  </>;
}

export function ClientReportReview({ therapist, draft, onSent }: {
  therapist: PersonRef; draft: ClientDraft; onSent: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generated = draft.generated;
  if (!generated) return <>
    <h1>Review report</h1><p>Generate a draft from your notes to review before sending.</p>
    <a className="button" href={composeUrl(therapist.id)}>Back to notes</a>
  </>;
  return <>
    <header><h1>Review report</h1><p>To {therapist.displayName}</p></header>
    <section className="card">
      <ReportBody body={generated.body} sections={generated.sections} label="Report preview" />
      <button disabled={busy} onClick={async () => {
        setBusy(true); setError("");
        try {
          const report = SharedReportView.parse(await request(`${clientWorkflowUrl(therapist.id)}/reports`, "POST", generated));
          onSent(report.id);
        } catch (failure) { setError(errorMessage(failure)); setBusy(false); }
      }}>{busy ? "Sending…" : "Send report"}</button>
      <a className="button secondary" href={composeUrl(therapist.id)}>Back to notes</a>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  </>;
}

export function ClientSentReport({ id, onRejected }: { id: string; onRejected: () => void }) {
  const read = useCallback(() => readSentReport(id), [id]);
  const { data, error, refresh } = useServerResource(read, onRejected);
  return <>
    {error && <><p className="error" role="alert">{error}</p><button className="secondary" onClick={() => void refresh()}>Retry</button></>}
    {data ? <article className="card">
      <h1>Report sent</h1><p>Report sent to {data.therapist.displayName}.</p>
      <p><time dateTime={data.sentAt}>{formattedDate(data.sentAt)}</time></p>
      <ReportBody body={data.body} sections={data.sections} label="Sent report" />
    </article> : !error && <p role="status">Loading report…</p>}
  </>;
}
