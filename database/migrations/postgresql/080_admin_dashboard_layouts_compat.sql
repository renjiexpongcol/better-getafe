-- How each administrator arranged the admin dashboard: which widgets show, in
-- what order and size, and their quick links. One row per account.
--
-- Compatible migration: it only adds a table. The previous release ignores it,
-- and this release shows the recommended layout before it is applied.
--
-- Rollback (optional): DROP TABLE IF EXISTS public.admin_dashboard_layouts;
-- only the saved arrangements are lost.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.admin_dashboard_layouts (
  user_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  layout JSONB NOT NULL CHECK (jsonb_typeof(layout) = 'object'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE public.admin_dashboard_layouts ENABLE ROW LEVEL SECURITY;

-- Only the server reads or writes this table.
DO $dashboard_security$
DECLARE role_name TEXT; backend_role TEXT;
BEGIN
  IF to_regclass('public.getafe_database_identity') IS NOT NULL THEN
    SELECT 'getafe_app_' || left(replace(id::text,'-',''),10) INTO backend_role
    FROM public.getafe_database_identity WHERE singleton=TRUE;
  END IF;
  EXECUTE 'REVOKE ALL ON TABLE public.admin_dashboard_layouts FROM PUBLIC';
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.admin_dashboard_layouts FROM %I',role_name);
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=backend_role) THEN
    EXECUTE 'DROP POLICY IF EXISTS getafe_backend ON public.admin_dashboard_layouts';
    EXECUTE format('CREATE POLICY getafe_backend ON public.admin_dashboard_layouts TO %I USING (TRUE) WITH CHECK (TRUE)',backend_role);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.admin_dashboard_layouts TO %I',backend_role);
  END IF;
END
$dashboard_security$;
