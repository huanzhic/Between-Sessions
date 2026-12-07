import { useEffect, useRef, useState } from "react";
import type { PersonRef } from "@between-sessions/contracts";
import { ClientInvitation } from "./ClientInvitation";
import { ClientTaskGroups, ClientTasks } from "./ClientTasks";
import { ClientReportActivity, ClientReportEditor, ClientReportReview, ClientReports, ClientSentReport, emptyDraft, hasClientDraft, type ClientDrafts } from "./ClientReports";
import { readOverview } from "./client-data";
import { clientTabs, clientTaskUrl, composeUrl, sentUrl } from "./client-navigation";
import { readConnections } from "./connection-api";
import { useServerResource } from "./useServerResource";

const screens = [
  { name: "Home", path: /^\/client$/, tab: "Home" },
  { name: "Tasks", path: /^\/client\/tasks$/, tab: "Tasks" },
  { name: "Reports", path: /^\/client\/reports$/, tab: "Reports" },
  { name: "Task list", path: /^\/client\/tasks\/([\w%-]+)$/, back: "#/client/tasks" },
  { name: "Task detail", path: /^\/client\/tasks\/([\w%-]+)\/([\w%-]+)$/ },
  { name: "Write an update", path: /^\/client\/reports\/new\/([\w%-]+)$/, back: "#/client/reports" },
  { name: "Activity Completion", path: /^\/client\/reports\/new\/([\w%-]+)\/activity$/ },
  { name: "Review report", path: /^\/client\/reports\/new\/([\w%-]+)\/review$/ },
  { name: "Sent report", path: /^\/client\/reports\/sent\/([\w%-]+)$/, back: "#/client/reports" },
  { name: "Account", path: /^\/client\/account$/, back: "#/client" },
  { name: "Connect", path: /^\/client\/connect$/, back: "#/client/account" },
  { name: "Help", path: /^\/client\/help$/, back: "#/client" },
] as const;

export function ClientMobile({ route, displayName, signOut, signingOut, onRejected, onReplace }: {
  route: string; displayName: string; signOut: () => void; signingOut: boolean;
  onRejected: () => void; onReplace: (path: string) => void;
}) {
  const [path, query] = route.split("?", 2);
  const inviteCode = new URLSearchParams(query).get("code") ?? "";
  const connections = useServerResource(readConnections, onRejected, 5000);
  const [confirmed, setConfirmed] = useState<PersonRef>();
  const [drafts, setDrafts] = useState<ClientDrafts>({});
  const therapists = connections.data ?? [];
  const connected = therapists.length > 0;
  const onboarding = path === "/client/connect" || !!inviteCode || (connections.data !== undefined && !connected && path === "/client");
  const screen = screens.find((entry) => entry.path.test(path));
  const [, rawId = "", detail = ""] = screen?.path.exec(path) ?? [];
  let id = "";
  try { id = decodeURIComponent(rawId); } catch { /* Invalid links show the usual unavailable state. */ }
  const label = onboarding ? "Connect" : screen?.name;
  const topTab = !onboarding && connected && screen && "tab" in screen ? screen.tab : undefined;
  const back = screen && "back" in screen ? screen.back : undefined;
  const dynamicBack = label === "Review report" || label === "Activity Completion" ? composeUrl(id)
    : label === "Task detail" ? clientTaskUrl(id) : back;
  const previousRoute = useRef(route);
  useEffect(() => {
    document.title = `Between Sessions · ${label ?? "Client"}`;
    if (previousRoute.current !== route) {
      previousRoute.current = route;
      document.getElementById("main")?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [label, route]);

  const therapist = therapists.find((entry) => entry.id === id);
  const draft = drafts[id] ?? emptyDraft;
  let content = <><h1>Page unavailable</h1><a className="button secondary" href="#/client">Go to Home</a></>;
  if (label === "Help") {
    content = <section className="card"><h1>Help and SOS resources</h1><p>This app does not contact your therapist or emergency services. Nobody monitors this page.</p></section>;
  } else if (label === "Account") {
    content = <><h1>Account</h1><section className="card"><h2>{displayName}</h2>
      {therapists.map((entry) => <p key={entry.id}>Connected with {entry.displayName}</p>)}
      <a className="button secondary" href="#/client/connect">Add a connection</a>
      <button className="secondary" disabled={signingOut} onClick={signOut}>Sign out</button>
    </section></>;
  } else if (onboarding) {
    content = <ClientInvitation key={route} invitedCode={inviteCode} onSessionRejected={onRejected} canCancel={connected}
      onConnected={async (entry) => {
        await connections.refresh();
        setConfirmed(entry);
        onReplace("/client");
      }} />;
  } else if (!connections.data) {
    content = connections.error ? <><p className="error" role="alert">{connections.error}</p>
      <button className="secondary" onClick={() => void connections.refresh()}>Retry</button>
    </> : <p role="status">Loading your workspace…</p>;
  } else if (label === "Sent report" && id) {
    content = <ClientSentReport key={id} id={id} onRejected={onRejected} />;
  } else if (!connected) {
    content = <><h1>Connect with your therapist</h1><a className="button" href="#/client/connect">Enter a connection code</a></>;
  } else if (label === "Home") {
    content = <ClientDashboard therapists={therapists} confirmed={confirmed} drafts={drafts} onRejected={onRejected} />;
  } else if (label === "Tasks") {
    content = <ClientTaskGroups therapists={therapists} onRejected={onRejected} />;
  } else if ((label === "Task list" || label === "Task detail") && therapist) {
    content = <ClientTasks key={route} therapistId={id} taskId={detail || undefined} onRejected={onRejected} />;
  } else if (label === "Reports") {
    content = <ClientReports therapists={therapists} drafts={drafts} onRejected={onRejected} />;
  } else if (label === "Write an update" && therapist) {
    content = <ClientReportEditor key={id} therapist={therapist} draft={draft} onRejected={onRejected}
      update={(change) => setDrafts((current) => ({ ...current, [id]: change(current[id] ?? emptyDraft) }))} />;
  } else if (label === "Activity Completion" && therapist) {
    content = <ClientReportActivity key={id} therapist={therapist} onRejected={onRejected} />;
  } else if (label === "Review report" && therapist) {
    content = <ClientReportReview key={id} therapist={therapist} draft={draft} onSent={(reportId) => {
      setDrafts((current) => current[id] === draft ? { ...current, [id]: emptyDraft } : current);
      if (window.location.hash.slice(1) === route) onReplace(sentUrl(reportId).slice(1));
    }} />;
  }
  return <>
    <header className="client-mobile-header">
      {dynamicBack && !onboarding ? <a href={dynamicBack} aria-label="Go back">← Back</a>
        : <a className="client-wordmark" href="#/client">Between Sessions</a>}
      <div><a href="#/client/help">Help</a><a href="#/client/account">Account</a></div>
    </header>
    <div className={topTab ? "client-screen client-screen-with-tabs" : "client-screen"}>{content}</div>
    {topTab && <nav className="client-tab-bar" aria-label="Client navigation">
      {clientTabs.map((tab) => <a key={tab.label} href={tab.href} aria-current={topTab === tab.label ? "page" : undefined}>{tab.label}</a>)}
    </nav>}
  </>;
}

function ClientDashboard({ therapists, confirmed, drafts, onRejected }: {
  therapists: PersonRef[]; confirmed?: PersonRef; drafts: ClientDrafts; onRejected: () => void;
}) {
  const { data, error, refresh } = useServerResource(readOverview, onRejected, 4000);
  const unfinished = data?.taskGroups.reduce((count, group) => count + group.remaining, 0);
  return <>
    <header><h1>Home</h1><p>Check your tasks and prepare updates for your therapist.</p></header>
    {confirmed && therapists.some((entry) => entry.id === confirmed.id) &&
      <p role="status" className="connection-confirmed">Connection confirmed</p>}
    <section className="card"><h2>Your therapist{therapists.length > 1 ? "s" : ""}</h2>
      {therapists.map((entry) => <p key={entry.id}>Connected with {entry.displayName}</p>)}
    </section>
    <section className="card"><h2>Tasks</h2>
      {unfinished !== undefined && <p>{unfinished === 0 ? "No tasks to complete." : `${unfinished} ${unfinished === 1 ? "task" : "tasks"} remaining`}</p>}
      <a className="button secondary" href="#/client/tasks">View tasks</a>
    </section>
    <section className="card"><h2>Reports</h2>
      {data?.latestReport && <a href={sentUrl(data.latestReport.id)}>Latest report to {data.latestReport.therapist.displayName}</a>}
      {data && !data.latestReport && <p>You haven’t sent a report yet.</p>}
      {therapists.filter((entry) => hasClientDraft(drafts[entry.id])).map((entry) =>
        <a key={entry.id} href={composeUrl(entry.id)}>Continue draft{therapists.length > 1 && ` · ${entry.displayName}`}</a>)}
      <a className="button secondary" href="#/client/reports">View reports</a>
    </section>
    {error && <><p role="alert" className="error">{error}</p><button className="secondary" onClick={() => void refresh()}>Retry</button></>}
  </>;
}
