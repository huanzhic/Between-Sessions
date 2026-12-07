import { useEffect, useState } from "react";
import { ClientMobile } from "./ClientMobile";
import { TherapistClients } from "./TherapistClients";
import { TaskLibrary } from "./TaskLibrary";
import { ClientProfile, Inbox, ReportDetail } from "./TherapistWorkflow";
import { SessionGate, useSession } from "./Auth";
import { workspaceUrl } from "./connection-api";

const therapistLinks = [["Clients", "/therapist/clients"], ["Task management", "/therapist/tasks"], ["Inbox", "/therapist/inbox"]];

export default function App() {
  const session = useSession();
  const readRoute = () => typeof window === "undefined" ? "/client" : window.location.hash.slice(1) || "/client";
  const [route, setRoute] = useState(readRoute);
  const path = route.split("?")[0];
  const therapist = path.startsWith("/therapist");
  const therapistWorkspace = therapist && session.user?.role === "therapist";
  const authenticatedSurface = session.user?.role === (therapist ? "therapist" : "client");
  const roster = path === "/therapist" || path === "/therapist/clients";
  const profileId = /^\/therapist\/clients\/([\w%-]+)$/.exec(path)?.[1];
  const reportId = /^\/therapist\/inbox\/([\w%-]+)$/.exec(path)?.[1];
  const params = new URLSearchParams(route.split("?")[1]);
  const userId = session.user?.id;
  useEffect(() => {
    const change = () => setRoute(readRoute());
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    if (!therapist) {
      if (!authenticatedSurface) document.title = "Between Sessions · Client";
      return;
    }
    const title = roster ? "Clients" : profileId ? "Client profile" : path === "/therapist/tasks" ? "Task management" :
      reportId || path === "/therapist/inbox" ? "Inbox" : "Page unavailable";
    document.title = `Between Sessions · ${title}`;
  }, [authenticatedSurface, path, profileId, reportId, roster, therapist]);
  const unavailable = <><h1>Page unavailable</h1><p>This page has been removed for the rebuild.</p><a className="button secondary" href={therapist ? "#/therapist/clients" : "#/client"}>Return to {therapist ? "Clients" : "connection page"}</a></>;
  let therapistContent = unavailable;
  if (roster) therapistContent = <TherapistClients key={userId} onSessionRejected={session.rejected} />;
  else if (profileId) therapistContent = <ClientProfile key={`${userId}:${route}`} id={profileId} assignOnOpen={params.get("assign") === "1"} onRejected={session.rejected} />;
  else if (path === "/therapist/tasks" && userId) therapistContent = <><h1>Task management</h1><TaskLibrary key={userId} userId={userId} onRejected={session.rejected} /></>;
  else if (reportId) therapistContent = <ReportDetail key={`${userId}:${reportId}`} id={reportId} onRejected={session.rejected} />;
  else if (path === "/therapist/inbox") therapistContent = <Inbox key={userId} onRejected={session.rejected} />;
  return <div className={therapist ? "app therapist" : "app client"}>
    <a className="skip" href="#main" onClick={(event) => { event.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
    {therapistWorkspace && <details className="demo-tools"><summary>Local development · Test tools</summary><div className="demo-bar">
      <p>Use fictional accounts and entries for testing.</p>
      <nav aria-label="Preview navigation"><a href={workspaceUrl("client")}>Client connection</a><a href={workspaceUrl("therapist")}>Therapist workspace</a></nav>

    </div></details>}
    {therapist ? <div className={therapistWorkspace ? "workspace" : "auth-layout"}>
      {therapistWorkspace && <aside className="sidebar"><a className="brand" href="#/therapist/clients">Between Sessions</a><nav aria-label="Therapist navigation">{therapistLinks.map(([label, target]) => <a href={`#${target}`} key={target} aria-current={path === target || path.startsWith(`${target}/`) || (target === "/therapist/clients" && roster) ? "page" : undefined}>{label}</a>)}</nav><p>{session.user?.displayName}<br /><small>Therapist workspace</small></p></aside>}
      <main id="main" tabIndex={-1} className={therapistWorkspace ? "therapist-main" : "auth-main"}>{!therapistWorkspace && <p className="auth-brand">Between Sessions</p>}<SessionGate session={session} role="therapist">{therapistContent}</SessionGate></main>
    </div> : <main id="main" tabIndex={-1} className={authenticatedSurface ? "client-mobile" : "client-main home client-login"}>
      {!authenticatedSurface && <header className="client-header"><a className="client-wordmark" href="#/client">Between Sessions</a><details className="support-menu"><summary>SOS resources</summary><p>This preview does not contact your therapist or emergency services. Nobody monitors this entry.</p></details></header>}
      <SessionGate session={session} role="client" showIdentity={false}>
        {session.user?.role === "client" && <ClientMobile key={userId} route={route} displayName={session.user.displayName}
          signOut={() => void session.signOut()} signingOut={session.busy} onRejected={session.rejected}
          onReplace={(target) => {
            window.history.replaceState(null, "", `#${target}`);
            setRoute(target);
          }} />}
      </SessionGate>
    </main>}
  </div>;
}
