import { withRepository } from '../database/orm.js';
import { Category } from '../entities/index.js';
import { id, slugify } from './postgresCompatibility.js';

const timestampText = date => date.toISOString().replace('T', ' ').substring(0, 23);

function availableSlug(categories, value, ownId) {
  const base = slugify(value) || 'untitled';
  let slug = base;
  for (let n = 2; categories.some(category => category.slug === slug && category.id !== ownId); n++) slug = `${base}-${n}`;
  return slug;
}

export async function getCategories() {
  return withRepository(Category, categories => categories.find());
}

export async function getCategoryById(categoryId) {
  if (categoryId == null) return null;
  return withRepository(Category, categories => categories.findOneBy({ id: categoryId }));
}

export async function createCategory(name, customSlug = null) {
  const created = new Date();
  const item = { id: id(), name, slug: availableSlug(await getCategories(), customSlug || name) };
  await withRepository(Category, categories => categories.insert({ ...item, created_at: created, updated_at: created }));
  return { ...item, created_at: timestampText(created), updated_at: timestampText(created) };
}

export async function updateCategory(categoryId, name, customSlug = null) {
  const all = await getCategories();
  const existing = all.find(category => category.id === categoryId);
  if (!existing) return null;
  const slug = availableSlug(all, customSlug || name, categoryId);
  const updated = new Date();
  await withRepository(Category, categories => categories.update({ id: categoryId }, { name, slug, updated_at: updated }));
  return { ...existing, name, slug, updated_at: timestampText(updated) };
}

export async function deleteCategory(categoryId) {
  await withRepository(Category, categories => categories.delete({ id: categoryId }));
}
