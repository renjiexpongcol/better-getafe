ALTER TABLE news
  ADD COLUMN IF NOT EXISTS content_origin VARCHAR(24) NOT NULL DEFAULT 'human';

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'news_content_origin_check'
      AND conrelid = 'news'::regclass
  ) THEN
    ALTER TABLE news ADD CONSTRAINT news_content_origin_check
      CHECK (content_origin IN ('human', 'ai_assisted', 'ai_generated'));
  END IF;
END $$;
