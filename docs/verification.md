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

The existing public site returned HTTP 200 and its unauthenticated session rewrite returned 204. No V2 rollout occurred. Follow the [deployment gates](deployment.md) before enabling registration.
