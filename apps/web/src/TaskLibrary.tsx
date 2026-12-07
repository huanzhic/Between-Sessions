import { useState } from "react";
import { WorkspaceDialog } from "./components/WorkspaceDialog";
import { TaskTemplateView } from "@between-sessions/contracts";
import { categories, isTemplates, presets, type TaskTemplate } from "./workspace-demo";
import { errorMessage, request } from "./connection-api";
import { readTemplates } from "./workflow-api";
import { useServerResource } from "./useServerResource";

export function TaskLibrary({ userId, onRejected }: {
  userId: string;
  onRejected: () => void;
}) {
  const { data, error: loadError, refresh } = useServerResource(readTemplates, onRejected);
  const templates = data ?? [];
  const [source, setSource] = useState("presets");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [editing, setEditing] = useState<TaskTemplate | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [legacy] = useState(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(`between-sessions.workspace.templates.user.${userId}`) ?? "null");
      return isTemplates(value) ? value.map((task) => TaskTemplateView.safeParse(task))
        .flatMap((entry) => entry.success ? [entry.data] : []) : [];
    } catch { return []; }
  });
  const [imported, setImported] = useState(false);
  const toImport = legacy.filter((task) => !templates.some((existing) => existing.id === task.id));
  const available = (source === "mine" ? templates : presets).filter((task) =>
    (!category || task.category === category) && `${task.title} ${task.instructions}`.toLowerCase().includes(search.toLowerCase()));
  function edit(task?: TaskTemplate) {
    setError("");
    setEditing(task ? { ...task } : { id: crypto.randomUUID(), title: "", category: "Reflection", instructions: "" });
  }
  async function save(action: () => Promise<unknown>, message: string, onSuccess?: () => void) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action();
      await refresh();
      onSuccess?.();
      setStatus(message);
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  return <>
    <section className="card template-library" aria-label="Task templates">
      <div className="library-tabs" role="group" aria-label="Task sources">
        {[["presets", "Presets"], ["mine", "My tasks"], ["ai", "AI generation"]].map(([id, label]) =>
          <button type="button" className="secondary" key={id} aria-pressed={source === id} onClick={() => setSource(id)}>{label}</button>)}
      </div>
      {source === "ai" ? <p>AI task generation is planned. Generated drafts will require therapist review.</p> : <>
        {source === "mine" && loadError && <p role="alert">{loadError} <button className="secondary" onClick={() => void refresh()}>Retry</button></p>}
        {source === "mine" && !data && !loadError && <p role="status">Loading templates…</p>}
        {source === "mine" && data && !imported && toImport.length > 0 && <button className="secondary" disabled={busy} onClick={() => void save(async () => {
          try {
            for (const task of toImport) await request("/workflow/templates", "POST", task);
          } catch (failure) {
            await refresh();
            throw failure;
          }
        }, "Browser templates imported.", () => {
          setImported(true);
          try { localStorage.removeItem(`between-sessions.workspace.templates.user.${userId}`); } catch { /* Stored server copies are already available. */ }
        })}>Import browser templates</button>}
        <div className="library-toolbar">
          <div><label htmlFor="task-search">Search tasks</label><input id="task-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          <div><label htmlFor="task-category">Category</label><select id="task-category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{categories.map((value) => <option key={value}>{value}</option>)}</select></div>
        </div>
        <div className="task-cards">
          {available.map((task) => <article className="card task-card" key={task.id}>
            <span className="category-tag">{task.category}</span><h2>{task.title}</h2>
            <details><summary>Instructions</summary><p>{task.instructions || "No additional instructions."}</p></details>
            {source === "mine" && <div className="actions">
              <button className="secondary" disabled={busy} onClick={() => edit(task)}>Edit template</button>
              <button className="secondary" disabled={busy} onClick={() => void save(() => request(`/workflow/templates/${task.id}`, "DELETE"), "Template removed.")}>Remove template</button>
            </div>}
          </article>)}
          {source === "mine" && <button className="add-task-card" disabled={busy || !data} onClick={() => edit()}><span aria-hidden="true">＋</span>New template</button>}
        </div>
        {available.length === 0 && <p>No matching tasks.</p>}
      </>}
      <p role="status">{status}</p>
      {!editing && error && <p className="error" role="alert">{error}</p>}
    </section>
    {editing && <WorkspaceDialog title="Task template" onClose={() => setEditing(null)}>
      <form className="task-form" onSubmit={(event) => {
        event.preventDefault(); if (!editing.title.trim()) return;
        const { id, ...fields } = editing;
        const existing = templates.some((task) => task.id === id);
        void save(() => existing ? request(`/workflow/templates/${id}`, "PATCH", fields)
          : request("/workflow/templates", "POST", editing), "Template saved.", () => setEditing(null));
      }}>
        <div><label htmlFor="template-title">Task name</label><input id="template-title" autoFocus required maxLength={100} value={editing.title} onChange={(event) => setEditing({ ...editing, title: event.target.value })} /></div>
        <div><label htmlFor="template-category">Task category</label><select id="template-category" value={editing.category} onChange={(event) => setEditing({ ...editing, category: event.target.value })}>{categories.map((value) => <option key={value}>{value}</option>)}</select></div>
        <div><label htmlFor="template-instructions">Instructions (optional)</label><textarea id="template-instructions" rows={3} maxLength={500} value={editing.instructions} onChange={(event) => setEditing({ ...editing, instructions: event.target.value })} /></div>
        {error && <p className="error" role="alert">{error}</p>}
        <button disabled={busy}>Save template</button>
      </form>
    </WorkspaceDialog>}
  </>;
}
