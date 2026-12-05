ALTER TABLE destinations
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS elevation_meters DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS coordinate_source TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sources JSONB NOT NULL DEFAULT '[]'::jsonb;

-- The existing PhilAtlas record is for the Pandanon barangay area, not a specific resort building.
UPDATE destinations AS destination SET
  latitude = 10.1703,
  longitude = 124.1096,
  coordinate_source = 'PhilAtlas (Pandanon barangay profile)',
  sources = '[{"label":"PhilAtlas — Pandanon, Getafe, Bohol profile","url":"https://www.philatlas.com/visayas/r07/bohol/getafe/pandanon.html"},{"label":"PhilAtlas — Getafe municipal profile and barangay census table","url":"https://www.philatlas.com/visayas/r07/bohol/getafe.html"}]'::jsonb
FROM destination_legacy_routes AS legacy_route
WHERE legacy_route.legacy_key = 'pandanon'
  AND legacy_route.destination_id = destination.id
  AND destination.latitude IS NULL
  AND destination.longitude IS NULL;
