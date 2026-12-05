-- Durable opt-in newsletter delivery. Existing confirmed subscribers stay active;
-- unconfirmed records remain pending until they use a valid verification link.
ALTER TABLE newsletter_subscriptions
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmation_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS welcome_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suppressed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suppression_reason TEXT,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'website';

UPDATE newsletter_subscriptions SET status = CASE
  WHEN unsubscribed_at IS NOT NULL THEN 'unsubscribed'
  WHEN confirmed_at IS NOT NULL THEN 'active'
  ELSE 'pending'
END;
UPDATE newsletter_subscriptions SET consent_at = COALESCE(consent_at, created_at) WHERE confirmed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS newsletter_subscriptions_status_created_idx ON newsletter_subscriptions(status, created_at DESC);

CREATE TABLE IF NOT EXISTS newsletter_unsubscribe_tokens (
  token_hash TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL REFERENCES newsletter_subscriptions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS newsletter_unsubscribe_tokens_subscription_idx ON newsletter_unsubscribe_tokens(subscription_id);

ALTER TABLE news ADD COLUMN IF NOT EXISTS send_to_newsletter BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS newsletter_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  require_verification BOOLEAN NOT NULL DEFAULT TRUE,
  send_welcome BOOLEAN NOT NULL DEFAULT TRUE,
  send_announcements BOOLEAN NOT NULL DEFAULT TRUE,
  send_news BOOLEAN NOT NULL DEFAULT TRUE,
  send_events BOOLEAN NOT NULL DEFAULT TRUE,
  send_emergency_advisories BOOLEAN NOT NULL DEFAULT TRUE,
  batch_size INTEGER NOT NULL DEFAULT 40 CHECK (batch_size BETWEEN 1 AND 100),
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO newsletter_settings(id) VALUES(TRUE) ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS newsletter_campaigns (
  id TEXT PRIMARY KEY,
  campaign_type TEXT NOT NULL CHECK (campaign_type IN ('welcome','announcement','news','event','emergency','manual')),
  source_article_id TEXT,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '',
  featured_image TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  scheduled_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('draft','scheduled','queued','sending','sent','failed','cancelled')),
  created_by TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ
);
ALTER TABLE newsletter_campaigns
  ADD COLUMN IF NOT EXISTS fanout_cursor TEXT,
  ADD COLUMN IF NOT EXISTS fanout_complete BOOLEAN NOT NULL DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_campaigns_article_once_idx ON newsletter_campaigns(source_article_id) WHERE source_article_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS newsletter_campaigns_schedule_idx ON newsletter_campaigns(status, scheduled_at);

CREATE TABLE IF NOT EXISTS newsletter_templates (
  template_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  subject_template TEXT NOT NULL,
  heading_template TEXT NOT NULL,
  body_template TEXT NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO newsletter_templates(template_key,label,subject_template,heading_template,body_template) VALUES
  ('confirmation','Subscription confirmation','Confirm your Getafe updates subscription','Confirm your email address','Confirm that you want to receive local news, community events, municipal activities, and public advisories from Getafe. This link expires in 24 hours.'),
  ('welcome','Welcome newsletter','Welcome to Getafe updates','You’re subscribed','You’ll receive municipal news, community events, service updates, and important public advisories from Getafe.'),
  ('announcement','Announcement newsletter','{{title}}','{{title}}','{{excerpt}}'),
  ('news','General news and updates','{{title}}','{{title}}','{{excerpt}}'),
  ('event','Events and municipal activities','{{title}}','{{title}}','{{excerpt}}'),
  ('emergency','Emergency and public advisories','{{title}}','{{title}}','{{excerpt}}'),
  ('unsubscribe','Unsubscription confirmation','You’ve been unsubscribed from Getafe updates','You’re unsubscribed','This email address has been removed from Getafe newsletter delivery.')
ON CONFLICT(template_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS newsletter_deliveries (
  id TEXT PRIMARY KEY,
  campaign_id TEXT REFERENCES newsletter_campaigns(id) ON DELETE SET NULL,
  subscription_id TEXT REFERENCES newsletter_subscriptions(id) ON DELETE SET NULL,
  delivery_kind TEXT NOT NULL CHECK (delivery_kind IN ('confirmation','welcome','unsubscribe','campaign','test')),
  idempotency_key TEXT NOT NULL UNIQUE,
  recipient_email VARCHAR(254) NOT NULL,
  subject TEXT NOT NULL,
  text_body TEXT NOT NULL,
  html_body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','suppressed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_until TIMESTAMPTZ,
  provider_message_id TEXT,
  error_code TEXT,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS newsletter_deliveries_claim_idx ON newsletter_deliveries(status, available_at, queued_at);
CREATE INDEX IF NOT EXISTS newsletter_deliveries_campaign_idx ON newsletter_deliveries(campaign_id, status);

CREATE TABLE IF NOT EXISTS newsletter_audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  event TEXT NOT NULL,
  subscription_id TEXT,
  campaign_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS newsletter_audit_created_idx ON newsletter_audit_log(created_at DESC);

-- Keep public-schema newsletter data available only to the trusted API role.
DO $newsletter_security$
DECLARE
  table_name TEXT;
  role_name TEXT;
  runtime_role TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'newsletter_unsubscribe_tokens',
    'newsletter_settings',
    'newsletter_campaigns',
    'newsletter_templates',
    'newsletter_deliveries',
    'newsletter_audit_log'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC', table_name);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %I', table_name, role_name);
      END IF;
    END LOOP;
  END LOOP;

  SELECT 'getafe_app_' || left(replace(id::text, '-', ''), 10)
    INTO runtime_role
    FROM public.getafe_database_identity
    WHERE singleton = TRUE;

  IF runtime_role IS NOT NULL AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = runtime_role) THEN
    FOREACH table_name IN ARRAY ARRAY[
      'newsletter_unsubscribe_tokens',
      'newsletter_settings',
      'newsletter_campaigns',
      'newsletter_templates',
      'newsletter_deliveries',
      'newsletter_audit_log'
    ] LOOP
      IF table_name = 'newsletter_audit_log' THEN
        EXECUTE format('GRANT SELECT, INSERT ON TABLE public.%I TO %I', table_name, runtime_role);
      ELSE
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO %I', table_name, runtime_role);
      END IF;

      IF EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = table_name AND policyname = 'getafe_backend'
      ) THEN
        EXECUTE format('ALTER POLICY getafe_backend ON public.%I TO %I USING (TRUE) WITH CHECK (TRUE)', table_name, runtime_role);
      ELSE
        EXECUTE format('CREATE POLICY getafe_backend ON public.%I TO %I USING (TRUE) WITH CHECK (TRUE)', table_name, runtime_role);
      END IF;
    END LOOP;
  END IF;
END
$newsletter_security$;

INSERT INTO auth_permissions(id, category, label, description, sensitive)
VALUES (
  'newsletter.manage',
  'Governance',
  'Manage newsletter subscribers and campaigns',
  'Access subscriber personal data and administer newsletter campaigns, settings, and delivery records.',
  TRUE
)
ON CONFLICT(id) DO UPDATE SET
  category = EXCLUDED.category,
  label = EXCLUDED.label,
  description = EXCLUDED.description,
  sensitive = EXCLUDED.sensitive;

INSERT INTO auth_group_permissions(group_id, permission_id, created_at, created_by)
SELECT id, 'newsletter.manage', NOW(), 'system'
FROM auth_groups
WHERE name = 'System_Administrator' AND system_group = TRUE
ON CONFLICT DO NOTHING;
