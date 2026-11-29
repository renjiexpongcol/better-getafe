ALTER TABLE civictech_requests
  ADD COLUMN IF NOT EXISTS discord_notification_status TEXT NOT NULL DEFAULT 'sent'
    CHECK (discord_notification_status IN ('pending', 'sending', 'sent')),
  ADD COLUMN IF NOT EXISTS discord_notification_attempts INTEGER NOT NULL DEFAULT 0
    CHECK (discord_notification_attempts >= 0),
  ADD COLUMN IF NOT EXISTS discord_notification_next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS discord_notification_sent_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS civictech_requests_discord_retry_idx
  ON civictech_requests (discord_notification_next_attempt_at, created_at)
  WHERE discord_notification_status = 'pending';

-- Requeue the submission shown in the reported delivery issue without replaying
-- unrelated historic CivicTech submissions.
UPDATE civictech_requests
SET discord_notification_status = 'pending',
    discord_notification_next_attempt_at = CURRENT_TIMESTAMP
WHERE reference_number = 'CIVIC-2026-AHEP4U';
