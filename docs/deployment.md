# Database upgrade and deployment

Ledgerdesk is a portfolio demo. Use fictional data. Do not enter sensitive client, business, banking or card information until an independent production review. No payment gateway is connected.

## Prepare a persistent database

Use one dedicated PostgreSQL database on Neon Free or equivalent. Do **not** attach paid resources. Keep the database in a region close to the Render service. Use a direct, certificate-verified endpoint for this configuration. The app uses small Npgsql pools and a transaction-local capability. An external pooler must also support the two schema search paths, which this runbook does not assume.

Use an offline database owner with permission to create schemas and own all Ledgerdesk objects. The following commands are for psql with a provisioning identity. Create the logins with SQL so they have no inherited privileged provider roles. Never use the project administrator as a runtime login.

```sql
CREATE ROLE ledger_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE ledger_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
\password ledger_app
\password ledger_auth
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
```

Use distinct randomly generated passwords. Restrict CONNECT to the intended database as appropriate. Use the existing object owner for migrations or restore with ownership assigned to a dedicated migration user. The runtime validates grants on startup. Do not grant membership in any other role to these logins. Use a separate database or project for the rehearsal and never point the local launcher at production.

## Back up and rehearse

1. Pause all writers. If the old service still uses container-local storage, export **before** stopping, restarting or replacing its container. If there is no way to obtain the data, stop the rollout. Keep the original service running until the export is verified.
2. Supply libpq credentials through protected service files or a password manager. Use the same or newer PostgreSQL client major version. Here `ledger_source`, `ledger_copy` and `ledger_target` are psql service aliases. The copy and target must be empty, isolated databases. Keep backups encrypted, outside this repository. Preserve existing secrets separately.
3. Back up both schemas and migration histories, then restore the copy. Save the preflight output privately. For the older Entries format use counts by Kind in place of the normalized table checks.

```sh
pg_dump --format=custom --no-owner --no-acl --file=ledger-before.dump "service=ledger_source"
pg_restore --list ledger-before.dump
pg_restore --exit-on-error --no-owner --no-acl --single-transaction --dbname="service=ledger_copy" ledger-before.dump
psql "service=ledger_copy" -X -v ON_ERROR_STOP=1 -f docs/verify.sql
```

4. Verify which existing administrator is authorized to own the legacy business. Set `LEGACY_OWNER` to that exact address. Check the old login works. Resolve duplicate normalized login names, unexpected roles, missing hashes and broken balances before proceeding. No login is assigned to a fictional staff member. An import containing only non-login members is suspended for operator review.
5. Build `dotnet build -c Release`. In an isolated shell set `ASPNETCORE_ENVIRONMENT=Production` and `MIGRATION_DATABASE` to an Npgsql connection string for the **copy** with the offline owner. Leave DATABASE, AUTH_DATABASE and ADMIN_PASSWORD unset. Run `dotnet bin/Release/net11.0/Ledgerdesk.dll --migrate`. An empty production installation needs no LEGACY_OWNER. Only the fixed showcase is seeded on fresh production installs. The migration command runs showcase first, then public. EF applies each schema migration transactionally. A failure after the first schema commits can be retried after fixing the cause. Do not start a mixed-version deployment.
6. Run verify.sql again. Compare all business counts, account IDs and roles, links, per-invoice totals and paid amounts. Expect one active Owner for each live private workspace and no identity for a fictional member. Confirm the same password still works, sign in as a lower role, download a PDF, and verify the read-only showcase. The oldest Entries import keeps the original rows, creates a single item per invoice, dates old payments at import time and uses the earlier of the due date and import day as issue date.
7. Repeat on the final frozen export, restoring into ledger_target and changing MIGRATION_DATABASE accordingly. Do not send migration credentials to Render. Roll back by disconnecting writers, retaining a forensic copy, restoring the pre-upgrade dump into a **new empty database** and pointing the previous release at the restored database. Reconcile any intervening writes before reopening. This migration intentionally has no destructive Down path. Revoke the offline credentials after use.

## Configure Render and Turnstile

Keep public registration closed during staging. Keep PUBLIC_REGISTRATION=0 during verification and use the controlled enrollment procedure below. Keep the existing static site and web service names and URLs. Apply the settings in [render.yaml](../render.yaml) to the existing services. Verify the static rewrite points at the actual backend before deploying. Do not provision another paid instance.

* Store the two runtime connection strings from [configuration.example](../configuration.example) only in the backend secret settings. Use the same direct hostname and database for both. Use SSL Mode=VerifyFull, never disable certificate validation. Run the migration offline before starting the web service.
* Generate KEY_ENCRYPTION once with `openssl rand -base64 32` in a private terminal. Back it up in a secret manager and keep it stable across redeploys. Losing or replacing it without re-encrypting existing keyring rows makes those keys unreadable. Never copy the old cookie namespace. The framework may warn that no XML encryptor is configured. Storage.cs applies AES-256-GCM to the XML at the repository boundary, before INSERT.
* Set PUBLIC_ORIGIN to `https://ledgerdesk-workspace.onrender.com` with **no trailing slash**. Keep production environment defaults. Do not enable ASPNETCORE_FORWARDEDHEADERS_ENABLED or set LOCAL_TEST. The service terminates behind Render HTTPS and issues Secure host-only cookies.
* In Cloudflare Turnstile Free create a Managed widget for `ledgerdesk-workspace.onrender.com`. Copy the public site key into TURNSTILE_SITE and private server key into TURNSTILE_SECRET. Set TURNSTILE_HOST to the exact hostname. Only the site key reaches React. Registration and trial creation stay closed without the configuration. The server checks success, hostname, action and token replay against [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).
* Production requires VISITOR_KEY in Render and the same encrypted binding on the [Worker](../edge/worker.mjs) at ledgerdesk-visitor.9poblox.workers.dev. Generate 32 independent random bytes encoded as 64 hex characters. Never reuse the Turnstile secret or keyring key. Leave ASPNETCORE_FORWARDEDHEADERS_ENABLED off. TRUSTED_PROXY has no effect.
* Deploy the static CSP and frontend before enforcing proofs. The browser contacts the Worker directly for registration, both demos, login, recovery and redemption. No cookies, passwords or Turnstile responses go to the Worker. It reads the Cloudflare edge address, groups IPv6 by /64 and signs a pseudonymous network identifier. The API ignores forwarded addresses. Missing or invalid proofs fail closed. NAT users share limits. A copied proof is usable for up to 120 seconds against the same quota and grants no workspace privileges. Anonymous reads still share peer limits. Workspace and per-email throttles remain in force.
* Monitor free Worker usage. If it becomes unreachable, new sessions are unavailable. Restore the endpoint and secret binding and run node edge/check.mjs --live. Keep proofs out of logs. The client retries the credential-free proof GET up to twice on network errors, timeouts or 5xx responses. It never retries the account POST. Run node edge/retry-test.mjs with Node 24 to verify these cases. If failures persist, check browser access to the Worker hostname and the static connect-src policy before troubleshooting Turnstile.
* For recovery, take a production snapshot under Neon Backup & Restore. Choose Multi-step restore and inspect the new branch. Compare tenant counts, row policies, migration histories and the showcase. Do not migrate connections during a rehearsal. Preserve the encryption key separately. Reapply deletions made after the snapshot before promoting a restored database.
* On the static service use the Vite build command and publish directory in render.yaml. Check the response CSP and no-store headers. On the free web service use Docker, health path /health and the verified variables. The image has no PostgreSQL server. Locally, `docker build -t ledgerdesk:v2 .` followed by `docker run --rm -p 10000:10000 --env-file /private/runtime.env ledgerdesk:v2` exercises the packaged runtime with a prepared external test database. Use an HTTPS reverse proxy for browser cookie tests.
* Validate /api/session returns 204 without a cookie. Register, refresh, sign back in, restart the backend and verify the same data and cookie. Test a second clean workspace, demo expiry and guest write denial. Inspect actual headers for no-store, HttpOnly, Secure, Path=/ and SameSite=Strict. Run a cold-start check after normal idle time. No keep-alives are required.

## Optional email

Without a sender, email is an unverified login identifier. There is no password recovery or email invitation. Team management creates a separate workspace login with a privately communicated initial password. Never reuse a password. Change it immediately in Settings. Do not treat these addresses as evidence of ownership. One login currently belongs to one workspace. Existing addresses cannot be imported into someone else's team.

For verified mail use an existing domain you control. In Resend Free verify the sending domain with the DNS records provided in its console. Create a sending-only key restricted to that domain, then set RESEND_KEY and MAIL_FROM on the web service. Do not purchase a domain for this demo. Disable link tracking and test with a controlled address first. Settings allows verification with a password. Only verified identities can reset a password. Team provisioning sends an invitation instead of accepting an initial password while mail is enabled. Single-use links expire after 30 minutes and are stored as digests. A newer link invalidates the previous one. Reissue expired invitations under Team. Delivery can fail independently of a database commit. Monitor delivery failures and limits.

## Operating budget

Target **$0/month** within the published free allowances. [Render](https://render.com/docs/free) shares 750 web instance hours per workspace per month and sleeps idle free web services after 15 minutes. [Neon](https://neon.com/pricing) lists 100 CU-hours per project per month, 1 GB database storage and 5 GB egress per project. [Turnstile](https://developers.cloudflare.com/turnstile/plans/) allows 20 widgets per free account with 10 hostnames each. [Resend](https://resend.com/docs/knowledge-base/account-quotas-and-limits) lists 100 transactional emails per day and 3,000 monthly. Recheck before rollout and keep paid upgrades disabled. Monitor database size with `SELECT pg_database_size(current_database())`, usage and free build/bandwidth limits. Quotas are record limits, not a storage guarantee. Lower creation caps to zero if storage is tight. Retain access to existing accounts and never automatically delete permanent data.

### Controlled enrollment

Outside Development, registration and trials default to closed even with valid Turnstile keys. For controlled checks, set STAGING_EMAILS to a comma-separated list of unique, randomly generated, private test addresses under example.test. Anyone who knows an allowed address can attempt to claim it, so use at least 128 random bits per address and remove the list immediately after testing. Trials remain closed. Set PUBLIC_REGISTRATION=1 only after the live checks above pass. Remove it to close enrollment again. Existing logins remain available.
