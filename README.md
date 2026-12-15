# Ledgerdesk V2

Ledgerdesk is a multi-tenant portfolio app for clients, projects, tasks and invoicing. Use fictional data. Do not store sensitive business or payment information until an independent review.

[Existing public site](https://ledgerdesk-workspace.onrender.com/) · [Architecture](docs/multi-tenant-architecture.md) · [Migration and hosting](docs/deployment.md) · [Configuration example](configuration.example)

V2 is live at the original URL. Public signup, password sign-in, editable demos and the read-only showcase are enabled. See the [verification report](docs/verification.md) for the tested releases and limits.

![Overview with receipts, invoice status and project progress](docs/overview-1440.png)

## Access

| Choice | What happens |
| --- | --- |
| Explore demo | Read the original fictional business in the protected showcase schema. |
| Create demo account | Get a private editable copy without a password. It expires after 24 hours by default. Signing out loses access. |
| Create an account | Supply your name, business, email and matching password of 12–128 characters. Start with an empty workspace as Owner. No demo data transfers. |
| Sign in | Return to a saved workspace. The session lasts four hours. Password, access and role changes invalidate earlier sessions. |

Use the overview to add your first client. Create a project for the client, assign tasks to the project and issue a draft or sent invoice. Settings controls profile, business details and permitted membership changes. Without email configuration, login addresses are unverified and recovery is unavailable. With delivery configured, verify your address in Settings to enable recovery.

[Account choices](docs/overview-access.png) · [Registration](docs/overview-registration.png) · [Getting started](docs/overview-onboarding.png) · [Temporary workspace](docs/overview-temporary.png)

## Run locally

Install Node 24 and .NET SDK 11. Run the builds in order because Vite replaces wwwroot and .NET packages it.

```sh
npm ci
npm run build
dotnet build -c Release
npm start
```

Open [localhost](http://127.0.0.1:5207). The launcher keeps a loopback-only PostgreSQL cluster on 55492 in `.workspace-db`. **Back up any existing cluster first**. Startup runs a forward migration with the original local admin@example.test as the legacy Owner. For a different legacy administrator follow the offline migration instructions before launching. A fresh local installation also provisions a seeded private workspace for admin@example.test. The random password is in `.workspace-db.admin.key`. Protect all local key files alongside the database. Production never seeds that login. Stop the launcher before rebuilding on Windows.

The local launcher explicitly selects Development and LOCAL_TEST=1 for offline challenges. It does not use production credentials. Outside local development, public provisioning fails closed when Turnstile is unavailable. Do not expose the development launcher to the internet.

## Product tour

- **Overview and analytics** show monthly billed amounts, receipts, client growth, completed tasks, invoice states and project progress. The 3, 6 and 12 month windows include the current partial month. Outstanding, overdue and operational counts reflect current records across all dates. Download monthly data as CSV.
- **Clients and projects** have searchable, filtered lists and linked detail pages. Edit a client's status to archive it. Project progress uses completed tasks divided by total tasks. Project status remains a separate management decision.
- **Tasks** have five stages, labels, assignees, priorities and deadlines. Move cards by their grip or use the status selector and up/down buttons. Reordering updates the cache immediately and restores it on failure. Filter boards above 200 matches to keep drag operations responsive.
- **Invoices** start as drafts or sent records. Save a draft to preview server-calculated totals. Discount is a fixed USD amount before percentage tax. Owners and administrators record payments manually. Payments are bookkeeping entries only. Downloads use jsPDF and AutoTable in the browser.
- **Activity and notifications** use audit records, upcoming deadlines, overdue invoices and open assignments. Appearance and date preferences stay in this browser.

[Tablet preview](docs/overview-768.png) · [Mobile preview](docs/overview-390.png) · [Small phone](docs/overview-320.png)

## Architecture

The same ASP.NET Core application serves the Vite production bundle and JSON API. React Router handles deep links. TanStack Query caches responses for 30 seconds and invalidates them after writes. The chart, board, PDF and page modules load on demand. Inter is bundled locally.

| Area | Source |
| --- | --- |
| Navigation, authentication UI and commands | [main.tsx](main.tsx) |
| Typed requests, shared components and query hooks | [src/core.tsx](src/core.tsx) |
| Recharts reports | [Dashboard](src/Dashboard.tsx) |
| Operational pages | [Lists](src/Records.tsx), [details](src/Details.tsx), [editor](src/Editor.tsx), [board](src/Board.tsx), [PDF](src/pdf.ts), [settings](src/Preferences.tsx) |
| Hosting, middleware and authorization | [Program.cs](Program.cs), [Auth.cs](Auth.cs) |
| Read projections, mutations and validation | [Queries.cs](Queries.cs), [Changes.cs](Changes.cs) |
| EF Core model and migrations | [Models.cs](Models.cs), [Desk.cs](Desk.cs), [Seed.cs](Seed.cs), [Migrations](Migrations) |

### Data and authorization

A permanent registration creates a UUID workspace, credential, explicit Owner membership and sender settings in one transaction. A credential currently has one home workspace. Managed team logins join only that business. Fictional assignees have no login. Private and editable demo workspaces share public tables. A separate fixed showcase schema has read-only runtime grants.

| Role | Rights |
| --- | --- |
| Owner | All business operations, manage Admins, transfer ownership and delete the workspace with password and exact name confirmation |
| Admin | Manage operations, invoicing, payments, settings, Members and Viewers |
| Member | Create and update clients, projects and tasks. Read invoices and operational activity |
| Viewer | Read business records. A real user may maintain their own profile and password |
| Temporary Owner | Business operations only. No team provisioning, ownership actions, recovery or email |
| Showcase visitor | Read-only Viewer |

No workspace role can access platform administration or Swagger. Revoke and restore membership from Settings. Self-service deletion is at workspace scope and permanently deletes the associated logins. There is no individual account erasure workflow for team members.

The protected ASP.NET cookie carries the server-issued workspace capability and membership stamp. The backend checks live membership and expiration on each request. Writes require JSON (except bodyless DELETE), X-Desk set to 1, same-origin browser requests and no CORS. The app uses HttpOnly, Strict SameSite and production Secure cookies. The browser stores only appearance and layout preferences locally. Session-specific TanStack Query keys, cancellation, tab notifications, no-store responses and full navigation separate sign-ins.

EF query filters, guarded saves, composite PostgreSQL foreign keys and row-level policies protect each business. Database sessions set an opaque capability inside the request transaction. A workspace lock serializes writers before version checks, counter allocation, quotas, payment recording and board movement. Labels, invoice numbers and payment UUIDs are local to a workspace. PostgreSQL retains amount checks and requires an invoice project to match its client. Discounts precede percentage tax and totals round to cents. Only drafts are editable or deletable. Sent unpaid invoices past due appear overdue, including partially paid balances.

### Limits and lifecycle

| Resource | Editable demo | Permanent |
| --- | ---: | ---: |
| Clients / projects / tasks | 30 / 50 / 250 | 300 / 500 / 2,500 |
| Invoices / items / payments | 100 / 1,000 / 500 | 1,000 / 5,000 / 4,000 |
| Labels / members / recent audit events | 100 / 10 / 1,000 | 500 / 50 / 5,000 |

Use `Limits__Workspace__Tasks`, `Limits__Demo__Clients` and equivalent keys in [Protection.cs](Protection.cs). The platform defaults to 50 active demos and 100 permanent workspaces including any legacy private workspace. DemoHours accepts 1–168. Fixed UTC expiration blocks access immediately. A hosted worker runs on wake and every 30 minutes. Provisioning also requests cleanup. Each pass removes up to five expired demos with cascading deletion, skipping busy workspaces. Sleeping infrastructure can delay physical deletion.

The defaults allow 5 registration attempts, 3 editable demos and 60 guest sessions per signed network per hour. Login permits 5 failures per normalized identifier and 30 attempts per signed network per 15 minutes. Durable counters return Retry-After and have bounded retention. Other defaults are 360 reads, 100 writes and 60 overview requests per minute per workspace, signed network or anonymous peer, 24 concurrent requests, 64 KiB bodies, 100 search characters, 200 rows per page and 50 lines per invoice. Set Limits__register, Limits__trial, Limits__guest, Limits__login, Limits__login-ip, Limits__Reads, Limits__Writes, Limits__Reports or Limits__Concurrent. See the [deployment guide](docs/deployment.md) for proxy limitations, backup, rollback, mail, Turnstile, Render and free-tier budgets.

## JSON API

Use the same-origin /api prefix. See [tests.mjs](tests.mjs) and [tenants.mjs](tenants.mjs) for complete requests. Versioned PUT bodies and DELETE or void version query parameters reject stale writes with 409. Lists accept q, page, size, status, parent, project and sort where applicable.

| Routes | Operations |
| --- | --- |
| GET config, session, me | Public settings, optional bootstrap and protected session |
| POST register, login, demo, trial, logout | Permanent registration, sign-in, showcase, editable demo, sign-out |
| GET overview, search, options, activity, notifications | Reports, lookup and history |
| clients, projects, tasks, invoices | GET list or ID, POST new, PUT or DELETE ID |
| PUT tasks/{id}/move | Set status and optional before ID |
| POST invoices/{id}/payments or void | Record a payment with UUID or void an unpaid invoice |
| PUT profile, business | Profile, password and sender settings |
| GET/POST accounts, PUT accounts/{id} | Team, provisioning, roles and access |
| POST workspace/transfer/{id}, workspace/delete | Protected ownership actions |
| POST verify, recover, redeem, accounts/{id}/invite | Optional mail flows |

## Verification

Run after both builds. Tests use disposable real PostgreSQL clusters and dynamic ports. Browser tests regenerate the screenshots. The tenant and browser suites also run the base API suite. The database-copy fixtures test both the older Entries import and the already migrated Integrity model. Provider responses in tenant tests use local HTTP servers. No mail is delivered.

```sh
npm test
npm run test:tenants
npm run test:migration
npm run test:upgrade
npx playwright-core install chromium firefox webkit
npm run test:browser
npm audit
dotnet package list --vulnerable --include-transitive
dotnet publish -c Release
```

Production requires a persistent external database and separate credentials. Follow [the runbook](docs/deployment.md) before enabling public traffic. The free-tier target is $0 per month while within provider allowances. Storage and availability are limited. This portfolio implementation has no billing, guaranteed uptime or unattended backup service.
