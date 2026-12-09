import { config } from './index.js';
export const allPermissions = ['settings.view', 'settings.edit', 'settings.secrets.edit', 'settings.database.edit', 'system.database.view', 'system.database.configure', 'system.database.test', 'system.errors.view', 'system.errors.manage', 'settings.storage.edit', 'settings.security.edit', 'settings.audit.view', 'requests.view', 'requests.manage', 'analytics.view', 'ai.management.view', 'ai.management.update', 'ai.provider.configure', 'ai.models.manage', 'ai.assistant.configure', 'ai.knowledge.manage', 'ai.content.generate', 'ai.content.translate', 'ai.analytics.view', 'ai.analytics.generate', 'ai.usage.view', 'ai.budget.manage', 'ai.policies.manage', 'ai.audit.view', 'emergency.agencies.read', 'emergency.agencies.create', 'emergency.agencies.update', 'emergency.agencies.archive', 'emergency.contacts.manage', 'emergency.contacts.verify', 'emergency.categories.manage', 'emergency.publish', 'emergency.banners.manage', 'emergency.banners.publish_critical', 'emergency.settings.manage', 'emergency.audit.read', 'users.qa.manage', 'calendar.view', 'calendar.manage', 'calendar.verify', 'calendar.sync'];
export const cmsRoles = ['admin', 'super_admin', 'staff', 'it_support', 'content_manager', 'qa_tester'];
export const rolePermissions = { staff: ['settings.view', 'requests.view', 'requests.manage'], it_support: ['settings.view', 'settings.edit', 'settings.database.edit', 'system.database.view', 'system.database.configure', 'system.database.test', 'settings.storage.edit', 'requests.view', 'requests.manage'], content_manager: ['settings.view'], qa_tester: [] };
export function permissionsFor(user) {
  if (!cmsRoles.includes(user?.role)) return [];
  if (user.role === 'super_admin') return allPermissions;
  const grants = JSON.parse(config.get('security.permissionGrants'));
  // An explicit grant is an override for every non-super-admin role. This
  // allows an administrator to delegate a tailored set of permissions to a
  // staff account instead of forcing the role defaults.
  if (Object.prototype.hasOwnProperty.call(grants, user.id)) {
    const granted = Array.isArray(grants[user.id]) ? grants[user.id] : [];
    return granted;
  }
  return rolePermissions[user.role] || allPermissions;
}
export function requirePermission(user, permission) { if (!permissionsFor(user).includes(permission)) throw new Error(`Permission required: ${permission}`); }
export function authorizeChanges(user, values) {
  requirePermission(user, 'settings.edit');
  for (const [key, value] of Object.entries(values || {})) {
    if (['database', 'portalDatabase'].includes(key.split('.')[0])) requirePermission(user, 'settings.database.edit');
    if (['storage', 'google'].includes(key.split('.')[0])) requirePermission(user, 'settings.storage.edit');
    if (['security', 'authentication'].includes(key.split('.')[0])) requirePermission(user, 'settings.security.edit');
    if (/(password|clientsecret|apikey|oauthclientsecret|token|connectionstring|\.keyId|\.applicationKey)$/i.test(key) && value !== '') requirePermission(user, 'settings.secrets.edit');
    if (key === 'security.permissionGrants' && user.role !== 'super_admin') {
      const old = JSON.parse(config.get(key)), next = value === null ? {} : JSON.parse(value);
      const own = next[user.id] || allPermissions;
      if (!own.includes('settings.security.edit') || !own.includes('settings.edit')) throw new Error('You cannot remove your own settings recovery access.');
      for (const [id, permissions] of Object.entries(next)) if (JSON.stringify(old[id]) !== JSON.stringify(permissions) && permissions.some(permission => !permissionsFor(user).includes(permission))) throw new Error('Cannot grant permissions you do not hold.');
      for (const id of Object.keys(old)) if (!next[id] && permissionsFor(user).length !== allPermissions.length) throw new Error('Cannot restore permissions you do not hold.');
    }
  }
}
