# Local verification on 14 December 2026

Baseline commit 32e8cff. Final application changes through 7f7c788. Test harness at 8389713. The final runs used Node 24, .NET 11 and disposable PostgreSQL clusters on Windows. The application ran under restricted logins. The launcher separately used a privileged local connection for fixtures, migrations and integrity assertions.

| Check | Final result |
| --- | --- |
| npm run build | TypeScript and Vite passed. Third-party use-client bundler warnings remain. |
| dotnet build -c Release --no-restore | Passed with zero errors and zero warnings |
| dotnet publish -c Release --no-build -o bin/published | Passed |
| Production startup with no DATABASE | Refused to start as expected |
| Base API suite | 78 passed, 0 failed in each of the browser and tenant runs |
| npm run test:tenants | 293 additional checks passed, 0 failed |
| npm run test:upgrade | 14 passed, 0 failed on the restored Integrity fixture |
| npm run test:migration | 14 passed, 0 failed on the restored Entries fixture |
| npm run test:browser | Chromium, Firefox and WebKit all passed |
| npm audit and dotnet package list --vulnerable --include-transitive | Zero reported vulnerabilities |
| Docker build and runtime | Unavailable on this host |
| External provider and deployed V2 checks | Pending account access and staging |

The two migration tests cloned the source into an offline backup database and restored a separate target using PostgreSQL templates. Each ran migrations twice, checked mapped records, balances, IDs, the original password hash and Owner login. These are synthetic fixtures. A real production export and pg_restore rehearsal remain necessary.

The tenant tests exercise API calls, raw SQL with a restricted login, reused connections, missing context, cross-tenant constraints, quotas, concurrent numbering, payments, task moves, invalidation, startup cleanup, trusted and untrusted forwarding, and provider error paths. Local HTTP servers exercised Turnstile and Resend response handling. No provider email was sent. A real widget, verified sender and production network path remain untested. ASP.NET logs a warning about the XML encryptor. The repository encrypts key material separately with AES-GCM.

Each browser checked 12 views at widths 320, 375, 390, 430, 768, 1024, 1280, 1440 and 1920. All 324 document-width checks passed. The flow includes PDF download, board movement, a delayed demo search during logout, fresh registration, six zero-valued monthly CSV rows, first client creation and signing back in. The screenshot comparison below counts pixels whose absolute difference exceeds 24 in at least one RGB channel against the original overview images. These are observations, not automated pass thresholds.

| Width | Changed pixels |
| --- | ---: |
| 320 | 1.464% |
| 390 | 1.354% |
| 768 | 1.158% |
| 1440 | 0.735% |

Warm overview medians were 97.85 and 98.49 ms during simultaneous verification jobs. The original standalone baseline was 55.58 ms. These runs do not establish performance parity. Benchmark again under comparable load on the target host.

Earlier runs caught missing seeded payment IDs, a migration SQL delimiter error, a Windows cleanup lock and browser navigation timing issues. The corrected suites passed. The frontend and backend builds must run sequentially because Vite replaces assets used during .NET packaging.

## Controlled Render rollout on 14 December 2026

The results above describe the pre-deployment baseline. Revision 381bf35 subsequently passed [Docker CI](https://github.com/PobGare/ledgerdesk/actions/runs/49350548073) on GitHub Actions, including a PostgreSQL migration and cookie reuse across container replacement. Both Render services were deployed at their existing URLs. Controlled testing used temporary allowlisted addresses on the existing site. No separate staging service was created.

* Fresh Neon migration completed after explicitly selecting the schema on each EF connection. Both restricted roles connected. Each schema had 14 tables with row security. The old test database was intentionally excluded. No live Neon backup restore was performed.
* Two real Turnstile challenges and private registrations succeeded. A client and login survived a backend restart. Password sign-in succeeded. Each owner received Record not found for the other's client. The showcase displayed its own record. Guest writes returned 403.
* Logout cleared the visible private data. The first workspace's monthly CSV contained six rows, one client and zero financial activity.
* After removing STAGING_EMAILS and redeploying, registration and trial requests returned 409. Unauthenticated session returned 204. Cross-origin demo creation returned 403. The guest cookie used the __Host- prefix, Secure, HttpOnly, SameSite=Strict and Path=/. API responses included no-store.
* Three guest requests from one network including two distinct forwarded test addresses incremented one peer counter. TRUSTED_PROXY remains unset. Independent visitor attribution across networks remains unverified. Keep public enrollment closed while evaluating shared limits. Email delivery remains disabled.

## Public rollout on 15 December 2026

* Created a Neon production snapshot at 11:11:03 UTC. Multi-step restore created a separate branch. It contained two QA tenants, two identities, two clients, one showcase, 28 row-secured tables and three migrations per schema. Rehearsed guarded cleanup on this copy before applying it to production. Both then had zero private tenants, identities and clients. Showcase and migration counts stayed intact. Production connections never switched. The retained snapshot predates cleanup.
* [Release CI](https://github.com/PobGare/ledgerdesk/actions/runs/49528190432) passed on 0598ce7. Docker tests rejected missing, altered and expired signatures. A second address in the same IPv6 /64 hit HTTP 429 under a one-request limit. A different /64 succeeded. Both Render services reported this revision live.
* The live browser opened the showcase. The local network and [GitHub runner](https://github.com/PobGare/ledgerdesk/actions/runs/49529477267) produced separate guest counters. The initial count was zero. One browser session, three further local requests and one runner session gave two counters with four and one hits. Missing and altered proofs returned 403. Valid proofs returned 200 despite synthetic X-Forwarded-For. Cloudflare separately rejected a request supplying its reserved connecting-IP header.
* PUBLIC_REGISTRATION was set to 1 after these checks. Registration and editable demos remain protected by Turnstile. Email delivery remains off.
* After updating the forwarding regression, 78 API checks and 293 tenant checks passed on a disposable PostgreSQL cluster. Expired demos denied reads and writes and were reaped on restart. Production config reported enabled=true, trials=true, hours=24 and mail=false.
* Live editable demo passed Turnstile, opened the seeded workspace and persisted a new client and its subsequent edit across two full page reloads. Neon confirmed a 24-hour lifetime. We advanced only the identified demo to expiry and verified that reloading the private client URL returned to sign-in. Invoking the normal public.reap() function removed the test client. This accelerated test did not measure the background timer delay.

### Final public signup and sign-in

The first public signup stopped before submission when the browser could not obtain a visitor proof. The original network cause was not isolated. The frontend now retries transient proof failures without replaying the account submission. All seven focused recovery tests passed. A simulated first-request failure followed by a live Worker request recovered on the second attempt. [Docker CI](https://github.com/PobGare/ledgerdesk/actions/runs/49544186156) passed for 2be6150. Render served that frontend with API revision 0598ce7.

The read-only showcase opened on the updated frontend. Public signup with real Turnstile and no staging allowlist created a private, empty workspace. The owner session survived reload, logout cleared the workspace, and password sign-in reopened it. The owner deletion flow removed the final fictional test account and signed out automatically. Production queries confirmed zero matching test workspaces, zero test owners, zero orphan identities and one showcase workspace. The earlier editable demo test was performed before the frontend retry change. No live email delivery was tested.
