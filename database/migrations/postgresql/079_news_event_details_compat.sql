-- Where an event takes place, who performs or speaks, and what a ticket costs.
-- Search engines need the place before they can list an event.
--
-- Compatible migration: it only adds columns that may stay empty. The previous
-- release ignores them. Apply it before deploying the release that saves them.
--
-- Rollback (optional): ALTER TABLE public.news DROP COLUMN event_location,
-- DROP COLUMN event_performer, DROP COLUMN event_price; only these details are lost.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.news
  ADD COLUMN IF NOT EXISTS event_location TEXT,
  ADD COLUMN IF NOT EXISTS event_performer TEXT,
  ADD COLUMN IF NOT EXISTS event_price NUMERIC(10,2);

COMMENT ON COLUMN public.news.event_location IS 'Venue and town, or a web address for an online event.';
COMMENT ON COLUMN public.news.event_price IS 'Philippine pesos. 0 means free; empty means not stated.';
