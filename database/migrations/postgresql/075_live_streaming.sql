CREATE TABLE IF NOT EXISTS streaming_group_types (
  id TEXT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  slug VARCHAR(140) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  system_type BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS streaming_group_type_permissions (
  group_type_id TEXT NOT NULL REFERENCES streaming_group_types(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES auth_permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT,
  PRIMARY KEY (group_type_id, permission_id)
);

CREATE TABLE IF NOT EXISTS streaming_group_profiles (
  group_id TEXT PRIMARY KEY REFERENCES auth_groups(id) ON DELETE CASCADE,
  group_type_id TEXT NOT NULL REFERENCES streaming_group_types(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS streaming_user_permissions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES auth_permissions(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (user_id, permission_id)
);

CREATE TABLE IF NOT EXISTS streaming_teams (
  id TEXT PRIMARY KEY,
  name VARCHAR(160) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  group_id TEXT NOT NULL UNIQUE REFERENCES auth_groups(id) ON DELETE RESTRICT,
  leader_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS streaming_team_members (
  team_id TEXT NOT NULL REFERENCES streaming_teams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_title VARCHAR(100) NOT NULL DEFAULT '',
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS streaming_categories (
  id TEXT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  slug VARCHAR(140) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS streaming_configurations (
  id TEXT PRIMARY KEY DEFAULT 'municipal',
  configuration_name VARCHAR(160) NOT NULL DEFAULT 'Municipal Cloudflare Stream',
  cloudflare_live_input_id VARCHAR(64),
  customer_code VARCHAR(64),
  credential_mode TEXT NOT NULL DEFAULT 'persistent' CHECK (credential_mode IN ('persistent','event','both')),
  recording_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  allow_event_credentials BOOLEAN NOT NULL DEFAULT FALSE,
  default_visibility TEXT NOT NULL DEFAULT 'private' CHECK (default_visibility IN ('public','unlisted','private')),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (id = 'municipal')
);

CREATE TABLE IF NOT EXISTS streaming_broadcasts (
  id TEXT PRIMARY KEY,
  title VARCHAR(240) NOT NULL,
  slug VARCHAR(280) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  category_id TEXT REFERENCES streaming_categories(id) ON DELETE SET NULL,
  team_id TEXT REFERENCES streaming_teams(id) ON DELETE SET NULL,
  live_input_id VARCHAR(64),
  playback_id VARCHAR(64),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','preparing','live','interrupted','processing','archived','cancelled','failed')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public','unlisted','private')),
  publication_status TEXT NOT NULL DEFAULT 'unpublished' CHECK (publication_status IN ('unpublished','published')),
  scheduled_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  recording_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  published_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (publication_status <> 'published' OR visibility <> 'private')
);

CREATE TABLE IF NOT EXISTS streaming_credentials (
  id TEXT PRIMARY KEY,
  broadcast_id TEXT REFERENCES streaming_broadcasts(id) ON DELETE CASCADE,
  live_input_id VARCHAR(64) NOT NULL UNIQUE,
  credential_type TEXT NOT NULL CHECK (credential_type IN ('persistent','event')),
  rtmps_url TEXT NOT NULL,
  stream_key_envelope JSONB NOT NULL,
  key_rotated_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((credential_type = 'persistent' AND broadcast_id IS NULL) OR (credential_type = 'event' AND broadcast_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS streaming_recordings (
  id TEXT PRIMARY KEY,
  broadcast_id TEXT NOT NULL REFERENCES streaming_broadcasts(id) ON DELETE CASCADE,
  cloudflare_video_id VARCHAR(64) NOT NULL UNIQUE,
  playback_id VARCHAR(64),
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','ready','error','deleted')),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  recorded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS streaming_activity_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  resource_type VARCHAR(80) NOT NULL,
  resource_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS streaming_webhook_events (
  id TEXT PRIMARY KEY,
  event_hash CHAR(64) NOT NULL UNIQUE,
  event_type VARCHAR(80) NOT NULL,
  live_input_id VARCHAR(64),
  video_id VARCHAR(64),
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO streaming_categories(id,name,slug,description) VALUES
  ('sangguniang-bayan','Sangguniang Bayan Sessions','sangguniang-bayan','Official municipal council sessions.'),
  ('government-events','Municipal Government Events','government-events','Municipal programs and government events.'),
  ('public-announcements','Public Announcements','public-announcements','Official announcements for residents.'),
  ('emergency-broadcasts','Emergency Broadcasts','emergency-broadcasts','Authorized emergency information.'),
  ('public-consultations','Public Consultations','public-consultations','Public consultations and hearings.'),
  ('other-activities','Other Municipal Activities','other-municipal-activities','Other official municipal broadcasts.')
ON CONFLICT (id) DO NOTHING;

INSERT INTO streaming_group_types(id,name,slug,description,system_type) VALUES
  ('streaming-operations','Streaming Operations','streaming-operations','Manage municipal streaming operations, teams, broadcasts and approved settings.',TRUE),
  ('streaming-operator','Streaming Operator','streaming-operator','Operate OBS, retrieve authorized credentials and manage assigned broadcasts.',TRUE),
  ('broadcast-producer','Broadcast Producer','broadcast-producer','Schedule broadcasts, maintain descriptions and coordinate publication.',TRUE),
  ('video-records','Video Records Officer','video-records','Manage recordings, archive metadata and publication status.',TRUE),
  ('emergency-broadcaster','Emergency Broadcaster','emergency-broadcaster','Manage authorized emergency broadcasts and procedures.',TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth_permissions(id,category,label,description,sensitive) VALUES
  ('streaming.dashboard.view','Live Streaming','View streaming dashboard','Open the municipal streaming workspace.',FALSE),
  ('streaming.broadcasts.view','Live Streaming','View broadcasts','View authorized broadcast records and status.',FALSE),
  ('streaming.broadcasts.create','Live Streaming','Create broadcasts','Create municipal broadcast schedules and records.',FALSE),
  ('streaming.broadcasts.update','Live Streaming','Edit broadcasts','Edit authorized broadcast details and schedules.',FALSE),
  ('streaming.broadcasts.operate','Live Streaming','Operate broadcasts','Manage operational broadcast state and event inputs.',FALSE),
  ('streaming.broadcasts.publish','Live Streaming','Publish broadcasts','Make an approved broadcast available to the public.',FALSE),
  ('streaming.schedule.view','Live Streaming','View streaming schedule','View authorized municipal broadcasts.',FALSE),
  ('streaming.schedule.manage','Live Streaming','Manage streaming schedule','Create and coordinate municipal schedules.',FALSE),
  ('streaming.teams.manage','Live Streaming','Manage streaming teams','Create teams and assign municipal employees.',FALSE),
  ('streaming.groups.manage','Live Streaming','Manage streaming groups','Manage streaming groups and group types.',FALSE),
  ('streaming.permissions.manage','Live Streaming','Manage streaming permissions','Create and assign streaming permissions.',TRUE),
  ('streaming.config.manage','Live Streaming','Manage Cloudflare configuration','Manage approved Cloudflare Stream settings.',TRUE),
  ('streaming.credentials.view','Live Streaming','View OBS credentials','Retrieve authorized RTMPS stream credentials.',TRUE),
  ('streaming.credentials.create_event','Live Streaming','Create event credentials','Create event-scoped Cloudflare Live Inputs.',TRUE),
  ('streaming.credentials.rotate','Live Streaming','Rotate OBS credentials','Revoke and rotate Cloudflare stream keys.',TRUE),
  ('streaming.archives.manage','Live Streaming','Manage video archives','Review and publish authorized recordings.',FALSE),
  ('streaming.analytics.view','Live Streaming','View streaming analytics','Review broadcast and viewer analytics.',FALSE),
  ('streaming.activity.view','Live Streaming','View streaming activity','Review streaming administration events.',TRUE),
  ('streaming.emergency.manage','Live Streaming','Manage emergency broadcasts','Manage authorized emergency procedures.',TRUE)
ON CONFLICT (id) DO UPDATE SET category=EXCLUDED.category,label=EXCLUDED.label,description=EXCLUDED.description,sensitive=EXCLUDED.sensitive;

INSERT INTO streaming_group_type_permissions(group_type_id,permission_id) VALUES
  ('streaming-operations','streaming.dashboard.view'),('streaming-operations','streaming.broadcasts.view'),('streaming-operations','streaming.broadcasts.create'),('streaming-operations','streaming.broadcasts.update'),('streaming-operations','streaming.broadcasts.publish'),('streaming-operations','streaming.teams.manage'),('streaming-operations','streaming.groups.manage'),('streaming-operations','streaming.permissions.manage'),('streaming-operations','streaming.config.manage'),('streaming-operations','streaming.analytics.view'),('streaming-operations','streaming.activity.view'),('streaming-operations','streaming.archives.manage'),
  ('streaming-operator','streaming.dashboard.view'),('streaming-operator','streaming.broadcasts.view'),('streaming-operator','streaming.broadcasts.operate'),('streaming-operator','streaming.credentials.view'),('streaming-operator','streaming.schedule.view'),
  ('broadcast-producer','streaming.dashboard.view'),('broadcast-producer','streaming.broadcasts.view'),('broadcast-producer','streaming.broadcasts.create'),('broadcast-producer','streaming.broadcasts.update'),('broadcast-producer','streaming.schedule.view'),('broadcast-producer','streaming.schedule.manage'),
  ('video-records','streaming.dashboard.view'),('video-records','streaming.broadcasts.view'),('video-records','streaming.archives.manage'),
  ('emergency-broadcaster','streaming.dashboard.view'),('emergency-broadcaster','streaming.broadcasts.view'),('emergency-broadcaster','streaming.broadcasts.create'),('emergency-broadcaster','streaming.broadcasts.operate'),('emergency-broadcaster','streaming.broadcasts.publish'),('emergency-broadcaster','streaming.emergency.manage')
ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS streaming_broadcasts_public_schedule_idx ON streaming_broadcasts (scheduled_at) WHERE publication_status='published' AND visibility='public';
CREATE INDEX IF NOT EXISTS streaming_broadcasts_team_schedule_idx ON streaming_broadcasts (team_id,scheduled_at DESC);
CREATE INDEX IF NOT EXISTS streaming_broadcasts_status_idx ON streaming_broadcasts (status,updated_at DESC);
CREATE INDEX IF NOT EXISTS streaming_team_members_user_idx ON streaming_team_members (user_id,team_id);
CREATE INDEX IF NOT EXISTS streaming_activity_created_idx ON streaming_activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS streaming_recordings_broadcast_idx ON streaming_recordings (broadcast_id,created_at DESC);
CREATE INDEX IF NOT EXISTS streaming_webhook_input_idx ON streaming_webhook_events (live_input_id,received_at DESC);

-- Public database clients can select only published public broadcasts. All
-- management/credential/activity tables have RLS enabled and no client policy.
ALTER TABLE streaming_broadcasts ENABLE ROW LEVEL SECURITY;

ALTER TABLE streaming_group_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_group_type_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_group_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_user_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE streaming_webhook_events ENABLE ROW LEVEL SECURITY;

DO $streaming_public_policy$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    EXECUTE 'DROP POLICY IF EXISTS streaming_broadcasts_public_read ON public.streaming_broadcasts';
    EXECUTE 'CREATE POLICY streaming_broadcasts_public_read ON public.streaming_broadcasts FOR SELECT TO anon,authenticated USING (publication_status=''published'' AND visibility=''public'')';
  END IF;
END
$streaming_public_policy$;

DO $streaming_security$
DECLARE table_name TEXT; role_name TEXT; backend_role TEXT;
BEGIN
  IF to_regclass('public.getafe_database_identity') IS NOT NULL THEN
    SELECT 'getafe_app_' || left(replace(id::text,'-',''),10) INTO backend_role
    FROM public.getafe_database_identity WHERE singleton=TRUE;
  END IF;
  FOREACH table_name IN ARRAY ARRAY[
    'streaming_group_types','streaming_group_type_permissions','streaming_group_profiles',
    'streaming_user_permissions','streaming_teams','streaming_team_members',
    'streaming_categories','streaming_configurations','streaming_broadcasts',
    'streaming_credentials','streaming_recordings','streaming_activity_logs','streaming_webhook_events'
  ] LOOP
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC',table_name);
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE %I FROM %I',table_name,role_name);
      END IF;
    END LOOP;
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=backend_role) THEN
      EXECUTE format('CREATE POLICY getafe_backend ON public.%I TO %I USING (TRUE) WITH CHECK (TRUE)',table_name,backend_role);
      IF table_name IN ('streaming_activity_logs','streaming_webhook_events') THEN
        EXECUTE format('GRANT SELECT,INSERT ON public.%I TO %I',table_name,backend_role);
      ELSE
        EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO %I',table_name,backend_role);
      END IF;
    END IF;
  END LOOP;
END
$streaming_security$;
