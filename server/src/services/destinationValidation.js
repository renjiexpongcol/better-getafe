export function validateDestination(body) {
  const result = {};
  for (const [key, max] of Object.entries({ title: 200, slug: 200, shortDescription: 1200, fullDescription: 30000, featuredImage: 500, imageAlt: 500, location: 300, category: 100 })) {
    if (typeof body[key] !== 'string' || body[key].length > max) throw new Error(`Please provide a valid ${key} (up to ${max} characters).`);
    result[key] = body[key].trim();
  }
  if (!result.title || !result.shortDescription || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(result.slug)) throw new Error('Title, description and a lowercase hyphenated slug are required.');
  if (typeof body.published !== 'boolean' || typeof body.featured !== 'boolean' || !Number.isInteger(body.displayOrder) || body.displayOrder < 0 || body.displayOrder > 100000) throw new Error('Please check publication, featured and display order values.');
  Object.assign(result, { published: body.published, featured: body.featured, displayOrder: body.displayOrder });
  if (body.galleryImages !== undefined && (!Array.isArray(body.galleryImages) || body.galleryImages.length > 30)) throw new Error('Add up to 30 additional destination photos.');
  result.galleryImages = (body.galleryImages || []).map((image, index) => {
    if (!image || typeof image !== 'object' || Array.isArray(image) || typeof image.storage_path !== 'string' || !image.storage_path.trim() || image.storage_path.length > 1024) throw new Error('Each destination photo must be selected from the Media Library.');
    const alt = typeof image.alt === 'string' ? image.alt.trim() : '';
    const caption = typeof image.caption === 'string' ? image.caption.trim() : '';
    if (alt.length > 500 || caption.length > 500) throw new Error('Photo alt text and captions must be 500 characters or fewer.');
    if (result.published && !alt) throw new Error('Write meaningful alt text for each additional photo before publishing.');
    return { storage_path: image.storage_path.trim(), alt, caption, position: index };
  });
  if (new Set(result.galleryImages.map(image => image.storage_path)).size !== result.galleryImages.length) throw new Error('Remove duplicate photos from the destination gallery.');
  if (result.featuredImage && result.galleryImages.some(image => image.storage_path === result.featuredImage)) throw new Error('The featured image cannot also appear in the destination gallery.');
  if (result.published && (!result.featuredImage || !result.imageAlt)) throw new Error('Select a verified featured image and write meaningful alt text before publishing.');
  return result;
}
