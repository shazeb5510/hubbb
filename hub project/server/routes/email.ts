import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { cleanString, escapeHtml, isValidHttpUrl, resolveSafeAppUrl } from '../security.ts';
import { verifyFirebaseIdToken } from './billing.ts';

const DEFAULT_PUBLISHER_EMAIL = 'khanyousra2005@gmail.com';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CV_MAX_BYTES = 460800;
const CV_MAX_BASE64_LEN = 620000;
const CV_ALLOWED_MIMES = new Set<string>([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
]);

export const EMAIL_EVENT_TYPES = [
  'internship_application',
  'internship_status',
  'project_shared',
  'project_collaboration',
  'project_status',
  'community_joined',
  'accommodation_inquiry',
  'accommodation_status',
] as const;

export type EmailEventType = (typeof EMAIL_EVENT_TYPES)[number];
const EVENT_TYPE_SET = new Set<string>(EMAIL_EVENT_TYPES);
const STATUS_EVENT_TYPES = new Set<string>([
  'internship_status',
  'project_status',
  'accommodation_status',
]);

const EMAIL_STAGES = ['Received', 'Processing', 'Confirmed', 'Declined'] as const;
type EmailStage = (typeof EMAIL_STAGES)[number];
const STAGE_SET = new Set<string>(EMAIL_STAGES);

const EVENT_LABELS: Record<EmailEventType, string> = {
  internship_application: 'Internship Application',
  internship_status: 'Internship Status Update',
  project_shared: 'Shared FYP Project Idea',
  project_collaboration: 'FYP Collaboration Request',
  project_status: 'Project Collaboration Update',
  community_joined: 'Community Membership',
  accommodation_inquiry: 'Student Accommodation Inquiry',
  accommodation_status: 'Accommodation Inquiry Update',
};

function stripHeaderCrlf(value: string): string {
  return value.replaceAll('\r', ' ').replaceAll('\n', ' ').trim();
}

function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() || 'cv.pdf';
  const cleaned = stripHeaderCrlf(base).replace(/[^\w.\- ()]/g, '_').slice(0, 180);
  return cleaned || 'cv.pdf';
}

function isValidEmail(raw: string): boolean {
  return raw.length >= 5 && raw.length <= 254 && EMAIL_RE.test(raw);
}

function resolvePublisherEmail(): string {
  const envVal = (process.env.PUBLISHER_EMAIL ?? '').trim().toLowerCase();
  return isValidEmail(envVal) ? envVal : DEFAULT_PUBLISHER_EMAIL;
}

function getResendConfig(): { apiKey: string; from: string } | null {
  const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_RESEND_API_KEY' || !apiKey.startsWith('re_') || apiKey.length < 10) {
    return null;
  }
  const rawFrom = stripHeaderCrlf(process.env.EMAIL_FROM ?? '').slice(0, 160);
  const from = rawFrom && rawFrom.includes('@') ? rawFrom : 'HUB <onboarding@resend.dev>';
  return { apiKey, from };
}

const emailRateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 25;

function checkEmailRateLimit(key: string): boolean {
  const now = Date.now();
  if (emailRateBuckets.size > 5000) {
    for (const [k, v] of emailRateBuckets.entries()) {
      if (now >= v.resetAt) emailRateBuckets.delete(k);
    }
  }
  const bucket = emailRateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    emailRateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_MAX_REQUESTS) {
    return false;
  }
  bucket.count += 1;
  return true;
}

interface ResendAttachment {
  filename: string;
  content: string;
}

async function sendViaResend(
  config: { apiKey: string; from: string },
  params: {
    to: string;
    subject: string;
    text: string;
    html: string;
    replyTo?: string;
    attachments?: ResendAttachment[];
  }
): Promise<boolean> {
  const payload: Record<string, unknown> = {
    from: config.from,
    to: [params.to],
    subject: stripHeaderCrlf(params.subject).slice(0, 200),
    text: params.text,
    html: params.html,
  };
  if (params.replyTo && isValidEmail(params.replyTo)) {
    payload.reply_to = params.replyTo;
  }
  if (params.attachments && params.attachments.length > 0) {
    payload.attachments = params.attachments;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function buildStageMessage(eventType: EmailEventType, stage: EmailStage, listingTitle: string): string {
  const label = EVENT_LABELS[eventType];
  const titlePart = listingTitle ? `"${listingTitle}"` : 'your submission';
  if (stage === 'Confirmed') {
    if (eventType === 'community_joined') {
      return `Your membership in ${titlePart} is confirmed and active. Welcome to the HUB community!`;
    }
    return `Good news! Your ${label.toLowerCase()} for ${titlePart} has been confirmed. Please check your HUB Dashboard for next steps and contact details.`;
  }
  if (stage === 'Declined') {
    return `Your ${label.toLowerCase()} for ${titlePart} could not be approved at this time. You can review the status in your HUB Dashboard and explore other opportunities on HUB.`;
  }
  if (stage === 'Processing') {
    return `Your ${label.toLowerCase()} for ${titlePart} is currently being reviewed and processed. We will send you another confirmation email as soon as a final decision is made.`;
  }
  return `We have securely received your ${label.toLowerCase()} for ${titlePart}. Your details are now queued for verification and processing, and you will be notified as soon as it is confirmed.`;
}

function renderEmailHtml(params: {
  heading: string;
  stage: EmailStage;
  referenceCode: string;
  lead: string;
  details: Array<{ label: string; value: string }>;
  footerNote: string;
  appUrl: string;
}): string {
  const stageColor =
    params.stage === 'Confirmed'
      ? '#0f766e'
      : params.stage === 'Declined'
        ? '#b91c1c'
        : params.stage === 'Processing'
          ? '#b45309'
          : '#0b2545';
  const stageBg =
    params.stage === 'Confirmed'
      ? '#ccfbf1'
      : params.stage === 'Declined'
        ? '#fee2e2'
        : params.stage === 'Processing'
          ? '#fef3c7'
          : '#e2e8f0';

  const rowsHtml = params.details
    .map(
      (d) =>
        `<tr><td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;font-weight:600;color:#334155;width:160px;vertical-align:top;">${escapeHtml(d.label)}</td><td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#1e293b;white-space:pre-wrap;">${escapeHtml(d.value)}</td></tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en"><body style="margin:0;padding:24px;background:#f5f7fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e293b;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #dce4ec;border-radius:10px;overflow:hidden;">
    <div style="background:#0b2545;color:#ffffff;padding:20px 24px;">
      <div style="font-size:18px;font-weight:700;letter-spacing:0.3px;">HUB <span style="color:#14b8a6;">| Connect, Learn, Grow</span></div>
      <div style="font-size:13px;color:#cbd5e1;margin-top:4px;">${escapeHtml(params.heading)}</div>
    </div>
    <div style="padding:24px;">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${stageBg};color:${stageColor};font-size:12px;font-weight:700;">${escapeHtml(params.stage)}</span>
      <span style="display:inline-block;margin-left:8px;font-size:12px;color:#64748b;">Ref: ${escapeHtml(params.referenceCode)}</span>
      <p style="font-size:14px;line-height:1.6;margin:16px 0;">${escapeHtml(params.lead)}</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin:16px 0;border:1px solid #e5e7eb;">${rowsHtml}</table>
      <div style="margin-top:20px;">
        <a href="${escapeHtml(params.appUrl)}" style="display:inline-block;padding:10px 18px;border-radius:6px;background:#0b2545;color:#14b8a6;text-decoration:none;font-weight:600;font-size:13px;">Open HUB Dashboard</a>
      </div>
      <p style="font-size:12px;color:#64748b;margin-top:20px;line-height:1.5;">${escapeHtml(params.footerNote)}</p>
    </div>
  </div>
</body></html>`;
}

function buildPlainText(params: {
  heading: string;
  stage: EmailStage;
  referenceCode: string;
  lead: string;
  details: Array<{ label: string; value: string }>;
  footerNote: string;
}): string {
  const lines = [
    'HUB | Connect, Learn, Grow',
    params.heading,
    `Status: ${params.stage} | Reference: ${params.referenceCode}`,
    '',
    params.lead,
    '',
    ...params.details.map((d) => `${d.label}: ${d.value}`),
    '',
    params.footerNote,
  ];
  return lines.join('\n').slice(0, 3900);
}

export const emailRouter = Router();

emailRouter.get('/emails/config', (_req: Request, res: Response) => {
  const resend = getResendConfig();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    mode: resend ? 'resend' : 'logged',
    publisherEmail: resolvePublisherEmail(),
    supportedEvents: EMAIL_EVENT_TYPES,
  });
});

emailRouter.post('/emails/notify', async (req: Request, res: Response) => {
  const clientIp = req.ip || 'unknown';
  if (!checkEmailRateLimit(`ip:${clientIp}`)) {
    res.status(429).json({ error: 'Too many email verification requests. Please wait a few minutes.' });
    return;
  }

  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required to send verification emails.' });
    return;
  }
  const verified = await verifyFirebaseIdToken(authHeader.slice(7).trim());
  if (!verified.ok) {
    res.status(verified.status).json({ error: verified.message });
    return;
  }
  if (!verified.user.emailVerified) {
    res.status(403).json({ error: 'Please verify your email address first.' });
    return;
  }
  if (!checkEmailRateLimit(`uid:${verified.user.uid}`)) {
    res.status(429).json({ error: 'Too many email verification requests for this account.' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const eventType = cleanString(body.eventType, 40) as EmailEventType;
  if (!EVENT_TYPE_SET.has(eventType)) {
    res.status(400).json({ error: 'Invalid email notification event type.' });
    return;
  }
  const rawStage = cleanString(body.stage, 20);
  const stage: EmailStage = STAGE_SET.has(rawStage) ? (rawStage as EmailStage) : 'Received';
  const listingTitle = stripHeaderCrlf(cleanString(body.listingTitle, 160)) || 'HUB Listing';
  const userName = stripHeaderCrlf(cleanString(body.userName, 120)) || 'HUB Member';
  const rawUserEmail = cleanString(body.userEmail, 254).toLowerCase();
  const isStatusEvent = STATUS_EVENT_TYPES.has(eventType);

  // Prevent open-relay spoofing: submission confirmations must target the signed-in caller's verified email.
  const targetUserEmail = isStatusEvent ? rawUserEmail : verified.user.email;
  if (!isValidEmail(targetUserEmail)) {
    res.status(400).json({ error: 'A valid recipient email address is required.' });
    return;
  }

  const summary = cleanString(body.summary, 1800);
  const statusLabel = stripHeaderCrlf(cleanString(body.statusLabel, 60));
  const cvUrlRaw = cleanString(body.cvUrl, 500);
  const cvUrl = cvUrlRaw && isValidHttpUrl(cvUrlRaw) ? cvUrlRaw : '';
  const cvSummary = cleanString(body.cvSummary, 1500);
  const portfolioUrlRaw = cleanString(body.portfolioUrl, 300);
  const portfolioUrl = portfolioUrlRaw && isValidHttpUrl(portfolioUrlRaw) ? portfolioUrlRaw : '';

  let cvAttachment: { fileName: string; mimeType: string; fileSize: number; base64Data: string } | null = null;
  if (
    eventType === 'internship_application' &&
    body.cvFile &&
    typeof body.cvFile === 'object' &&
    !Array.isArray(body.cvFile)
  ) {
    const f = body.cvFile as Record<string, unknown>;
    const fileName = sanitizeFileName(cleanString(f.fileName, 180));
    const mimeType = cleanString(f.mimeType, 120);
    const fileSize = Math.floor(Number(f.fileSize || 0));
    const base64Data = typeof f.base64Data === 'string' ? f.base64Data.trim() : '';
    if (!CV_ALLOWED_MIMES.has(mimeType)) {
      res.status(400).json({ error: 'CV attachment must be a PDF, DOC, DOCX, or TXT file.' });
      return;
    }
    if (fileSize < 1 || fileSize > CV_MAX_BYTES || base64Data.length < 1 || base64Data.length > CV_MAX_BASE64_LEN) {
      res.status(400).json({ error: 'CV attachment exceeds the 450 KB limit.' });
      return;
    }
    cvAttachment = { fileName, mimeType, fileSize, base64Data };
  }

  const publisherEmail = resolvePublisherEmail();
  const appUrl = resolveSafeAppUrl();
  const referenceCode = `HUB-VER-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const eventLabel = EVENT_LABELS[eventType];

  const commonDetails: Array<{ label: string; value: string }> = [
    { label: 'Activity', value: eventLabel },
    { label: 'Listing / Item', value: listingTitle },
    { label: 'Member Name', value: userName },
    { label: 'Member Email', value: targetUserEmail },
    { label: 'Current Stage', value: statusLabel ? `${stage} (${statusLabel})` : stage },
  ];
  if (summary) commonDetails.push({ label: 'Submitted Details', value: summary });
  if (portfolioUrl) commonDetails.push({ label: 'Portfolio URL', value: portfolioUrl });
  if (cvAttachment) {
    const kb = Math.max(1, Math.round(cvAttachment.fileSize / 1024));
    commonDetails.push({ label: 'CV Attachment', value: `${cvAttachment.fileName} (${kb} KB)` });
  }
  if (cvUrl) commonDetails.push({ label: 'CV Link', value: cvUrl });
  if (cvSummary) commonDetails.push({ label: 'CV Highlights', value: cvSummary });

  const userSubject = stripHeaderCrlf(`[HUB] ${stage}: ${listingTitle} (${referenceCode})`).slice(0, 200);
  const userLead = buildStageMessage(eventType, stage, listingTitle);
  const userFooter = `Your submission is logged under reference ${referenceCode}. A verification copy has also been prepared for the HUB publisher (${publisherEmail}). You can check live updates anytime in your HUB Dashboard.`;
  const userText = buildPlainText({
    heading: `Submission ${stage} — ${eventLabel}`,
    stage,
    referenceCode,
    lead: userLead,
    details: commonDetails,
    footerNote: userFooter,
  });
  const userHtml = renderEmailHtml({
    heading: `Submission ${stage} — ${eventLabel}`,
    stage,
    referenceCode,
    lead: userLead,
    details: commonDetails,
    footerNote: userFooter,
    appUrl,
  });

  const pubSubject = stripHeaderCrlf(`[HUB Verify] ${eventLabel}: ${listingTitle} (${referenceCode})`).slice(0, 200);
  const pubLead = cvAttachment
    ? `${userName} (${targetUserEmail}) submitted a ${eventLabel.toLowerCase()} for "${listingTitle}". Their CV file (${cvAttachment.fileName}) is attached/recorded for publisher verification.`
    : `${userName} (${targetUserEmail}) triggered a ${eventLabel.toLowerCase()} event for "${listingTitle}". Review and confirm from the HUB Dashboard.`;
  const pubFooter = `Publisher inbox: ${publisherEmail}. Reference code: ${referenceCode}.`;
  const pubText = buildPlainText({
    heading: `Publisher Verification — ${eventLabel}`,
    stage,
    referenceCode,
    lead: pubLead,
    details: commonDetails,
    footerNote: pubFooter,
  });
  const pubHtml = renderEmailHtml({
    heading: `Publisher Verification — ${eventLabel}`,
    stage,
    referenceCode,
    lead: pubLead,
    details: commonDetails,
    footerNote: pubFooter,
    appUrl,
  });

  const resend = getResendConfig();
  let userDelivery: 'Sent' | 'Queued' | 'Failed' = 'Queued';
  let pubDelivery: 'Sent' | 'Queued' | 'Failed' = 'Queued';

  if (resend) {
    const [uOk, pOk] = await Promise.all([
      sendViaResend(resend, {
        to: targetUserEmail,
        subject: userSubject,
        text: userText,
        html: userHtml,
        replyTo: publisherEmail,
      }),
      sendViaResend(resend, {
        to: publisherEmail,
        subject: pubSubject,
        text: pubText,
        html: pubHtml,
        replyTo: targetUserEmail,
        attachments: cvAttachment
          ? [{ filename: cvAttachment.fileName, content: cvAttachment.base64Data }]
          : undefined,
      }),
    ]);
    userDelivery = uOk ? 'Sent' : 'Failed';
    pubDelivery = pOk ? 'Sent' : 'Failed';
  }

  const mode = resend ? 'resend' : 'logged';
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    mode,
    referenceCode,
    publisherEmail,
    stage,
    userEmailPayload: {
      recipientEmail: targetUserEmail,
      recipientRole: 'user',
      subject: userSubject,
      bodyText: userText,
      hasCvAttachment: Boolean(cvAttachment),
      cvFileName: cvAttachment ? cvAttachment.fileName : '',
      cvUrl,
      deliveryStatus: userDelivery,
    },
    publisherEmailPayload: {
      recipientEmail: publisherEmail,
      recipientRole: 'publisher',
      subject: pubSubject,
      bodyText: pubText,
      hasCvAttachment: Boolean(cvAttachment),
      cvFileName: cvAttachment ? cvAttachment.fileName : '',
      cvUrl,
      deliveryStatus: pubDelivery,
    },
    message:
      mode === 'resend' && userDelivery === 'Sent' && pubDelivery === 'Sent'
        ? `Confirmation email sent to ${targetUserEmail} and verification copy sent to ${publisherEmail} (Ref: ${referenceCode}).`
        : mode === 'resend'
          ? `Confirmation saved (Ref: ${referenceCode}). Some outbound emails could not be delivered right now; full copy recorded in HUB.`
          : `Confirmation & publisher verification recorded (Ref: ${referenceCode}) for ${targetUserEmail} and ${publisherEmail}.`,
  });
});
