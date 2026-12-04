# Demo Seed Data

## Purpose

The demo seed script provides fictional accounts and database records for development, frontend integration, and backend testing.

## Demo Accounts

| Email | Role | Name |
|---|---|---|
| therapist@example.com | Therapist | Dr. Lee |
| maya@example.com | Client | Maya |
| alex@example.com | Client | Alex |

Maya is assigned to Dr. Lee. Alex is intentionally unassigned to support access control testing.

## Setup

Add `DEMO_SEED_PASSWORD` to `apps/api/.env` using a password of at least 12 characters.

For existing demo accounts, obtain the current password from the team privately.

From the repository root, run:

```bash
cd apps/api
ALLOW_DEMO_SEED=true npm run seed:demo
```

## Generated Data

- Three demo user accounts
- One active therapist-client relationship
- One scheduled appointment
- One reflection activity
- Four reflection questions

### Demo Activity ID

`10000000-0000-4000-8000-000000000002`

## Safety and Repeatability

- Production-mode execution is blocked.
- Explicit permission is required to run the script.
- Database host validation is enforced.
- Existing account roles and record ownership are validated.
- Repeated execution preserves existing records.
- Existing passwords, appointment dates, and reflection drafts are not reset.

The script must only be used against a database containing fictional development data. Host validation alone cannot distinguish development and production databases.

## Manual Testing Results

| Test | Result |
|---|---|
| Account authentication | Passed |
| Retrieve empty reflection | Passed |
| Save reflection | Passed |
| Update reflection | Passed |
| Reject stale draft version | Passed |
| Reject therapist read access | Passed |
| Reject unrelated client read access | Passed |
| Retrieve persisted reflection | Passed |

Both API and seed script TypeScript checks passed.

Frontend integration and unauthorized write requests were outside the scope of these manual tests.