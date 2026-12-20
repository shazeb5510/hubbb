import { Router } from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanString, escapeHtml, isValidHttpUrl } from '../security.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(currentDir, '..', '..');

interface ExternalJob {
  id: string;
  title: string;
  company: string;
  location: string;
  category: string;
  type: string;
  url: string;
  publishedAt: string;
  source: string;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const jobsCache = new Map<string, CacheEntry<ExternalJob[]>>();
const weatherCache = new Map<string, CacheEntry<Record<string, unknown>>>();

const KARACHI_AREAS: Record<string, { label: string; lat: number; lon: number }> = {
  karachi: { label: 'Karachi', lat: 24.8607, lon: 67.0011 },
  'university-road': { label: 'University Road', lat: 24.9204, lon: 67.0942 },
  gulshan: { label: 'Gulshan-e-Iqbal', lat: 24.918, lon: 67.0971 },
  johar: { label: 'Gulistan-e-Johar', lat: 24.9263, lon: 67.1299 },
  saddar: { label: 'Saddar', lat: 24.8532, lon: 67.0226 },
  'north-nazimabad': { label: 'North Nazimabad', lat: 24.9404, lon: 67.0434 },
  clifton: { label: 'Clifton', lat: 24.8138, lon: 67.03 },
};

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Light snow',
  80: 'Rain showers',
  81: 'Moderate showers',
  82: 'Heavy showers',
  95: 'Thunderstorm',
};

const REMOTIVE_ENDPOINT = 'https://remotive.com/api/remote-jobs';
const ARBEITNOW_ENDPOINT = 'https://www.arbeitnow.com/api/job-board-api';
const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

async function fetchLiveJobs(search: string): Promise<ExternalJob[]> {
  const cacheKey = search.toLowerCase();
  const cached = jobsCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  try {
    const url = new URL(REMOTIVE_ENDPOINT);
    url.searchParams.set('limit', '12');
    if (search) url.searchParams.set('search', search);
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'HUB-Student-Platform/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (response.ok) {
      const data = (await response.json()) as { jobs?: Array<Record<string, unknown>> };
      const list = Array.isArray(data.jobs) ? data.jobs : [];
      const mapped: ExternalJob[] = list.slice(0, 9).map((job) => {
        const rawUrl = typeof job.url === 'string' ? job.url : '';
        return {
          id: `remotive-${String(job.id ?? Math.random())}`,
          title: cleanString(job.title, 140) || 'Remote Opportunity',
          company: cleanString(job.company_name, 140) || 'Company',
          location: cleanString(job.candidate_required_location, 100) || 'Worldwide',
          category: cleanString(job.category, 80) || 'General',
          type: 'Remote',
          url: isValidHttpUrl(rawUrl) ? rawUrl : '',
          publishedAt: cleanString(job.publication_date, 30),
          source: 'Remotive API',
        };
      });
      if (mapped.length > 0 || search) {
        jobsCache.set(cacheKey, { value: mapped, expiresAt: Date.now() + CACHE_TTL_MS });
        return mapped;
      }
    }
  } catch {
    // Fall through to secondary public feed
  }

  const fallbackResponse = await fetch(ARBEITNOW_ENDPOINT, {
    headers: { Accept: 'application/json', 'User-Agent': 'HUB-Student-Platform/1.0' },
    signal: AbortSignal.timeout(6000),
  });
  if (!fallbackResponse.ok) throw new Error('Upstream job feed unavailable');

  const fallbackData = (await fallbackResponse.json()) as { data?: Array<Record<string, unknown>> };
  const rows = Array.isArray(fallbackData.data) ? fallbackData.data : [];
  const lower = search.toLowerCase();
  const filtered = lower
    ? rows.filter(
        (r) =>
          String(r.title ?? '').toLowerCase().includes(lower) ||
          String(r.company_name ?? '').toLowerCase().includes(lower)
      )
    : rows;

  const mapped: ExternalJob[] = filtered.slice(0, 9).map((job) => {
    const rawUrl = typeof job.url === 'string' ? job.url : '';
    return {
      id: `arbeitnow-${String(job.slug ?? Math.random())}`,
      title: cleanString(job.title, 140) || 'Opportunity',
      company: cleanString(job.company_name, 140) || 'Company',
      location: cleanString(job.location, 100) || 'Remote',
      category: Array.isArray(job.tags) ? cleanString(job.tags.slice(0, 2).join(', '), 80) : 'General',
      type: job.remote ? 'Remote' : 'On-site',
      url: isValidHttpUrl(rawUrl) ? rawUrl : '',
      publishedAt: typeof job.created_at === 'number' ? new Date(job.created_at * 1000).toISOString() : '',
      source: 'Arbeitnow API',
    };
  });

  jobsCache.set(cacheKey, { value: mapped, expiresAt: Date.now() + CACHE_TTL_MS });
  return mapped;
}

export const ERD_METADATA = {
  title: 'HUB Platform — Firebase Firestore ERD',
  engine: 'Firebase Firestore (Enterprise) + Firebase Authentication + Hardened Security Rules',
  tables: [
    { name: 'users/{uid}', columns: ['uid PK', 'fullName', 'email', 'role', 'requestedRole', 'bio', 'universityOrOrg', 'skills', 'isActive', 'isPremium', 'premiumPlan', 'premiumBenefits', 'createdAt', 'updatedAt'] },
    { name: 'admins/{uid}', columns: ['uid PK', 'grantedBy FK', 'createdAt'] },
    { name: 'meta/{docId}', columns: ['docId PK (seedStatus | premiumSeedStatus | projectsSeedStatus)', 'seeded', 'seededBy FK', 'createdAt'] },
    { name: 'communities/{id}', columns: ['id PK', 'name', 'category', 'description', 'imageUrl', 'isPublic', 'authorId FK', 'authorName', 'memberCount', 'createdAt'] },
    { name: 'communityMemberships/{commId_uid}', columns: ['id PK', 'communityId FK', 'communityOwnerId FK', 'communityName', 'communityCategory', 'userId FK', 'userName', 'userEmail', 'createdAt'] },
    { name: 'internships/{id}', columns: ['id PK', 'title', 'company', 'type', 'location', 'stipend', 'description', 'imageUrl', 'isPublic', 'authorId FK'] },
    { name: 'premiumInternships/{id}', columns: ['id PK', 'title', 'company', 'type', 'location', 'stipend', 'description', 'imageUrl', 'isPublic', 'authorId FK'] },
    { name: 'internshipApplications/{intId_uid}', columns: ['id PK', 'internshipId FK', 'ownerId FK', 'userId FK', 'applicantName', 'applicantEmail', 'coverNote', 'portfolioUrl', 'cvMethod', 'cvUrl', 'cvFileName', 'cvFileSize', 'hasCvFile', 'cvSummary', 'isPriority', 'status'] },
    { name: 'internshipApplications/{id}/cv/file', columns: ['docId PK (file)', 'applicationId FK', 'userId FK', 'ownerId FK', 'fileName', 'mimeType', 'fileSize (<= 450 KB)', 'base64Data', 'createdAt'] },
    { name: 'projects/{id}', columns: ['id PK', 'title', 'category', 'description', 'skills', 'status', 'isPublic', 'authorId FK', 'authorName'] },
    { name: 'projects/{id}/private/contact', columns: ['docId PK', 'contactEmail', 'authorId FK', 'createdAt', 'updatedAt'] },
    { name: 'projectCollaborations/{projId_uid}', columns: ['id PK', 'projectId FK', 'ownerId FK', 'userId FK', 'senderName', 'senderEmail', 'message', 'status'] },
    { name: 'accommodations/{id}', columns: ['id PK', 'title', 'city', 'area', 'type', 'monthlyRent (Around PKR)', 'description', 'imageUrl', 'isPublic', 'authorId FK'] },
    { name: 'accommodationInquiries/{id}', columns: ['id PK', 'accommodationId FK', 'city', 'area', 'ownerId FK', 'userId FK', 'senderName', 'senderEmail', 'message', 'moveInDate', 'isPriority', 'status'] },
    { name: 'users/{uid}/bookmarks/{type_id}', columns: ['id PK', 'userId FK', 'itemType', 'itemId', 'title', 'subtitle', 'createdAt'] },
    { name: 'users/{uid}/notifications/{id}', columns: ['id PK', 'userId FK', 'senderId FK', 'title', 'body', 'refType', 'refId', 'isRead', 'createdAt'] },
    { name: 'users/{uid}/paymentMethods/{id}', columns: ['id PK', 'userId FK', 'methodType (4 providers)', 'brand', 'label', 'holderName', 'last4 (masked)', 'expMonth', 'expYear', 'isDefault'] },
    { name: 'subscriptions/{referenceCode}', columns: ['referenceCode PK', 'userId FK', 'paymentMethodId FK', 'planId', 'planName', 'amountPkr', 'currency', 'billingMode', 'status'] },
    { name: 'payments/{paymentId}', columns: ['paymentId PK', 'subscriptionId FK', 'referenceCode', 'receiptNumber', 'userId FK', 'planId', 'amountPkr', 'currency', 'provider', 'maskedLast4', 'status'] },
    { name: 'emailLogs/{logId}', columns: ['id PK', 'referenceCode (HUB-VER-)', 'userId FK', 'actorId FK', 'userEmail', 'publisherEmail', 'recipientEmail', 'recipientRole', 'eventType', 'stage', 'hasCvAttachment', 'deliveryStatus'] },
  ],
  relationships: [
    'users (1) — (0..1) admins (trusted role elevation)',
    'users (1) — (N) communities | internships | premiumInternships | projects | accommodations (authorId; premiumInternships Admin-managed, visible to Premium members)',
    'users (M) — (N) communities via communityMemberships (atomic memberCount sync; stores userName, verified userEmail & communityOwnerId)',
    'users (M) — (N) internships & premiumInternships via internshipApplications (CV upload/link/summary, owner review, isPriority for Premium members, terminal state lock)',
    'internshipApplications (1) — (0..1) internshipApplications/{id}/cv/file (isolated private CV binary, readable only by applicant, owner & Admin)',
    'projects (1) — (1) projects/{id}/private/contact (split-collection PII isolation)',
    'users (M) — (N) projects via projectCollaborations (unlocks contact email on Accepted)',
    'users (M) — (N) accommodations via accommodationInquiries (Pakistan city/sub-area, Around PKR rent ranges, isPriority for Premium members)',
    'users (1) — (N) bookmarks | notifications (user-scoped subcollections)',
    'users (1) — (N) paymentMethods (JazzCash, EasyPaisa, Mastercard, Visa Card; strictly owner-only, masked last 4 digits only)',
    'users (1) — (N) subscriptions (server-locked PKR pricing, Pending until Admin activation; unlocks profile Premium benefits)',
    'subscriptions (1) — (1) payments (paired HUB-PAY- & HUB-RCT- ledger, marked Completed on Admin activation)',
    'users (1) — (N) emailLogs (immutable Received/Processing/Confirmed/Declined confirmation & publisher CV verification emails)',
  ],
};

function readBlueprintJson(): string {
  const blueprintPath = path.join(ROOT_DIR, 'firebase-blueprint.json');
  return fs.existsSync(blueprintPath) ? fs.readFileSync(blueprintPath, 'utf8') : '{}';
}

export const externalRouter = Router();

externalRouter.get('/external/internships', async (req: Request, res: Response) => {
  const q = cleanString(req.query.q, 80);
  try {
    const items = await fetchLiveJobs(q);
    res.json({ items, query: q });
  } catch {
    res.status(502).json({
      items: [],
      error: 'Could not load live external opportunities right now. Please try again later.',
    });
  }
});

externalRouter.get('/external/weather', async (req: Request, res: Response) => {
  const areaKey = cleanString(req.query.area, 40).toLowerCase() || 'karachi';
  const target = Object.prototype.hasOwnProperty.call(KARACHI_AREAS, areaKey)
    ? KARACHI_AREAS[areaKey]
    : KARACHI_AREAS.karachi;
  const cached = weatherCache.get(target.label);
  if (cached && Date.now() < cached.expiresAt) {
    res.json(cached.value);
    return;
  }

  try {
    const url = new URL(OPEN_METEO_ENDPOINT);
    url.searchParams.set('latitude', String(target.lat));
    url.searchParams.set('longitude', String(target.lon));
    url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code');
    url.searchParams.set('timezone', 'Asia/Karachi');

    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('Weather API unavailable');
    const data = (await response.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
        weather_code?: number;
      };
    };
    const current = data.current ?? {};
    const code = Number(current.weather_code ?? 0);
    const payload = {
      area: target.label,
      temperatureC: current.temperature_2m ?? null,
      humidity: current.relative_humidity_2m ?? null,
      windKmh: current.wind_speed_10m ?? null,
      condition: WEATHER_CODES[code] ?? 'Clear',
      source: 'Open-Meteo API',
      areas: Object.entries(KARACHI_AREAS).map(([key, info]) => ({ key, label: info.label })),
    };
    weatherCache.set(target.label, { value: payload, expiresAt: Date.now() + CACHE_TTL_MS });
    res.json(payload);
  } catch {
    res.status(502).json({ error: 'Unable to fetch local area weather right now.' });
  }
});

externalRouter.get('/erd', (_req: Request, res: Response) => {
  res.json({
    ...ERD_METADATA,
    blueprint: readBlueprintJson(),
  });
});

export function renderErdHtmlPage(): string {
  const blueprintPretty = escapeHtml(readBlueprintJson());
  const tableCards = ERD_METADATA.tables
    .map(
      (t) => `
      <div class="entity-card">
        <div class="entity-head">${escapeHtml(t.name)}</div>
        <ul>
          ${t.columns
            .map((c) => {
              const badge = c.includes('PK')
                ? '<span class="tag pk">PK</span>'
                : c.includes('FK')
                ? '<span class="tag fk">FK</span>'
                : '';
              const label = escapeHtml(c.replace(/\s+(PK|FK)(\s*\([^)]+\))?/, '$2'));
              return `<li>${label} ${badge}</li>`;
            })
            .join('')}
        </ul>
      </div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>HUB | Firebase ERD &amp; API Reference</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; background: #f5f7fa; color: #172b4d; line-height: 1.55; }
    header { background: #0b2545; color: #fff; padding: 18px 0; }
    .wrap { width: 92%; max-width: 1180px; margin: 0 auto; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
    .top h1 { font-size: 22px; }
    .top h1 span { color: #14b8a6; }
    .back { background: #14b8a6; color: #062b38; padding: 9px 16px; border-radius: 5px; font-weight: bold; text-decoration: none; font-size: 14px; }
    section { padding: 34px 0; }
    h2 { color: #0b2545; margin-bottom: 12px; font-size: 24px; }
    p.lead { color: #52627a; margin-bottom: 20px; }
    .diagram-box { background: #fff; border: 1px solid #dce4ec; border-radius: 8px; padding: 18px; overflow-x: auto; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
    .entity-card { background: #fff; border: 1px solid #dce4ec; border-radius: 8px; overflow: hidden; }
    .entity-head { background: #0b2545; color: #14b8a6; font-weight: bold; padding: 9px 12px; font-size: 13px; word-break: break-all; }
    .entity-card ul { list-style: none; padding: 9px 12px; font-size: 12.5px; }
    .entity-card li { padding: 3px 0; border-bottom: 1px solid #eef2f6; display: flex; justify-content: space-between; gap: 8px; }
    .entity-card li:last-child { border-bottom: none; }
    .tag { font-size: 10px; font-weight: bold; padding: 1px 6px; border-radius: 3px; }
    .pk { background: #fef3c7; color: #92400e; }
    .fk { background: #ccfbf1; color: #115e59; }
    pre { background: #0b2545; color: #e2e8f0; padding: 16px; border-radius: 8px; overflow-x: auto; font-size: 12px; line-height: 1.5; max-height: 460px; }
  </style>
</head>
<body>
  <header>
    <div class="wrap top">
      <h1><span>HUB.</span> Firebase Firestore ERD &amp; API Reference</h1>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <a class="back" style="background:transparent;color:#e2e8f0;border:1px solid rgba(226,232,240,0.45);" href="/backend-code">View Backend Code</a>
        <a class="back" href="/">Back to HUB</a>
      </div>
    </div>
  </header>
  <main class="wrap">
    <section>
      <h2>Entity-Relationship Diagram (Firebase Firestore)</h2>
      <p class="lead">20 collections and subcollections enforced by verified Firebase Authentication (Google, Apple &amp; Email) and <code>firestore.rules</code>.</p>
      <div class="diagram-box">
        <svg viewBox="0 0 1080 500" width="100%" style="min-width:860px;height:auto;display:block;" aria-label="HUB Firestore Entity Relationship Diagram">
          <defs>
            <marker id="many" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="10" markerHeight="10" orient="auto">
              <path d="M0,1 L10,6 L0,11 M6,1 L6,11" fill="none" stroke="#0d9488" stroke-width="1.5"/>
            </marker>
            <marker id="many-amber" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="10" markerHeight="10" orient="auto">
              <path d="M0,1 L10,6 L0,11 M6,1 L6,11" fill="none" stroke="#d97706" stroke-width="1.5"/>
            </marker>
          </defs>
          <g stroke="#0d9488" stroke-width="1.8" fill="none">
            <line x1="445" y1="175" x2="215" y2="75" marker-end="url(#many)"/>
            <line x1="445" y1="195" x2="215" y2="170" marker-end="url(#many)"/>
            <line x1="445" y1="215" x2="215" y2="265" marker-end="url(#many)"/>
            <line x1="445" y1="235" x2="215" y2="360" marker-end="url(#many)"/>
            <line x1="540" y1="155" x2="540" y2="90" marker-end="url(#many)"/>
            <line x1="485" y1="252" x2="425" y2="328" marker-end="url(#many)"/>
            <line x1="595" y1="252" x2="655" y2="328" marker-end="url(#many)"/>
            <polyline points="445,244 265,244 265,443 213,443" stroke="#d97706" marker-end="url(#many-amber)"/>
            <polyline points="530,252 530,400 420,400 420,410" stroke="#d97706" marker-end="url(#many-amber)"/>
            <polyline points="550,252 550,400 660,400 660,410" stroke="#d97706" marker-end="url(#many-amber)"/>
            <line x1="765" y1="443" x2="855" y2="443" stroke="#d97706" marker-end="url(#many-amber)"/>
            <line x1="635" y1="175" x2="855" y2="75" marker-end="url(#many)"/>
            <line x1="635" y1="195" x2="855" y2="170" marker-end="url(#many)"/>
            <line x1="635" y1="215" x2="855" y2="265" marker-end="url(#many)"/>
            <line x1="635" y1="235" x2="855" y2="360" marker-end="url(#many)"/>
          </g>
          <rect x="445" y="155" width="190" height="98" rx="8" fill="#0b2545" stroke="#14b8a6" stroke-width="2.5"/>
          <text x="540" y="182" text-anchor="middle" fill="#14b8a6" font-weight="bold" font-size="14">users/{uid}</text>
          <text x="540" y="203" text-anchor="middle" fill="#fff" font-size="11">fullName | email | isActive</text>
          <text x="540" y="220" text-anchor="middle" fill="#cbd5e1" font-size="11">role | requestedRole | isPremium</text>
          <text x="540" y="237" text-anchor="middle" fill="#cbd5e1" font-size="11">bio | skills | premiumBenefits</text>

          <rect x="450" y="24" width="180" height="62" rx="6" fill="#fff" stroke="#0b2545" stroke-width="1.6"/>
          <text x="540" y="48" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="13">admins/{uid}</text>
          <text x="540" y="68" text-anchor="middle" fill="#52627a" font-size="11">PK uid | grantedBy FK</text>

          <rect x="315" y="328" width="210" height="58" rx="6" fill="#fff" stroke="#0b2545" stroke-width="1.6"/>
          <text x="420" y="352" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">.../bookmarks/{id}</text>
          <text x="420" y="370" text-anchor="middle" fill="#52627a" font-size="11">itemType | itemId | title</text>

          <rect x="555" y="328" width="210" height="58" rx="6" fill="#fff" stroke="#0b2545" stroke-width="1.6"/>
          <text x="660" y="352" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">.../notifications/{id}</text>
          <text x="660" y="370" text-anchor="middle" fill="#52627a" font-size="11">refType | refId | isRead</text>

          <rect x="315" y="412" width="210" height="62" rx="6" fill="#fffbeb" stroke="#d97706" stroke-width="1.8"/>
          <text x="420" y="436" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">.../paymentMethods/{id}</text>
          <text x="420" y="454" text-anchor="middle" fill="#92400e" font-size="10.5">JazzCash | EasyPaisa | MC | Visa</text>

          <rect x="555" y="412" width="210" height="62" rx="6" fill="#fffbeb" stroke="#d97706" stroke-width="1.8"/>
          <text x="660" y="436" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">subscriptions/{ref}</text>
          <text x="660" y="454" text-anchor="middle" fill="#92400e" font-size="10.5">planId | amountPkr | status</text>

          <rect x="18" y="42" width="192" height="62" rx="6" fill="#fff" stroke="#0b2545" stroke-width="1.8"/>
          <text x="114" y="66" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="13">communities</text>
          <text x="114" y="85" text-anchor="middle" fill="#52627a" font-size="11">name | category | memberCount</text>

          <rect x="18" y="138" width="192" height="62" rx="6" fill="#fff" stroke="#0b2545" stroke-width="1.8"/>
          <text x="114" y="162" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="13">internships</text>
          <text x="114" y="181" text-anchor="middle" fill="#52627a" font-size="11">title | company | type | stipend</text>

          <rect x="18" y="232" width="192" height="72" rx="6" fill="#fff" stroke="#0b2545" stroke-width="1.8"/>
          <text x="114" y="256" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="13">projects</text>
          <text x="114" y="274" text-anchor="middle" fill="#52627a" font-size="11">title | category | status</text>
          <text x="114" y="291" text-anchor="middle" fill="#0f766e" font-size="10">+ /private/contact (PII)</text>

          <rect x="18" y="330" width="192" height="62" rx="6" fill="#fff" stroke="#0b2545" stroke-width="1.8"/>
          <text x="114" y="354" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="13">accommodations</text>
          <text x="114" y="373" text-anchor="middle" fill="#52627a" font-size="10.5">city | area | type | Around PKR</text>

          <rect x="858" y="38" width="204" height="70" rx="6" fill="#f0fdfa" stroke="#0d9488" stroke-width="1.8"/>
          <text x="960" y="60" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">communityMemberships</text>
          <text x="960" y="78" text-anchor="middle" fill="#0f766e" font-size="10.5">ID: {communityId}_{uid}</text>
          <text x="960" y="95" text-anchor="middle" fill="#0f766e" font-size="10">userName | userEmail | ownerId</text>

          <rect x="858" y="134" width="204" height="72" rx="6" fill="#f0fdfa" stroke="#0d9488" stroke-width="1.8"/>
          <text x="960" y="156" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">internshipApplications</text>
          <text x="960" y="174" text-anchor="middle" fill="#0f766e" font-size="10.5">ID: {internshipId}_{uid}</text>
          <text x="960" y="191" text-anchor="middle" fill="#0f766e" font-size="10">+ /cv/file (isolated CV)</text>

          <rect x="858" y="232" width="204" height="62" rx="6" fill="#f0fdfa" stroke="#0d9488" stroke-width="1.8"/>
          <text x="960" y="256" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">projectCollaborations</text>
          <text x="960" y="275" text-anchor="middle" fill="#0f766e" font-size="11">ID: {projectId}_{uid}</text>

          <rect x="858" y="330" width="204" height="62" rx="6" fill="#f0fdfa" stroke="#0d9488" stroke-width="1.8"/>
          <text x="960" y="354" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">accommodationInquiries</text>
          <text x="960" y="373" text-anchor="middle" fill="#0f766e" font-size="11">accommodationId | isPriority</text>

          <rect x="18" y="412" width="192" height="62" rx="6" fill="#fffbeb" stroke="#d97706" stroke-width="1.8"/>
          <text x="114" y="436" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">premiumInternships</text>
          <text x="114" y="454" text-anchor="middle" fill="#92400e" font-size="10.5">Premium-only | Admin-posted</text>

          <rect x="858" y="412" width="204" height="62" rx="6" fill="#fffbeb" stroke="#d97706" stroke-width="1.8"/>
          <text x="960" y="436" text-anchor="middle" fill="#0b2545" font-weight="bold" font-size="12">payments/{paymentId}</text>
          <text x="960" y="454" text-anchor="middle" fill="#92400e" font-size="10.5">HUB-PAY | receiptNo | status</text>
        </svg>
      </div>
      <div class="grid">${tableCards}</div>
    </section>
    <section>
      <h2>Firebase Blueprint Schema (firebase-blueprint.json)</h2>
      <pre>${blueprintPretty}</pre>
    </section>
  </main>
</body>
</html>`;
}
