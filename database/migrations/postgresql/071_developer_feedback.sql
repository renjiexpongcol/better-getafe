CREATE TABLE IF NOT EXISTS public.developer_feedback (
  id UUID PRIMARY KEY,
  submitter_id TEXT NOT NULL,
  submitter_name TEXT NOT NULL,
  submitter_email TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  area TEXT NOT NULL,
  priority TEXT NOT NULL,
  description TEXT NOT NULL,
  steps TEXT NOT NULL DEFAULT '',
  expected_result TEXT NOT NULL DEFAULT '',
  actual_result TEXT NOT NULL DEFAULT '',
  environment TEXT NOT NULL DEFAULT '',
  test_result TEXT NOT NULL DEFAULT 'not_applicable',
  status TEXT NOT NULL DEFAULT 'new',
  reviewer_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS developer_feedback_created_idx
  ON public.developer_feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS developer_feedback_submitter_created_idx
  ON public.developer_feedback (submitter_id, created_at DESC);

ALTER TABLE public.developer_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.developer_feedback FROM PUBLIC, anon, authenticated;

DO $feedback$
DECLARE
  backend_role text;
BEGIN
  IF to_regclass('public.getafe_database_identity') IS NOT NULL THEN
    SELECT 'getafe_app_' || left(replace(id::text, '-', ''), 10)
      INTO backend_role
      FROM public.getafe_database_identity
      WHERE singleton = TRUE;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = backend_role) THEN
    EXECUTE format('CREATE POLICY getafe_backend ON public.developer_feedback TO %I USING (true) WITH CHECK (true)', backend_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.developer_feedback TO %I', backend_role);
  END IF;
END
$feedback$;
