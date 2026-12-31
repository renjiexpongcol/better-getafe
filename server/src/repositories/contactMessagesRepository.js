import crypto from 'node:crypto';
import { withRepository } from '../database/orm.js';
import { ContactMessage } from '../entities/index.js';

export async function createContactMessage({ referenceNumber, name, email, category, subject, message }) {
  const id = crypto.randomUUID();
  await withRepository(ContactMessage, messages => messages.insert({
    id, reference_number: referenceNumber, name, email, category, subject, message, status: 'new',
  }), 'portalDatabase');
  return { id, referenceNumber };
}

export async function updateContactAcknowledgement(referenceNumber, status, sentAt = null) {
  await withRepository(ContactMessage, messages => messages.update(
    { reference_number: referenceNumber },
    { acknowledgement_status: status, acknowledgement_sent_at: sentAt, updated_at: () => 'CURRENT_TIMESTAMP' },
  ), 'portalDatabase');
}
