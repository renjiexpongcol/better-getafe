const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

function emailFrame({ portalName, logoUrl, websiteUrl, contactEmail, privacyUrl, unsubscribeUrl, preheader, body }) {
  const logo = /^https:\/\//i.test(logoUrl || '')
    ? `<img src="${escapeHtml(logoUrl)}" width="48" height="48" alt="" style="display:block;width:48px;height:48px;object-fit:contain;margin:0 auto 10px">`
    : '';
  const footer = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e6edf3"><tr><td align="center" style="padding:18px 24px;color:#718198;font-size:12px;line-height:1.7">${escapeHtml(portalName)} · Getafe, Bohol, Philippines<br><a href="${escapeHtml(websiteUrl)}" style="color:#185b91">Official website</a> · <a href="${escapeHtml(privacyUrl)}" style="color:#185b91">Privacy policy</a>${contactEmail ? ` · <a href="mailto:${escapeHtml(contactEmail)}" style="color:#185b91">Contact</a>` : ''}${unsubscribeUrl ? `<br><a href="${escapeHtml(unsubscribeUrl)}" style="color:#185b91">Unsubscribe from email updates</a>` : ''}<br>This is an automated message from the Municipality of Getafe.</td></tr></table>`;
  return `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;background:#f1f5f9;color:#172b45;font-family:Arial,Helvetica,sans-serif"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f5f9"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#fff;border:1px solid #dce5ee;border-radius:14px;overflow:hidden"><tr><td align="center" style="padding:22px 24px;background:#12375d;color:#fff">${logo}<div style="font-size:19px;font-weight:700;line-height:1.35">${escapeHtml(portalName)}</div><div style="margin-top:5px;color:#d5e5f4;font-size:11px;letter-spacing:1px;text-transform:uppercase">Official Getafe Citizen Portal</div></td></tr><tr><td style="padding:28px 30px">${body}</td></tr><tr><td style="padding:0">${footer}</td></tr></table></td></tr></table></body></html>`;
}

function base({ portalName = 'Municipality of Getafe', logoUrl, websiteUrl, contactEmail = '', privacyUrl, unsubscribeUrl }) {
  return { portalName, logoUrl, websiteUrl, contactEmail, privacyUrl, unsubscribeUrl };
}

export function newsletterConfirmationEmail(options) {
  const values = base(options);
  const confirmUrl = String(options.confirmUrl || '');
  const title = 'Confirm your Getafe updates subscription';
  const body = `<h1 style="margin:0 0 14px;text-align:center;font-size:24px;line-height:1.25;color:#172b45">Confirm your email address</h1><p style="margin:0 0 20px;color:#53677d;font-size:15px;line-height:1.7">Confirm that you want to receive local news, community events, municipal activities, and important public advisories from Getafe.</p><p style="margin:0 0 22px;text-align:center"><a href="${escapeHtml(confirmUrl)}" style="display:inline-block;padding:13px 22px;border-radius:7px;background:#1e5686;color:#fff;font-weight:700;text-decoration:none">Confirm subscription</a></p><p style="margin:0;color:#718198;font-size:12px;line-height:1.6">This link expires in 24 hours. If you did not request these updates, you can ignore this message.</p>`;
  const html = emailFrame({ ...values, preheader: 'Confirm your email to activate Getafe updates.', body });
  const text = `${values.portalName}\n\nConfirm your email address\n\nConfirm that you want to receive local news, community events, municipal activities, and public advisories from Getafe.\n\nConfirm subscription: ${confirmUrl}\nThis link expires in 24 hours. If you did not request these updates, ignore this message.`;
  return { subject: title, text, html };
}

export function newsletterWelcomeEmail(options) {
  const values = base(options);
  const title = 'Welcome to Getafe updates';
  const body = `<h1 style="margin:0 0 14px;text-align:center;font-size:24px;line-height:1.25;color:#172b45">You’re subscribed</h1><p style="margin:0 0 14px;color:#53677d;font-size:15px;line-height:1.7">Thank you for confirming your email. You’ll receive verified updates from the Municipality of Getafe, including:</p><ul style="margin:0 0 22px;padding-left:22px;color:#53677d;font-size:15px;line-height:1.8"><li>Municipal news and announcements</li><li>Community events and activities</li><li>Service and program updates</li><li>Important public and emergency advisories</li></ul><p style="margin:0;text-align:center"><a href="${escapeHtml(values.websiteUrl)}" style="display:inline-block;padding:12px 20px;border-radius:7px;background:#1e5686;color:#fff;font-weight:700;text-decoration:none">Visit the Getafe Portal</a></p>`;
  const html = emailFrame({ ...values, preheader: 'Welcome to official news and updates from Getafe.', body });
  const text = `${values.portalName}\n\nYou’re subscribed to Getafe updates. You’ll receive municipal news, community events, service updates, and public advisories.\n\nVisit the portal: ${values.websiteUrl}`;
  return { subject: title, text, html };
}

export function announcementNewsletterEmail(options) {
  const values = base(options);
  const title = String(options.title || 'Getafe municipal update').slice(0, 255);
  const excerpt = String(options.excerpt || '').slice(0, 4000);
  const readUrl = String(options.readUrl || values.websiteUrl);
  const image = /^https:\/\//i.test(options.imageUrl || '')
    ? `<tr><td><a href="${escapeHtml(readUrl)}"><img src="${escapeHtml(options.imageUrl)}" alt="${escapeHtml(options.imageAlt || title)}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0"></a></td></tr>`
    : '';
  const published = options.publishedAt ? new Date(options.publishedAt).toLocaleDateString('en-PH', { dateStyle: 'long', timeZone: 'Asia/Manila' }) : '';
  const body = `<h1 style="margin:0 0 8px;font-size:23px;line-height:1.3;color:#172b45">${escapeHtml(title)}</h1>${published ? `<p style="margin:0 0 16px;color:#718198;font-size:13px">Published ${escapeHtml(published)}</p>` : ''}<p style="margin:0 0 22px;color:#53677d;font-size:15px;line-height:1.7">${escapeHtml(excerpt)}</p><p style="margin:0;text-align:center"><a href="${escapeHtml(readUrl)}" style="display:inline-block;padding:12px 22px;border-radius:7px;background:#1e5686;color:#fff;font-weight:700;text-decoration:none">Read more</a></p>`;
  const html = emailFrame({ ...values, preheader: excerpt || title, body: image ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:-28px -30px 24px;width:calc(100% + 60px)">${image}</table>${body}` : body });
  const text = `${values.portalName}\n\n${title}${published ? `\nPublished ${published}` : ''}\n\n${excerpt}\n\nRead more: ${readUrl}`;
  return { subject: title, text, html };
}

export function newsletterPreviewEmail(options) {
  return announcementNewsletterEmail({ ...options, title: options.title || 'Getafe update preview', excerpt: options.excerpt || 'This is a preview of your Getafe newsletter email.', readUrl: options.readUrl || options.websiteUrl });
}

export function newsletterUnsubscribeEmail(options) {
  const values = base(options);
  const title = 'You’ve been unsubscribed from Getafe updates';
  const body = `<h1 style="margin:0 0 14px;text-align:center;font-size:23px;line-height:1.3;color:#172b45">You’re unsubscribed</h1><p style="margin:0;color:#53677d;font-size:15px;line-height:1.7">This email address has been removed from Getafe newsletter delivery. You will not receive further newsletter messages unless you subscribe again.</p>`;
  const html = emailFrame({ ...values, preheader: 'Your email address was removed from Getafe newsletter delivery.', body });
  const text = `${values.portalName}\n\nYou have been unsubscribed from Getafe updates. This email address has been removed from newsletter delivery.`;
  return { subject: title, text, html };
}

export function applyNewsletterTemplate(template, options) {
  if (!template) return null;
  const substitutions = {
    title: String(options.title || ''), excerpt: String(options.excerpt || ''), portalName: String(options.portalName || 'Municipality of Getafe'),
  };
  const substitute = value => String(value || '').replace(/\{\{(title|excerpt|portalName)\}\}/g, (_match, key) => substitutions[key]);
  const values = base(options);
  const subject = substitute(template.subject_template).trim().slice(0, 255);
  const heading = substitute(template.heading_template).trim().slice(0, 255);
  const bodyText = substitute(template.body_template).trim().slice(0, 4000);
  if (!subject || !heading || !bodyText) return null;
  const image = /^https:\/\//i.test(options.imageUrl || '')
    ? `<p style="margin:0 0 18px"><img src="${escapeHtml(options.imageUrl)}" alt="${escapeHtml(options.imageAlt || options.title || '')}" width="540" style="display:block;width:100%;height:auto;border-radius:8px"></p>` : '';
  const paragraphs = bodyText.split(/\n{2,}/).map(part => `<p style="margin:0 0 16px;color:#53677d;font-size:15px;line-height:1.7">${escapeHtml(part).replace(/\n/g, '<br>')}</p>`).join('');
  const actionUrl = options.confirmUrl || options.readUrl || options.websiteUrl;
  const actionLabel = options.confirmUrl ? 'Confirm subscription' : options.readUrl ? 'Read more' : 'Visit the Getafe Portal';
  const action = actionUrl ? `<p style="margin:20px 0;text-align:center"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:12px 22px;border-radius:7px;background:#1e5686;color:#fff;font-weight:700;text-decoration:none">${actionLabel}</a></p>` : '';
  const expiryNote = options.confirmUrl ? `<p style="margin:0;color:#718198;font-size:12px;line-height:1.6">This confirmation link expires in 24 hours. If you did not request these updates, you can ignore this email.</p>` : '';
  const expiryText = options.confirmUrl ? '\n\nThis confirmation link expires in 24 hours. If you did not request these updates, you can ignore this email.' : '';
  const html = emailFrame({ ...values, preheader: bodyText, body: `${image}<h1 style="margin:0 0 14px;font-size:23px;line-height:1.3;color:#172b45">${escapeHtml(heading)}</h1>${paragraphs}${action}${expiryNote}` });
  const text = `${values.portalName}\n\n${heading}\n\n${bodyText}${actionUrl ? `\n\n${actionLabel}: ${actionUrl}` : ''}${expiryText}`;
  return { subject, text, html };
}
