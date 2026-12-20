export function formatNumber(value: unknown, decimals = 0): string {
  const num = Number(String(value ?? '').replace(/,/g, '').replace(/\$/g, ''));
  if (!Number.isFinite(num)) return String(value ?? '—');
  return num.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatMoney(value: unknown): string {
  const num = Number(String(value ?? '').replace(/,/g, '').replace(/\$/g, ''));
  if (!Number.isFinite(num)) return String(value ?? '—');
  const sign = num < 0 ? '-' : '';
  return `${sign}$${Math.abs(Math.round(num)).toLocaleString()}`;
}

export function formatRelativeTime(timestampMs: number): string {
  if (!timestampMs) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function formatUtcTimestamp(unixSec: number): string {
  if (!unixSec || !Number.isFinite(unixSec)) return '—';
  const d = new Date(unixSec * 1000);
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

/**
 * Strips basic HTML tags returned by legacy Apps Script endpoints (e.g. `<b>name</b>`)
 * so all strings render safely via React text nodes without dangerouslySetInnerHTML.
 */
export function stripHtmlToText(input: unknown): string {
  return String(input ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export function isValidHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
