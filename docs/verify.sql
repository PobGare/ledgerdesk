-- Run with the offline owner on a restored, normalized database before and after migration.
SELECT schemaname, tablename FROM pg_tables WHERE schemaname IN ('public','showcase') ORDER BY 1,2;
SELECT format('SELECT %L AS relation, count(*) AS rows FROM %I.%I', schemaname||'.'||tablename, schemaname,tablename)
FROM pg_tables WHERE schemaname IN ('public','showcase') ORDER BY 1
\gexec
SELECT "Id","Name","Role" FROM public."Accounts" ORDER BY "Id";
SELECT i."Id", i."Name", i."Total", i."Paid",
       coalesce((SELECT sum("Amount") FROM public."Payments" p WHERE p."InvoiceId"=i."Id"),0) AS receipts,
       coalesce((SELECT sum("Quantity"*"Price") FROM public."Item" l WHERE l."InvoiceId"=i."Id"),0) AS items_subtotal,
       i."Subtotal"
FROM public."Invoices" i ORDER BY i."Id";
SELECT count(*) AS invalid_links FROM public."Invoices" i
LEFT JOIN public."Clients" c ON c."Id"=i."ClientId"
LEFT JOIN public."Projects" p ON p."Id"=i."ProjectId" AND p."ClientId"=i."ClientId"
WHERE c."Id" IS NULL OR (i."ProjectId" IS NOT NULL AND p."Id" IS NULL);
SELECT to_regclass('public."Workspaces"') IS NOT NULL AS upgraded
\gset
\if :upgraded
SELECT w."Id",w."Kind",w."Active",count(a."Id") AS members,
 count(*) FILTER(WHERE a."Active" AND a."Role"='Owner') AS owners,
 count(a."IdentityId") AS identities
FROM public."Workspaces" w LEFT JOIN public."Accounts" a ON w."Id"=a."WorkspaceId" GROUP BY w."Id";
SELECT conrelid::regclass,conname FROM pg_constraint
 WHERE connamespace IN ('public'::regnamespace,'showcase'::regnamespace) AND NOT convalidated;
SELECT schemaname,tablename,rowsecurity FROM pg_tables WHERE schemaname IN ('public','showcase') ORDER BY 1,2;
\endif
