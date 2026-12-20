export function cleanString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().slice(0, maxLength);
}

export function isValidHttpUrl(raw: string): boolean {
  if (!raw) {
    return true;
  }
  if (raw.length > 500) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

const DEFAULT_APP_URL = 'https://ais-dev-jwemeiziuhl4k3vex43d43-783794695151.asia-east1.run.app';

export function resolveSafeAppUrl(): string {
  const candidate = (process.env.APP_URL ?? '').trim();
  if (candidate && candidate !== 'MY_APP_URL' && candidate.length <= 500) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
      }
    } catch {
      // fall through to default
    }
  }
  return DEFAULT_APP_URL;
}
