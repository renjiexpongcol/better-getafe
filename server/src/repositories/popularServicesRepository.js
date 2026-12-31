import { withRepository } from '../database/orm.js';
import { PopularService } from '../entities/index.js';

export async function getPopularServices(limit = 3) {
  return withRepository(PopularService, services => services.find({
    select: { id: true, label: true, href: true },
    where: { is_active: true },
    order: { popularity_score: 'DESC', updated_at: 'DESC', id: 'ASC' },
    take: limit,
  }));
}
