import { randomUUID } from 'node:crypto';
import { withRepository, withTransaction } from '../database/orm.js';
import { Department, DepartmentService } from '../entities/index.js';

const view = row => ({ ...row.content, id: row.id, slug: row.slug, name: row.name, published: row.published, displayOrder: row.display_order });

export async function listDepartments(admin = false) {
  const rows = await withRepository(Department, departments => departments.find({
    where: admin ? {} : { published: true },
    order: { display_order: 'ASC', name: 'ASC' },
  }));
  return rows.map(view);
}

export async function findDepartment(value, admin = false) {
  const row = await withRepository(Department, departments => departments.findOne({
    where: admin ? { id: value } : [{ slug: value, published: true }, { id: value, published: true }],
  }));
  if (!row) return null;
  const services = await withRepository(DepartmentService, links => links.find({ where: { department_id: row.id }, order: { service_id: 'ASC' } }));
  return { ...view(row), serviceIds: services.map(service => service.service_id) };
}

export async function saveDepartment(data, id) {
  const { name, slug, published, displayOrder, serviceIds, ...content } = data;
  const values = { name, slug, published, display_order: displayOrder, content };
  const key = id || randomUUID();
  return withTransaction(async manager => {
    if (id) {
      const { affected } = await manager.update(Department.name, { id }, { ...values, updated_at: () => 'CURRENT_TIMESTAMP' });
      if (!affected) return null;
    } else await manager.insert(Department.name, { id: key, ...values });
    await manager.delete(DepartmentService.name, { department_id: key });
    if (serviceIds.length) await manager.insert(DepartmentService.name, serviceIds.map(service_id => ({ service_id, department_id: key })));
    return key;
  });
}
