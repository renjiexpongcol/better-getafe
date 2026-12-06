import crypto from 'node:crypto';

const MFA_SESSION_LIFETIME = 24 * 60 * 60 * 1000;

export function signSessionToken(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${crypto.createHmac('sha256', secret).update(encoded).digest('base64url')}`;
}

export function persistentMfaSession(session, now = Date.now()) {
  const { id, role, kind, sid, updatedAt, authenticatorVerified, proofKey, proofJkt } = session;
  return { id, role, kind, sid, updatedAt, authenticatorVerified, proofKey, proofJkt, iat: now, remember: true, persistence: 'mfa-24h', exp: now + MFA_SESSION_LIFETIME };
}

export function verifySessionToken(token, secret, { sessionMinutes, rememberDays }, now = Date.now()) {
  try {
    if (typeof token !== 'string' || token.length > 4096 || token.split('.').length !== 2) return null;
    const [payload, signature] = token.split('.');
    if (!payload || !signature || !secret) return null;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const bytes = Buffer.from(signature);
    if (bytes.length !== Buffer.byteLength(expected) || !crypto.timingSafeEqual(bytes, Buffer.from(expected))) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.id || !data.sid || !Number.isFinite(data.iat) || data.iat > now || !Number.isFinite(data.exp)) return null;
    const lifetime = data.persistence === 'mfa-24h' ? MFA_SESSION_LIFETIME
      : data.remember ? rememberDays * 86400000 : sessionMinutes * 60000;
    if (!(data.exp > now && data.iat + lifetime > now)) return null;
    return { ...data, signature };
  } catch { return null; }
}
