import { Router } from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeHtml } from '../security.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(currentDir, '..', '..');

interface BackendFileSpec {
  id: string;
  relPath: string;
  downloadName: string;
  group: string;
  language: string;
  rubric: string[];
  summary: string;
}

// Strict hardcoded allowlist — never exposes secrets, .env, configs, or arbitrary paths.
const BACKEND_FILES: readonly BackendFileSpec[] = [
  {
    id: 'server',
    relPath: 'server.ts',
    downloadName: 'server.ts',
    group: 'Express Server & External APIs',
    language: 'TypeScript',
    rubric: ['A3 · Backend', 'A3 · Connection'],
    summary:
      'Express entry point serving the untouched frontend/hub.html with the backend bridge attached, security headers, health check, billing API, ERD, code viewer, and launcher download routes.',
  },
  {
    id: 'billing',
    relPath: 'server/routes/billing.ts',
    downloadName: 'billing.ts',
    group: 'Express Server & External APIs',
    language: 'TypeScript',
    rubric: ['A4 · Subscriptions & Billing', 'A4 · Auth'],
    summary:
      'Server-authoritative Premium PKR subscription plans (GET /api/billing/plans) and checkout (POST /api/billing/checkout) supporting 4 providers (JazzCash, EasyPaisa, Mastercard, Visa Card), paired HUB-SUB-/HUB-PAY-/HUB-RCT- IDs, RS256 Google JWKS Firebase ID token verification, sandbox mode, and optional Stripe Checkout.',
  },
  {
    id: 'email',
    relPath: 'server/routes/email.ts',
    downloadName: 'email.ts',
    group: 'Express Server & External APIs',
    language: 'TypeScript',
    rubric: ['A4 · Email Verification', 'A4 · Auth'],
    summary:
      'Authenticated verification and confirmation email API (POST /api/emails/notify, GET /api/emails/config) generating unique HUB-VER- reference codes, preparing both user confirmation (Received/Processing/Confirmed/Declined) and publisher verification emails (khanyousra2005@gmail.com) with base64 CV attachments when RESEND_API_KEY is configured, and structured payloads for immutable Firestore emailLogs.',
  },
  {
    id: 'external',
    relPath: 'server/routes/external.ts',
    downloadName: 'external.ts',
    group: 'Express Server & External APIs',
    language: 'TypeScript',
    rubric: ['A4 · External APIs', 'A3 · ERD'],
    summary:
      'Backend-only interactive /erd SVG diagram page and JSON schema endpoint (/api/erd), plus legacy cached external API endpoints (not mounted on the public frontend UI).',
  },
  {
    id: 'security',
    relPath: 'server/security.ts',
    downloadName: 'security.ts',
    group: 'Express Server & External APIs',
    language: 'TypeScript',
    rubric: ['A3 · Backend'],
    summary:
      'Shared string-trimming, http/https URL validation, safe APP_URL resolution, and HTML-escaping utilities used across backend routes.',
  },
  {
    id: 'firestore-rules',
    relPath: 'firestore.rules',
    downloadName: 'firestore.rules',
    group: 'Database Design & Security Rules',
    language: 'Firestore Rules',
    rubric: ['A3 · Database', 'A4 · Roles & Auth'],
    summary:
      'Server-enforced Firebase Firestore access rules covering default-deny, email verification, RBAC, isolated CV file subcollections (/internshipApplications/{id}/cv/file), CV metadata validation, verified community membership member/owner metadata, masked owner-only payment methods (4 providers), locked subscription pricing, dedicated payments ledger, non-self-granted Premium status & priority review, Premium-exclusive internships, private contact isolation, and atomic member counts.',
  },
  {
    id: 'firebase-blueprint',
    relPath: 'firebase-blueprint.json',
    downloadName: 'firebase-blueprint.json',
    group: 'Database Design & Security Rules',
    language: 'JSON Schema',
    rubric: ['A3 · ERD & Schema'],
    summary:
      'Complete JSON schema blueprint defining all 20 Firestore collections, subcollections, field types, enums, and length limits.',
  },
  {
    id: 'schema-sql',
    relPath: 'database/schema.sql',
    downloadName: 'schema.sql',
    group: 'Database Design & Security Rules',
    language: 'SQL',
    rubric: ['A3 · ERD & Schema'],
    summary:
      'Normalized relational SQL reference schema documenting primary keys, foreign keys, CV attachments, Pakistan city columns, unique constraints, and indexes matching the Firestore data model.',
  },
  {
    id: 'erd-doc',
    relPath: 'docs/ERD.md',
    downloadName: 'ERD.md',
    group: 'Database Design & Security Rules',
    language: 'Markdown',
    rubric: ['A3 · ERD & Schema'],
    summary:
      'Written ERD overview summarizing all 20 Firestore collections, CV & community member tracking, Pakistan accommodation schema, role permissions, and Premium billing workflow.',
  },
  {
    id: 'hub-api',
    relPath: 'src/hub-api.ts',
    downloadName: 'hub-api.ts',
    group: 'Firebase Auth, CRUD & Frontend Link',
    language: 'TypeScript',
    rubric: ['A3 · CRUD', 'A4 · Auth & Roles', 'A4 · Search/Filter', 'A4 · Subscriptions & Billing'],
    summary:
      'Core application data layer: Firebase Auth (Google, Apple & Email/Password), user profiles and roles, full CRUD for all resources, internship CV upload/download/link/summary, community member tracking (userName/userEmail/communityOwnerId), Pakistan city/sub-area filtering and Around PKR rent normalization, Admin database records snapshot, masked payment methods (JazzCash, EasyPaisa, Mastercard, Visa Card), Premium subscriptions, payments collection, Premium profile benefits, priority review, Premium-exclusive internships, downloadable receipts, atomic join/leave batches, bookmarks, notifications, and CSV export.',
  },
  {
    id: 'hub-bridge',
    relPath: 'src/hub-bridge.ts',
    downloadName: 'hub-bridge.ts',
    group: 'Firebase Auth, CRUD & Frontend Link',
    language: 'TypeScript',
    rubric: ['A3 · Connection', 'A4 · Search/Filter', 'A4 · Subscriptions & Billing'],
    summary:
      'Non-invasive bridge script (bundled into dist/backend-link.js) connecting the untouched frontend/hub.html to Google & Apple sign-in, Premium & Billing, saved payment methods, Admin Billing, Admin Records (all 4 Firestore domains), Inbox community members, internship CV upload/download, the Pakistan city & sub-area location slide-bar drawer, cascading accommodation form with Around PKR rent ranges, forms, search bars, cards, and dashboard (without exposing ERD or backend-code links on the frontend).',
  },
  {
    id: 'pakistan-locations',
    relPath: 'src/pakistan-locations.ts',
    downloadName: 'pakistan-locations.ts',
    group: 'Firebase Auth, CRUD & Frontend Link',
    language: 'TypeScript',
    rubric: ['A4 · Search/Filter'],
    summary:
      'Reference dataset of 32 main cities in Pakistan with province tags and sub-areas, legacy city inference aliases, and approximate Around PKR monthly rent range helpers.',
  },
  {
    id: 'firebase-init',
    relPath: 'src/firebase.ts',
    downloadName: 'firebase.ts',
    group: 'Firebase Auth, CRUD & Frontend Link',
    language: 'TypeScript',
    rubric: ['A3 · Database', 'A4 · Auth & Roles'],
    summary:
      'Modular Firebase Web SDK initialization targeting the provisioned Firestore database instance, Google & Apple auth providers, and startup connectivity check.',
  },
  {
    id: 'firestore-errors',
    relPath: 'src/firestoreErrors.ts',
    downloadName: 'firestoreErrors.ts',
    group: 'Firebase Auth, CRUD & Frontend Link',
    language: 'TypeScript',
    rubric: ['A3 · Backend'],
    summary:
      'Structured Firestore error reporting wrapper and user-friendly message mapper for auth, verification, permission, offline, and quota errors.',
  },
];

const FILE_MAP = new Map<string, BackendFileSpec>(BACKEND_FILES.map((f) => [f.id, f]));

interface FileMetaResponse {
  id: string;
  path: string;
  group: string;
  language: string;
  rubric: string[];
  summary: string;
  lines: number;
  bytes: number;
}

function readAllowlistedFile(spec: BackendFileSpec): { content: string; lines: number; bytes: number } | null {
  const fullPath = path.resolve(ROOT_DIR, spec.relPath);
  if (!fullPath.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return null;
  }
  const content = fs.readFileSync(fullPath, 'utf8');
  const lines = content.length === 0 ? 0 : content.split(/\r?\n/).length;
  return { content, lines, bytes: Buffer.byteLength(content, 'utf8') };
}

function collectMetadata(): { files: FileMetaResponse[]; totalLines: number; totalBytes: number } {
  const files: FileMetaResponse[] = [];
  let totalLines = 0;
  let totalBytes = 0;
  for (const spec of BACKEND_FILES) {
    const info = readAllowlistedFile(spec);
    if (!info) continue;
    totalLines += info.lines;
    totalBytes += info.bytes;
    files.push({
      id: spec.id,
      path: spec.relPath,
      group: spec.group,
      language: spec.language,
      rubric: spec.rubric,
      summary: spec.summary,
      lines: info.lines,
      bytes: info.bytes,
    });
  }
  return { files, totalLines, totalBytes };
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

export const codeViewerRouter = Router();

codeViewerRouter.get('/backend-code', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(collectMetadata());
});

codeViewerRouter.get('/backend-code/:id', (req: Request, res: Response) => {
  const rawId = typeof req.params.id === 'string' ? req.params.id : '';
  const spec = FILE_MAP.get(rawId);
  if (!spec) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  const info = readAllowlistedFile(spec);
  if (!info) {
    res.status(404).json({ error: 'File unavailable.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  if (req.query.download === '1') {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${spec.downloadName}"`);
    res.send(info.content);
    return;
  }
  res.json({
    id: spec.id,
    path: spec.relPath,
    group: spec.group,
    language: spec.language,
    rubric: spec.rubric,
    summary: spec.summary,
    lines: info.lines,
    bytes: info.bytes,
    content: info.content,
  });
});

export function renderBackendCodePage(embedded = false): string {
  const meta = collectMetadata();
  const initialMetaJson = safeJsonForScript(meta);
  const rubricJumps = [
    { label: 'A3 · ERD & Schema', fileId: 'firebase-blueprint', find: '' },
    { label: 'A3 · SQL Reference', fileId: 'schema-sql', find: 'CREATE TABLE' },
    { label: 'A3 · Express Server', fileId: 'server', find: 'loadLinkedFrontendHtml' },
    { label: 'A3 · CRUD Operations', fileId: 'hub-api', find: 'saveCommunity' },
    { label: 'A3 · Frontend Link', fileId: 'hub-bridge', find: 'bindFormInterceptors' },
    { label: 'A4 · Apple & Google Auth', fileId: 'firebase-init', find: 'appleProvider' },
    { label: 'A4 · Login / Register', fileId: 'hub-api', find: 'loginWithGoogle' },
    { label: 'A4 · Subscriptions & Billing', fileId: 'billing', find: 'billingRouter' },
    { label: 'A4 · User Roles & Rules', fileId: 'firestore-rules', find: 'isPublisher' },
    { label: 'A4 · CV Upload & Rules', fileId: 'hub-api', find: 'applyToInternship' },
    { label: 'A4 · Pakistan Locations', fileId: 'pakistan-locations', find: 'PAKISTAN_CITIES' },
  ];
  const jumpsJson = safeJsonForScript(rubricJumps);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>HUB | Backend Code &amp; Framework</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; background: #f5f7fa; color: #172b4d; line-height: 1.5; }
    header { background: #0b2545; color: #fff; padding: 16px 0; border-bottom: 3px solid #14b8a6; }
    .wrap { width: 95%; max-width: 1380px; margin: 0 auto; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 14px; flex-wrap: wrap; }
    .top h1 { font-size: 21px; }
    .top h1 span { color: #14b8a6; }
    .top-actions { display: flex; gap: 10px; flex-wrap: wrap; }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 14px; border-radius: 5px; font-weight: bold; font-size: 13px; text-decoration: none; border: 1px solid transparent; cursor: pointer; font-family: inherit; }
    .btn-teal { background: #14b8a6; color: #062b38; }
    .btn-teal:hover { background: #0d9488; color: #fff; }
    .btn-outline-light { background: transparent; color: #e2e8f0; border-color: rgba(226,232,240,0.45); }
    .btn-outline-light:hover { background: rgba(255,255,255,0.1); }
    .btn-navy { background: #0b2545; color: #14b8a6; }
    .btn-navy:hover { background: #12355e; }
    .btn-ghost { background: #f1f5f9; color: #0b2545; border-color: #cbd5e1; }
    .btn-ghost:hover { background: #e2e8f0; }
    .btn-sm { padding: 6px 11px; font-size: 12.5px; }
    main { padding: 22px 0 40px; }
    .intro { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
    .intro h2 { font-size: 23px; color: #0b2545; margin-bottom: 4px; }
    .intro p { color: #52627a; font-size: 14px; max-width: 780px; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .stat-card { background: #fff; border: 1px solid #dce4ec; border-radius: 7px; padding: 13px 15px; }
    .stat-card small { display: block; color: #0d9488; font-weight: bold; font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 3px; }
    .stat-card strong { display: block; color: #0b2545; font-size: 15px; margin-bottom: 2px; }
    .stat-card span { color: #52627a; font-size: 12.5px; }
    .rubric-bar { background: #fff; border: 1px solid #dce4ec; border-radius: 7px; padding: 12px 14px; margin-bottom: 18px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .rubric-label { font-size: 12px; font-weight: bold; color: #0b2545; margin-right: 4px; }
    .jump-btn { background: #f0fdfa; color: #115e59; border: 1px solid #99f6e4; border-radius: 4px; padding: 5px 9px; font-size: 12px; font-weight: bold; cursor: pointer; }
    .jump-btn:hover { background: #ccfbf1; }
    .workspace { display: grid; grid-template-columns: 310px minmax(0, 1fr); gap: 18px; align-items: start; }
    .sidebar { background: #fff; border: 1px solid #dce4ec; border-radius: 8px; padding: 14px; position: sticky; top: 14px; max-height: calc(100vh - 28px); overflow-y: auto; }
    .group-title { font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; margin: 14px 0 7px; padding-bottom: 4px; border-bottom: 1px solid #eef2f6; }
    .group-title:first-child { margin-top: 2px; }
    .file-btn { width: 100%; text-align: left; background: #fff; border: 1px solid transparent; border-radius: 6px; padding: 9px 10px; margin-bottom: 5px; cursor: pointer; display: block; font-family: inherit; }
    .file-btn:hover { background: #f8fafc; border-color: #dce4ec; }
    .file-btn.active { background: #0b2545; border-color: #0b2545; color: #fff; }
    .file-btn-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .file-name { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px; font-weight: bold; color: #0b2545; word-break: break-all; }
    .file-btn.active .file-name { color: #5eead4; }
    .line-pill { font-size: 11px; font-weight: bold; color: #475569; background: #eef2f6; padding: 1px 6px; border-radius: 3px; white-space: nowrap; }
    .file-btn.active .line-pill { background: rgba(20,184,166,0.2); color: #ccfbf1; }
    .file-lang { font-size: 11.5px; color: #64748b; margin-top: 2px; }
    .file-btn.active .file-lang { color: #cbd5e1; }
    .sidebar-foot { margin-top: 12px; padding-top: 12px; border-top: 1px solid #eef2f6; display: flex; flex-direction: column; gap: 8px; }
    .sidebar-note { font-size: 11.5px; color: #64748b; line-height: 1.45; }
    .viewer { background: #fff; border: 1px solid #dce4ec; border-radius: 8px; overflow: hidden; min-width: 0; }
    .viewer-head { padding: 16px 18px; border-bottom: 1px solid #dce4ec; background: #fff; }
    .viewer-head-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
    .viewer-path { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 17px; font-weight: bold; color: #0b2545; word-break: break-all; }
    .viewer-meta { font-size: 12.5px; color: #64748b; margin-top: 3px; }
    .viewer-desc { font-size: 13.5px; color: #334155; margin-top: 10px; }
    .tags { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
    .tag { font-size: 11px; font-weight: bold; padding: 2px 7px; border-radius: 3px; background: #e0f2fe; color: #075985; }
    .viewer-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 18px; background: #f8fafc; border-bottom: 1px solid #dce4ec; }
    .search-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .search-input { padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 13px; width: 220px; background: #fff; color: #172b4d; }
    .match-info { font-size: 12px; color: #475569; min-width: 72px; }
    .code-wrap { background: #0b2545; color: #e2e8f0; overflow: auto; max-height: 70vh; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px; line-height: 1.55; padding: 10px 0; }
    .code-line { display: flex; min-width: max-content; padding: 0 16px 0 0; }
    .code-line:hover { background: rgba(255,255,255,0.04); }
    .code-line.is-match { background: rgba(20,184,166,0.2); }
    .code-line.is-current { background: rgba(245,158,11,0.34); }
    .ln { width: 54px; flex: 0 0 54px; text-align: right; padding-right: 14px; color: #64748b; user-select: none; border-right: 1px solid rgba(148,163,184,0.2); margin-right: 14px; }
    .tx { white-space: pre; color: #e2e8f0; }
    .status-msg { padding: 28px; text-align: center; color: #cbd5e1; font-family: Arial, sans-serif; font-size: 14px; }
    .all-section { border-top: 2px solid #cbd5e1; }
    .all-section-head { padding: 12px 18px; background: #eef2f6; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .all-section-head strong { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 14px; color: #0b2545; }
    .all-section-head span { font-size: 12px; color: #475569; }
    .all-code { max-height: none; }
    @media (max-width: 920px) {
      .workspace { grid-template-columns: 1fr; }
      .sidebar { position: static; max-height: none; }
    }
    @media print {
      header .top-actions, .rubric-bar, .sidebar, .viewer-toolbar { display: none !important; }
      body { background: #fff; }
      header { background: #fff; color: #0b2545; border-bottom: 2px solid #0b2545; padding: 8px 0; }
      .workspace { display: block; }
      .viewer { border: none; }
      .code-wrap { background: #fff; color: #111827; max-height: none; overflow: visible; font-size: 9.5px; line-height: 1.35; }
      .code-line { min-width: 0; }
      .tx { color: #111827; white-space: pre-wrap; word-break: break-word; }
      .ln { color: #6b7280; border-right-color: #d1d5db; width: 38px; flex-basis: 38px; }
      .all-section { break-before: page; }
    }
  </style>
</head>
<body>
  ${
    embedded
      ? ''
      : `<header>
    <div class="wrap top">
      <h1><span>HUB.</span> Backend Code &amp; Framework</h1>
      <div class="top-actions">
        <a class="btn btn-outline-light" href="/erd">View ERD &amp; Schema</a>
        <a class="btn btn-teal" href="/">Back to HUB</a>
      </div>
    </div>
  </header>`
  }

  <main class="wrap">
    <div class="intro">
      <div>
        <h2>Full Backend, Database &amp; Integration Source</h2>
        <p>
          Complete source code behind HUB (<span id="totalSummary">${escapeHtml(String(meta.files.length))} files &middot; ${escapeHtml(meta.totalLines.toLocaleString())} lines</span>).
          Your original <code>frontend/hub.html</code> remains completely untouched and is linked dynamically at runtime.
        </p>
      </div>
    </div>

    <section class="stats" aria-label="Backend framework architecture">
      <div class="stat-card">
        <small>Web Server</small>
        <strong>Express + TypeScript</strong>
        <span>Serves untouched frontend/hub.html, verified billing endpoints, and backend-only /erd &amp; /backend-code pages.</span>
      </div>
      <div class="stat-card">
        <small>Database</small>
        <strong>Firebase Firestore</strong>
        <span>20 structured collections &amp; subcollections (email verification logs, CV uploads, community memberships, FYP, accommodations, billing &amp; premium internships) plus SQL schema.</span>
      </div>
      <div class="stat-card">
        <small>Auth &amp; Access Control</small>
        <strong>Firebase Auth + Rules</strong>
        <span>Google, Apple &amp; Email/Password auth, 5 user roles, and server-enforced firestore.rules.</span>
      </div>
      <div class="stat-card">
        <small>Billing &amp; Domain Features</small>
        <strong>Subscriptions + Tracking</strong>
        <span>PKR Premium plans, JazzCash, EasyPaisa, Mastercard &amp; Visa Card, payments ledger, CV attachments, and 32 Pakistan cities with Around PKR rent ranges.</span>
      </div>
    </section>

    <div class="rubric-bar" id="rubricBar">
      <span class="rubric-label">Quick Jump:</span>
    </div>

    <div class="workspace">
      <aside class="sidebar">
        <div id="fileList"></div>
        <div class="sidebar-foot">
          <button type="button" class="btn btn-navy btn-sm" id="showAllBtn">Show All Files (Print / PDF)</button>
          <a class="btn btn-teal btn-sm" href="/download/hub-backend-code.html">Download Full Code (.html)</a>
          <p class="sidebar-note">
            Only core backend, database, rules, and linking files are shown here. Environment secrets and private configs are excluded.
          </p>
        </div>
      </aside>

      <section class="viewer" aria-live="polite">
        <div class="viewer-head">
          <div class="viewer-head-top">
            <div>
              <div class="viewer-path" id="viewerPath">Loading…</div>
              <div class="viewer-meta" id="viewerMeta"></div>
            </div>
            <div class="top-actions">
              <button type="button" class="btn btn-ghost btn-sm" id="copyBtn">Copy Code</button>
              <a class="btn btn-teal btn-sm" id="downloadBtn" href="#">Download File</a>
              <button type="button" class="btn btn-navy btn-sm" id="printBtn" style="display:none;">Print / Save PDF</button>
            </div>
          </div>
          <p class="viewer-desc" id="viewerDesc"></p>
          <div class="tags" id="viewerTags"></div>
        </div>

        <div class="viewer-toolbar" id="viewerToolbar">
          <div class="search-group">
            <input type="search" id="findInput" class="search-input" placeholder="Find in file…" aria-label="Find in file" />
            <button type="button" class="btn btn-ghost btn-sm" id="prevMatchBtn">Prev</button>
            <button type="button" class="btn btn-ghost btn-sm" id="nextMatchBtn">Next</button>
            <span class="match-info" id="matchInfo"></span>
          </div>
          <span class="viewer-meta" id="copyStatus"></span>
        </div>

        <div id="codeHost" class="code-wrap">
          <div class="status-msg">Select a file to view its full code.</div>
        </div>
      </section>
    </div>
  </main>

  <script>
    (function () {
      const META = ${initialMetaJson};
      const JUMPS = ${jumpsJson};
      const cache = new Map();
      let activeId = null;
      let activeContent = '';
      let matchNodes = [];
      let matchIdx = -1;
      let findTimer = null;

      const fileListEl = document.getElementById('fileList');
      const rubricBarEl = document.getElementById('rubricBar');
      const viewerPathEl = document.getElementById('viewerPath');
      const viewerMetaEl = document.getElementById('viewerMeta');
      const viewerDescEl = document.getElementById('viewerDesc');
      const viewerTagsEl = document.getElementById('viewerTags');
      const viewerToolbarEl = document.getElementById('viewerToolbar');
      const codeHostEl = document.getElementById('codeHost');
      const findInputEl = document.getElementById('findInput');
      const matchInfoEl = document.getElementById('matchInfo');
      const copyBtnEl = document.getElementById('copyBtn');
      const copyStatusEl = document.getElementById('copyStatus');
      const downloadBtnEl = document.getElementById('downloadBtn');
      const printBtnEl = document.getElementById('printBtn');
      const showAllBtnEl = document.getElementById('showAllBtn');

      function clear(node) {
        while (node.firstChild) node.removeChild(node.firstChild);
      }

      function formatKb(bytes) {
        return bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB';
      }

      function buildCodeLines(content) {
        const frag = document.createDocumentFragment();
        const lines = content.split(/\\r?\\n/);
        for (let i = 0; i < lines.length; i++) {
          const row = document.createElement('div');
          row.className = 'code-line';
          const ln = document.createElement('span');
          ln.className = 'ln';
          ln.textContent = String(i + 1);
          const tx = document.createElement('span');
          tx.className = 'tx';
          tx.textContent = lines[i];
          row.appendChild(ln);
          row.appendChild(tx);
          frag.appendChild(row);
        }
        return frag;
      }

      function renderSidebar() {
        clear(fileListEl);
        const groups = [];
        const byGroup = new Map();
        for (const f of META.files) {
          if (!byGroup.has(f.group)) {
            byGroup.set(f.group, []);
            groups.push(f.group);
          }
          byGroup.get(f.group).push(f);
        }
        for (const g of groups) {
          const heading = document.createElement('div');
          heading.className = 'group-title';
          heading.textContent = g;
          fileListEl.appendChild(heading);
          for (const f of byGroup.get(g)) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'file-btn' + (f.id === activeId ? ' active' : '');
            btn.dataset.id = f.id;

            const top = document.createElement('div');
            top.className = 'file-btn-top';
            const name = document.createElement('span');
            name.className = 'file-name';
            name.textContent = f.path;
            const pill = document.createElement('span');
            pill.className = 'line-pill';
            pill.textContent = f.lines + ' ln';
            top.appendChild(name);
            top.appendChild(pill);

            const lang = document.createElement('div');
            lang.className = 'file-lang';
            lang.textContent = f.language + ' · ' + f.rubric.join(' · ');

            btn.appendChild(top);
            btn.appendChild(lang);
            btn.addEventListener('click', function () {
              openFile(f.id, '');
            });
            fileListEl.appendChild(btn);
          }
        }
      }

      function renderJumps() {
        for (const j of JUMPS) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'jump-btn';
          btn.textContent = j.label;
          btn.addEventListener('click', function () {
            openFile(j.fileId, j.find);
          });
          rubricBarEl.appendChild(btn);
        }
      }

      async function fetchFile(id) {
        if (cache.has(id)) return cache.get(id);
        const res = await fetch('/api/backend-code/' + encodeURIComponent(id), {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error('Could not load file.');
        const data = await res.json();
        cache.set(id, data);
        return data;
      }

      function setTags(list) {
        clear(viewerTagsEl);
        for (const t of list) {
          const span = document.createElement('span');
          span.className = 'tag';
          span.textContent = t;
          viewerTagsEl.appendChild(span);
        }
      }

      function runFind(jumpFirst) {
        for (const node of matchNodes) {
          node.classList.remove('is-match', 'is-current');
        }
        matchNodes = [];
        matchIdx = -1;
        const q = findInputEl.value.trim().toLowerCase();
        if (!q) {
          matchInfoEl.textContent = '';
          return;
        }
        const rows = codeHostEl.querySelectorAll('.code-line');
        for (const row of rows) {
          const tx = row.lastChild ? row.lastChild.textContent.toLowerCase() : '';
          if (tx.includes(q)) {
            row.classList.add('is-match');
            matchNodes.push(row);
          }
        }
        if (matchNodes.length === 0) {
          matchInfoEl.textContent = '0 matches';
          return;
        }
        matchIdx = 0;
        if (jumpFirst) focusMatch();
        else matchInfoEl.textContent = '1 / ' + matchNodes.length;
      }

      function focusMatch() {
        if (matchNodes.length === 0) return;
        for (const n of matchNodes) n.classList.remove('is-current');
        const current = matchNodes[matchIdx];
        current.classList.add('is-current');
        current.scrollIntoView({ block: 'center', behavior: 'smooth' });
        matchInfoEl.textContent = (matchIdx + 1) + ' / ' + matchNodes.length;
      }

      async function openFile(id, initialFind) {
        const spec = META.files.find(function (f) { return f.id === id; });
        if (!spec) return;
        activeId = id;
        activeContent = '';
        renderSidebar();
        viewerPathEl.textContent = spec.path;
        viewerMetaEl.textContent = spec.language + ' · ' + spec.lines.toLocaleString() + ' lines · ' + formatKb(spec.bytes);
        viewerDescEl.textContent = spec.summary;
        setTags(spec.rubric);
        copyBtnEl.style.display = 'inline-flex';
        downloadBtnEl.style.display = 'inline-flex';
        downloadBtnEl.href = '/api/backend-code/' + encodeURIComponent(id) + '?download=1';
        printBtnEl.style.display = 'none';
        viewerToolbarEl.style.display = 'flex';
        copyStatusEl.textContent = '';
        codeHostEl.className = 'code-wrap';
        clear(codeHostEl);
        const loading = document.createElement('div');
        loading.className = 'status-msg';
        loading.textContent = 'Loading ' + spec.path + '…';
        codeHostEl.appendChild(loading);

        try {
          const data = await fetchFile(id);
          if (activeId !== id) return;
          activeContent = data.content;
          clear(codeHostEl);
          codeHostEl.appendChild(buildCodeLines(data.content));
          codeHostEl.scrollTop = 0;
          codeHostEl.scrollLeft = 0;
          findInputEl.value = initialFind || '';
          runFind(Boolean(initialFind));
        } catch (err) {
          clear(codeHostEl);
          const msg = document.createElement('div');
          msg.className = 'status-msg';
          msg.textContent = err instanceof Error ? err.message : 'Failed to load file.';
          codeHostEl.appendChild(msg);
        }
      }

      async function openAllForPrint() {
        activeId = '__all__';
        activeContent = '';
        renderSidebar();
        viewerPathEl.textContent = 'All Backend Files (' + META.files.length + ')';
        viewerMetaEl.textContent = META.totalLines.toLocaleString() + ' total lines · ' + formatKb(META.totalBytes);
        viewerDescEl.textContent = 'Combined view of every backend, database, security-rules, and frontend-linking file. Use Print / Save PDF to export for submission.';
        setTags(['A3 · Backend & Database', 'A4 · Advanced Features', 'Print Ready']);
        copyBtnEl.style.display = 'none';
        downloadBtnEl.style.display = 'none';
        printBtnEl.style.display = 'inline-flex';
        viewerToolbarEl.style.display = 'none';
        codeHostEl.className = '';
        clear(codeHostEl);
        const loading = document.createElement('div');
        loading.className = 'code-wrap';
        const lMsg = document.createElement('div');
        lMsg.className = 'status-msg';
        lMsg.textContent = 'Loading all ' + META.files.length + ' files…';
        loading.appendChild(lMsg);
        codeHostEl.appendChild(loading);

        try {
          const loaded = await Promise.all(META.files.map(function (f) { return fetchFile(f.id); }));
          if (activeId !== '__all__') return;
          clear(codeHostEl);
          for (const item of loaded) {
            const sec = document.createElement('div');
            sec.className = 'all-section';
            const head = document.createElement('div');
            head.className = 'all-section-head';
            const title = document.createElement('strong');
            title.textContent = item.path;
            const info = document.createElement('span');
            info.textContent = item.group + ' · ' + item.lines + ' lines';
            head.appendChild(title);
            head.appendChild(info);
            const pre = document.createElement('div');
            pre.className = 'code-wrap all-code';
            pre.appendChild(buildCodeLines(item.content));
            sec.appendChild(head);
            sec.appendChild(pre);
            codeHostEl.appendChild(sec);
          }
        } catch (err) {
          clear(codeHostEl);
          const msg = document.createElement('div');
          msg.className = 'status-msg';
          msg.textContent = err instanceof Error ? err.message : 'Failed to load files.';
          codeHostEl.appendChild(msg);
        }
      }

      findInputEl.addEventListener('input', function () {
        if (findTimer) clearTimeout(findTimer);
        findTimer = setTimeout(function () { runFind(true); }, 140);
      });
      findInputEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && matchNodes.length > 0) {
          e.preventDefault();
          matchIdx = (matchIdx + (e.shiftKey ? -1 : 1) + matchNodes.length) % matchNodes.length;
          focusMatch();
        }
      });
      document.getElementById('prevMatchBtn').addEventListener('click', function () {
        if (matchNodes.length === 0) return;
        matchIdx = (matchIdx - 1 + matchNodes.length) % matchNodes.length;
        focusMatch();
      });
      document.getElementById('nextMatchBtn').addEventListener('click', function () {
        if (matchNodes.length === 0) return;
        matchIdx = (matchIdx + 1) % matchNodes.length;
        focusMatch();
      });
      copyBtnEl.addEventListener('click', async function () {
        if (!activeContent) return;
        try {
          await navigator.clipboard.writeText(activeContent);
          copyStatusEl.textContent = 'Copied to clipboard!';
          setTimeout(function () { copyStatusEl.textContent = ''; }, 2000);
        } catch {
          copyStatusEl.textContent = 'Copy unavailable — use Download File.';
        }
      });
      printBtnEl.addEventListener('click', function () {
        window.print();
      });
      showAllBtnEl.addEventListener('click', function () {
        openAllForPrint();
      });

      renderJumps();
      if (META.files.length > 0) {
        const preferred = META.files.find(function (f) { return f.id === 'hub-api'; }) || META.files[0];
        openFile(preferred.id, '');
      }
    })();
  </script>
</body>
</html>`;
}

export function renderFullBackendCodeReportHtml(): string {
  const meta = collectMetadata();
  const tocItems = meta.files
    .map(
      (f, idx) =>
        `<li><a href="#file-${escapeHtml(f.id)}">${idx + 1}. <code>${escapeHtml(f.path)}</code></a> <span>(${escapeHtml(f.language)} &middot; ${f.lines.toLocaleString()} lines &middot; ${escapeHtml(f.rubric.join(', '))})</span></li>`
    )
    .join('\n');

  const sections = BACKEND_FILES.map((spec) => {
    const info = readAllowlistedFile(spec);
    if (!info) return '';
    return `<section class="file-sec" id="file-${escapeHtml(spec.id)}">
      <div class="file-head">
        <div>
          <h2><code>${escapeHtml(spec.relPath)}</code></h2>
          <p>${escapeHtml(spec.summary)}</p>
        </div>
        <div class="file-meta">${escapeHtml(spec.group)}<br/>${escapeHtml(spec.language)} &middot; ${info.lines.toLocaleString()} lines</div>
      </div>
      <pre><code>${escapeHtml(info.content)}</code></pre>
    </section>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>HUB | Complete Backend &amp; Firebase Code (${meta.totalLines.toLocaleString()} lines)</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; background: #f5f7fa; color: #172b4d; line-height: 1.5; padding: 28px 18px 60px; }
    .wrap { max-width: 1120px; margin: 0 auto; }
    .hero { background: #0b2545; color: #fff; padding: 24px 28px; border-radius: 10px; border-bottom: 4px solid #14b8a6; margin-bottom: 22px; }
    .hero h1 { font-size: 24px; margin-bottom: 6px; }
    .hero h1 span { color: #14b8a6; }
    .hero p { color: #cbd5e1; font-size: 14px; }
    .toc { background: #fff; border: 1px solid #dce4ec; border-radius: 8px; padding: 18px 22px; margin-bottom: 24px; }
    .toc h2 { font-size: 18px; color: #0b2545; margin-bottom: 10px; }
    .toc ol { padding-left: 20px; }
    .toc li { margin-bottom: 6px; font-size: 13.5px; }
    .toc a { color: #0d9488; font-weight: bold; text-decoration: none; }
    .toc a:hover { text-decoration: underline; }
    .toc span { color: #52627a; font-size: 12.5px; }
    .file-sec { background: #fff; border: 1px solid #dce4ec; border-radius: 8px; overflow: hidden; margin-bottom: 24px; }
    .file-head { background: #eef2f6; padding: 14px 18px; border-bottom: 1px solid #dce4ec; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .file-head h2 { font-size: 16px; color: #0b2545; margin-bottom: 4px; }
    .file-head p { font-size: 13px; color: #334155; max-width: 720px; }
    .file-meta { font-size: 12px; color: #475569; text-align: right; white-space: nowrap; }
    pre { background: #0b2545; color: #e2e8f0; padding: 16px 18px; overflow-x: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5; }
    @media print {
      body { background: #fff; padding: 0; }
      .hero { background: #fff; color: #0b2545; border: 1px solid #0b2545; }
      .hero p { color: #334155; }
      .file-sec { break-before: page; border-color: #cbd5e1; }
      pre { background: #fff; color: #111827; font-size: 9px; white-space: pre-wrap; word-break: break-word; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <h1><span>HUB.</span> Complete Backend, Database &amp; Firebase Source Code</h1>
      <p>${meta.files.length} files &middot; ${meta.totalLines.toLocaleString()} lines total &middot; Express + TypeScript + Firebase Firestore (20 collections) + Firebase Auth (Google, Apple &amp; Email) + Verification Emails &amp; Publisher CV Delivery, Community Member Tracking, FYP &amp; Pakistan Accommodations (Around PKR) + Premium Billing, Payments Ledger &amp; Premium Internships. Original <code>frontend/hub.html</code> is preserved untouched. Environment secrets and private configs are excluded.</p>
    </div>
    <nav class="toc">
      <h2>Table of Contents</h2>
      <ol>${tocItems}</ol>
    </nav>
    ${sections}
  </div>
</body>
</html>`;
}
