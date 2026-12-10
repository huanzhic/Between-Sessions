import { ClientConnections, InvitationList, SessionView } from "@between-sessions/contracts";

export class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export async function request(path: string, method = "GET", body?: object) {
  const response = await fetch(`/api${path}`, { method, credentials: "same-origin", cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, data?.error?.message ?? data?.message ?? "The request could not be completed.");
  return data;
}
export async function readSession() {
  try { return SessionView.parse(await request("/auth/session")).user; }
  catch (error) { if (error instanceof RequestError && error.status === 401) return null; throw error; }
}
export const readInvitations = async () => InvitationList.parse(await request("/invitations")).items;
export const readConnections = async () => ClientConnections.parse(await request("/client/connections")).therapists;
export const errorMessage = (error: unknown) => error instanceof RequestError ? error.message : "Could not reach Between Sessions. Check the local services and try again.";

export function clientInvitationUrl(code: string) {
  const url = new URL(window.location.href);
  // Local hostnames intentionally use independent browser cookies for the two roles.
  if (url.hostname === "127.0.0.1") url.hostname = "localhost";
  else if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  url.hash = `/client?${new URLSearchParams({ code })}`;
  return url.href;
}

export function workspaceUrl(role: "client" | "therapist") {
  const hash = role === "client" ? "/client" : "/therapist/clients";
  if (typeof window === "undefined") return `#${hash}`;
  const url = new URL(window.location.href);
  if (["127.0.0.1", "localhost"].includes(url.hostname)) url.hostname = role === "client" ? "localhost" : "127.0.0.1";
  url.hash = hash;
  return url.href;
}
