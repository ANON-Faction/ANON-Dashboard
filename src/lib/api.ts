export interface ApiEnvelope<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  expired?: boolean;
}

const APPS_SCRIPT_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec(?:\?.*)?$/;

export function getEnvApiUrl(): string {
  const raw = String(import.meta.env.VITE_APPS_SCRIPT_URL || '').trim();
  return raw;
}

export function validateAppsScriptUrl(url: string): { valid: boolean; normalized: string; message?: string } {
  const trimmed = url.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', message: 'Enter your Google Apps Script Web App URL ending in /exec.' };
  }
  if (!APPS_SCRIPT_URL_RE.test(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      message: 'URL must match https://script.google.com/macros/s/<deployment-id>/exec',
    };
  }
  return { valid: true, normalized: trimmed };
}

export class ApiError extends Error {
  public readonly expired: boolean;
  constructor(message: string, expired = false) {
    super(message);
    this.name = 'ApiError';
    this.expired = expired;
  }
}

/**
 * Calls the Google Apps Script Web App `doPost(e)` router.
 * Uses `Content-Type: text/plain;charset=utf-8` so browsers do not send a CORS preflight
 * (Google Apps Script Web Apps do not reply to OPTIONS requests).
 * Automatically parses legacy double-encoded JSON string responses.
 */
export async function callGasApi<T = unknown>(
  endpointUrl: string,
  action: string,
  args: unknown[] = [],
  token = '',
  onSessionExpired?: () => void
): Promise<T> {
  const check = validateAppsScriptUrl(endpointUrl);
  if (!check.valid) {
    throw new ApiError(check.message || 'Backend URL is not configured.');
  }

  let res: Response;
  try {
    res = await fetch(check.normalized, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({ action, token, args }),
      redirect: 'follow',
    });
  } catch {
    throw new ApiError('Could not reach the Apps Script Web App. Check the URL and deployment access ("Anyone").');
  }

  if (!res.ok) {
    throw new ApiError(`Apps Script returned HTTP ${res.status}. Verify the latest Web App deployment.`);
  }

  const text = await res.text();
  let envelope: ApiEnvelope<T>;
  try {
    envelope = JSON.parse(text) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(
      'Received HTML instead of JSON. Ensure ApiRouter.gs is deployed as a New Version with access set to "Anyone".'
    );
  }

  if (!envelope || typeof envelope !== 'object' || !('ok' in envelope)) {
    const legacy = envelope as unknown as { success?: boolean; message?: string };
    if (legacy && legacy.success === false && /unauthorized/i.test(String(legacy.message || ''))) {
      throw new ApiError(
        'Your /exec URL is still running the old doPost(e) (it returned {"success":false,"message":"Unauthorized"}). Delete doPost(e) from Code.gs (lines 2312–2325), keep ApiRouter.gs, then click Deploy → Manage deployments → Edit → Version: New version → Deploy.'
      );
    }
    const preview = text.replace(/\s+/g, ' ').slice(0, 140);
    throw new ApiError(
      `Unexpected response from Apps Script (${preview || 'empty'}). Make sure ApiRouter.gs replaced doPost(e) in Code.gs and deploy a New version.`
    );
  }

  if (!envelope.ok) {
    if (envelope.expired && onSessionExpired) {
      onSessionExpired();
    }
    throw new ApiError(envelope.error || 'Request failed.', Boolean(envelope.expired));
  }

  let payload: unknown = envelope.data;
  if (typeof payload === 'string') {
    const t = payload.trim();
    if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
      try {
        payload = JSON.parse(t);
      } catch {
        // Keep string payload if it isn't valid JSON
      }
    }
  }

  return payload as T;
}
