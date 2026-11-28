CREATE TABLE IF NOT EXISTS civictech_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 8 AND 120),
  description TEXT NOT NULL CHECK (char_length(description) BETWEEN 20 AND 4000),
  category TEXT NOT NULL,
  portal_module TEXT,
  status TEXT NOT NULL DEFAULT 'pending_moderation'
    CHECK (status IN ('pending_moderation', 'open', 'under_review', 'planned', 'in_progress', 'completed', 'declined', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS civictech_requests_status_created_idx
  ON civictech_requests (status, created_at DESC);

ALTER TABLE civictech_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON civictech_requests FROM PUBLIC, anon, authenticated;

DO $civictech_runtime$
DECLARE
  runtime_role TEXT;
BEGIN
  SELECT 'getafe_app_' || left(replace(id::text, '-', ''), 10)
    INTO runtime_role
    FROM getafe_database_identity
    WHERE singleton = TRUE;

  IF runtime_role IS NOT NULL AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = runtime_role) THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON civictech_requests TO %I', runtime_role);
    IF EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'civictech_requests' AND policyname = 'getafe_backend'
    ) THEN
      EXECUTE format('ALTER POLICY getafe_backend ON civictech_requests TO %I USING (true) WITH CHECK (true)', runtime_role);
    ELSE
      EXECUTE format('CREATE POLICY getafe_backend ON civictech_requests TO %I USING (true) WITH CHECK (true)', runtime_role);
    END IF;
  END IF;
END
$civictech_runtime$;
