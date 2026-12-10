import { useCallback, useState } from "react";
import { taskCheckInQuestions, type PersonRef, type TaskCheckIn, type TaskCompletionInput } from "@between-sessions/contracts";
import { readClientWorkspace, readOverview } from "./client-data";
import { clientTaskUrl } from "./client-navigation";
import { errorMessage, request } from "./connection-api";
import { useServerResource } from "./useServerResource";
import { WorkspaceDialog } from "./components/WorkspaceDialog";

type CompletionTask = { id: string; title: string; completed: boolean };

export function ClientTaskGroups({ therapists, onRejected }: { therapists: PersonRef[]; onRejected: () => void }) {
  const { data, error, refresh } = useServerResource(readOverview, onRejected, 4000);
  if (therapists.length === 1) return <ClientTasks therapistId={therapists[0].id} onRejected={onRejected} />;
  return <>
    <h1>Your tasks</h1>
    {error && <><p role="alert" className="error">{error}</p><button className="secondary" onClick={() => void refresh()}>Retry</button></>}
    <section className="card">
      <ul className="workflow-list">{therapists.map((therapist) => {
        const group = data?.taskGroups.find((entry) => entry.therapist.id === therapist.id);
        return <li key={therapist.id}><a href={clientTaskUrl(therapist.id)}>{therapist.displayName}</a>
          {group && <p>{group.remaining} remaining</p>}
        </li>;
      })}</ul>
    </section>
  </>;
}

export function ClientTasks({ therapistId, taskId, onRejected }: {
  therapistId: string; taskId?: string; onRejected: () => void;
}) {
  const read = useCallback(() => readClientWorkspace(therapistId), [therapistId]);
  const { data, error: loadError, refresh } = useServerResource(read, onRejected, 4000);
  const [saving, setSaving] = useState<string>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState<CompletionTask>();

  async function saveCompletion(id: string, completion: TaskCompletionInput) {
    setSaving(id);
    setError("");
    try {
      await request(`/workflow/client/tasks/${id}`, "PUT", completion);
      await refresh();
      return true;
    } catch (failure) { setError(errorMessage(failure)); return false; }
    finally { setSaving(undefined); }
  }
  function changeCompletion(task: CompletionTask, completed: boolean) {
    if (!completed) { void saveCompletion(task.id, { completed }); return; }
    setError("");
    setPending(task);
  }
  const task = data?.tasks.find((entry) => entry.id === taskId);
  return <>
    {loadError && <><p className="error" role="alert">{loadError}</p><button className="secondary" onClick={() => void refresh()}>Retry</button></>}
    {!data && !loadError && <p role="status">Loading tasks…</p>}
    {data && <>
      <header><h1>{taskId ? task?.title ?? "Task unavailable" : "Your tasks"}</h1>
        <p>From {data.therapist.displayName}</p>
      </header>
      {taskId ? task && <section className="card">
        <p>{task.instructions || "No additional instructions."}</p>
        <Completion task={task} saving={saving} change={changeCompletion} />
      </section> : <>
        {[false, true].map((completed) => {
          const tasks = data.tasks.filter((entry) => entry.completed === completed);
          if (completed && !tasks.length) return null;
          return <section className="card" key={String(completed)}>
            <h2>{completed ? "Completed" : "To do"}</h2>
            {tasks.length ? <ul className="workflow-list">{tasks.map((entry) => <li key={entry.id} className="mobile-task-row">
              <a href={clientTaskUrl(therapistId, entry.id)}>{entry.title}</a>
              <Completion task={entry} saving={saving} change={changeCompletion} />
            </li>)}</ul> : <p>{data.tasks.length ? "All tasks are marked complete." : "No tasks assigned yet."}</p>}
          </section>;
        })}
      </>}
    </>}
    {pending ? <CompletionCheckIn task={pending} busy={!!saving} error={error}
      dismiss={() => { setPending(undefined); void saveCompletion(pending.id, { completed: true }); }}
      finish={async (checkIn) => {
        if (await saveCompletion(pending.id, { completed: true, checkIn })) setPending(undefined);
      }} /> : error && <p className="error" role="alert">{error}</p>}
  </>;
}

function Completion({ task, saving, change }: {
  task: CompletionTask;
  saving?: string; change: (task: CompletionTask, completed: boolean) => void;
}) {
  return <label className="workflow-check">
    <input type="checkbox" checked={task.completed} disabled={!!saving} aria-label={`Mark ${task.title} complete`}
      onChange={(event) => change(task, event.target.checked)} />
    {saving === task.id ? "Saving…" : "Completed"}
  </label>;
}

function CompletionCheckIn({ task, busy, error, finish, dismiss }: {
  task: CompletionTask; busy: boolean; error: string; finish: (answers?: TaskCheckIn) => Promise<void>; dismiss: () => void;
}) {
  const [answers, setAnswers] = useState<TaskCheckIn>({});
  return <WorkspaceDialog title="Task check-in" onClose={dismiss} busy={busy}>
    <p className="check-in-task">{task.title}</p>
    <form className="task-check-in" onSubmit={(event) => { event.preventDefault(); void finish(answers); }}>
      {(["feeling", "helpfulness"] as const).map((key) => <fieldset key={key} disabled={busy}>
        <legend>{taskCheckInQuestions[key].label}</legend>
        <div className="check-in-options">{taskCheckInQuestions[key].options.map(({ value, label }) => <label key={value}>
          <input type="radio" name={key} value={value} checked={answers[key] === value}
            onChange={() => setAnswers((current) => ({ ...current, [key]: value }))} />
          {label}
        </label>)}</div>
      </fieldset>)}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button disabled={busy || !(answers.feeling || answers.helpfulness)}>{busy ? "Saving…" : "Save check-in"}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void finish()}>Skip</button>
      </div>
    </form>
  </WorkspaceDialog>;
}
