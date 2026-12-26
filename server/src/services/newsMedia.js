import { validateObjectKey } from './storage.js';

const text = value => typeof value === 'string' ? value.trim() : '';

// A stored reference is an object key or an https address. Addresses such as
// /api/news/<slug>?image=featured only exist in the visitor copy of an article.
export function isMediaReference(value) {
  const reference = text(value);
  return /^https?:\/\//i.test(reference) || validateObjectKey(reference);
}

export const galleryReference = image => [image?.storage_path, image?.url].find(isMediaReference) || '';

// True when an editor sends the visitor copy back. Saving it would replace the
// article's real photos, so the request has to be refused.
export function hasVisitorMedia(body = {}) {
  return [body.featured_image, body.featured_video].some(value => text(value) && !isMediaReference(value))
    || Array.isArray(body.gallery_images) && body.gallery_images.some(image => !galleryReference(image) && !text(image?.media_id));
}
