import crypto from 'node:crypto';
import type { JsonWebKey, KeyObject } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { cleanString, resolveSafeAppUrl } from '../security.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(currentDir, '..', '..');
const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DOC_ID_RE = /^[a-zA-Z0-9_\-]+$/;
const FORBIDDEN_CARD_KEYS = new Set([
  'cardnumber',
  'card_number',
  'pan',
  'cvv',
  'cvc',
  'cvn',
  'pin',
  'mpin',
  'm_pin',
  'securitycode',
  'security_code',
]);

export const ALLOWED_PAYMENT_PROVIDERS = [
  'JazzCash',
  'EasyPaisa',
  'Mastercard',
  'Visa Card',
] as const;

export type PaymentProvider = (typeof ALLOWED_PAYMENT_PROVIDERS)[number];
const ALLOWED_PROVIDER_SET = new Set<string>(ALLOWED_PAYMENT_PROVIDERS);

function loadFirebaseProjectId(): string {
  try {
    const cfgPath = path.join(ROOT_DIR, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: unknown };
      if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        return parsed.projectId.trim();
      }
    }
  } catch {
    // fallback below
  }
  return 'divine-wares-3m2sj';
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

export interface BillingPlanSpec {
  id: 'free' | 'premium_monthly' | 'premium_yearly';
  name: string;
  interval: 'monthly' | 'yearly';
  amountPkr: number;
  currency: 'PKR';
  badge: string;
  features: string[];
}

export const BILLING_PLANS: readonly BillingPlanSpec[] = [
  {
    id: 'free',
    name: 'Free',
    interval: 'monthly',
    amountPkr: 0,
    currency: 'PKR',
    badge: 'Current Starter',
    features: [
      'Browse and join HUB communities',
      'Apply to internships and post FYP ideas',
      'Save bookmarks and receive activity alerts',
    ],
  },
  {
    id: 'premium_monthly',
    name: 'Premium Monthly',
    interval: 'monthly',
    amountPkr: 999,
    currency: 'PKR',
    badge: 'Flexible',
    features: [
      'Gold Premium member badge on your HUB profile',
      'Priority review visibility on applications & inquiries',
      'Downloadable payment receipts and cancel anytime',
      'Access to exclusive Premium internships',
    ],
  },
  {
    id: 'premium_yearly',
    name: 'Premium Yearly',
    interval: 'yearly',
    amountPkr: 7999,
    currency: 'PKR',
    badge: 'Save 33%',
    features: [
      'Everything in Premium Monthly for 12 full months',
      'Save PKR 3,989 compared to paying month-to-month',
      'Downloadable payment receipts and cancel anytime',
      'Access to exclusive Premium internships',
    ],
  },
];

const PAID_PLAN_MAP = new Map<string, BillingPlanSpec>(
  BILLING_PLANS.filter((p) => p.amountPkr > 0).map((p) => [p.id, p])
);

function getStripeSecretKey(): string {
  const key = (process.env.STRIPE_SECRET_KEY ?? '').trim();
  if (!key || key === 'MY_STRIPE_SECRET_KEY' || !key.startsWith('sk_') || key.length < 16) {
    return '';
  }
  return key;
}

interface JwksCacheEntry {
  keys: Map<string, KeyObject>;
  fetchedAt: number;
  expiresAt: number;
}

let jwksCache: JwksCacheEntry | null = null;

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return 3600;
  const seconds = Number.parseInt(match[1], 10);
  if (!Number.isFinite(seconds)) return 3600;
  return Math.max(60, Math.min(21600, seconds));
}

async function getGooglePublicKeys(forceRefresh = false): Promise<Map<string, KeyObject>> {
  const now = Date.now();
  if (!forceRefresh && jwksCache && now < jwksCache.expiresAt) {
    return jwksCache.keys;
  }
  if (forceRefresh && jwksCache && now - jwksCache.fetchedAt < 60_000) {
    return jwksCache.keys;
  }
  const response = await fetch(GOOGLE_JWKS_URL, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error('Unable to fetch Firebase verification keys.');
  }
  const data = (await response.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  const map = new Map<string, KeyObject>();
  if (Array.isArray(data.keys)) {
    for (const jwk of data.keys) {
      if (jwk && typeof jwk.kid === 'string' && jwk.kid) {
        try {
          map.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
        } catch {
          // skip malformed key
        }
      }
    }
  }
  if (map.size === 0) {
    throw new Error('No Firebase signing keys available.');
  }
  const ttlMs = parseMaxAgeSeconds(response.headers.get('cache-control')) * 1000;
  jwksCache = { keys: map, fetchedAt: now, expiresAt: now + ttlMs };
  return map;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replaceAll('-', '+').replaceAll('_', '/');
  const pad = normalized.length % 4;
  const padded = pad === 0 ? normalized : normalized + '='.repeat(4 - pad);
  return Buffer.from(padded, 'base64');
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export async function verifyFirebaseIdToken(
  token: string
): Promise<{ ok: true; user: VerifiedFirebaseToken } | { ok: false; status: number; message: string }> {
  if (!token || token.length > 8192) {
    return { ok: false, status: 401, message: 'Authentication required.' };
  }
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return { ok: false, status: 401, message: 'Invalid authentication token.' };
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: unknown; kid?: unknown };
  let payload: {
    iss?: unknown;
    aud?: unknown;
    sub?: unknown;
    exp?: unknown;
    iat?: unknown;
    email?: unknown;
    email_verified?: unknown;
  };
  try {
    header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as typeof header;
    payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as typeof payload;
  } catch {
    return { ok: false, status: 401, message: 'Invalid authentication token.' };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { ok: false, status: 401, message: 'Unsupported authentication token.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (
    payload.iss !== expectedIss ||
    payload.aud !== FIREBASE_PROJECT_ID ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    payload.sub.length > 128 ||
    !DOC_ID_RE.test(payload.sub) ||
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    payload.exp <= nowSec - 30 ||
    typeof payload.iat !== 'number' ||
    !Number.isFinite(payload.iat) ||
    payload.iat > nowSec + 300 ||
    typeof payload.email !== 'string' ||
    !payload.email
  ) {
    return { ok: false, status: 401, message: 'Authentication token is expired or invalid.' };
  }

  let keys: Map<string, KeyObject>;
  try {
    keys = await getGooglePublicKeys(false);
  } catch {
    return { ok: false, status: 503, message: 'Could not verify your session right now. Please try again.' };
  }

  let publicKey = keys.get(header.kid);
  if (!publicKey) {
    try {
      keys = await getGooglePublicKeys(true);
      publicKey = keys.get(header.kid);
    } catch {
      return { ok: false, status: 503, message: 'Could not verify your session right now. Please try again.' };
    }
  }
  if (!publicKey) {
    return { ok: false, status: 401, message: 'Invalid authentication token signature.' };
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = decodeBase64Url(sigB64);
  const validSig = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  if (!validSig) {
    return { ok: false, status: 401, message: 'Invalid authentication token signature.' };
  }

  return {
    ok: true,
    user: {
      uid: payload.sub,
      email: payload.email.trim().toLowerCase(),
      emailVerified: payload.email_verified === true,
    },
  };
}

const checkoutRateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 20;

function checkCheckoutRateLimit(key: string): boolean {
  const now = Date.now();
  if (checkoutRateBuckets.size > 5000) {
    for (const [k, v] of checkoutRateBuckets.entries()) {
      if (now >= v.resetAt) checkoutRateBuckets.delete(k);
    }
  }
  const bucket = checkoutRateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    checkoutRateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_MAX_REQUESTS) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function hasForbiddenCardFields(body: unknown): boolean {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  for (const key of Object.keys(body as Record<string, unknown>)) {
    if (FORBIDDEN_CARD_KEYS.has(key.toLowerCase())) {
      return true;
    }
  }
  return false;
}

export const billingRouter = Router();

billingRouter.get('/billing/plans', (_req: Request, res: Response) => {
  const mode = getStripeSecretKey() ? 'stripe' : 'sandbox';
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    currency: 'PKR',
    mode,
    supportedProviders: ALLOWED_PAYMENT_PROVIDERS,
    plans: BILLING_PLANS,
  });
});

billingRouter.post('/billing/checkout', async (req: Request, res: Response) => {
  const clientIp = req.ip || 'unknown';
  if (!checkCheckoutRateLimit(clientIp)) {
    res.status(429).json({ error: 'Too many checkout requests. Please wait a few minutes and try again.' });
    return;
  }

  if (hasForbiddenCardFields(req.body)) {
    res.status(400).json({ error: 'Never submit full card numbers, CVV, or PINs.' });
    return;
  }

  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in before starting checkout.' });
    return;
  }
  const idToken = authHeader.slice(7).trim();
  const verified = await verifyFirebaseIdToken(idToken);
  if (!verified.ok) {
    res.status(verified.status).json({ error: verified.message });
    return;
  }
  if (!verified.user.emailVerified) {
    res.status(403).json({ error: 'Please verify your email address before subscribing to Premium.' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const planId = cleanString(body.planId, 40);
  const paymentMethodId = cleanString(body.paymentMethodId, 128);
  const paymentMethodSummary = cleanString(body.paymentMethodSummary, 120);
  const provider = cleanString(body.provider, 40);

  const plan = PAID_PLAN_MAP.get(planId);
  if (!plan) {
    res.status(400).json({ error: 'Please select a valid Premium plan.' });
    return;
  }
  if (!paymentMethodId || !DOC_ID_RE.test(paymentMethodId)) {
    res.status(400).json({ error: 'Please select a saved payment method first.' });
    return;
  }
  if (!paymentMethodSummary) {
    res.status(400).json({ error: 'Payment method summary is required.' });
    return;
  }
  if (!ALLOWED_PROVIDER_SET.has(provider)) {
    res.status(400).json({
      error: 'Please choose a supported payment method: JazzCash, EasyPaisa, Mastercard, or Visa Card.',
    });
    return;
  }

  const hex = crypto.randomBytes(6).toString('hex').toUpperCase();
  const referenceCode = `HUB-SUB-${hex}`;
  const paymentId = `HUB-PAY-${hex}`;
  const receiptNumber = `HUB-RCT-${hex}`;
  const stripeKey = getStripeSecretKey();

  if (stripeKey) {
    const appUrl = resolveSafeAppUrl();
    const form = new URLSearchParams();
    form.set('mode', 'subscription');
    form.set('success_url', `${appUrl}/?billing=success&ref=${encodeURIComponent(referenceCode)}`);
    form.set('cancel_url', `${appUrl}/?billing=cancelled`);
    form.set('customer_email', verified.user.email);
    form.set('client_reference_id', referenceCode);
    form.set('line_items[0][quantity]', '1');
    form.set('line_items[0][price_data][currency]', 'pkr');
    form.set('line_items[0][price_data][unit_amount]', String(plan.amountPkr * 100));
    form.set('line_items[0][price_data][recurring][interval]', plan.interval === 'yearly' ? 'year' : 'month');
    form.set('line_items[0][price_data][product_data][name]', `HUB ${plan.name}`);
    form.set('metadata[userId]', verified.user.uid);
    form.set('metadata[planId]', plan.id);
    form.set('metadata[referenceCode]', referenceCode);

    try {
      const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(10000),
      });
      const stripeData = (await stripeRes.json().catch(() => ({}))) as {
        url?: unknown;
        error?: { message?: unknown };
      };
      if (!stripeRes.ok || typeof stripeData.url !== 'string' || !stripeData.url.startsWith('https://checkout.stripe.com/')) {
        res.status(502).json({ error: 'Unable to start Stripe Checkout right now. Please try again later.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        mode: 'stripe',
        referenceCode,
        paymentId,
        receiptNumber,
        provider,
        planId: plan.id,
        planName: plan.name,
        interval: plan.interval,
        amountPkr: plan.amountPkr,
        currency: plan.currency,
        stripeCheckoutUrl: stripeData.url,
        message: 'Stripe Checkout session created. Complete payment on Stripe, then an Admin confirms activation.',
      });
      return;
    } catch {
      res.status(502).json({ error: 'Unable to reach Stripe right now. Please try again later.' });
      return;
    }
  }

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    mode: 'sandbox',
    referenceCode,
    paymentId,
    receiptNumber,
    provider,
    planId: plan.id,
    planName: plan.name,
    interval: plan.interval,
    amountPkr: plan.amountPkr,
    currency: plan.currency,
    message:
      'Sandbox payment & subscription recorded — no real charge was made. An Admin can activate your Premium subscription under Dashboard → Admin Billing.',
  });
});
