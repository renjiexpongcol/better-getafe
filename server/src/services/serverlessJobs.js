import { withRedisLock, drainEmailJobs, recoverEmailJobs } from './redisInfrastructure.js';
import { recoveryJobsAllowed } from '../database/workerRecovery.js';
import { retainBackgroundTask } from './backgroundTask.js';
import crypto from 'node:crypto';

let pending, nextAttemptAt = 0, pendingEmail, nextEmailAttemptAt = 0, pendingKnowledge, nextKnowledgeAttemptAt = 0, pendingNewsletter, nextNewsletterAttemptAt = 0;
export function kickNotificationJobs() {
  if (process.env.VERCEL !== '1' || pending || Date.now() < nextAttemptAt) return pending;
  nextAttemptAt = Date.now() + 15000;
  pending = runServerlessJob('notifications').finally(() => { pending = null; });
  return retainBackgroundTask(pending);
}
export function kickEmailJobs() {
  if (process.env.VERCEL !== '1' || pendingEmail || Date.now() < nextEmailAttemptAt) return pendingEmail;
  nextEmailAttemptAt = Date.now() + 1000;
  pendingEmail = runServerlessJob('email').finally(() => { pendingEmail = null; });
  return retainBackgroundTask(pendingEmail);
}
export function kickKnowledgeJobs() {
  if (process.env.VERCEL !== '1' || pendingKnowledge || Date.now() < nextKnowledgeAttemptAt) return pendingKnowledge;
  nextKnowledgeAttemptAt = Date.now() + 15000;
  pendingKnowledge = runServerlessJob('knowledge').finally(() => { pendingKnowledge = null; });
  return retainBackgroundTask(pendingKnowledge);
}
export function kickNewsletterJobs() {
  if (process.env.VERCEL !== '1' || pendingNewsletter || Date.now() < nextNewsletterAttemptAt) return pendingNewsletter;
  nextNewsletterAttemptAt = Date.now() + 5000;
  pendingNewsletter = runServerlessJob('newsletter').finally(() => { pendingNewsletter = null; });
  return retainBackgroundTask(pendingNewsletter);
}
export async function runServerlessJob(name, dependencies = {}) {
  if (!await (dependencies.recovery || recoveryJobsAllowed)()) return { paused: true, reason: 'BACKGROUND_RECOVERY_PAUSED' };
  const lockName = name === 'email' ? 'notifications' : name;
  const lockDuration = ['notifications', 'email'].includes(name) ? 150000 : name === 'newsletter' ? 170000 : 55000;
  const locked = await (dependencies.lock || withRedisLock)(`bounded-job:${lockName}`, lockDuration, async () => {
    if (name === 'notifications') {
      const { drainEserviceOutbox } = await import('./eserviceRoutes.js');
      const staff = await import('./staffNotifications.js');
      const delivery = await import('./notificationService.js');
      const { sendEmail, emailHealth } = await import('./email.js');
      const outbox = await drainEserviceOutbox(undefined, { limit: 20, budgetMs: 15000 });
      const staffNotifications = await staff.drainStaffNotifications({ limit: 20, budgetMs: 15000 });
      if (emailHealth().status !== 'healthy') return { outbox, staffNotifications, email: 'unavailable' };
      await recoverEmailJobs();
      const sent = await drainEmailJobs(async message => {
        if (message.deliveryId && !await delivery.validateQueuedNotification(message.deliveryId)) return;
        if (message.staffNotificationId && !await staff.validateStaffEmailDelivery(message.staffNotificationId, message.to)) return;
        await sendEmail(message.to, message.subject, message.text, undefined, undefined, message.attachments || [], message.html, { purpose: message.purpose, submitter: message.submitter });
        await staff.markStaffEmailDelivery(message.staffNotificationId, true);
        await delivery.markNotificationDeliverySent(message.deliveryId);
      }, async (message, _job, error) => {
        await staff.markStaffEmailDelivery(message.staffNotificationId, false);
        await delivery.markNotificationDeliveryFailed(message.deliveryId, error);
      }, { limit: 50, budgetMs: 40000 });
      return { outbox, staffNotifications, sent };
    }
    if (name === 'email') {
      const { sendEmail, emailHealth } = await import('./email.js');
      if (emailHealth().status !== 'healthy') return { paused: true };
      const delivery = await import('./notificationService.js');
      const staff = await import('./staffNotifications.js');
      await recoverEmailJobs();
      const sent = await drainEmailJobs(async message => {
        if (message.deliveryId && !await delivery.validateQueuedNotification(message.deliveryId)) return;
        if (message.staffNotificationId && !await staff.validateStaffEmailDelivery(message.staffNotificationId, message.to)) return;
        await sendEmail(message.to, message.subject, message.text, undefined, undefined, message.attachments || [], message.html, { purpose: message.purpose, submitter: message.submitter });
        await staff.markStaffEmailDelivery(message.staffNotificationId, true);
        await delivery.markNotificationDeliverySent(message.deliveryId);
      }, async (message, _job, error) => {
        await staff.markStaffEmailDelivery(message.staffNotificationId, false);
        await delivery.markNotificationDeliveryFailed(message.deliveryId, error);
      }, { limit: 50, budgetMs: 40000 });
      return { sent };
    }
    if (name === 'newsletter') {
      const { runNewsletterDeliveryJob } = await import('./newsletterDelivery.js');
      return runNewsletterDeliveryJob({ campaignLimit: 20, deliveryLimit: 40, budgetMs: 40000 });
    }
    if (name === 'knowledge') {
      const { isAiOperationEnabled } = await (dependencies.importModule || (path => import(path)))('./aiManagement.js');
      if (!await isAiOperationEnabled('knowledge_base')) return { disabled: true };
      const { processAiKnowledgeJobs } = await (dependencies.importModule || (path => import(path)))('./aiKnowledgeBase.js');
      const deadline = Date.now() + 25000;
      let processed = 0;
      while (Date.now() < deadline) {
        const count = await processAiKnowledgeJobs(3);
        processed += count;
        if (!count) break;
      }
      return { processed };
    }
    if (name === 'integrations') {
      if (!process.env.INTEGRATION_VAULT_KEYS || process.env.INTEGRATION_VAULT_KEYS === '{}') return { disabled: true };
      const { integrationHub } = await import('../integrationHub/service.js');
      const job = await integrationHub.repo.claim(`bounded-${crypto.randomUUID()}`);
      if (job) await integrationHub.run(job, AbortSignal.timeout(40000));
      return { processed: job ? 1 : 0 };
    }
    throw Object.assign(new Error('Unknown bounded job.'), { status: 404 });
  });
  return locked.acquired ? locked.value : { busy: true };
}
