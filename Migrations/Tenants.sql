-- Run once per fixed schema, in the EF migration transaction.
CREATE TABLE "Workspaces" (
 "Id" uuid PRIMARY KEY, "Capability" uuid NOT NULL UNIQUE,
 "Name" text NOT NULL, "Kind" text NOT NULL, "Active" boolean NOT NULL,
 "Created" timestamptz NOT NULL, "Expires" timestamptz, "NextInvoice" bigint NOT NULL,
 CHECK (("Kind"='Permanent' AND "Expires" IS NULL) OR ("Kind"='Demo' AND "Expires" IS NOT NULL))
);
CREATE INDEX expiring ON "Workspaces" ("Expires") WHERE "Kind"='Demo';
CREATE TABLE "Identities" (
 "Id" uuid PRIMARY KEY, "Email" text NOT NULL UNIQUE, "Hash" text NOT NULL,
 "Verified" boolean NOT NULL DEFAULT false, "Token" text, "Until" timestamptz
);
ALTER TABLE "Accounts" ADD "IdentityId" uuid UNIQUE, ADD "Active" boolean NOT NULL DEFAULT true;
DROP INDEX "IX_Accounts_Email";
DROP INDEX "IX_Invoices_Name";
DROP INDEX "IX_Label_Name";
DO $upgrade$
DECLARE
 legacy uuid := gen_random_uuid();
 guest boolean := current_schema()='showcase';
 owner_email text := lower(trim(current_setting('desk.owner', true)));
 t text;
 rel record;
BEGIN
 IF EXISTS(SELECT FROM "Accounts") OR EXISTS(SELECT FROM "Businesses") OR EXISTS(SELECT FROM "Clients") OR EXISTS(SELECT FROM "Logs") THEN
   IF NOT guest AND EXISTS(SELECT FROM "Accounts" WHERE "Hash"<>'') THEN
     UPDATE "Accounts" SET "Role"='Owner' WHERE lower(trim("Email"))=owner_email AND "Role"='Admin' AND "Hash"<>'';
     IF NOT FOUND THEN RAISE EXCEPTION 'Set LEGACY_OWNER to a verified existing administrator'; END IF;
   END IF;
   INSERT INTO "Workspaces" SELECT legacy,gen_random_uuid(),coalesce((SELECT "Name" FROM "Businesses"),'Legacy workspace'),
     'Permanent',guest OR EXISTS(SELECT FROM "Accounts" WHERE "Role"='Owner'),now(),NULL,
     greatest(2000,(SELECT last_value+is_called::int FROM invoice_numbers),
       (SELECT max(substring("Name" from '^INV-([0-9]{1,16})$')::bigint)+1 FROM "Invoices"));
   IF NOT EXISTS(SELECT FROM "Businesses") THEN
     INSERT INTO "Businesses" ("Name","Address","Email") VALUES ('Legacy workspace','','studio@example.test');
   END IF;
   IF NOT guest THEN
     UPDATE "Accounts" SET "IdentityId"=gen_random_uuid(),"Email"=lower(trim("Email")) WHERE "Hash"<>'';
     INSERT INTO "Identities" ("Id","Email","Hash") SELECT "IdentityId","Email","Hash" FROM "Accounts" WHERE "IdentityId" IS NOT NULL;
   END IF;
 END IF;
 -- Replace single-key constraints with same-workspace foreign keys below.
 FOR rel IN SELECT conrelid::regclass AS tab,conname FROM pg_constraint
   WHERE contype='f' AND connamespace=current_schema()::regnamespace
   AND conrelid IN ('"Projects"'::regclass,'"Tasks"'::regclass,'"AccountProject"'::regclass,'"Item"'::regclass,
                    '"Invoices"'::regclass,'"Payments"'::regclass,'"JobLabel"'::regclass)
 LOOP EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',rel.tab,rel.conname); END LOOP;
 FOREACH t IN ARRAY ARRAY['Accounts','Identities','Clients','Projects','Tasks','Label','JobLabel','AccountProject','Invoices','Item','Payments','Businesses','Logs','Entries']
 LOOP
   IF to_regclass(format('%I',t)) IS NULL THEN CONTINUE; END IF;
   EXECUTE format('ALTER TABLE %I ADD "WorkspaceId" uuid NOT NULL DEFAULT %L REFERENCES "Workspaces" ON DELETE CASCADE',t,legacy);
   EXECUTE format('ALTER TABLE %I ALTER "WorkspaceId" DROP DEFAULT',t);
   IF t NOT IN ('JobLabel','AccountProject','Payments') THEN
     EXECUTE format('ALTER TABLE %I ADD UNIQUE ("WorkspaceId","Id")',t);
   END IF;
 END LOOP;
END $upgrade$;
DROP SEQUENCE invoice_numbers;
ALTER TABLE "Accounts" DROP COLUMN "Hash",
 ADD FOREIGN KEY ("WorkspaceId","IdentityId") REFERENCES "Identities" ("WorkspaceId","Id"),
 ADD CHECK ("Role" IN ('Owner','Admin','Member','Viewer'));
CREATE UNIQUE INDEX one_owner ON "Accounts" ("WorkspaceId") WHERE "Role"='Owner' AND "Active";
CREATE UNIQUE INDEX one_business ON "Businesses" ("WorkspaceId");
CREATE UNIQUE INDEX label_name ON "Label" ("WorkspaceId","Name");
CREATE INDEX board ON "Tasks" ("WorkspaceId","Status","Position");
CREATE INDEX history ON "Logs" ("WorkspaceId","At" DESC);
CREATE INDEX receipts ON "Payments" ("WorkspaceId","At");
ALTER TABLE "Projects" ADD FOREIGN KEY ("WorkspaceId","ClientId") REFERENCES "Clients" ("WorkspaceId","Id"),
 ADD UNIQUE ("WorkspaceId","Id","ClientId");
ALTER TABLE "Tasks" ADD FOREIGN KEY ("WorkspaceId","ProjectId") REFERENCES "Projects" ("WorkspaceId","Id"),
 ADD FOREIGN KEY ("WorkspaceId","AssigneeId") REFERENCES "Accounts" ("WorkspaceId","Id");
ALTER TABLE "Invoices" ADD UNIQUE ("WorkspaceId","Name"),
 ADD FOREIGN KEY ("WorkspaceId","ProjectId","ClientId") REFERENCES "Projects" ("WorkspaceId","Id","ClientId"),
 ADD FOREIGN KEY ("WorkspaceId","ClientId") REFERENCES "Clients" ("WorkspaceId","Id");
ALTER TABLE "Item" ADD FOREIGN KEY ("WorkspaceId","InvoiceId") REFERENCES "Invoices" ("WorkspaceId","Id") ON DELETE CASCADE;
ALTER TABLE "Payments" DROP CONSTRAINT "PK_Payments", ADD PRIMARY KEY ("WorkspaceId","Id"),
 ADD FOREIGN KEY ("WorkspaceId","InvoiceId") REFERENCES "Invoices" ("WorkspaceId","Id");
ALTER TABLE "AccountProject" ADD FOREIGN KEY ("WorkspaceId","TeamId") REFERENCES "Accounts" ("WorkspaceId","Id") ON DELETE CASCADE,
 ADD FOREIGN KEY ("WorkspaceId","ProjectId") REFERENCES "Projects" ("WorkspaceId","Id") ON DELETE CASCADE;
ALTER TABLE "JobLabel" ADD FOREIGN KEY ("WorkspaceId","JobId") REFERENCES "Tasks" ("WorkspaceId","Id") ON DELETE CASCADE,
 ADD FOREIGN KEY ("WorkspaceId","LabelsId") REFERENCES "Label" ("WorkspaceId","Id") ON DELETE CASCADE;

-- A random server-only capability is required even when the caller knows a UUID.
ALTER TABLE "Workspaces" ENABLE ROW LEVEL SECURITY;
CREATE POLICY session ON "Workspaces" FOR ALL TO ledger_app USING (
 "Capability"=nullif(current_setting('desk.cap',true),'')::uuid AND "Active" AND ("Expires" IS NULL OR "Expires">statement_timestamp()));
CREATE FUNCTION desk_scope() RETURNS uuid LANGUAGE sql STABLE SET search_path FROM CURRENT
 AS 'SELECT "Id" FROM "Workspaces" WHERE "Capability"=nullif(current_setting(''desk.cap'',true),'''')::uuid AND "Active" AND ("Expires" IS NULL OR "Expires">statement_timestamp())';
DO $policy$
DECLARE t text; s text := current_schema();
BEGIN
 EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM PUBLIC',s);
 EXECUTE format('GRANT USAGE ON SCHEMA %I TO ledger_app,ledger_auth',s);
 FOREACH t IN ARRAY ARRAY['Accounts','Identities','Clients','Projects','Tasks','Label','JobLabel','AccountProject','Invoices','Item','Payments','Businesses','Logs','Entries']
 LOOP
   IF to_regclass(format('%I',t)) IS NULL THEN CONTINUE; END IF;
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('CREATE POLICY tenant ON %I TO ledger_app USING ("WorkspaceId"=(SELECT desk_scope())) WITH CHECK ("WorkspaceId"=(SELECT desk_scope()))',t);
   IF t='Entries' THEN CONTINUE; END IF;
   EXECUTE format('GRANT %s ON %I TO ledger_app',CASE WHEN s='showcase' THEN 'SELECT' ELSE 'SELECT, INSERT, UPDATE, DELETE' END,t);
 END LOOP;
 GRANT SELECT ON "Workspaces" TO ledger_app;
 IF s='public' THEN
   GRANT INSERT, UPDATE ("Name","NextInvoice") ON "Workspaces" TO ledger_app;
   GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ledger_app;
 END IF;
END $policy$;
