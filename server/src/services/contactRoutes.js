import { noteCause } from './diagnostics.js';
import crypto from 'node:crypto';
import { config } from '../config/index.js';
import { createContactMessage } from '../repositories/contactMessagesRepository.js';
import { stateKey, stateTransaction } from './authState.js';
import { resolveClient } from './trafficProtection.js';
import { createContactChallenge, verifyContactChallenge } from './contactChallenge.js';
import { sendContactAcknowledgement, sendEmail } from './email.js';
import { supportReplyAddress } from './emailSenders.js';
import { verifyRecaptchaToken } from './recaptchaVerification.js';

const windows = { short: 10 * 60 * 1000, daily: 24 * 60 * 60 * 1000 };
function rateLimit(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive integer.`)
  return value
}
const limits = { short: rateLimit('CONTACT_RATE_LIMIT_10M', 5), daily: rateLimit('CONTACT_RATE_LIMIT_24H', 20) };

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

async function consumeContactRate(scope, client) {
  const key = stateKey(`contact-rate-${scope}`, client);
  return stateTransaction(key, async (current) => {
    const now = Date.now();
    const timestamps = Array.isArray(current) ? current.filter((stamp) => Number.isFinite(stamp) && stamp > now - windows.daily) : [];
    const shortCount = timestamps.filter((stamp) => stamp > now - windows.short).length;
    const dailyCount = timestamps.length;
    if (shortCount >= limits.short || dailyCount >= limits.daily) {
      const oldest = shortCount >= limits.short ? timestamps.find((stamp) => stamp > now - windows.short) : timestamps[0];
      return { value: timestamps, expires: (timestamps[0] || now) + windows.daily, result: { allowed: false, retryAfter: Math.max(1, Math.ceil((oldest + (shortCount >= limits.short ? windows.short : windows.daily) - now) / 1000)) } };
    }
    const next = [...timestamps, now];
    return { value: next, expires: now + windows.daily, result: { allowed: true } };
  });
}

async function verifyCaptcha(token) {
  if (config.get('security.contactCaptcha') !== true) return true;
  return verifyRecaptchaToken(token, 'contact');
}

function referenceNumber() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const token = [...crypto.randomBytes(6)].map(byte => alphabet[byte % alphabet.length]).join('');
  return `GETAFE-CON-${new Date().getFullYear()}-${token}`;
}

const singleLine = value => text(value).replace(/[\s\p{Cc}]+/gu, ' ');
const looksLikeLink = value => /https?:|www\.|[<>@/\\]/i.test(value);

export function installContactRoutes(app) {
  app.post('/api/contact/data-correction', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const name = text(body.name), email = text(body.email).toLowerCase()
    const barangay = text(body.barangay), field = text(body.field)
    const currentValue = text(body.currentValue).slice(0, 500)
    const correctedValue = text(body.correctedValue).slice(0, 500)
    const details = text(body.details).slice(0, 2000)
    const fields = new Set(['Postal code', 'Population', 'Punong Barangay', 'Other barangay information'])
    if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !barangay || barangay.length > 100 || !fields.has(field) || !correctedValue) {
      return res.status(400).json({ error: 'Complete your name, valid email, barangay, and the corrected information.' })
    }
    const client = resolveClient(req).value
    const ipRate = await consumeContactRate('data-correction-ip', client)
    if (!ipRate.allowed) { res.set('Retry-After', String(ipRate.retryAfter)); return res.status(429).json({ error: 'Too many reports. Please try again later.' }) }
    const rate = await consumeContactRate('data-correction-email', crypto.createHash('sha256').update(email).digest('hex'))
    if (!rate.allowed) { res.set('Retry-After', String(rate.retryAfter)); return res.status(429).json({ error: 'Too many reports. Please try again later.' }) }
    if (!(await verifyCaptcha(text(body.captchaToken)))) return res.status(400).json({ error: 'Please complete the verification and try again.' })
    const reference = referenceNumber(), submittedAt = new Date()
    const subject = `Barangay data correction · ${barangay}`
    const message = `Data correction report\nBarangay: ${barangay}\nField: ${field}\nCurrent value: ${currentValue || '(not shown)'}\nSuggested value: ${correctedValue}\nDetails: ${details || '(none provided)'}\nPage: ${String(body.pageUrl || '').slice(0, 1000)}\nReference: ${reference}`
    try { await createContactMessage({ referenceNumber: reference, name, email, category: 'Website data correction', subject, message }) }
    catch (error) { noteCause(error); console.error('Unable to store barangay data correction:', error.safeMessage || error.message); return res.status(503).json({ error: 'We couldn’t store your report right now. Please try again.' }) }
    const recipient = config.get('general.supportEmail')
    if (recipient && config.get('email.enabled') === true) await sendEmail(recipient, `Website data correction · ${reference}`, `Name: ${name}\nEmail: ${email}\n${message}`, undefined, undefined, [], undefined, { submitter: email }).catch(error => console.error('Data correction notification failed:', error.message))
    let acknowledgementStatus = 'disabled'
    if (config.get('email.enabled') === true) {
      try {
        await sendContactAcknowledgement({ to: email, recipientName: name, referenceNumber: reference, category: 'Website data correction', subject, submittedAt: submittedAt.toLocaleString(config.get('general.locale') || 'en-PH', { timeZone: config.get('general.timezone') || 'Asia/Manila', dateStyle: 'long', timeStyle: 'short' }) })
        acknowledgementStatus = 'sent'
      } catch (error) {
        acknowledgementStatus = 'failed'
        console.error(`[email] data correction acknowledgement failed ref=${reference}:`, error.message)
      }
    }
    return res.status(201).json({ message: 'Your report has been received for review.', referenceNumber: reference, acknowledgementStatus })
  })

  app.get('/api/contact/challenge', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try { return res.json(createContactChallenge()); }
    catch (error) {
      noteCause(error);
      console.error('Contact number check unavailable:', error.message);
      return res.status(503).json({ error: 'The number check is not available right now.' });
    }
  });

  app.post('/api/contact', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const client = resolveClient(req).value;
    if (text(body.website)) {
      console.warn(JSON.stringify({ event: 'contact.honeypot_triggered', ip: client }));
      return res.status(400).json({ error: 'Invalid submission.' });
    }

    const firstName = singleLine(body.firstName), lastName = singleLine(body.lastName);
    const mobile = singleLine(body.mobile), email = text(body.email).toLowerCase(), message = text(body.message);
    const errors = {};
    if (!firstName) errors.firstName = 'Enter your first name.';
    else if (firstName.length > 49 || looksLikeLink(firstName)) errors.firstName = 'Enter a name of up to 49 characters, without links.';
    if (lastName.length > 50 || looksLikeLink(lastName)) errors.lastName = 'Enter a name of up to 50 characters, without links.';
    if (!/^\+?[\d\s().-]{7,25}$/.test(mobile) || !/^\d{7,15}$/.test(mobile.replace(/\D/g, ''))) errors.mobile = 'Enter a valid mobile number.';
    if (email.length > 254 || !/^[^\s@<>,;:"()[\]\\]+@[a-z\d.-]+\.[a-z]{2,}$/.test(email)) errors.email = 'Enter a valid email address.';
    if (!message) errors.message = 'Enter your message.';
    else if (message.length > 5000) errors.message = 'Keep your message to 5,000 characters or fewer.';
    if (!text(body.code)) errors.code = 'Enter the number shown in the picture.';
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Please correct the highlighted fields.', fields: errors });

    const tooMany = rate => { res.set('Retry-After', String(rate.retryAfter)); return res.status(429).json({ error: 'Too many messages. Please try again later.' }); };
    try {
      const clientRate = await consumeContactRate('message-ip', client);
      if (!clientRate.allowed) return tooMany(clientRate);
      if (!(await verifyContactChallenge(body.ticket, body.code))) {
        console.warn(JSON.stringify({ event: 'contact.number_check_failed', ip: client }));
        return res.status(400).json({ error: 'Please correct the highlighted fields.', fields: { code: 'That number did not match or has expired. Enter the new one.' } });
      }
      // Counted after the number check, so a bot cannot lock out someone else's address.
      const emailRate = await consumeContactRate('message-email', email);
      if (!emailRate.allowed) return tooMany(emailRate);
    } catch (error) {
      noteCause(error);
      console.error('Contact protection unavailable:', error.message);
      return res.status(503).json({ error: 'We could not send your message right now. Please try again later.' });
    }

    const reference = referenceNumber(), submittedAt = new Date();
    const name = [firstName, lastName].filter(Boolean).join(' ');
    const subject = 'Website contact form';
    const submitted = submittedAt.toLocaleString(config.get('general.locale') || 'en-PH', { timeZone: config.get('general.timezone') || 'Asia/Manila', dateStyle: 'long', timeStyle: 'short' });
    try {
      if (config.get('email.enabled') !== true) throw new Error('Email is turned off.');
      await sendEmail(supportReplyAddress(config.values), `New contact message · ${reference}`, `Reference: ${reference}\nName: ${name}\nMobile: ${mobile}\nEmail: ${email}\nSent: ${submitted}\n\nMessage:\n${message}\n\nReply to this email to answer the sender.`, undefined, undefined, [], undefined, { submitter: email });
    } catch (error) {
      noteCause(error);
      console.error(`[contact] delivery failed ref=${reference}:`, error.message);
      return res.status(503).json({ error: 'We could not send your message right now. Please try again later.' });
    }
    // A mail server can accept a message and still fail to deliver it later, so keep a copy.
    await createContactMessage({ referenceNumber: reference, name, email, category: 'Contact form', subject, message: `Mobile: ${mobile}\n\n${message}` })
      .catch(error => console.error(`[contact] copy not stored ref=${reference}:`, error.safeMessage || error.message));

    let acknowledgementStatus = 'sent';
    try { await sendContactAcknowledgement({ to: email, recipientName: name, referenceNumber: reference, category: 'Contact form', subject, submittedAt: submitted }); }
    catch (error) {
      acknowledgementStatus = 'failed';
      console.error(`[email] contact acknowledgement failed ref=${reference}:`, error.message);
    }
    return res.status(201).json({ message: 'Your message has been sent.', referenceNumber: reference, acknowledgementStatus });
  });
}
