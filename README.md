# Ledgerdesk

React and TypeScript operations dashboard backed by ASP.NET Core, EF Core and PostgreSQL. All sample records are fictional. Never enter personal or payment information.

## Local review

Install Node 24 and the .NET 11 SDK. Run `npm ci`, `npm run build`, `dotnet build`, then `npm test` and `npm start`. The local launcher runs PostgreSQL on loopback, with separate generated credentials for the database and workspace. Visit http://127.0.0.1:5197 and explore the read-only demo or sign in as admin@example.test using the generated password in .preview-db.admin.key. Keep these ignored files private.

## Access

Admins manage users, clients, projects, tasks and invoices and inspect activity. Members can maintain clients, projects and tasks and read invoices. Visitors only read fictional operational records. Invoice status records manual payments, without processing money. Linked records restrict deletion. The API exposes /api/overview and paginated /api/{clients,projects,tasks,invoices} with q, status and page parameters. Mutations require a session and X-Desk header. See tests.mjs for examples and integration checks using a separate PostgreSQL cluster.

## Hosting

Use the Render blueprint with the free web instance. The default Docker demo starts an isolated PostgreSQL cluster on a Unix socket. Data resets on container replacement or spin-down. For persistent use set DATABASE to a private Npgsql connection string for a dedicated empty PostgreSQL database, with TLS verification. ADMIN_PASSWORD (16–128 characters) initializes the first admin. Keep it secret. Use HTTPS. The schema initializes on first boot. Plan migrations, backups, key storage and access restrictions before any real business use. The anonymous viewer is intended only for a public fictional demo.
