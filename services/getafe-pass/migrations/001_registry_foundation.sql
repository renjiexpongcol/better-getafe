BEGIN;

CREATE SCHEMA IF NOT EXISTS getafe_pass;
REVOKE ALL ON SCHEMA getafe_pass FROM PUBLIC;

CREATE TABLE getafe_pass.departments (
  id UUID PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE getafe_pass.applications (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL REFERENCES getafe_pass.departments(id),
  oauth_client_id VARCHAR(200) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  description VARCHAR(1000) NOT NULL DEFAULT '',
  environment VARCHAR(16) NOT NULL CHECK (environment IN ('development','staging','production')),
  redirect_uris TEXT[] NOT NULL DEFAULT '{}',
  logout_uris TEXT[] NOT NULL DEFAULT '{}',
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (array_position(redirect_uris, NULL) IS NULL),
  CHECK (array_position(logout_uris, NULL) IS NULL)
);

CREATE TABLE getafe_pass.residents (
  id UUID PRIMARY KEY,
  getafe_pass_id VARCHAR(32) NOT NULL UNIQUE CHECK (getafe_pass_id ~ '^GTP-[0-9]{4}-[0-9A-HJKMNP-TV-Z]{8}$'),
  account_kind VARCHAR(16) NOT NULL CHECK (account_kind IN ('resident','nonresident')),
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','deleted')),
  identity_verification_level SMALLINT NOT NULL DEFAULT 0 CHECK (identity_verification_level BETWEEN 0 AND 3),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE getafe_pass.identity_links (
  id UUID PRIMARY KEY,
  resident_id UUID NOT NULL REFERENCES getafe_pass.residents(id),
  issuer TEXT NOT NULL CHECK (
    issuer ~ '^https://' OR issuer ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?(/|$)'
  ),
  subject VARCHAR(255) NOT NULL,
  link_status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (link_status IN ('active','revoked','review')),
  verified_at TIMESTAMPTZ NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TIMESTAMPTZ,
  UNIQUE (issuer, subject),
  CHECK ((link_status = 'revoked') = (revoked_at IS NOT NULL))
);

CREATE INDEX identity_links_resident_active_idx ON getafe_pass.identity_links(resident_id) WHERE link_status = 'active';

CREATE TABLE getafe_pass.resident_profiles (
  resident_id UUID PRIMARY KEY REFERENCES getafe_pass.residents(id),
  first_name VARCHAR(100) NOT NULL,
  middle_name VARCHAR(100),
  last_name VARCHAR(100) NOT NULL,
  suffix VARCHAR(24),
  preferred_name VARCHAR(100),
  birth_date DATE,
  email VARCHAR(254),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  mobile VARCHAR(32),
  mobile_verified BOOLEAN NOT NULL DEFAULT FALSE,
  profile_photo_ref TEXT,
  version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (email IS NULL OR email = lower(btrim(email))),
  CHECK (email IS NOT NULL OR NOT email_verified),
  CHECK (mobile IS NOT NULL OR NOT mobile_verified)
);

CREATE TABLE getafe_pass.resident_addresses (
  id UUID PRIMARY KEY,
  resident_id UUID NOT NULL REFERENCES getafe_pass.residents(id),
  region_code VARCHAR(10),
  province_code VARCHAR(10),
  municipality_code VARCHAR(10),
  barangay_code VARCHAR(10),
  street VARCHAR(180),
  purok_sitio VARCHAR(120),
  residency_classification VARCHAR(32),
  residency_verification_status VARCHAR(24) NOT NULL DEFAULT 'unverified'
    CHECK (residency_verification_status IN ('unverified','pending','verified','rejected','expired')),
  effective_from TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  effective_until TIMESTAMPTZ,
  CHECK (effective_until IS NULL OR effective_until > effective_from)
);

CREATE INDEX resident_addresses_current_idx ON getafe_pass.resident_addresses(resident_id) WHERE effective_until IS NULL;

CREATE TABLE getafe_pass.application_scopes (
  application_id UUID NOT NULL REFERENCES getafe_pass.applications(id) ON DELETE CASCADE,
  scope VARCHAR(80) NOT NULL,
  fields TEXT[] NOT NULL DEFAULT '{}',
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by VARCHAR(255),
  approved_at TIMESTAMPTZ,
  PRIMARY KEY (application_id, scope),
  CHECK (array_position(fields, NULL) IS NULL AND NOT ('*' = ANY(fields))),
  CHECK (NOT enabled OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);

CREATE TABLE getafe_pass.processing_purposes (
  id UUID PRIMARY KEY,
  application_id UUID NOT NULL REFERENCES getafe_pass.applications(id),
  code VARCHAR(100) NOT NULL,
  description VARCHAR(1000) NOT NULL,
  lawful_basis VARCHAR(80) NOT NULL,
  lawful_basis_approved BOOLEAN NOT NULL DEFAULT FALSE,
  approval_reference VARCHAR(180),
  fields TEXT[] NOT NULL DEFAULT '{}',
  requires_resident_grant BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by VARCHAR(255),
  approved_at TIMESTAMPTZ,
  effective_from TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  UNIQUE (application_id, code),
  CHECK (array_position(fields, NULL) IS NULL AND NOT ('*' = ANY(fields))),
  CHECK ((lawful_basis_approved = TRUE) = (approved_at IS NOT NULL AND approval_reference IS NOT NULL)),
  CHECK (NOT active OR (lawful_basis_approved AND approved_by IS NOT NULL)),
  CHECK (expires_at IS NULL OR effective_from IS NULL OR expires_at > effective_from)
);

CREATE TABLE getafe_pass.resident_grants (
  id UUID PRIMARY KEY,
  resident_id UUID NOT NULL REFERENCES getafe_pass.residents(id),
  application_id UUID NOT NULL REFERENCES getafe_pass.applications(id),
  purpose_id UUID NOT NULL REFERENCES getafe_pass.processing_purposes(id),
  fields TEXT[] NOT NULL DEFAULT '{}',
  notice_version VARCHAR(64) NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CHECK (array_position(fields, NULL) IS NULL AND NOT ('*' = ANY(fields))),
  CHECK (expires_at IS NULL OR expires_at > granted_at),
  CHECK (revoked_at IS NULL OR revoked_at >= granted_at)
);

CREATE INDEX resident_grants_active_lookup_idx ON getafe_pass.resident_grants(resident_id, application_id, purpose_id)
  WHERE revoked_at IS NULL;

CREATE TABLE getafe_pass.data_access_events (
  id UUID PRIMARY KEY,
  request_id UUID NOT NULL,
  application_id UUID,
  department_id UUID,
  resident_id UUID,
  purpose_code VARCHAR(100),
  scopes TEXT[] NOT NULL DEFAULT '{}',
  fields TEXT[] NOT NULL DEFAULT '{}',
  outcome VARCHAR(16) NOT NULL CHECK (outcome IN ('allowed','denied','error')),
  reason_code VARCHAR(80) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (array_position(scopes, NULL) IS NULL AND array_position(fields, NULL) IS NULL)
);

CREATE INDEX data_access_events_time_idx ON getafe_pass.data_access_events(created_at DESC);
CREATE INDEX data_access_events_resident_time_idx ON getafe_pass.data_access_events(resident_id, created_at DESC) WHERE resident_id IS NOT NULL;

CREATE TABLE getafe_pass.audit_events (
  id UUID PRIMARY KEY,
  actor_issuer TEXT,
  actor_subject VARCHAR(255),
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(80) NOT NULL,
  target_id UUID,
  reason VARCHAR(500),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  request_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE FUNCTION getafe_pass.reject_audit_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Getafe Pass audit rows are append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER data_access_events_append_only
  BEFORE UPDATE OR DELETE ON getafe_pass.data_access_events
  FOR EACH ROW EXECUTE FUNCTION getafe_pass.reject_audit_mutation();
CREATE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON getafe_pass.audit_events
  FOR EACH ROW EXECUTE FUNCTION getafe_pass.reject_audit_mutation();
CREATE TRIGGER data_access_events_no_truncate
  BEFORE TRUNCATE ON getafe_pass.data_access_events
  FOR EACH STATEMENT EXECUTE FUNCTION getafe_pass.reject_audit_mutation();
CREATE TRIGGER audit_events_no_truncate
  BEFORE TRUNCATE ON getafe_pass.audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION getafe_pass.reject_audit_mutation();

REVOKE ALL ON ALL TABLES IN SCHEMA getafe_pass FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA getafe_pass FROM PUBLIC;
REVOKE ALL ON FUNCTION getafe_pass.reject_audit_mutation() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA getafe_pass FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA getafe_pass FROM authenticated';
  END IF;
END;
$$;

COMMIT;
