# Multi-tenant implementation plan

Baseline on clean main at 32e8cff, working branch codex/ledgerdesk-v2. Node 24.21, SDK 11.0.100, Npgsql/EF 10, embedded PostgreSQL 19 beta on Windows. The previous app selected public or showcase by cookie, mixed credentials and assignees in Accounts, used one invoice sequence, ran schema changes with the web login, exposed Swagger to Admin and discarded container data on restart. React used global path-only query keys. Preserve the UI, relative-date fixture, financial checks and lazy chunks.

## Boundaries and order of work

1. Keep both historical migrations. Run forward SQL as a separate deployment step on a restored copy first. Keep the two fixed schemas. Add one Workspaces root per business and retain Accounts as the physical membership table for stable IDs. Move usable credentials into Identities, leaving fictional assignees unlinked. Use an explicitly nominated existing Admin for legacy ownership. Quarantine imports without usable credentials. Backfill every child including both joins. Add composite keys, local uniqueness, balance checks and a locked counter.
2. Separate a schema owner, an authentication/key login and a restricted data login. Resolve an opaque workspace capability from a protected cookie or successful login. Install it transaction-locally, use RLS and EF filters together, validate the live workspace and membership before handlers and serialize writes per workspace. Give the data login SELECT only in showcase. Commit before sending success. Scope all reports, exports and options through this same path.
3. Add registration, demo provisioning, credential changes, managed memberships and guarded ownership changes. Deny platform access to all workspace roles. Use a new cookie and durable encrypted key ring. Limit public actions and fail closed on challenge errors. Keep unverified addresses as login names only. Add optional verified delivery.
4. Enforce fixed demo deadlines in validation and database policies. Bound creation, writes and maintenance. Reap expired demos on wake, periodically and during creation. Keep permanent deletion separate and require confirmation.
5. Scope query and optimistic board state by session. Clear and cancel on switches, restore and expiration. Add onboarding, temporary workspace notices and accessible controls using existing components.
6. Test against actual low-privilege PostgreSQL connections, old databases, parallel writers, process restarts and three browser engines. Package a stateless Render service with a persistent external database. Never configure a fallback production cluster.

## Threats and operational assumptions

Assume malicious authenticated tenants, forged identifiers and roles, stale or replayed cookies, cross-origin writes, bot signups, forwarded-header spoofing, pooled connections, concurrent updates and delayed cleanup. Derive authority on the server, bind references in SQL, reject stale versions, enforce same-origin JSON writes with a custom header and no CORS, ignore forwarded addresses and verify short-lived network proofs from the Cloudflare Worker for public account and demo requests, and rate-limit before expensive work. Treat deploy credentials, the authentication service and encryption key as trusted. A compromised server or migration owner is outside the RLS boundary. Never log secrets. Keep independent backups and stop writers during rollback. Use only fictional data pending independent security review.

## Implementation and verification notes

The original local baseline passed the frontend and Release builds, 78 API requests and the nine legacy import assertions. The Windows sandbox blocked the embedded database launcher’s user lookup. Running the same launcher outside that sandbox resolved it. No changes were made to the existing development database.

| Boundary | Enforcement |
| --- | --- |
| Authentication | A separate ledger_auth login can use narrowly scoped lookup functions, encrypted key storage and throttling counters. The application checks Identity hashes. A login address belongs to one credential and one home workspace in this release. |
| Tenant data | ledger_app cannot use credential lookup, read key storage, migrate or bypass RLS. An opaque random capability in a protected ticket unlocks the tenant for the transaction. A workspace UUID alone grants nothing. |
| Operations | Admin and Member grants come from the current active membership. Filters restrict all lookups. A fresh password is required for role changes, revocation, ownership and team provisioning. |
| Showcase | A fixed schema has independent workspace metadata and SELECT-only runtime permissions. A guest has a synthetic Viewer principal without a login. |
| Editable demo | A unique temporary Owner membership has no credential. Both cookie expiration and database UTC checks apply. Cleanup uses a fixed, owner-defined function and advisory locks. |
| Financial data | The server computes decimal totals. PostgreSQL enforces positivity and balances, same-client projects and same-workspace references. Payment UUIDs and invoice names are unique per tenant. |
| Session changes | The session nonce partitions query keys. Browser requests echo it as a consistency check. Navigation cancels queries and purges the cache. Other tabs receive a session change notification. |

### Request sequence

1. The authenticated request selects the fixed schema from the protected guest claim. Desk.Bind starts a transaction, sets desk.cap with transaction locality and acquires a shared read lock or exclusive write lock for the workspace.
2. Both the database policy and the EF query filter must match. The application checks the active root, membership, role, stamp and expiration. Dashboard, reports, joins and related selectors use the same bound context.
3. The handler validates its input and resource versions. SaveChanges stamps new rows and rejects ownership changes. The endpoint filter enforces quotas, checks expiry and commits before emitting success. Uncommitted operations roll back when the request scope closes.
4. Login, provisioning and email redemption use explicit transactions. Provisioning serializes capacity checks with a platform advisory lock. Login credentials are checked again under the workspace lock before signing a ticket. The server keeps secrets out of response DTOs.

### Review boundaries

The schema owner is trusted and must never serve HTTP requests. The SQL migration is authoritative for policies, composite foreign keys, special indexes and triggers. Inspect generated EF migrations against these objects before applying future model changes. Use SQL administration only during a controlled maintenance window. Never attach a production login to the embedded test launcher.

A workspace deletion cascades through its memberships, credentials and business data. Revoking a team member denies access while preserving assignments. Historical audit entries intentionally retain actor names and record identifiers after deletion. The newest audit events are retained within the configured limit. Backup copies need their own retention policy.

See [deployment and recovery](deployment.md) for the production gates and [verification SQL](verify.sql) for preflight checks. Automated checks exercise real PostgreSQL and local HTTP substitutes for external providers. Live provider behavior and independent security review remain deployment gates.
