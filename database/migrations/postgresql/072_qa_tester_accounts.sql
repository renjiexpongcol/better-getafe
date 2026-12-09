ALTER TABLE users
  ADD COLUMN IF NOT EXISTS qa_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS qa_modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS qa_expires_at TIMESTAMPTZ;

ALTER TABLE users
  ADD CONSTRAINT users_qa_modules_array_check
  CHECK (jsonb_typeof(qa_modules) = 'array');

CREATE INDEX IF NOT EXISTS users_qa_tester_expiry_idx
  ON users (qa_expires_at)
  WHERE role = 'qa_tester' AND qa_active = TRUE AND qa_expires_at IS NOT NULL;
