// Azure is the cloud provider. Local storage remains available for self-hosted development.
// Retired or stale provider selections cannot reactivate an unsupported cloud service.
export function selectedStorageProvider(configured) {
  return configured === 'local' ? 'local' : 'azure';
}
