import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createPkcePair, getGoogleRedirectUri, normalizeGoogleRedirectUri, googleAccountAction, googleRedirectFromState, publicRegistrationAllowed } from '../server/src/services/googleOAuth.js';

test('existing Google sign-ins always require independent mailbox verification', () => {
    for (const email of ['resident@gmail.com', 'resident@example.org']) {
        const profile = { email, email_verified: true };
        assert.equal(googleAccountAction({ profile, existingAccount: true, registrationAllowed: false }), 'verify_mailbox');
    }
});

test('new Google accounts require open registration and an authoritative email', () => {
    const config = values => ({ get: key => values[key] });
    for (const registrationEnabled of [false, true]) {
        for (const publicRegistration of [false, true]) {
            const allowed = publicRegistrationAllowed(config({ 'authentication.registrationEnabled': registrationEnabled, 'features.publicRegistration': publicRegistration }));
            const profile = { email: 'resident@gmail.com', email_verified: true };
            assert.equal(googleAccountAction({ profile, existingAccount: false, registrationAllowed: allowed }),
                registrationEnabled && publicRegistration ? 'create' : 'registration_closed');
        }
    }
    const decide = profile => googleAccountAction({ profile, existingAccount: false, registrationAllowed: true });
    assert.equal(decide({ email: 'resident@example.org', email_verified: true }), 'external_email');
    assert.equal(decide({ email: 'resident@example.org', email_verified: true, hd: 'other.org' }), 'external_email');
    assert.equal(decide({ email: 'resident@example.org', email_verified: true, hd: 'example.org' }), 'create');
    assert.equal(decide({ email: 'resident@gmail.com', email_verified: false }), 'verification');
    assert.equal(googleAccountAction({ profile: { email: 'resident@gmail.com', email_verified: true }, existingAccount: false, registrationAllowed: true, captchaRequired: true }), 'email_registration');
});

test('quoted redirect URIs are normalized before authorization', () => {
  const quoted = '"http://localhost:5173/auth/callback"';
  assert.equal(normalizeGoogleRedirectUri(quoted), 'http://localhost:5173/auth/callback');
  assert.equal(getGoogleRedirectUri({ configured: quoted }), 'http://localhost:5173/auth/callback');
});

test('production OAuth callbacks require HTTPS', () => {
  assert.equal(getGoogleRedirectUri({ configured: 'https://getafe.gov.ph/auth/callback', production: true }), 'https://getafe.gov.ph/auth/callback');
  assert.throws(() => getGoogleRedirectUri({ configured: 'http://getafe.gov.ph/auth/callback', production: true }), /HTTPS/);
});

test('PKCE pairs use an S256 challenge and a high-entropy verifier', () => {
  const { verifier, challenge } = createPkcePair();
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(challenge, crypto.createHash('sha256').update(verifier).digest('base64url'));
  assert.notEqual(challenge, verifier);
});

test('production callbacks cannot leave the configured application origin or change mid-flow', () => {
  assert.throws(() => getGoogleRedirectUri({ configured: 'https://other.example/auth/callback', publicSiteUrl: 'https://getafe.gov.ph', production: true }), /origin/);
  assert.throws(() => googleRedirectFromState({ redirectUri: 'https://other.example/auth/callback', configured: 'https://getafe.gov.ph/auth/callback', publicSiteUrl: 'https://getafe.gov.ph', production: true }), /changed/);
});
