// The host rejects a request body over 4.5 MB before it reaches the server, so
// files sent through the portal's own API must stay below that. Files that
// travel as base64 inside JSON grow by a third.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
export const MAX_EMBEDDED_UPLOAD_BYTES = 3 * 1024 * 1024
// Uploads need longer than the default request timeout on a slow connection.
export const UPLOAD_TIMEOUT_MS = 120000
