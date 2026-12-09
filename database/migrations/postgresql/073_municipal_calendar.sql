CREATE TABLE IF NOT EXISTS public.calendar_categories (
  id text PRIMARY KEY,
  label text NOT NULL UNIQUE,
  display_order integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO public.calendar_categories(id,label,display_order) VALUES
  ('national-holiday','National Holiday',1),
  ('provincial-holiday','Provincial Holiday',2),
  ('municipal-holiday','Municipal Holiday',3),
  ('barangay-fiesta','Barangay Fiesta',4),
  ('municipal-event','Municipal Event',5),
  ('public-meeting','Public Meeting',6),
  ('community-activity','Community Activity',7),
  ('commemorative-day','Commemorative Day',8)
ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.calendar_sources (
  id text PRIMARY KEY,
  name text NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('government','official_social','maintained_api','manual')),
  source_url text NOT NULL,
  geographic_scope text NOT NULL DEFAULT 'national',
  enabled boolean NOT NULL DEFAULT true,
  last_checked_at timestamptz,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO public.calendar_sources(id,name,source_type,source_url,geographic_scope,notes) VALUES
  ('pco-holidays','Presidential Communications Office holiday proclamations','government','https://pco.gov.ph/issuances/','national','Office of the President proclamations are the primary annual holiday source.'),
  ('official-gazette','Official Gazette proclamations','government','https://officialgazette.gov.ph/section/executive-issuances/proclamations/','national','Primary source for presidential holiday proclamations.'),
  ('senate-laws','Senate Legislative Reference Bureau','government','https://ldr.senate.gov.ph/','national','Official repository for Republic Acts and legislative references.'),
  ('lawphil','The Lawphil Project — executive issuances','government','https://lawphil.net/executive/proc/proc2026/proc2026.html','national','Legal reference index; verify each issuance against the Official Gazette.'),
  ('bohol-ppdo','Bohol Provincial Planning and Development Office','government','https://ppdo.bohol.gov.ph/','province:bohol','Provincial socio-economic, culture, and heritage publications.'),
  ('getafe-official','Municipality of Getafe official announcements','official_social','https://www.facebook.com/MunicipalityofGetafeBohol/','municipality:getafe','Official municipal announcements; URL availability may depend on platform access.'),
  ('nager-date','Nager.Date public-holiday API','maintained_api','https://date.nager.at/','national','Supplementary candidate source only. Imported dates require official-source review before publication.')
ON CONFLICT(id) DO NOTHING;


CREATE TABLE IF NOT EXISTS public.municipal_calendar_records (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  category_id text NOT NULL REFERENCES public.calendar_categories(id),
  classification text NOT NULL DEFAULT 'unclassified',
  start_date date NOT NULL,
  end_date date NOT NULL,
  all_day boolean NOT NULL DEFAULT true,
  start_time time,
  end_time time,
  timezone text NOT NULL DEFAULT 'Asia/Manila',
  coverage_type text NOT NULL CHECK (coverage_type IN ('national','province','municipality','barangay')),
  coverage_name text NOT NULL DEFAULT 'Philippines',
  barangay_id text,
  location text NOT NULL DEFAULT '',
  patron_saint text NOT NULL DEFAULT '',
  source_id text REFERENCES public.calendar_sources(id) ON DELETE SET NULL,
  source_url text NOT NULL DEFAULT '',
  legal_reference text NOT NULL DEFAULT '',
  source_external_id text,
  source_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  verification_status text NOT NULL DEFAULT 'review_required' CHECK (verification_status IN ('verified','review_required','rejected')),
  publication_status text NOT NULL DEFAULT 'draft' CHECK (publication_status IN ('draft','published','archived')),
  recurrence jsonb NOT NULL DEFAULT '{}'::jsonb,
  applicable_year integer,
  last_synchronized_at timestamptz,
  admin_override jsonb NOT NULL DEFAULT '{}'::jsonb,
  related_news_id text REFERENCES public.news(id) ON DELETE SET NULL,
  created_by text REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by text REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (end_date >= start_date),
  CHECK ((coverage_type = 'barangay' AND barangay_id IS NOT NULL) OR coverage_type <> 'barangay'),
  CHECK (publication_status <> 'published' OR verification_status = 'verified'),
  UNIQUE(related_news_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS municipal_calendar_external_record_unique
  ON public.municipal_calendar_records(source_id,source_external_id) WHERE source_external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS municipal_calendar_date_idx ON public.municipal_calendar_records(start_date,end_date);
CREATE INDEX IF NOT EXISTS municipal_calendar_public_idx ON public.municipal_calendar_records(publication_status,verification_status,start_date,end_date);
CREATE INDEX IF NOT EXISTS municipal_calendar_category_idx ON public.municipal_calendar_records(category_id,start_date);
CREATE INDEX IF NOT EXISTS municipal_calendar_barangay_idx ON public.municipal_calendar_records(barangay_id,start_date) WHERE barangay_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS municipal_calendar_review_idx ON public.municipal_calendar_records(verification_status,updated_at DESC);

CREATE TABLE IF NOT EXISTS public.calendar_sync_runs (
  id text PRIMARY KEY,
  source_id text REFERENCES public.calendar_sources(id) ON DELETE SET NULL,
  trigger_type text NOT NULL CHECK (trigger_type IN ('scheduled','manual')),
  status text NOT NULL CHECK (status IN ('running','succeeded','failed','partial')),
  started_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at timestamptz,
  years_checked integer[] NOT NULL DEFAULT '{}',
  candidates_found integer NOT NULL DEFAULT 0,
  records_added integer NOT NULL DEFAULT 0,
  records_updated integer NOT NULL DEFAULT 0,
  records_queued_for_review integer NOT NULL DEFAULT 0,
  error_code text,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS calendar_sync_runs_started_idx ON public.calendar_sync_runs(started_at DESC);

CREATE TABLE IF NOT EXISTS public.calendar_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  automatic_sync_enabled boolean NOT NULL DEFAULT true,
  sync_interval_hours integer NOT NULL DEFAULT 24 CHECK (sync_interval_hours BETWEEN 1 AND 720),
  timezone text NOT NULL DEFAULT 'Asia/Manila',
  updated_by text REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO public.calendar_settings(singleton) VALUES (true) ON CONFLICT(singleton) DO NOTHING;

-- Current local and national dates are seeded only from cited public sources.
-- Future movable Islamic holidays remain absent until the President declares them.
INSERT INTO public.municipal_calendar_records
  (id,title,category_id,classification,start_date,end_date,all_day,coverage_type,coverage_name,source_id,source_url,legal_reference,verification_status,publication_status,recurrence,applicable_year,source_payload)
VALUES
  ('calendar-getafe-fiesta-annual','Getafe Town Fiesta — Holy Infant','barangay-fiesta','fiesta','2027-01-30','2027-01-30',TRUE,'municipality','Municipality of Getafe','bohol-ppdo','https://ppdo.bohol.gov.ph/ppdofiles/Profile/SocioEconomicProfile/SocialDevelopment/CultureArtsHeritage.pdf#page=46','Bohol Socio-Economic Profile, Table CH-14: last Saturday of January; Holy Infant','verified','published','{"frequency":"yearly","month":1,"weekday":6,"ordinal":-1}'::jsonb,NULL,'{"source_title":"Boholano Festivals and Feast Days","table":"CH-14"}'::jsonb),
  ('calendar-getafe-foundation-annual','Getafe Foundation Day','municipal-holiday','special_non_working','2027-10-12','2027-10-12',TRUE,'municipality','Municipality of Getafe','senate-laws','https://issuances-library.senate.gov.ph/sites/default/files/2023-02/ra%25209777.pdf','Republic Act No. 9777: October 12 of every year','verified','published','{"frequency":"yearly","month":10,"day":12}'::jsonb,NULL,'{"source_title":"Republic Act No. 9777"}'::jsonb),
  ('calendar-bohol-day-annual','Bohol Day','provincial-holiday','special_non_working','2027-07-22','2027-07-22',TRUE,'province','Bohol','senate-laws','https://ldr.senate.gov.ph/legislative%2Bissuances/Republic%20Act%20No.%207683','Republic Act No. 7683: July 22 of every year','verified','published','{"frequency":"yearly","month":7,"day":22}'::jsonb,NULL,'{"source_title":"Republic Act No. 7683"}'::jsonb),
  ('calendar-2026-holiday-christmas-eve','Christmas Eve','national-holiday','special_non_working','2026-12-24','2026-12-24',TRUE,'national','Philippines','pco-holidays','https://pco.gov.ph/wp-content/uploads/2025/09/20250903-PROC-1006-FRM.pdf.pdf','Proclamation No. 1006, s. 2025','verified','published','{}'::jsonb,2026,'{"proclamation":1006,"year":2026}'::jsonb),
  ('calendar-2026-holiday-christmas','Christmas Day','national-holiday','regular_holiday','2026-12-25','2026-12-25',TRUE,'national','Philippines','pco-holidays','https://pco.gov.ph/wp-content/uploads/2025/09/20250903-PROC-1006-FRM.pdf.pdf','Proclamation No. 1006, s. 2025','verified','published','{}'::jsonb,2026,'{"proclamation":1006,"year":2026}'::jsonb),
  ('calendar-2026-holiday-rizal','Rizal Day','national-holiday','regular_holiday','2026-12-30','2026-12-30',TRUE,'national','Philippines','pco-holidays','https://pco.gov.ph/wp-content/uploads/2025/09/20250903-PROC-1006-FRM.pdf.pdf','Proclamation No. 1006, s. 2025','verified','published','{}'::jsonb,2026,'{"proclamation":1006,"year":2026}'::jsonb),
  ('calendar-2026-holiday-year-end','Last Day of the Year','national-holiday','special_non_working','2026-12-31','2026-12-31',TRUE,'national','Philippines','pco-holidays','https://pco.gov.ph/wp-content/uploads/2025/09/20250903-PROC-1006-FRM.pdf.pdf','Proclamation No. 1006, s. 2025','verified','published','{}'::jsonb,2026,'{"proclamation":1006,"year":2026}'::jsonb),
  ('calendar-2027-holiday-new-year','New Year’s Day','national-holiday','regular_holiday','2027-01-01','2027-01-01',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-maundy','Maundy Thursday','national-holiday','regular_holiday','2027-03-25','2027-03-25',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-good-friday','Good Friday','national-holiday','regular_holiday','2027-03-26','2027-03-26',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-kagitingan','Araw ng Kagitingan','national-holiday','regular_holiday','2027-04-09','2027-04-09',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-labor','Labor Day','national-holiday','regular_holiday','2027-05-01','2027-05-01',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-independence','Independence Day','national-holiday','regular_holiday','2027-06-12','2027-06-12',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-heroes','National Heroes Day','national-holiday','regular_holiday','2027-08-30','2027-08-30',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-bonifacio','Bonifacio Day','national-holiday','regular_holiday','2027-11-30','2027-11-30',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-christmas','Christmas Day','national-holiday','regular_holiday','2027-12-25','2027-12-25',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-rizal','Rizal Day','national-holiday','regular_holiday','2027-12-30','2027-12-30',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-ninoy','Ninoy Aquino Day','national-holiday','special_non_working','2027-08-21','2027-08-21',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026; Republic Act No. 9256','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-all-saints','All Saints’ Day','national-holiday','special_non_working','2027-11-01','2027-11-01',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-immaculate','Feast of the Immaculate Conception of Mary','national-holiday','special_non_working','2027-12-08','2027-12-08',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026; Republic Act No. 10966','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-last-day','Last Day of the Year','national-holiday','special_non_working','2027-12-31','2027-12-31',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-edsa','EDSA People Power Revolution Anniversary','national-holiday','special_working','2027-02-25','2027-02-25',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-chinese-new-year','Chinese New Year','national-holiday','special_non_working','2027-02-06','2027-02-06',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-black-saturday','Black Saturday','national-holiday','special_non_working','2027-03-27','2027-03-27',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-all-souls','All Souls’ Day','national-holiday','special_non_working','2027-11-02','2027-11-02',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb),
  ('calendar-2027-holiday-christmas-eve','Christmas Eve','national-holiday','special_non_working','2027-12-24','2027-12-24',TRUE,'national','Philippines','pco-holidays','https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/102791','Proclamation No. 1427, s. 2026','verified','published','{}'::jsonb,2027,'{"proclamation":1427,"year":2027}'::jsonb)
ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.calendar_audit_logs (
  id text PRIMARY KEY,
  actor_id text REFERENCES public.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  record_id text,
  previous_data jsonb,
  new_data jsonb,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS calendar_audit_logs_created_idx ON public.calendar_audit_logs(created_at DESC);

ALTER TABLE public.scheduled_job_runs DROP CONSTRAINT IF EXISTS scheduled_job_runs_name_check;
ALTER TABLE public.scheduled_job_runs ADD CONSTRAINT scheduled_job_runs_name_check
  CHECK (name IN ('psgc','media-cleanup','civictech-discord','notifications','knowledge','integrations','newsletter','calendar'));

ALTER TABLE public.calendar_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_calendar_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.calendar_categories,public.calendar_sources,public.municipal_calendar_records,public.calendar_sync_runs,public.calendar_settings,public.calendar_audit_logs FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON public.calendar_categories,public.calendar_sources,public.municipal_calendar_records,public.calendar_sync_runs,public.calendar_settings,public.calendar_audit_logs FROM anon;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON public.calendar_categories,public.calendar_sources,public.municipal_calendar_records,public.calendar_sync_runs,public.calendar_settings,public.calendar_audit_logs FROM authenticated;
  END IF;
END $$;
