CREATE TABLE IF NOT EXISTS emergency_agency_categories (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS emergency_agencies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  category_id TEXT NOT NULL REFERENCES emergency_agency_categories(id),
  description TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  map_query TEXT NOT NULL DEFAULT '',
  operating_hours TEXT NOT NULL DEFAULT '',
  advertised_response_time TEXT NOT NULL DEFAULT '',
  emergency_service BOOLEAN NOT NULL DEFAULT FALSE,
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0,
  archived_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS emergency_agency_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES emergency_agencies(id) ON DELETE CASCADE,
  supersedes_contact_id UUID REFERENCES emergency_agency_contacts(id),
  label TEXT NOT NULL DEFAULT '',
  contact_type TEXT NOT NULL CHECK (contact_type IN ('phone','email')),
  value TEXT NOT NULL,
  display_value TEXT NOT NULL DEFAULT '',
  international_number TEXT NOT NULL DEFAULT '',
  extension TEXT NOT NULL DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  emergency BOOLEAN NOT NULL DEFAULT FALSE,
  availability TEXT NOT NULL DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','review_required','invalid','inactive')),
  last_verified_at TIMESTAMPTZ,
  verified_by UUID,
  verification_method TEXT NOT NULL DEFAULT '',
  verification_notes TEXT NOT NULL DEFAULT '',
  verification_source TEXT NOT NULL DEFAULT '',
  public_visible BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS emergency_contacts_public_idx ON emergency_agency_contacts(agency_id,verification_status,public_visible,active,display_order);
CREATE INDEX IF NOT EXISTS emergency_contacts_value_idx ON emergency_agency_contacts(value);

CREATE TABLE IF NOT EXISTS emergency_agency_social_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES emergency_agencies(id) ON DELETE CASCADE,
  link_type TEXT NOT NULL CHECK (link_type IN ('facebook','messenger','website')),
  label TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','review_required','invalid','inactive')),
  public_visible BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(agency_id,link_type,url)
);

CREATE TABLE IF NOT EXISTS emergency_agency_operating_hours (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES emergency_agencies(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK(day_of_week BETWEEN 0 AND 6),
  open_time TIME,
  close_time TIME,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  is_24_hours BOOLEAN NOT NULL DEFAULT FALSE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE(agency_id,day_of_week),
  CHECK(is_closed OR is_24_hours OR (open_time IS NOT NULL AND close_time IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS emergency_contact_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES emergency_agency_contacts(id) ON DELETE CASCADE,
  actor_id UUID,
  previous_value TEXT NOT NULL DEFAULT '',
  new_value TEXT NOT NULL,
  status TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS emergency_banners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('information','advisory','warning','critical')),
  agency_id UUID REFERENCES emergency_agencies(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES emergency_agency_contacts(id) ON DELETE SET NULL,
  action_label TEXT NOT NULL DEFAULT '',
  action_destination TEXT NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  homepage_visible BOOLEAN NOT NULL DEFAULT FALSE,
  sitewide_visible BOOLEAN NOT NULL DEFAULT FALSE,
  dismissible BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS emergency_settings (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  page_title TEXT NOT NULL DEFAULT 'Emergency Hotlines',
  page_description TEXT NOT NULL DEFAULT 'Find emergency contact numbers and official communication channels for emergency responders, public safety agencies, and government offices serving the Municipality of Getafe, Bohol.',
  instructions TEXT NOT NULL DEFAULT 'If you are in immediate danger, call the appropriate verified emergency hotline. Calls are not placed automatically by this website.',
  show_logos BOOLEAN NOT NULL DEFAULT TRUE,
  show_descriptions BOOLEAN NOT NULL DEFAULT TRUE,
  show_operating_hours BOOLEAN NOT NULL DEFAULT TRUE,
  show_emails BOOLEAN NOT NULL DEFAULT TRUE,
  show_social_links BOOLEAN NOT NULL DEFAULT TRUE,
  show_locations BOOLEAN NOT NULL DEFAULT TRUE,
  show_last_verified BOOLEAN NOT NULL DEFAULT TRUE,
  allow_copy BOOLEAN NOT NULL DEFAULT TRUE,
  allow_search BOOLEAN NOT NULL DEFAULT TRUE,
  allow_category_filter BOOLEAN NOT NULL DEFAULT TRUE,
  homepage_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  featured_agency_ids UUID[] NOT NULL DEFAULT '{}',
  max_featured_agencies INTEGER NOT NULL DEFAULT 3,
  verification_interval_days INTEGER NOT NULL DEFAULT 180,
  require_verification_before_publication BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO emergency_settings(singleton) VALUES(TRUE) ON CONFLICT(singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS emergency_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  previous_data JSONB,
  new_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS emergency_audit_logs_created_idx ON emergency_audit_logs(created_at DESC);

INSERT INTO emergency_agency_categories(id,label,display_order) VALUES
 ('disaster-risk-reduction','Disaster Risk Reduction and Rescue',1),
 ('police-public-safety','Police and Public Safety',2),
 ('fire-rescue','Fire and Rescue Services',3),
 ('medical-health','Medical and Health Services',4),
 ('maritime-safety','Maritime and Coastal Safety',5),
 ('social-welfare','Social Welfare and Protection',6),
 ('government-offices','Other Government Offices',7)
ON CONFLICT(id) DO NOTHING;

INSERT INTO emergency_agencies(slug,name,short_name,organization,category_id,description,address,map_query,operating_hours,advertised_response_time,emergency_service,featured,published,display_order) VALUES
 ('mdrrmo-getafe','Municipal Disaster Risk Reduction and Management Office','MDRRMO Getafe','Municipality of Getafe','disaster-risk-reduction','Provides disaster preparedness, emergency response, rescue operations, disaster coordination, and assistance during natural hazards and other emergencies within the Municipality of Getafe.','','45X3+VMC Getafe, Bohol','24 hours, 7 days a week','5–15 minutes',TRUE,TRUE,TRUE,1),
 ('getafe-municipal-police-station','Getafe Municipal Police Station','Getafe MPS','Philippine National Police','police-public-safety','Provides police assistance, public safety services, crime prevention, incident reporting, and law enforcement services within the municipality.','','','', '',TRUE,TRUE,TRUE,2),
 ('bfp-getafe','Bureau of Fire Protection — Getafe Fire Station','BFP Getafe','','fire-rescue','Provides fire suppression, fire prevention, fire safety assistance, and emergency rescue services.','','','','',TRUE,FALSE,TRUE,3),
 ('getafe-rhu','Getafe Rural Health Unit','Getafe RHU','','medical-health','Provides primary healthcare, public health programs, medical consultations, and community health services.','','','','',FALSE,FALSE,TRUE,4),
 ('pcg-getafe','Coast Guard Sub-Station Getafe','PCG Getafe','Philippine Coast Guard','maritime-safety','Provides maritime safety assistance, coastal emergency coordination, and maritime search and rescue services.','','','','',TRUE,FALSE,TRUE,5),
 ('mswdo-getafe','Municipal Social Welfare and Development Office','MSWDO Getafe','','social-welfare','Provides social welfare assistance, crisis intervention, protection services, and support for vulnerable individuals and families.','','','','',FALSE,FALSE,TRUE,6),
 ('sangguniang-bayan-getafe','Sangguniang Bayan of Getafe','SB Getafe','','government-offices','Serves as the municipal legislative body responsible for local ordinances, resolutions, and legislative matters.','','','','',FALSE,FALSE,TRUE,7)
ON CONFLICT(slug) DO NOTHING;

INSERT INTO emergency_agency_operating_hours(agency_id,day_of_week,is_24_hours,timezone)
SELECT id,days.day_of_week,TRUE,'Asia/Manila' FROM emergency_agencies CROSS JOIN generate_series(0,6) AS days(day_of_week)
WHERE slug='mdrrmo-getafe'
ON CONFLICT(agency_id,day_of_week) DO NOTHING;

INSERT INTO emergency_agency_contacts(agency_id,label,contact_type,value,display_value,international_number,is_primary,emergency,availability,verification_status,public_visible,display_order)
SELECT a.id,x.label,x.contact_type,x.value,x.display_value,x.international_number,x.is_primary,x.emergency,x.availability,'pending',TRUE,x.display_order
FROM (VALUES
 ('mdrrmo-getafe','Primary hotline','phone','0956 509 1959','0956 509 1959','+639565091959',TRUE,TRUE,'24/7',1),
 ('mdrrmo-getafe','Secondary hotline','phone','0909 637 1405','0909 637 1405','+639096371405',FALSE,TRUE,'24/7',2),
 ('mdrrmo-getafe','Office email','email','mdrrmgetafe@gmail.com','mdrrmgetafe@gmail.com','',FALSE,FALSE,'',3),
 ('getafe-municipal-police-station','Primary hotline','phone','0998 598 6420','0998 598 6420','+639985986420',TRUE,TRUE,'',1),
 ('getafe-municipal-police-station','Secondary hotline','phone','0995 294 9201','0995 294 9201','+639952949201',FALSE,TRUE,'',2),
 ('getafe-municipal-police-station','Office email','email','getafeps124@gmail.com','getafeps124@gmail.com','',FALSE,FALSE,'',3)
) AS x(slug,label,contact_type,value,display_value,international_number,is_primary,emergency,availability,display_order)
JOIN emergency_agencies a ON a.slug=x.slug
WHERE NOT EXISTS (SELECT 1 FROM emergency_agency_contacts c WHERE c.agency_id=a.id AND c.value=x.value);

INSERT INTO emergency_agency_social_links(agency_id,link_type,label,url,verification_status,public_visible,active)
SELECT a.id,x.link_type,x.label,x.url,'pending',TRUE,TRUE FROM (VALUES
 ('getafe-municipal-police-station','facebook','Getafe MPS BPPO','https://www.facebook.com/GetafePoliceStation'),
 ('bfp-getafe','facebook','BFP RVII Getafe Firestation','https://www.facebook.com/bfp.getafe'),
 ('getafe-rhu','facebook','Getafe Rural Health Unit','https://www.facebook.com/GetafeRHU'),
 ('pcg-getafe','facebook','Coast Guard Sub-Station Getafe','https://www.facebook.com/cgss.getafe.7'),
 ('mswdo-getafe','facebook','MSWD Getafe','https://www.facebook.com/profile.php?id=100080565791220'),
 ('sangguniang-bayan-getafe','facebook','Sangguniang Bayan of Getafe','https://www.facebook.com/getafe.sangguniang.bayan')
) AS x(slug,link_type,label,url) JOIN emergency_agencies a ON a.slug=x.slug
WHERE NOT EXISTS(SELECT 1 FROM emergency_agency_social_links l WHERE l.agency_id=a.id AND l.url=x.url);

DO $$ DECLARE t TEXT; BEGIN
 FOREACH t IN ARRAY ARRAY['emergency_agency_categories','emergency_agencies','emergency_agency_contacts','emergency_agency_social_links','emergency_agency_operating_hours','emergency_contact_verifications','emergency_banners','emergency_settings','emergency_audit_logs'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC',t);
   IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON TABLE %I FROM anon',t); END IF;
   IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON TABLE %I FROM authenticated',t); END IF;
 END LOOP;
END $$;
