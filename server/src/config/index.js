import './bootstrap.js';
import { ConfigService } from './ConfigService.js';
import { DatabaseSettingsProvider } from './DatabaseSettingsProvider.js';
import { SecretProvider } from './SecretProvider.js';
import { VercelFlagsProvider } from './VercelFlagsProvider.js';
export const config = new ConfigService({ provider: new DatabaseSettingsProvider(), secrets: new SecretProvider(), flags: new VercelFlagsProvider() });
