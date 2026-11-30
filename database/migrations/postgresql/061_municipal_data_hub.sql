-- Centralized, provenance-aware municipal geography and data governance.
-- Existing barangay profiles and media stay in their current CMS records.

ALTER TABLE psgc_barangay_reference
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE psgc_sync_state
  ADD COLUMN IF NOT EXISTS source_url TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_etag TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_last_modified TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_checksum TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS geo_data_sources (
  source_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('government', 'municipality', 'institutional', 'open_data', 'community', 'reference')),
  source_url TEXT NOT NULL DEFAULT '',
  authority_rank SMALLINT NOT NULL DEFAULT 50 CHECK (authority_rank BETWEEN 1 AND 100),
  supported_categories JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(supported_categories) = 'array'),
  license_name TEXT NOT NULL DEFAULT '',
  license_url TEXT NOT NULL DEFAULT '',
  reuse_policy TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reference_only BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS geo_entities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('region','province','city','municipality','barangay','district','sub_municipality','facility','landmark')),
  official_code TEXT,
  correspondence_code TEXT,
  parent_id UUID REFERENCES geo_entities(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 180),
  slug TEXT NOT NULL CHECK (length(btrim(slug)) BETWEEN 1 AND 200),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','renamed','discontinued','historical','unverified')),
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  coordinates_source TEXT NOT NULL DEFAULT '',
  properties JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(properties) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS geo_entities_active_code_idx ON geo_entities(official_code) WHERE official_code IS NOT NULL AND status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS geo_entities_barangay_correspondence_idx ON geo_entities(correspondence_code) WHERE entity_type = 'barangay' AND correspondence_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS geo_entities_parent_name_idx ON geo_entities(parent_id, name);
CREATE INDEX IF NOT EXISTS geo_entities_type_status_idx ON geo_entities(entity_type, status);

CREATE TABLE IF NOT EXISTS geo_entity_relationships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_entity_id UUID NOT NULL REFERENCES geo_entities(id) ON DELETE CASCADE,
  to_entity_id UUID NOT NULL REFERENCES geo_entities(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL CHECK (relationship_type IN ('contains','neighbor_of','located_in','serves','historical_successor','historical_predecessor','related_to')),
  source_key TEXT REFERENCES geo_data_sources(source_key) ON DELETE SET NULL,
  source_url TEXT NOT NULL DEFAULT '',
  source_version TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','published','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (from_entity_id <> to_entity_id),
  UNIQUE(from_entity_id,to_entity_id,relationship_type,source_key,source_version)
);
CREATE INDEX IF NOT EXISTS geo_entity_relationships_public_idx ON geo_entity_relationships(from_entity_id,relationship_type) WHERE status='published';

-- Geometry is stored as validated GeoJSON while PostGIS is unavailable in the
-- linked Supabase project. This preserves provenance without pretending that
-- PostGIS spatial indexing or queries are active.
CREATE TABLE IF NOT EXISTS geo_place_geometries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES geo_entities(id) ON DELETE RESTRICT,
  geometry_type TEXT NOT NULL CHECK (geometry_type IN ('Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon')),
  geojson JSONB NOT NULL CHECK (jsonb_typeof(geojson)='object'),
  source_key TEXT NOT NULL REFERENCES geo_data_sources(source_key) ON DELETE RESTRICT,
  source_url TEXT NOT NULL DEFAULT '',
  source_version TEXT NOT NULL DEFAULT '',
  license_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','published','rejected','superseded')),
  verified_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  published_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(entity_id,source_key,source_version)
);
CREATE INDEX IF NOT EXISTS geo_place_geometries_public_idx ON geo_place_geometries(entity_id,geometry_type) WHERE status='published';

CREATE TABLE IF NOT EXISTS geo_entity_aliases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES geo_entities(id) ON DELETE CASCADE,
  alias TEXT NOT NULL CHECK (length(btrim(alias)) BETWEEN 1 AND 180),
  alias_type TEXT NOT NULL DEFAULT 'alternate' CHECK (alias_type IN ('alternate','historical','spelling','local')),
  source_key TEXT REFERENCES geo_data_sources(source_key) ON DELETE SET NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(entity_id, alias)
);
CREATE INDEX IF NOT EXISTS geo_entity_aliases_alias_idx ON geo_entity_aliases(lower(alias));

CREATE TABLE IF NOT EXISTS geo_entity_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES geo_entities(id) ON DELETE RESTRICT,
  official_code TEXT,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  effective_from DATE,
  effective_to DATE,
  source_key TEXT REFERENCES geo_data_sources(source_key) ON DELETE SET NULL,
  source_version TEXT NOT NULL DEFAULT '',
  source_record_id TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS geo_entity_history_entity_date_idx ON geo_entity_history(entity_id, effective_from DESC);

CREATE TABLE IF NOT EXISTS geo_source_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key TEXT NOT NULL REFERENCES geo_data_sources(source_key) ON DELETE RESTRICT,
  version TEXT NOT NULL,
  source_url TEXT NOT NULL,
  published_at DATE,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  checksum_sha256 TEXT NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0 CHECK (record_count >= 0),
  license_name TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  UNIQUE(source_key, version, checksum_sha256)
);

CREATE TABLE IF NOT EXISTS geo_import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key TEXT NOT NULL REFERENCES geo_data_sources(source_key) ON DELETE RESTRICT,
  operation TEXT NOT NULL CHECK (operation IN ('sync','upload','reconcile','osm_refresh')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','preview','succeeded','failed','cancelled')),
  requested_version TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  checksum_sha256 TEXT NOT NULL DEFAULT '',
  total_records INTEGER NOT NULL DEFAULT 0 CHECK (total_records >= 0),
  accepted_records INTEGER NOT NULL DEFAULT 0 CHECK (accepted_records >= 0),
  rejected_records INTEGER NOT NULL DEFAULT 0 CHECK (rejected_records >= 0),
  conflict_count INTEGER NOT NULL DEFAULT 0 CHECK (conflict_count >= 0),
  cursor JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_code TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  requested_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS geo_import_jobs_source_created_idx ON geo_import_jobs(source_key, created_at DESC);
CREATE INDEX IF NOT EXISTS geo_import_jobs_active_idx ON geo_import_jobs(created_at) WHERE status IN ('queued','running');

CREATE TABLE IF NOT EXISTS geo_import_errors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES geo_import_jobs(id) ON DELETE CASCADE,
  source_identifier TEXT NOT NULL DEFAULT '',
  error_code TEXT NOT NULL DEFAULT 'validation_error',
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 1000),
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS geo_import_errors_job_idx ON geo_import_errors(job_id,created_at);

CREATE TABLE IF NOT EXISTS geo_source_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES geo_import_jobs(id) ON DELETE CASCADE,
  source_key TEXT NOT NULL REFERENCES geo_data_sources(source_key) ON DELETE RESTRICT,
  source_identifier TEXT NOT NULL,
  official_code TEXT NOT NULL DEFAULT '',
  correspondence_code TEXT NOT NULL DEFAULT '',
  entity_id UUID REFERENCES geo_entities(id) ON DELETE SET NULL,
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  payload_checksum TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(job_id, source_identifier)
);
CREATE INDEX IF NOT EXISTS geo_source_records_entity_idx ON geo_source_records(entity_id, imported_at DESC);
CREATE INDEX IF NOT EXISTS geo_source_records_code_idx ON geo_source_records(source_key, official_code);

CREATE TABLE IF NOT EXISTS geo_data_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES geo_entities(id) ON DELETE RESTRICT,
  field_key TEXT NOT NULL CHECK (field_key ~ '^[a-z][a-z0-9_.-]{0,99}$'),
  value JSONB NOT NULL,
  source_key TEXT NOT NULL REFERENCES geo_data_sources(source_key) ON DELETE RESTRICT,
  source_identifier TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  source_version TEXT NOT NULL DEFAULT '',
  reference_period TEXT NOT NULL DEFAULT '',
  published_on DATE,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  license_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','published','rejected','superseded')),
  verified_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  published_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS geo_data_observations_public_idx ON geo_data_observations(entity_id, field_key, reference_period) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS geo_data_observations_source_idx ON geo_data_observations(source_key, source_version, retrieved_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS geo_data_observations_dedupe_idx ON geo_data_observations(entity_id, field_key, source_key, source_version, reference_period);

CREATE TABLE IF NOT EXISTS geo_verification_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES geo_entities(id) ON DELETE RESTRICT,
  observation_id UUID REFERENCES geo_data_observations(id) ON DELETE SET NULL,
  reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  decision TEXT NOT NULL CHECK (decision IN ('verified','rejected','needs_information','conflict')),
  method TEXT NOT NULL DEFAULT 'document_review',
  note TEXT NOT NULL DEFAULT '',
  evidence_urls JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_urls)='array'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS geo_verification_entity_idx ON geo_verification_records(entity_id,created_at DESC);

CREATE TABLE IF NOT EXISTS geo_data_conflicts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES geo_entities(id) ON DELETE RESTRICT,
  field_key TEXT NOT NULL,
  existing_observation_id UUID REFERENCES geo_data_observations(id) ON DELETE SET NULL,
  incoming_observation_id UUID REFERENCES geo_data_observations(id) ON DELETE SET NULL,
  existing_value JSONB NOT NULL,
  incoming_value JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved_existing','resolved_incoming','resolved_custom','dismissed')),
  resolution_note TEXT NOT NULL DEFAULT '',
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS geo_data_conflicts_open_idx ON geo_data_conflicts(created_at DESC) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS geo_community_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL CHECK (category IN ('geographic_correction','barangay_information','facility','landmark','coordinate','history','contact','photo','accessibility','duplicate','dataset_improvement','other')),
  entity_id UUID REFERENCES geo_entities(id) ON DELETE SET NULL,
  proposed_data JSONB NOT NULL CHECK (jsonb_typeof(proposed_data) = 'object'),
  explanation TEXT NOT NULL CHECK (length(btrim(explanation)) BETWEEN 10 AND 5000),
  source_urls JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(source_urls) = 'array'),
  evidence_url TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  contributor_name TEXT NOT NULL DEFAULT '',
  contributor_email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','pending_review','under_review','additional_information_required','verified','approved','published','rejected','duplicate','archived')),
  assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX IF NOT EXISTS geo_community_submissions_queue_idx ON geo_community_submissions(status, created_at DESC);
ALTER TABLE geo_data_conflicts ADD COLUMN IF NOT EXISTS incoming_submission_id UUID REFERENCES geo_community_submissions(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS geo_data_conflicts_submission_open_idx ON geo_data_conflicts(entity_id,field_key,incoming_submission_id)
  WHERE status='open' AND incoming_submission_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS geo_submission_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES geo_community_submissions(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN ('assign','request_information','verify','approve','publish','reject','duplicate','archive','restore','conflict_detected')),
  previous_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS geo_submission_reviews_history_idx ON geo_submission_reviews(submission_id, created_at DESC);

CREATE TABLE IF NOT EXISTS geo_data_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id UUID NOT NULL REFERENCES geo_entities(id) ON DELETE RESTRICT,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  before_data JSONB,
  after_data JSONB,
  source_key TEXT REFERENCES geo_data_sources(source_key) ON DELETE SET NULL,
  source_version TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS geo_data_revisions_entity_history_idx ON geo_data_revisions(entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS geo_data_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS geo_data_audit_logs_history_idx ON geo_data_audit_logs(created_at DESC);

INSERT INTO geo_data_sources (source_key,name,source_type,source_url,authority_rank,supported_categories,license_name,license_url,reuse_policy,enabled,reference_only)
VALUES
  ('psa_psgc','Philippine Statistics Authority — PSGC','government','https://psa.gov.ph/classification/psgc',1,'["geographic_classification","official_codes","hierarchy","population"]','PSA publication terms (verify for each dataset)','https://psa.gov.ph/terms-of-use','Use the current official PSA release and show attribution; verify the individual publication terms.',TRUE,FALSE),
  ('getafe_municipality','Municipality of Getafe records','municipality','https://better-getafe.vercel.app',2,'["officials","municipal_profiles","facilities","programs"]','Municipal authorization required','', 'Publish only records approved by an authorized municipal administrator.',TRUE,FALSE),
  ('osm','OpenStreetMap','open_data','https://www.openstreetmap.org',5,'["roads","facilities","landmarks","coordinates","boundaries"]','Open Database License 1.0','https://www.openstreetmap.org/copyright','Map tiles may be displayed with attribution; geographic data ingestion remains disabled until an approved, bounded data extract and policy are configured.',FALSE,FALSE),
  ('philatlas_reference','PhilAtlas (reference links only)','reference','https://www.philatlas.com/visayas/r07/bohol/getafe.html',4,'["geographic_profiles","demographic_reference","geography_reference"]','All rights reserved','https://www.philatlas.com/terms-of-use.html','Do not copy, scrape, store, or redistribute PhilAtlas content; link to relevant pages only.',FALSE,TRUE),
  ('community_contribution','Verified community contribution','community','',6,'["corrections","facilities","landmarks","history","accessibility"]','Contributor permission required','', 'Never publish until an authorized municipal reviewer approves the contribution.',FALSE,FALSE)
ON CONFLICT (source_key) DO UPDATE SET name=EXCLUDED.name,source_type=EXCLUDED.source_type,source_url=EXCLUDED.source_url,
  authority_rank=EXCLUDED.authority_rank,supported_categories=EXCLUDED.supported_categories,license_name=EXCLUDED.license_name,
  license_url=EXCLUDED.license_url,reuse_policy=EXCLUDED.reuse_policy,reference_only=EXCLUDED.reference_only,updated_at=CURRENT_TIMESTAMP;

INSERT INTO geo_entities (id,entity_type,official_code,correspondence_code,parent_id,name,slug,properties)
VALUES ('07000000-0000-4000-8000-000000000000','region','0700000000','07',NULL,'Central Visayas','central-visayas','{"sourceKey":"psa_psgc"}'::jsonb)
ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,slug=EXCLUDED.slug,properties=EXCLUDED.properties,updated_at=CURRENT_TIMESTAMP;

INSERT INTO geo_entities (id,entity_type,official_code,correspondence_code,parent_id,name,slug,properties)
VALUES ('07120000-0000-4000-8000-000000000000','province','0712000000','0712','07000000-0000-4000-8000-000000000000','Bohol','bohol','{"sourceKey":"psa_psgc"}'::jsonb)
ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,slug=EXCLUDED.slug,parent_id=EXCLUDED.parent_id,properties=EXCLUDED.properties,updated_at=CURRENT_TIMESTAMP;

INSERT INTO geo_entities (id,entity_type,official_code,correspondence_code,parent_id,name,slug,properties)
VALUES ('07012260-0000-4000-8000-000000000000','municipality','0701226000','071226000','07120000-0000-4000-8000-000000000000','Getafe','getafe','{"province":"Bohol","region":"Central Visayas","sourceKey":"psa_psgc"}'::jsonb)
ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,slug=EXCLUDED.slug,properties=EXCLUDED.properties,updated_at=CURRENT_TIMESTAMP;

INSERT INTO geo_entities (entity_type,official_code,correspondence_code,parent_id,name,slug,properties)
SELECT 'barangay', reference.psgc_code, reference.correspondence_code,
       '07012260-0000-4000-8000-000000000000'::uuid, reference.area_name,
       trim(both '-' from regexp_replace(lower(reference.area_name), '[^a-z0-9]+', '-', 'g')),
       jsonb_build_object('urbanRural',reference.urban_rural,'oldName',reference.old_name,'sourceVersion',reference.source_version)
FROM psgc_barangay_reference reference
WHERE reference.municipality_code='0701226000' AND reference.active
ON CONFLICT (official_code) WHERE official_code IS NOT NULL AND status='active'
DO UPDATE SET name=EXCLUDED.name,slug=EXCLUDED.slug,correspondence_code=EXCLUDED.correspondence_code,
  parent_id=EXCLUDED.parent_id,properties=geo_entities.properties || EXCLUDED.properties,updated_at=CURRENT_TIMESTAMP;

INSERT INTO geo_entity_aliases(entity_id,alias,alias_type,source_key,verified)
SELECT entity.id,reference.old_name,'historical','psa_psgc',TRUE
FROM psgc_barangay_reference reference JOIN geo_entities entity ON entity.official_code=reference.psgc_code AND entity.entity_type='barangay'
WHERE reference.municipality_code='0701226000' AND reference.active AND btrim(COALESCE(reference.old_name,''))<>''
  AND lower(btrim(reference.old_name))<>lower(btrim(reference.area_name))
ON CONFLICT(entity_id,alias) DO UPDATE SET alias_type='historical',source_key='psa_psgc',verified=TRUE;

INSERT INTO geo_data_observations (entity_id,field_key,value,source_key,source_identifier,source_url,source_version,reference_period,license_name,status,published_at)
SELECT entity.id,'population',population.value,'psa_psgc',reference.psgc_code,
       'https://psa.gov.ph/classification/psgc',population.value->>'year',population.value->>'year',
       'PSA publication terms (verify for each dataset)','published',CURRENT_TIMESTAMP
FROM psgc_barangay_reference reference
JOIN geo_entities entity ON entity.official_code=reference.psgc_code AND entity.entity_type='barangay'
CROSS JOIN LATERAL jsonb_array_elements(reference.population_data) population(value)
WHERE reference.municipality_code='0701226000' AND reference.active
  AND population.value->>'year' ~ '^\d{4}$'
  AND population.value->>'population' ~ '^\d+$'
ON CONFLICT (entity_id,field_key,source_key,source_version,reference_period)
DO UPDATE SET value=EXCLUDED.value,source_url=EXCLUDED.source_url,status='published',published_at=COALESCE(geo_data_observations.published_at,CURRENT_TIMESTAMP);

-- Index only active geographic entities and observations explicitly published
-- through this hub. The AI source remains subject to the existing global AI
-- switches and standard source approval checks.
INSERT INTO ai_knowledge_sources (source_key,label,description,source_module,enabled,approved,visibility)
VALUES ('geo_municipal_data','Published Municipal Geographic Data','Active Getafe geographic records and published, source-attributed observations.','municipal_data',TRUE,TRUE,'public')
ON CONFLICT (source_key) DO NOTHING;
SELECT ai_knowledge_enqueue('geo_municipal_data','*');

CREATE OR REPLACE FUNCTION ai_knowledge_geo_entity_changed() RETURNS TRIGGER AS $$
DECLARE target_id TEXT;
BEGIN
  target_id := CASE WHEN TG_OP='DELETE' THEN OLD.id::text ELSE NEW.id::text END;
  DELETE FROM ai_knowledge_documents WHERE source_key='geo_municipal_data' AND source_record_id=target_id;
  PERFORM ai_knowledge_enqueue('geo_municipal_data',target_id);
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ai_knowledge_geo_entities_changed ON geo_entities;
CREATE TRIGGER ai_knowledge_geo_entities_changed AFTER INSERT OR UPDATE OR DELETE ON geo_entities
FOR EACH ROW EXECUTE FUNCTION ai_knowledge_geo_entity_changed();

CREATE OR REPLACE FUNCTION ai_knowledge_geo_observation_changed() RETURNS TRIGGER AS $$
DECLARE target_id TEXT;
BEGIN
  target_id := CASE WHEN TG_OP='DELETE' THEN OLD.entity_id::text ELSE NEW.entity_id::text END;
  DELETE FROM ai_knowledge_documents WHERE source_key='geo_municipal_data' AND source_record_id=target_id;
  PERFORM ai_knowledge_enqueue('geo_municipal_data',target_id);
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ai_knowledge_geo_observations_changed ON geo_data_observations;
CREATE TRIGGER ai_knowledge_geo_observations_changed AFTER INSERT OR UPDATE OR DELETE ON geo_data_observations
FOR EACH ROW EXECUTE FUNCTION ai_knowledge_geo_observation_changed();

-- No browser identity receives direct table access. The application server uses
-- its protected database connection and enforces the existing RBAC checks.
DO $migration$
DECLARE table_name text; role_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['geo_data_sources','geo_entities','geo_entity_relationships','geo_place_geometries','geo_entity_aliases','geo_entity_history','geo_source_versions','geo_import_jobs','geo_import_errors','geo_source_records','geo_data_observations','geo_verification_records','geo_data_conflicts','geo_community_submissions','geo_submission_reviews','geo_data_revisions','geo_data_audit_logs'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',table_name);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC',table_name);
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %I',table_name,role_name);
      END IF;
    END LOOP;
  END LOOP;
END
$migration$;
