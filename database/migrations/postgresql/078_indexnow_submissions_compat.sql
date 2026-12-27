-- Queue and log for IndexNow, which tells Bing and other search engines that a
-- public page was published, updated or removed. One row is one page address:
-- it waits as "pending", then records how the submission ended.
--
-- Compatible migration: it only adds a table. The previous release ignores it,
-- and this release still submits pages before it is applied, without a log or
-- later retries. It can be run before or after deployment.
--
-- Rollback (optional): DROP TABLE IF EXISTS public.indexnow_submissions;
-- only the submission log is lost.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.indexnow_submissions (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL CHECK (length(url) <= 2048),
  reason TEXT NOT NULL CHECK (reason IN ('published','updated','removed')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','submitted','failed')),
  http_status INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_attempt_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- A page waits in the queue once, however often it is saved meanwhile.
CREATE UNIQUE INDEX IF NOT EXISTS indexnow_submissions_pending_url_idx ON public.indexnow_submissions (url) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS indexnow_submissions_due_idx ON public.indexnow_submissions (next_attempt_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS indexnow_submissions_url_created_idx ON public.indexnow_submissions (url, created_at DESC);
CREATE INDEX IF NOT EXISTS indexnow_submissions_created_idx ON public.indexnow_submissions (created_at DESC);

ALTER TABLE public.indexnow_submissions ENABLE ROW LEVEL SECURITY;

-- Only the server reads or writes this table.
DO $indexnow_security$
DECLARE role_name TEXT; backend_role TEXT;
BEGIN
  IF to_regclass('public.getafe_database_identity') IS NOT NULL THEN
    SELECT 'getafe_app_' || left(replace(id::text,'-',''),10) INTO backend_role
    FROM public.getafe_database_identity WHERE singleton=TRUE;
  END IF;
  EXECUTE 'REVOKE ALL ON TABLE public.indexnow_submissions FROM PUBLIC';
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.indexnow_submissions FROM %I',role_name);
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=backend_role) THEN
    EXECUTE 'DROP POLICY IF EXISTS getafe_backend ON public.indexnow_submissions';
    EXECUTE format('CREATE POLICY getafe_backend ON public.indexnow_submissions TO %I USING (TRUE) WITH CHECK (TRUE)',backend_role);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.indexnow_submissions TO %I',backend_role);
  END IF;
END
$indexnow_security$;
