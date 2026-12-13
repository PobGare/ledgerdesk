# Ledgerdesk

[**Open the live demo**](https://ledgerdesk-workspace.onrender.com/) and choose **Explore demo**. No credentials are needed. The static frontend loads separately. Its same-origin /api paths route to the free Render service, which can take a minute to wake after inactivity. The demo button becomes available once the session check finishes.

Ledgerdesk is a portfolio application for a fictional design studio. Follow a client from a project brief through assigned tasks, invoicing and recorded payments. The public demo works without registration and reads its own PostgreSQL schema. All examples use fictional data and USD.

![Overview with revenue, payment status and project progress](docs/overview-1440.png)

## Try it locally

Use Node.js 24, npm and the .NET 11 SDK. Run these commands from the repository root.

```sh
npm ci
npm run build
dotnet build -c Release
npm start
```

Open [Ledgerdesk on localhost](http://127.0.0.1:5207) and select **Explore demo**. Press Ctrl+K or Cmd+K to find Orbit Studio. Open a project, inspect its task completion, then open an invoice to download a PDF. Analytics separates invoice issue dates from the dates payments were recorded.

For local write access, use the administrator email `admin@example.test` and the generated password stored in `.workspace-db.admin.key`. Keep both key files private. The launcher creates a dedicated cluster in `.workspace-db` on loopback port 55492 and retains it between runs. It does not touch the earlier `.preview-db` cluster. Stop the launcher before rebuilding the .NET binary on Windows.

## Product tour

- **Overview and analytics** show monthly billed amounts, receipts, client growth, completed tasks, invoice states and project progress. The 3, 6 and 12 month windows include the current partial month. Outstanding, overdue and operational counts reflect current records across all dates. Download monthly data as CSV.
- **Clients and projects** have searchable, filtered lists and linked detail pages. Edit a client's status to archive it. Project progress uses completed tasks divided by total tasks. Project status remains a separate management decision.
- **Tasks** have five stages, labels, assignees, priorities and deadlines. Move cards by their grip or use the status selector and up/down buttons. Reordering updates the cache immediately and restores it on failure. Filter boards above 200 matches to keep drag operations responsive.
- **Invoices** start as drafts or sent records. Save a draft to preview server-calculated totals. Discount is a fixed USD amount before percentage tax. Administrators record payments manually. No payment processor or email service is connected. Downloads use jsPDF and AutoTable in the browser.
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

### Data model and invariants

A client owns projects and invoices. Each task belongs to a project with an optional assigned account. Join tables connect project teams and task labels. An invoice can reference a project of the same client. Items belong to invoices and payments have unique UUIDs. Business information supplies the invoice sender. Activity retains actor names and record IDs even after deletion.

PostgreSQL enforces foreign keys, invoice number uniqueness, amount checks and a composite project/client relationship. A sequence generates invoice numbers. The API calculates totals with decimals, rounds to cents and commits each payment, balance update and audit event together. Unsettled sent invoices past their due date take precedence over partially paid status. Paid and void invoices cannot receive payments. Only drafts can be deleted. Version checks reject stale writes with HTTP 409.

### Access

| Role | Permissions |
| --- | --- |
| Administrator | Operational writes, deletion, invoices, user registration, role changes, business settings and account activity |
| Member | Client, project and task creation and editing, read access to invoices and operational activity |
| Viewer | Read access only |
| Public demo | Viewer in the isolated `showcase` schema |

Private users share one workspace in `public`. Registration is administrator-controlled. Seeded fictional team members have no usable password. Authentication uses ASP.NET Core cookie tickets and Identity password hashing. Sessions expire after four hours. A password or role change invalidates prior tickets. Cookies use HttpOnly and strict SameSite, with Secure required outside development. Login and profile changes share a fixed-window limiter. Same-origin writes require a custom header, and cross-origin requests are not enabled.

## API

Open the [OpenAPI JSON](http://127.0.0.1:5207/swagger/v1/swagger.json) in an administrator session. Use JSON request bodies, session cookies and the header `X-Desk: 1` on writes. [Integration tests](tests.mjs) contain runnable requests.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /api/login, /api/demo, /api/logout | Start or end a session |
| GET | /api/session, /api/me | Optional session bootstrap or protected profile |
| GET | /api/overview?months=6 | Financial and operational aggregates |
| GET | /api/search?q=orbit, /api/options | Grouped search and related-record choices |
| GET, POST | /api/{kind} | List or create clients, projects, tasks and invoices |
| GET, PUT, DELETE | /api/{kind}/{id} | Detail, edit or delete with version |
| PUT | /api/tasks/{id}/move | Change status and insert before a task ID or append |
| POST | /api/invoices/{id}/payments, /api/invoices/{id}/void | Record a payment or void an unpaid invoice |
| GET | /api/activity, /api/notifications | Filtered history and derived reminders |
| GET, POST, PUT | /api/accounts, /api/accounts/{id} | List, register and change roles |
| PUT | /api/profile, /api/business | Edit profile, password or sender details |

List parameters include `q`, `status`, `page`, `size`, `parent`, `project` and `sort`. Pages start at 1 and default to 10 rows. Sorting accepts name, status, due or board order where applicable. PUT requests include the current version in JSON. DELETE and void use the version query parameter.

## Migration and hosting

For an external PostgreSQL instance, provide a private Npgsql connection string in `DATABASE` and a 16–128 character `ADMIN_PASSWORD` for initial setup. The database role needs schema creation and migration privileges. Use a dedicated database, verified TLS and HTTPS. Launch the published application directly with these variables. The npm launcher supplies its own local configuration.

1. Back up the original database and test on a restored copy. Stop old application writers.
2. Start the Release build with `DATABASE` pointing to the copy. Startup runs EF migrations for both schemas. The initial import reuses Accounts and Logs, preserves Entries, maps related IDs and creates one item per legacy invoice. Duplicate old invoice numbers must be resolved before import. Failed imports roll back.
3. Verify counts, invoice balances and the ability to sign in. Old records lack payment history. Imported paid invoices use the migration time for payment, and issue dates use the earlier of migration day and due date. Historic trends reflect those assumptions. Restore the backup to downgrade.

The [Dockerfile](Dockerfile) and [Render blueprint](render.yaml) build a single web service. Connect the repository to Render using the blueprint, keep the generated administrator password secret and use `/health` for readiness. With no DATABASE configured, [start.sh](start.sh) starts PostgreSQL on a private Unix socket. This free demo configuration can cold-start and loses changes when the container is replaced or restarted. External database persistence and durable ASP.NET key storage require separate configuration.

## Verification

Build both layers first. The test launcher starts a fresh PostgreSQL cluster on an available loopback port. The API listens on 5208 during API and browser tests, or 5209 for migration checks. Run the API and browser suites sequentially.

```sh
npm test
npm run test:migration
npx playwright-core install chromium firefox webkit
npm run test:browser
```

The browser suite includes the API checks, desktop and mobile width assertions, keyboard search, navigation, filters, theme switching, PDF download, authentication, task movement with reload and invoice creation. Chromium regenerates the screenshots under docs. Measurements printed by the suite describe the local machine and small seeded dataset. They are not production load tests.

This project is a fictional demonstration. Avoid entering private client data, real payment information or production credentials.

### Local performance sample

On the Windows development machine, 21 sequential requests to the six-month overview after one warm-up measured 51.9 ms median and 86.6 ms at the 95th percentile. These measurements include loopback HTTP and JSON parsing. The first request took 1.23 seconds. The production build reported 101.90 kB gzip for the main JavaScript and 132.92 kB gzip for the lazy dashboard chunk. Network transfer, free-host cold starts and a larger dataset will change these results.
