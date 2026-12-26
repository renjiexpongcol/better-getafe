// One mailbox signs in to the mail server. Every address below is an alias of
// that mailbox, so each kind of email can carry its own sender.
export const SUPPORT_REPLY_ADDRESS = 'support@better-getafe.raiseaticket.com';

const displayNames = {
  'news@bettergetafe.app': 'Better Getafe Newsroom',
  'updates@bettergetafe.app': 'Better Getafe Updates',
  'noreply@bettergetafe.app': 'Better Getafe',
  'notifications@bettergetafe.app': 'Better Getafe Notifications',
  'alerts@bettergetafe.app': 'Better Getafe Alerts',
  'newsletter@bettergetafe.app': 'Better Getafe Newsletter',
  'support@bettergetafe.app': 'Better Getafe Support Team',
  'hello@bettergetafe.app': 'The Better Getafe Team',
  'contact@bettergetafe.app': 'Better Getafe',
  'admin@bettergetafe.app': 'Better Getafe Administration',
  'security@bettergetafe.app': 'Better Getafe Security',
  'privacy@bettergetafe.app': 'Better Getafe Privacy Team',
  'feedback@bettergetafe.app': 'Better Getafe Feedback',
  'press@bettergetafe.app': 'Better Getafe Press Office',
  'partners@bettergetafe.app': 'Better Getafe Partnerships',
};

export const senderPurposes = {
  system: { setting: 'email.systemSender', address: 'noreply@bettergetafe.app' },
  newsletter: { setting: 'email.newsletterSender', address: 'news@bettergetafe.app' },
  security: { setting: 'email.securitySender', address: 'security@bettergetafe.app' },
  alerts: { setting: 'email.alertsSender', address: 'alerts@bettergetafe.app' },
};

const clean = value => String(value || '').trim();
const same = (left, right) => clean(left).toLowerCase() === clean(right).toLowerCase();
const isNoReply = address => /^(?:no|do-?not)[-_.]?reply(?:\+[^@]*)?@/i.test(address);

export function senderFor(purpose, values = {}) {
  const definition = Object.hasOwn(senderPurposes, purpose || '') ? senderPurposes[purpose] : senderPurposes.system;
  const address = clean(values[definition.setting]) || definition.address;
  return { name: displayNames[address.toLowerCase()] || clean(values['email.senderName']) || 'Better Getafe', address };
}

export const accountSender = values => ({ name: clean(values['email.senderName']) || 'Better Getafe', address: clean(values['email.senderEmail']) });

// Replies always go to a monitored inbox, never back to a no-reply address.
export function supportReplyAddress(values = {}) {
  const configured = clean(values['email.replyTo']);
  return !configured || isNoReply(configured) || same(configured, senderFor('system', values).address) ? SUPPORT_REPLY_ADDRESS : configured;
}

// A notice already delivered to the support inbox cannot usefully be answered
// to itself, so there the reply goes to the person who sent the report.
export function replyAddressFor(to, values = {}, submitter = '') {
  const support = supportReplyAddress(values);
  const person = clean(submitter);
  return same(to, support) && person && !isNoReply(person) && /^[^\s@<>,;]+@[^\s@<>,;]+$/.test(person) ? person : support;
}

export function activeSenders(values = {}) {
  const senders = Object.keys(senderPurposes).map(purpose => ({ purpose, ...senderFor(purpose, values) }));
  return senders.filter((sender, index) => senders.findIndex(item => same(item.address, sender.address)) === index);
}
