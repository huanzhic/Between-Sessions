# Between Sessions

## Current local development

The local partner walkthrough runs on Better Auth and PostgreSQL. It covers therapist task templates, assignments to a connected client, client task completion, optional AI drafting, and reports shared to the therapist's Inbox and client Profile.

## Start and test

Use Node 22+ and npm. Install PostgreSQL and set `POSTGRES_BIN` to its `bin` directory if the launcher cannot find the binaries.

```sh
npm ci
npm run dev:local
```

The command uses a dedicated database under `.local/connections/postgres`, applies the checked-in migrations, creates missing fictional accounts, and starts the API and Vite. Existing local accounts and records are preserved.

- Therapist: <http://127.0.0.1:55174/#/therapist/clients>
- Client: <http://localhost:55174/#/client>
- The first setup writes account details and a generated password to `.local/connections/ACCOUNTS.md`.

Use the two hostnames to keep separate cookies in the same browser. Tabs on the same hostname share an account. Sign in on the therapist URL, create a client, then use **⋯ → Invitation → Generate code → Copy link**. Open that link on the Client hostname, sign in, check the therapist's name and confirm. The therapist list refreshes automatically about every three seconds while visible. Reloading or restarting preserves invitations, relationships and server sessions.

The primary fictional accounts are `therapist@between-sessions.example` and `client@between-sessions.example`. Separate `.e2e` accounts isolate automated-test records from manual testing. Nothing sends email.

### Partner walkthrough

1. In **Task management → My tasks**, create a template. **Import browser templates** appears if this therapist has templates saved by the earlier preview.
2. In **Clients**, open a connected client's **View profile** or **Assign task** action. Choose a template and confirm.
3. In the Client tab, mark the assignment complete in **Tasks** and answer or skip the two check-in questions. Open **Reports → New update** and select **View activity completion** to check the saved status. Select **Generate AI draft** with saved tasks, a fictional note, or both. AI drafting uses the server's `DEEPSEEK_API_KEY` from the root `.env.local` or process environment.
4. Check the recipient and the six fixed sections on **Review report**. **Activity Completion** shows the **AI task summary** when available, plus each recorded status and check-in answer. Select **Back to notes** to revise or regenerate, or choose **Send report** to share this draft. The client can reopen the saved copy from **Reports → Sent reports**. The therapist can read it in **Inbox** and in the client's **Shared reports** section.

Use fictional entries in the walkthrough. DeepSeek uses task names, recorded statuses, answered check-ins, and optional notes. If AI is unavailable, a draft with blank notes can still show the saved tasks. The client can open the read-only Activity Completion page from the report editor. Drafts stay available as the client moves between screens in the current tab. Reloading the tab clears unsent drafts. The therapist can see their own assignments and reports the client chose to share.

Ctrl+C stops the development processes. `npm run dev:local:stop` explicitly stops the local database if it remains running after an interrupted terminal. `npm run dev:local:setup` starts/configures only the local database and accounts. These commands preserve all local data. Stop services occupying ports 3000 or 55174 before starting another full instance.

### Voice notes

On Windows x64, run `npm run dev:speech:setup`, then start or restart `npm run dev:local`. Setup installs the [whisper.cpp release](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.2) and multilingual `base` model in the Git-ignored `.local/speech` directory. For other platforms, set `WHISPER_BIN` and `WHISPER_MODEL` to the paths of an installed `whisper-cli` binary and multilingual model.

In **Reports → New update**, choose **Voice input** next to **Notes for AI (optional)**. The browser needs microphone permission and either `localhost` or HTTPS. Record up to 60 seconds, then check the editable transcript and select **Insert into notes**. The application processes audio in memory. The transcription process uses a temporary text output that the server removes after each request. The saved report follows the existing review and send flow.

## Checks

```sh
npm run typecheck
npm test
npm run test:connections
npm run build
npx playwright test --config apps/web/playwright.config.ts --workers 1
```

`test:connections` uses the named local database from `npm run dev:local:setup`. The browser suite uses live login, invitation, assignment and report storage, with stubs for AI and transcription by default. Set `PLAYWRIGHT_BASE_URL=http://127.0.0.1:55174` to reuse a running server. Set `WORKFLOW_LIVE_AI=1` to run the partner flow with the configured DeepSeek provider and a fictional test note. Set `WORKFLOW_VOICE_WAV` to an absolute path to a fictional WAV recording to run the voice test against the local Whisper model.

## Scope and history

The preserved page layouts and prior backups are described in [the rebuild baseline](docs/design/REBUILD_BASELINE.md). The server mounts the partner walkthrough alongside the appointment-based API from PR #33. Partner task assignments and reports are scoped to the active therapist–client relationship and can be tested before scheduling.

`dev:local` starts the Express API from `apps/api/src/index.ts`. The opt-in `/demo/ai-summary` endpoint is available only in development when `AI_SUMMARY_DEMO=true` and a DeepSeek key is configured.

Only fictional data is allowed. Local config, passwords and database files are Git-ignored, and Vite denies access to `.local` files. Both PostgreSQL and the API bind to loopback. [Requirements](docs/requirements.md), [technical design](docs/design.md), [current progress](docs/design/PROGRESS.md), [verification](docs/testing/real-connections-2026-12-06.md) and [contributing](CONTRIBUTING.md).
