import { randomUUID } from 'node:crypto';
import { withRepository } from '../database/orm.js';
import { Destination, DestinationLegacyRoute } from '../entities/index.js';

const fields = Object.keys(Destination.columns).filter(name => !['id', 'createdAt', 'updatedAt'].includes(name));
const findOne = where => withRepository(Destination, async destinations => (await destinations.findOneBy(where)) ?? undefined);

export async function listDestinations({ admin = false, featured = false, limit = 100, offset = 0 } = {}) {
  return withRepository(Destination, async destinations => {
    const published = admin ? {} : { published: true };
    const items = await destinations.find({
      where: !admin && featured ? { ...published, featured: true } : published,
      order: { displayOrder: 'ASC', id: 'ASC' }, take: limit, skip: offset,
    });
    return { items, total: await destinations.countBy(published) };
  });
}

export async function findDestination(slug) { return findOne({ slug, published: true }); }
export async function findDestinationById(id) { return findOne({ id }); }

export async function saveDestination(data, id) {
  // TypeORM skips undefined values, so a cleared field is saved as null.
  const values = Object.fromEntries(fields.map(field => [field, field === 'sources' ? data.sources || [] : data[field] ?? null]));
  const key = id || randomUUID();
  await withRepository(Destination, destinations => id
    ? destinations.update({ id }, { ...values, updatedAt: () => 'CURRENT_TIMESTAMP' })
    : destinations.insert({ id: key, ...values }));
  return findDestinationById(key);
}

export async function deleteDestination(id) {
  const { affected } = await withRepository(Destination, destinations => destinations.delete({ id }));
  return affected > 0;
}

export async function findLegacyDestination(key) {
  const alias = await withRepository(DestinationLegacyRoute, routes => routes.findOneBy({ legacy_key: key }));
  return alias ? findOne({ id: alias.destination_id, published: true }) : undefined;
}
