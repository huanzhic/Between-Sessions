# Technical design

## Partner walkthrough

The partner workflow scopes assignments and shared reports to the active `TherapistClient` relationship. PostgreSQL stores `task_templates`, `assigned_tasks`, and `shared_reports`. Assignments copy their template fields. Client completion and check-in responses are private until the client shares a report. The server reads those records to build the six-section draft. DeepSeek generates narrative from eligible tasks, check-ins, and optional notes. The locally configured Whisper model can transcribe voice input into editable notes.

Explicit client confirmation inserts the approved body and structured report snapshot into `shared_reports`. Retries with the same report ID and payload return the original record. Inbox and Profile query that record through the recipient's active relationship. This report flow works without an appointment. The established appointment and sent-letter endpoints remain available.

## Connected three-page rebuild · December 6, 2026

React/TypeScript retains therapist Clients, Task management and the mobile Client connection page, with separate Client Home, Tasks and Reports screens after connection. `Auth.tsx` reads the server session, gates each role, handles sign-in and sign-out, and revalidates periodically and on focus. Templates and assignments are scoped by account on the server.

`apps/api/src/index.ts` starts the Express API with Better Auth, Prisma/PostgreSQL, invitation routes, partner routes, and the established appointment-based workflow. Invitation list/create/rotate/revoke/preview/redeem and active connection reads enforce server identity, role and origin. Codes are random, stored as hashes, expire after seven days and are redeemed transactionally with row locking. Repeat redemption is idempotent for the original client while their relationship remains active.

`dev:local` creates a dedicated persistent cluster under `.local/connections/postgres` on 127.0.0.1:55432, applies versioned SQL migrations, seeds fictional accounts idempotently, and starts the connected API on 127.0.0.1:3000 and Vite on 127.0.0.1:55174. Only the two frontend loopback origins are trusted. Therapist uses 127.0.0.1 and Client uses localhost so browser host-only cookies stay separate. Copied local invitation links use the other hostname. Secrets, local data and generated Prisma output are ignored by Git; Vite denies `.local` filesystem paths.

Roster polling runs every three seconds while the page is visible. Connected identities come from server DTOs. Client connections and auth sessions survive page and service restarts. The therapist can assign templates and read sent reports in Inbox or Profile. Appointment scheduling, rename/archive, and AI template generation remain outside the partner walkthrough.

Scope, backups and verification: [rebuild baseline](design/REBUILD_BASELINE.md), [current progress](design/PROGRESS.md), [local setup](../README.md) and [real connection verification](testing/real-connections-2026-12-06.md).
