BEGIN;

CREATE TABLE getafe_pass.resident_profile_history (
  id UUID PRIMARY KEY,
  resident_id UUID NOT NULL REFERENCES getafe_pass.residents(id),
  actor_issuer TEXT NOT NULL,
  actor_subject VARCHAR(255) NOT NULL,
  profile_version_before BIGINT NOT NULL CHECK (profile_version_before > 0),
  profile_version_after BIGINT NOT NULL CHECK (profile_version_after = profile_version_before + 1),
  changed_fields TEXT[] NOT NULL CONSTRAINT resident_profile_history_changed_fields_check CHECK (cardinality(changed_fields) > 0
    AND changed_fields <@ ARRAY['preferredName','email','emailVerified','mobile','mobileVerified']::text[]),
  previous_values JSONB NOT NULL CONSTRAINT resident_profile_history_previous_values_check CHECK (jsonb_typeof(previous_values) = 'object'
    AND previous_values ?& changed_fields AND previous_values - changed_fields = '{}'::jsonb),
  new_values JSONB NOT NULL CONSTRAINT resident_profile_history_new_values_check CHECK (jsonb_typeof(new_values) = 'object'
    AND new_values ?& changed_fields AND new_values - changed_fields = '{}'::jsonb),
  request_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX resident_profile_history_resident_time_idx
  ON getafe_pass.resident_profile_history(resident_id, created_at DESC, id DESC);

CREATE TRIGGER resident_profile_history_append_only
  BEFORE UPDATE OR DELETE ON getafe_pass.resident_profile_history
  FOR EACH ROW EXECUTE FUNCTION getafe_pass.reject_audit_mutation();
CREATE TRIGGER resident_profile_history_no_truncate
  BEFORE TRUNCATE ON getafe_pass.resident_profile_history
  FOR EACH STATEMENT EXECUTE FUNCTION getafe_pass.reject_audit_mutation();

REVOKE ALL ON getafe_pass.resident_profile_history FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    EXECUTE 'REVOKE ALL ON getafe_pass.resident_profile_history FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    EXECUTE 'REVOKE ALL ON getafe_pass.resident_profile_history FROM authenticated';
  END IF;
END;
$$;

COMMIT;
