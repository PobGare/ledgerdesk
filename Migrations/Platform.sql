-- Global operational data. The business connection has no grants on this data.
CREATE TABLE public.keyring (payload text NOT NULL);
CREATE TABLE public.attempts (bucket text PRIMARY KEY, hits int NOT NULL, until_at timestamptz NOT NULL);
CREATE INDEX retry_expiry ON public.attempts(until_at);
-- Bound retained buckets even during a burst of distinct identifiers.
CREATE FUNCTION public.bound_attempts() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $bound$
 BEGIN
   IF EXISTS (SELECT FROM attempts WHERE bucket=NEW.bucket) THEN RETURN NEW; END IF;
   PERFORM pg_advisory_xact_lock(431091,2);
   DELETE FROM attempts WHERE bucket IN (SELECT bucket FROM attempts WHERE until_at<now() LIMIT 10 FOR UPDATE SKIP LOCKED);
   IF EXISTS(SELECT FROM attempts OFFSET 19999 LIMIT 1) THEN RAISE EXCEPTION 'throttled' USING ERRCODE='P0429'; END IF;
   RETURN NEW;
 END
$bound$;
CREATE TRIGGER bounded_attempts BEFORE INSERT ON public.attempts FOR EACH ROW EXECUTE FUNCTION public.bound_attempts();
GRANT SELECT,INSERT ON public.keyring TO ledger_auth;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.attempts TO ledger_auth;

CREATE FUNCTION public.lookup_login(identifier text) RETURNS TABLE(wid uuid,cap uuid,hash text)
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT w."Id",w."Capability",i."Hash" FROM "Identities" i JOIN "Accounts" a ON a."IdentityId"=i."Id"
 JOIN "Workspaces" w ON w."Id"=a."WorkspaceId"
 WHERE i."Email"=identifier AND w."Active" AND a."Active" AND w."Kind"='Permanent'
$$;
CREATE FUNCTION public.showcase_key() RETURNS TABLE(wid uuid,cap uuid)
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT "Id","Capability" FROM showcase."Workspaces"
$$;
CREATE FUNCTION public.space_available(kind text,maximum int) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 BEGIN
   PERFORM pg_advisory_xact_lock(431091,1);
   RETURN (SELECT count(*) < maximum FROM "Workspaces" WHERE "Kind"=kind AND ("Expires" IS NULL OR "Expires">clock_timestamp()));
 END
$$;
CREATE FUNCTION public.reap() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 BEGIN
   DELETE FROM attempts WHERE bucket IN (SELECT bucket FROM attempts WHERE until_at < now() LIMIT 1000 FOR UPDATE SKIP LOCKED);
   DELETE FROM "Workspaces" WHERE "Kind"='Demo' AND "Expires"<=now() AND "Id" IN (
     SELECT "Id" FROM "Workspaces" WHERE "Kind"='Demo' AND "Expires"<=now()
       AND pg_try_advisory_xact_lock(hashtextextended("Id"::text,0))
     ORDER BY "Expires" LIMIT 5 FOR UPDATE SKIP LOCKED);
 END
$$;
CREATE FUNCTION public.drop_own_workspace() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 DELETE FROM "Workspaces" WHERE "Kind"='Permanent' AND "Id"=desk_scope()
$$;
REVOKE ALL ON FUNCTION public.lookup_login(text),public.showcase_key(),public.space_available(text,int),public.reap(),public.drop_own_workspace() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_login(text),public.showcase_key(),public.reap() TO ledger_auth;
GRANT EXECUTE ON FUNCTION public.space_available(text,int),public.drop_own_workspace() TO ledger_app;

-- Check at commit so both halves of a transfer can occur in one transaction.
CREATE FUNCTION public.keep_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 BEGIN
   IF EXISTS(SELECT FROM "Workspaces" WHERE "Id"=OLD."WorkspaceId" AND "Active")
    AND NOT EXISTS(SELECT FROM "Accounts" WHERE "WorkspaceId"=OLD."WorkspaceId" AND "Role"='Owner' AND "Active")
   THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='23514'; END IF;
   RETURN NULL;
 END
$$;
CREATE CONSTRAINT TRIGGER owner_required AFTER UPDATE OR DELETE ON "Accounts"
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD."Role"='Owner') EXECUTE FUNCTION public.keep_owner();
