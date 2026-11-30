INSERT INTO categories (id, name, slug, created_at, updated_at)
VALUES
  ('category-announcements', 'Announcements', 'announcements', NOW(), NOW()),
  ('category-public-advisories', 'Public advisories', 'public-advisories', NOW(), NOW()),
  ('category-health-safety', 'Health and safety', 'health-and-safety', NOW(), NOW()),
  ('category-municipal-services', 'Municipal services', 'municipal-services', NOW(), NOW()),
  ('category-community', 'Community', 'community', NOW(), NOW()),
  ('category-infrastructure', 'Infrastructure and development', 'infrastructure-and-development', NOW(), NOW()),
  ('category-notices', 'Notices and schedules', 'notices-and-schedules', NOW(), NOW())
ON CONFLICT (slug) DO NOTHING;
