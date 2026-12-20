import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { billingRouter } from './server/routes/billing.ts';
import {
  codeViewerRouter,
  renderBackendCodePage,
  renderFullBackendCodeReportHtml,
} from './server/routes/codeViewer.ts';
import { externalRouter, renderErdHtmlPage } from './server/routes/external.ts';
import { emailRouter } from './server/routes/email.ts';
import { escapeHtml, resolveSafeAppUrl } from './server/security.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const FRONTEND_HTML_PATH = path.join(currentDir, 'frontend', 'hub.html');
const FALLBACK_HTML_PATH = path.join(
  currentDir,
  'public',
  'assets',
  'aistudio',
  'Paste_December_17__2026_-_9_01AM_dfeda75f'
);
const PUBLIC_DIR = path.join(currentDir, 'public');
const BRIDGE_ENTRY_PATH = path.join(currentDir, 'src', 'hub-bridge.ts');
const BRIDGE_BUNDLE_PATH = path.join(currentDir, 'dist', 'backend-link.js');
const BRIDGE_WATCH_FILES = [
  BRIDGE_ENTRY_PATH,
  path.join(currentDir, 'src', 'hub-api.ts'),
  path.join(currentDir, 'src', 'pakistan-locations.ts'),
  path.join(currentDir, 'src', 'firebase.ts'),
  path.join(currentDir, 'src', 'firestoreErrors.ts'),
  path.join(currentDir, 'firebase-applet-config.json'),
];
let pendingBridgeBuild: Promise<void> | null = null;

function isBridgeStale(): boolean {
  if (!fs.existsSync(BRIDGE_BUNDLE_PATH)) return true;
  if (process.env.NODE_ENV === 'production') return false;
  const outMtime = fs.statSync(BRIDGE_BUNDLE_PATH).mtimeMs;
  for (const file of BRIDGE_WATCH_FILES) {
    if (fs.existsSync(file) && fs.statSync(file).mtimeMs > outMtime) {
      return true;
    }
  }
  return false;
}

async function ensureBridgeBundle(): Promise<void> {
  if (!isBridgeStale()) return;
  if (!pendingBridgeBuild) {
    pendingBridgeBuild = (async () => {
      fs.mkdirSync(path.dirname(BRIDGE_BUNDLE_PATH), { recursive: true });
      const esbuild = await import('esbuild');
      await esbuild.build({
        entryPoints: [BRIDGE_ENTRY_PATH],
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: 'es2020',
        minify: true,
        outfile: BRIDGE_BUNDLE_PATH,
      });
    })().finally(() => {
      pendingBridgeBuild = null;
    });
  }
  await pendingBridgeBuild;
}

function loadLinkedFrontendHtml(): string {
  const sourcePath = fs.existsSync(FRONTEND_HTML_PATH) ? FRONTEND_HTML_PATH : FALLBACK_HTML_PATH;
  const rawHtml = fs.readFileSync(sourcePath, 'utf8');
  const version = fs.existsSync(BRIDGE_BUNDLE_PATH) ? Math.floor(fs.statSync(BRIDGE_BUNDLE_PATH).mtimeMs) : Date.now();
  const scriptTag = `    <script src="/backend-link.js?v=${version}"></script>\n</body>`;
  const closingIndex = rawHtml.lastIndexOf('</body>');
  if (closingIndex === -1) {
    return `${rawHtml}\n<script src="/backend-link.js?v=${version}"></script>`;
  }
  return `${rawHtml.slice(0, closingIndex)}${scriptTag}${rawHtml.slice(closingIndex + 7)}`;
}

function renderLauncherHtml(baseUrl: string): string {
  const homeUrl = `${baseUrl}/`;
  const erdUrl = `${baseUrl}/erd`;
  const codeUrl = `${baseUrl}/backend-code`;
  const safeHome = escapeHtml(homeUrl);
  const safeErd = escapeHtml(erdUrl);
  const safeCode = escapeHtml(codeUrl);
  const safeJsUrl = JSON.stringify(homeUrl).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Open HUB | Connect, Learn, Grow</title>
    <meta http-equiv="refresh" content="0; url=${safeHome}" />
    <style>
      body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f5f7fa;color:#172b4d;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:24px;box-sizing:border-box}
      .card{max-width:440px;width:100%;background:#fff;border:1px solid #dce4ec;border-radius:10px;padding:28px;text-align:center;box-shadow:0 10px 28px rgba(11,37,69,.08)}
      h1{margin:0 0 8px;font-size:22px;color:#0b2545}
      p{margin:0 0 20px;font-size:14px;line-height:1.5;color:#52627a}
      .btn{display:inline-block;padding:11px 20px;border-radius:6px;background:#0b2545;color:#14b8a6;text-decoration:none;font-weight:600;font-size:14px}
      .btn:hover{background:#12355e}
      .sub{display:block;margin-top:12px;font-size:13px;color:#0d9488;text-decoration:underline}
    </style>
    <script>window.location.replace(${safeJsUrl});</script>
  </head>
  <body>
    <main class="card">
      <h1>Opening HUB&hellip;</h1>
      <p>Redirecting you to your live HUB website. If your browser does not open it automatically, click the button below.</p>
      <a class="btn" href="${safeHome}">Open HUB Website</a>
      <a class="sub" href="${safeErd}">Open Database ERD &amp; API Reference</a>
      <a class="sub" href="${safeCode}">View Backend Code &amp; Framework</a>
    </main>
  </body>
</html>
`;
}

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
});

app.use('/api/emails/notify', express.json({ limit: '1mb' }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'hub-backend', database: 'firebase-firestore' });
});

app.use('/api', billingRouter);
app.use('/api', emailRouter);
app.use('/api', externalRouter);
app.use('/api', codeViewerRouter);

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.get('/erd', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(renderErdHtmlPage());
});

app.get('/backend-code', (req: Request, res: Response) => {
  const embedded = req.query.embed === '1';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(renderBackendCodePage(embedded));
});

app.get('/download/hub-backend-code.html', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="HUB-Full-Backend-Code.html"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(renderFullBackendCodeReportHtml());
});

app.get(['/download/open-hub', '/OPEN-HUB.html'], (_req: Request, res: Response) => {
  const baseUrl = resolveSafeAppUrl();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="OPEN-HUB.html"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(renderLauncherHtml(baseUrl));
});

// Always serve the compiled Firebase bridge from dist/backend-link.js (never a stale public/ copy)
app.get('/backend-link.js', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await ensureBridgeBundle();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', process.env.NODE_ENV === 'production' ? 'public, max-age=3600' : 'no-store');
    res.sendFile(BRIDGE_BUNDLE_PATH);
  } catch (err) {
    next(err);
  }
});

// Serve static assets without altering frontend/hub.html
app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    dotfiles: 'ignore',
    maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0,
  })
);

// Serve the user's untouched frontend HTML linked dynamically to /backend-link.js
app.get(['/', '/index.html'], (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(loadLinkedFrontendHtml());
});

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (req.path.startsWith('/api')) {
    console.error('[HUB API Error]', err);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
    return;
  }
  console.error('[HUB Server Error]', err);
  res.status(500).type('text/plain').send('Internal server error.');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`HUB server running at http://0.0.0.0:${PORT}`);
});
