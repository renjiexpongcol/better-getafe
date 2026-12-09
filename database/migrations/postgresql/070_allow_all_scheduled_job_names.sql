ALTER TABLE public.scheduled_job_runs
  DROP CONSTRAINT IF EXISTS scheduled_job_runs_name_check;

ALTER TABLE public.scheduled_job_runs
  ADD CONSTRAINT scheduled_job_runs_name_check
  CHECK (name IN (
    'psgc',
    'media-cleanup',
    'civictech-discord',
    'notifications',
    'knowledge',
    'integrations',
    'newsletter'
  ));
