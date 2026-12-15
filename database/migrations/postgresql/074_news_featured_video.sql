ALTER TABLE news ADD COLUMN IF NOT EXISTS featured_video VARCHAR(1024) NOT NULL DEFAULT '';
ALTER TABLE content_media DROP CONSTRAINT IF EXISTS content_media_role_check;

-- Earlier releases allowed a video to occupy the image-only featured slot.
-- Move those references into the new video field without changing the media.
UPDATE news n
SET featured_video = n.featured_image,
    featured_image = ''
FROM media m
WHERE m.storage_path = n.featured_image
  AND m.content_type LIKE 'video/%'
  AND NULLIF(n.featured_image, '') IS NOT NULL;

UPDATE content_media cm
SET role = 'featured_video', updated_at = CURRENT_TIMESTAMP
FROM media m
WHERE cm.media_id = m.id
  AND cm.content_type = 'news'
  AND cm.role = 'featured'
  AND m.content_type LIKE 'video/%';

ALTER TABLE content_media ADD CONSTRAINT content_media_role_check
  CHECK (role IN ('featured', 'featured_video', 'gallery', 'inline', 'cover'));
CREATE UNIQUE INDEX IF NOT EXISTS content_media_one_featured_video_idx
  ON content_media (content_type, content_id)
  WHERE role = 'featured_video';
