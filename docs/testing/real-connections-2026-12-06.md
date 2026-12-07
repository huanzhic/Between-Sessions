# Real local connection verification · 2026-12-06

## Baseline and scope

The remote `main` was checked at `2b7b50d7cabb7a6e7e8fe5a2cfbdfaabd017ce2e`. PR #33 remained open/unmerged at `56a9bdd4257d54c4228e8a6f0ebb35ddbd2aec2f`. Auth/session, Prisma schema and database migrations were reused from the local invitation checkout on that main baseline; invitation extensions were already locally implemented there, not merged upstream. The required modules/contracts/migrations were copied into the root checkout; neither sibling worktree was changed. No push, merge, shared database operation or email was performed.

## Local environment

`npm run dev:local` starts a dedicated persistent PostgreSQL 16.16 cluster on 127.0.0.1:55432, applies four migrations, seeds fictional accounts only when absent, and starts the connected API on 127.0.0.1:3000 and Vite on 127.0.0.1:55174. Local config, database files, generated passwords and account instructions are Git-ignored. PostgreSQL binaries are reused from the existing local installation. No real client data is used.

Therapist uses 127.0.0.1 and Client uses localhost. The test suite verified independent host-only cookies within the same browser context. Additional contexts test unrelated accounts. Automated tests use separate `.e2e` accounts, leaving the two primary manual-testing accounts available for the user. The local file server explicitly denies `.local` paths; an HTTP test confirmed config requests return 403 without exposing the password.

## Verification

- Typecheck passed.
- `npm test`: 84 passed (7 contracts, 76 API, 1 web); 2 database integration tests intentionally skipped in the normal command.
- `npm run test:connections`: those 2 PostgreSQL integration tests passed against the named local database, including concurrent redemption, idempotency, rotation, revocation, draft privacy and persistence.
- `npm run build`: passed, including Prisma generation.
- Actual browser suite: 10 passed. Includes real sign-in, failed-password input preservation, draft/pending roster persistence, old-code rejection after rotation, therapist identity preview, confirmation, automatic Connected refresh, reload persistence, independence of both hostnames, reuse blocked for another client, revoke, foreign therapist ownership, wrong-role 403 and hostile-Origin 403, signed-out 401, API failure with no mock fallback, clipboard fallback link, per-account template storage, and 320/390/768/1280px layout/skip navigation.
- The API and web processes were stopped/restarted through the local launcher. A previously issued session cookie and all active relationship IDs still matched.
- PostgreSQL was separately stopped through `dev:local:stop` and restarted with `dev:local:setup`. Its process log showed shutdown and a new server process. The same previously issued cookie still returned the same authenticated user and all active relationship IDs were unchanged. No migration or seed reset was used.
- `git diff --check` passed; local config/generated files are ignored.

## Dependency check

The reused Prisma 7.10.1 configuration pinned an affected Effect 3.20.0 dependency. A scoped `@prisma/config` override upgrades only Effect to 3.22.6, preserving its major version and Prisma's version. `npm ls effect` confirms the override. Prisma generate/migrate/seed and the build passed after the change. `npm audit` and the production dependency audit reported zero vulnerabilities afterward. No forced major downgrade or major Prisma upgrade was used.

## Limits

Task management remains a browser-only template library scoped to the signed-in therapist. Rename/archive, personal profiles, assignments, appointments and other removed pages are not connected; unsupported row actions are explicitly disabled. The local launcher is for fictional loopback development, not deployment or real patient use. Email delivery, designated-email invitations, production account provisioning and production secret/database management are not implemented. No new marketing-layout gate pass or native-device validation is claimed for this connection integration; the selected application layout was retained.
