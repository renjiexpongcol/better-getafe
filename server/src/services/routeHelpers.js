import { redactDiagnostic } from './errorHandling.js';
import { noteCause } from './diagnostics.js';

// Small helpers shared by the API route modules.
export const safeClientError = (error, fallback) => [400, 401, 403, 404, 409, 422].includes(Number(error?.status))
  ? String(error.message || fallback)
  : fallback;

export const logApiFailure = (req, operation, error, status) => {
  noteCause(error, operation);
  console.error(JSON.stringify({
    event: 'api_error',
    request_id: req.requestId || null,
    route: req.path,
    method: req.method,
    operation,
    user_id: req.admin?.id || null,
    status,
    error: redactDiagnostic(error?.message || 'unknown error'),
    database_code: error?.code || null,
  }));
};

export const queryValue = (value, fallback = '') => Array.isArray(value) ? String(value[0] ?? fallback) : String(value ?? fallback);
