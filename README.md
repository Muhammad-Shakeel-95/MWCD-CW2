# Asterion Nexus

A component-based, responsive web application for the Asterion Nexus case study (MWCD coursework 2).

**Live app: https://mwcd-cw2.onrender.com**

The app runs on Render's free plan. After 15 minutes without visitors it goes to sleep, so the first visit can take 30–60 seconds. Each restart or redeploy resets the database to the demo data.

## Demo accounts

Every account uses the password `password`. The email is the first name, for example `ali@nexus.demo`. The login screen also lists all accounts for one-click login, and a step-by-step demo guide.

| Person | Email | Role(s) | Organisation |
|---|---|---|---|
| Saad Anwar | `saad@nexus.demo` | Security Staff | London |
| Ali Khan | `ali@nexus.demo` | Engineer, Author (the engineer in the disputed inspection) | London |
| Sameer Shah, Tariq Hussain, Ehsan Qureshi | `sameer@`, `tariq@`, `ehsan@nexus.demo` | Engineer + Specialist | Singapore, Oslo (acquired), Houston |
| Parveen Akhtar, Pervaiz Iqbal | `parveen@`, `pervaiz@nexus.demo` | Project Manager | London, Singapore |
| Saima Rauf | `saima@nexus.demo` | Supervisor (moved from London to Dubai) | Dubai |
| Rabia Hasan, Rizwan Ahmed, Laila Farooq | `rabia@`, `rizwan@`, `laila@nexus.demo` | Reviewer (Rizwan is also an Author; Laila is a Regional Engineering Lead) | London, São Paulo |
| Kamran Javed | `kamran@nexus.demo` | Knowledge Steward | London |
| Danish Malik | `danish@nexus.demo` | Director | London |
| Chirag Butt | `chirag@nexus.demo` | Engineer, contractor (expired certification) | Aberdeen (acquired) |
| Pasha Rahman | `pasha@nexus.demo` | Engineer (approved partner's engineer) | Meridian Inspection Services |
| Chandni Aziz / Chaman Naqvi | `chandni@`, `chaman@nexus.demo` | Client | Halden Petrochem / Corvia Utilities (competitors) |

These accounts are public demo accounts. Do not enter real data.

## Technology

| Layer | Technology | Folder |
|---|---|---|
| UI | React 19 (Vite build), mobile and desktop | `client/` |
| Server | Node.js + Express 5 REST API, one module per business component | `server/src/components/` |
| Database | SQLite (Node's built-in `node:sqlite`); schema in plain SQL | `server/db/schema.sql` |
| Notifications | In-app notifications and tasks (bell in the sidebar) | `server/src/components/notifications/` |

The Express server serves both the API (`/api/*`) and the built React app, so everything runs as one service.

## Run it locally

Needs Node.js 22.5 or later.

```
cd client
npm install
npm run build      # build the UI that the server serves
cd ../server
npm install
npm start          # app on http://localhost:4000
```

For UI development with hot reload, run `npm run dev` in `client/` (http://localhost:5173, which forwards `/api` to port 4000).

**Database:** created and filled with demo data on first start (`server/data/nexus.db`). To start again from the demo data, run `npm run reset-db` in `server/`.

**Tests:** run `npm test` in `server/`. 75 tests replay the case-study scenarios against an in-memory database.

## Deployment

- **Hosting:** Render free web service, deployed from this repository's `main` branch.
- **Build command:** `cd client && npm ci --include=dev && npm run build && cd ../server && npm ci`
- **Start command:** `node server/src/server.js`
- **Environment variables:** `NODE_VERSION=22` and `NEXUS_SECRET`, a long random string that signs login tokens. Never commit it.
- **Continuous integration:** GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the server tests and the client build on every push and pull request. Render deploys after the checks pass.

## Demo script: the case study, step by step

1. **The disputed inspection.** Log in as Saad, open *Inspection Evidence*, and show `INS-1`. The page answers the client's three questions:
   - the version in force and its verified content hash;
   - the supervisor's temporary exception;
   - the engineer's certification on that day.
2. **Reviewer independence.** As Rizwan, open *Approve Revision*: version 2 is "not independent", because he contributed the bench-test section.
   - As Rabia, try *Approve an old copy (demo)*: it is refused with STALE_COPY.
   - Rabia then approves the real copy, and Laila approves it too.
3. **Publishing.** As Kamran, use *Publish & Withdrawals* to publish v2. `INS-1` stays on v1, and Parveen and Ali are notified that the project's procedure changed.
4. **Partner withdrawal.** As Pasha, open the procedure and request withdrawal. As Kamran, process it.
   - The partner's sections are shown as "withdrawn – frozen" but stay in historical versions.
   - A new revision that reuses them is refused.
5. **Confidential client.** Parveen searches *Discover Resource* for "Corvia" and finds nothing; Pervaiz (a project member) does find it.
   - In the specialist candidates list, Sameer's Corvia history appears to Parveen as "Restricted project – confidential client".
6. **Specialist allocation.** As Parveen, use *Specialist Requests* with the default values (Wed 2 – Fri 4 Dec, 09:00–13:00). Open the candidates. The four checks show:
   - Sameer is booked by Houston on 2 Dec (his next free day is shown);
   - Tariq is not on Halden's list;
   - Ehsan has the wrong expertise.

   Then change the dates to 3–4 Dec: Sameer becomes suitable, so reserve him.
   - As Chandni, approve him in the *Client Portal* (she has a task under the bell). Travel and access references are issued. A rejection needs a reason and releases the held time.
   - As Parveen, *Extend Existing Booking* adds a slot to the assignment; a slot already confirmed elsewhere is refused.
   - As Parveen, replace him (a reason is required): the replacement needs a new client approval; Sameer stays assigned until Chandni approves it, then his time is released and travel and access are revoked.
   - As Parveen, *Suspend* the assignment: the certification is checked, and the specialist cannot download guidance until it is reinstated.
7. **Offline field work.**
   1. As Ali, open `INS-1` and download the guidance.
   2. In the *Offline Outbox*, tick *Simulate no connectivity*.
   3. Back on the inspection, record observations with a client signature name; they are saved to the outbox.
   4. Meanwhile, as Ehsan (second team), add a record to `INS-1`.
   5. As Ali, untick offline and press *Send now*. The record is stored and flagged as a conflict.
   6. Press *Send again*: it is recognised as a duplicate. *Did it arrive?* confirms it.
   7. As Parveen, consolidate the records. The client's signed copy is unchanged.
8. **Record Decisions.** As Ali, open PRJ-100 and record a decision that departs from the procedure. It waits for a supervisor. As Saima, *Authorise Temporary Exception* with an expiry date.
9. **Emergency access.** As Saima, grant Tariq 4 hours on PRJ-100, where he is not on Halden's list. As Saad, review the grant; either can revoke it.
10. **Inspection following a variant.** As Ehsan, open *Inspections*: `INS-2` at Halden Coastal Terminal follows the approved Portuguese translation. Starting a new inspection there offers that variant by default. After v2 of the master is published, the old variant is shown as outdated (it must be re-adapted), while `INS-2` keeps the variant it started with. As Saad, the evidence for `INS-2` shows the variant, who approved it and its hash check.
11. **Dashboard.** As Danish, open the dashboard:
    - only completed quarters are shown;
    - counts below 3 appear as "<3";
    - no client names appear;
    - the restricted Corvia work is excluded.

## Architecture

```
React UI (client/src/pages/*)  ──fetch JSON──▶  Express REST API (/api/*)
        api.js, offline.js                         │ authenticate (JWT) + Verify Current Authority on every call
                                                   ▼
             ┌───────────────┬───────────────┬──────────────────┬─────────────────┬─────────────┬───────────────────┐
             │ Identity &    │ Knowledge     │ Projects &       │ Specialist      │ Field       │ Audit &           │
             │ Access        │               │ Decisions        │ Assignment      │ Inspection  │ Reporting         │
             └───────┬───────┴───────┬───────┴────────┬─────────┴────────┬────────┴──────┬──────┴─────────┬─────────┘
                     └───────────────┴──── Notifications (notify / tasks) ──┴───────────────┴────────────────┘
                                                              db.js (SQL)
                                                              SQLite: schema.sql (tables, constraints, triggers)
```

Each folder under `server/src/components/` is one business component:
- `routes.js`: its **interface**, the REST endpoints.
- `service.js`: its **business rules**, with functions named after the use cases.

Components call each other only through exported service functions. For example, Specialist Assignment uses Identity's `projectAuthority`.

Rules that must never be broken are enforced in the database as well:

| Rule | Enforced by |
|---|---|
| Immutable versions | `sections_immutable` and `versions_hash_immutable` triggers |
| First confirmed reservation wins | `reservations_no_overlap_*` triggers |
| Signed copy never changes | `signed_copy_immutable` trigger |
| Append-only audit | `audit_no_update` and `audit_no_delete` triggers |
| An authorised exception has a supervisor and an expiry | CHECK constraint |

### Use cases → endpoints

| Use case | Endpoint |
|---|---|
| Discover Resource | `GET /api/resources?q=`, `GET /api/experts?q=`, `GET /api/resources/:id`, `GET /api/versions/:id` |
| Submit Procedure Revision | `POST /api/procedures/:id/versions` |
| Adapt Procedure | `POST /api/variants` (`revise: true` when a variant already exists), `POST /api/variants/:id/decision` |
| Approve Revision «include» Check Reviewer Independence | `GET /api/reviews`, `GET /api/versions/:id/independence`, `POST /api/versions/:id/reviews` |
| Publish Approved Revision | `POST /api/versions/:id/publish` (standard / mandatory + deadline; notifies the projects using the procedure) |
| Request Withdrawal of Contribution | `POST /api/withdrawals` |
| Withdraw Partner Contribution | `GET /api/withdrawals/:id/scope`, `POST /api/withdrawals/:id/process` |
| Request Specialist Assistance «include» Check Specialist Suitability | `POST /api/specialist-requests`, `GET /api/specialist-requests/:id/candidates`, `POST /api/specialist-requests/:id/assignments` |
| «extend» Extend Existing Booking | `POST /api/assignments/:id/extend` |
| Approve Proposed Specialist | `POST /api/assignments/:id/client-decision` (a rejection needs a reason) |
| Replace Specialist | `POST /api/assignments/:id/replace` |
| Suspend Assignment | `POST /api/assignments/:id/suspend`, `/reinstate` |
| Download Guidance for Offline Use | `POST /api/guidance/download`, `GET /api/guidance/:id/updates` |
| Record Inspection Observations | offline outbox in the browser, `POST /api/records/:id/sign`, `POST /api/inspections/:id/complete` |
| Submit Inspection Record | `POST /api/submissions`, `GET /api/submissions/:id` |
| Consolidate Inspection Record | `POST /api/records/consolidate` |
| Log In | `POST /api/auth/login`, `GET /api/me`, `GET /api/projects/:id/authority` |
| Record Decisions | `GET /api/projects/:id`, `POST /api/projects/:id/decisions` |
| «extend» Authorise Temporary Exception | `POST /api/decisions/:id/authorise` |
| Grant Emergency Access | `POST /api/emergency-access`, `/:id/review`, `/:id/revoke` |
| Demonstrate Inspection Evidence | `GET /api/evidence/inspections/:id`, `GET /api/evidence/inspections/:id/export` |
| View Performance Dashboard | `GET /api/dashboard?period=&region=&format=csv` |
| (project membership and archiving) | `PUT /api/projects/:id/members/:userId`, `POST /api/projects/:id/archive`, `GET /api/retention-policies/:type` |
| (all "notify" steps) | `GET /api/notifications`, `/counts`, `POST /api/notifications/:id/read`, `/:id/done`, `/read-all` |

Errors use one format: `{ "error": { "code": "REVIEWER_NOT_INDEPENDENT", "message": "...", "details": [...] } }` with HTTP 400, 401, 403, 404 or 409.

### Known simplifications

- The external Human Resources System, Project System and Travel & Access Permissions System are simulated:
  - employment, certification and membership data are read from the seeded tables when needed;
  - travel and access references are generated when the client approves.
- Specialist availability is read from confirmed reservations.
- "Offline" in the browser is simulated with a switch. Records are kept in `localStorage` until sent (and sent automatically on reconnect); a service worker / PWA install is not included.
- Notifications are delivered in the app only (bell + Notifications page).
- Partner withdrawal takes effect on the day it is confirmed (no future effective dates).
- Only one procedure is seeded (`PROC-PRV`). Inspections always start on the current published version of it.
