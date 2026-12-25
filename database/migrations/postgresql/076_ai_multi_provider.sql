-- Multi-provider AI management (OpenAI, Anthropic, Vercel AI Gateway).
--
-- Extends the AI tables from 052 instead of replacing them:
--   * ai_providers holds one row per provider: enabled state, health, the
--     default model, the models an administrator approved, and optional
--     per-model price overrides. API keys are NOT stored here; they stay in
--     the encrypted application settings (ai.openaiApiKey, ai.anthropicApiKey,
--     ai.vercelAiGatewayApiKey) or deployment environment variables.
--   * ai_modules.provider assigns a provider to a module (NULL = the global
--     default provider in ai_settings.default_provider).
--   * ai_usage_events.provider / cost_source record which provider served a
--     request and whether estimated_cost_usd is an estimate or absent.
--
-- Existing OpenAI configuration is preserved: the OpenAI row copies the legacy
-- ai_provider_config status and the current default model, and stays enabled
-- so modules keep working exactly as before. ai_provider_config is kept for
-- backward compatibility.
--
-- Rollback (manual, only if this release is reverted):
--   DROP TABLE IF EXISTS ai_providers;
--   ALTER TABLE ai_modules DROP COLUMN IF EXISTS provider;
--   DROP INDEX IF EXISTS ai_usage_events_provider_idx;
--   ALTER TABLE ai_usage_events DROP COLUMN IF EXISTS cost_source, DROP COLUMN IF EXISTS provider;
-- The previous release ignores these objects, so reverting the code alone is safe.

CREATE TABLE IF NOT EXISTS ai_providers (
  provider_key TEXT PRIMARY KEY CHECK (provider_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'not_configured' CHECK (status IN ('not_configured','configured','connected','degraded','unavailable')),
  status_detail TEXT,
  default_model TEXT,
  selected_models JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(selected_models) = 'array'),
  model_pricing JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(model_pricing) = 'object'),
  last_success_at TIMESTAMPTZ,
  last_failure_at TIMESTAMPTZ,
  last_error TEXT,
  last_latency_ms INTEGER,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO ai_providers (provider_key, enabled, status, status_detail, default_model, last_success_at, last_failure_at)
SELECT 'openai', TRUE,
  CASE WHEN c.status IN ('not_configured','configured','connected','degraded','unavailable') THEN c.status ELSE 'not_configured' END,
  c.status_detail, s.default_model, c.last_success_at, c.last_failure_at
FROM (SELECT 1) seed
LEFT JOIN ai_provider_config c ON c.id = 1
LEFT JOIN ai_settings s ON s.id = 1
ON CONFLICT (provider_key) DO NOTHING;

INSERT INTO ai_providers (provider_key) VALUES ('anthropic'), ('vercel_gateway')
ON CONFLICT (provider_key) DO NOTHING;

ALTER TABLE ai_modules ADD COLUMN IF NOT EXISTS provider TEXT;
ALTER TABLE ai_usage_events ADD COLUMN IF NOT EXISTS provider TEXT;
ALTER TABLE ai_usage_events ADD COLUMN IF NOT EXISTS cost_source TEXT NOT NULL DEFAULT 'none';
UPDATE ai_usage_events SET provider = 'openai' WHERE provider IS NULL;
CREATE INDEX IF NOT EXISTS ai_usage_events_provider_idx ON ai_usage_events (provider, created_at DESC);

ALTER TABLE ai_providers ENABLE ROW LEVEL SECURITY;

-- Provider configuration is server-only: no client role may read it.
DO $ai_providers_security$
DECLARE role_name TEXT; backend_role TEXT;
BEGIN
  IF to_regclass('public.getafe_database_identity') IS NOT NULL THEN
    SELECT 'getafe_app_' || left(replace(id::text,'-',''),10) INTO backend_role
    FROM public.getafe_database_identity WHERE singleton=TRUE;
  END IF;
  EXECUTE 'REVOKE ALL ON TABLE ai_providers FROM PUBLIC';
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE ai_providers FROM %I',role_name);
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=backend_role) THEN
    EXECUTE 'DROP POLICY IF EXISTS getafe_backend ON public.ai_providers';
    EXECUTE format('CREATE POLICY getafe_backend ON public.ai_providers TO %I USING (TRUE) WITH CHECK (TRUE)',backend_role);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.ai_providers TO %I',backend_role);
  END IF;
END
$ai_providers_security$;
