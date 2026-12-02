INSERT INTO ai_modules (module_key, enabled, configuration)
VALUES ('barangay_geographic_analysis', FALSE, '{}'::jsonb)
ON CONFLICT (module_key) DO NOTHING;