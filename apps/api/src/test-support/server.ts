import type { AddressInfo } from "node:net";
import { after, before } from "node:test";
import { createApiServer, type ApiServerOptions } from "../server.js";
import type { SessionUser } from "../auth/session.js";

export const origin = "http://localhost:5173";

// Fictional people; the Authorization header names one of these keys.
export const users = {
  client: { id: "client-1", role: "client", displayName: "Maya Chen" },
  otherClient: { id: "client-2", role: "client", displayName: "Sam Ortiz" },
  therapist: { id: "therapist-1", role: "therapist", displayName: "Dr. Lee" },
  otherTherapist: { id: "therapist-2", role: "therapist", displayName: "Dr. Patel" },
} satisfies Record<string, SessionUser>;

export type TestUser = keyof typeof users;

// Starts one server for the test file and closes it afterwards.
export function useTestServer(options: Omit<ApiServerOptions, "resolveSession" | "allowedOrigins">) {
  const server = createApiServer(
    (_req, res) => {
      res.sendStatus(503);
    },
    {
      ...options,
      allowedOrigins: [origin],
      resolveSession: async (req) => users[req.headers.authorization as TestUser] ?? null,
    },
  );
  let baseUrl = "";

  before(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  return {
    get(path: string, as?: TestUser) {
      return fetch(baseUrl + path, { headers: as ? { Authorization: as } : {} });
    },
    write(
      method: "POST" | "PATCH" | "PUT",
      path: string,
      body: unknown,
      as?: TestUser,
      headers: Record<string, string> = {},
    ) {
      return fetch(baseUrl + path, {
        method,
        headers: {
          ...(as ? { Authorization: as } : {}),
          Origin: origin,
          "Content-Type": "application/json",
          ...headers,
        },
        body: JSON.stringify(body),
      });
    },
  };
}
