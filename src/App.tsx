import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Wrench } from 'lucide-react';
import { getEnvApiUrl, validateAppsScriptUrl } from './lib/api';
import { BrandLogo } from './components/ui/Primitives';
import { BackendSetupView } from './components/views/BackendSetupView';

declare const __BUILD_TS__: string;

declare global {
  interface Window {
    __ANON_APPS_SCRIPT_URL__?: string;
    __ANON_BRIDGE_STATUS__?: (status: 'ok' | 'error', message: string) => void;
  }
}

export default function App() {
  const envUrl = getEnvApiUrl();
  const hasEnvUrl = validateAppsScriptUrl(envUrl).valid;

  const [apiUrl, setApiUrl] = useState<string>(() => (hasEnvUrl ? envUrl : ''));
  const [draftUrl, setDraftUrl] = useState<string>(() => (hasEnvUrl ? envUrl : ''));
  const [urlError, setUrlError] = useState('');
  const [savedFlash, setSavedFlash] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [frameKey, setFrameKey] = useState(0);

  useEffect(() => {
    window.__ANON_APPS_SCRIPT_URL__ = apiUrl;
  }, [apiUrl]);

  useEffect(() => {
    window.__ANON_BRIDGE_STATUS__ = (status, message) => {
      if (status === 'error' && message) {
        setUrlError(message);
      } else if (status === 'ok') {
        setUrlError('');
      }
    };
    return () => {
      delete window.__ANON_BRIDGE_STATUS__;
    };
  }, []);

  const dashboardSrc = `${import.meta.env.BASE_URL}dashboard.html?v=${__BUILD_TS__}`;

  const handleDraftChange = (value: string) => {
    setDraftUrl(value);
    const check = validateAppsScriptUrl(value);
    if (check.valid) {
      window.__ANON_APPS_SCRIPT_URL__ = check.normalized;
      setApiUrl(check.normalized);
      setUrlError('');
    }
  };

  const handleApplyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateAppsScriptUrl(draftUrl);
    if (!check.valid) {
      setUrlError(check.message || 'Enter a valid /exec URL.');
      return;
    }
    setUrlError('');
    window.__ANON_APPS_SCRIPT_URL__ = check.normalized;
    setApiUrl(check.normalized);
    setFrameKey((k) => k + 1);
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1800);
  };

  if (showSetup) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <button
              type="button"
              onClick={() => setShowSetup(false)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Dashboard
            </button>
            <span className="font-display text-sm font-semibold">ANON Dashboard</span>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-6 py-8">
          <BackendSetupView />
        </main>
      </div>
    );
  }

  // On GitHub Pages / Cloudflare Pages with VITE_APPS_SCRIPT_URL configured,
  // render the exact original ANON-Dashboard full-screen with zero extra chrome.
  if (hasEnvUrl) {
    return (
      <iframe
        title="ANON Dashboard"
        src={dashboardSrc}
        className="fixed inset-0 h-full w-full border-0 bg-slate-50"
      />
    );
  }

  // In preview (before VITE_APPS_SCRIPT_URL is configured), show a slim one-time
  // owner setup strip above the exact original ANON-Dashboard.
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-2 text-slate-100">
        <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
          <BrandLogo size={18} />
          <span className="font-display text-xs font-semibold tracking-tight">ANON Dashboard</span>
          <span className="text-xs text-slate-500">·</span>
          <span className="text-[11px] text-slate-400">
            Exact Apps Script frontend (hidden bar once <code className="font-mono">VITE_APPS_SCRIPT_URL</code> is set)
          </span>
        </div>

        <form onSubmit={handleApplyUrl} className="flex flex-1 flex-wrap items-center justify-end gap-2">
          <input
            type="url"
            value={draftUrl}
            onChange={(e) => handleDraftChange(e.target.value)}
            placeholder="https://script.google.com/macros/s/.../exec"
            aria-label="Apps Script Web App URL"
            className="h-8 w-full max-w-xs rounded-md border border-slate-700 bg-slate-950 px-2.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-blue-600 px-3 text-xs font-medium whitespace-nowrap text-white hover:bg-blue-700"
          >
            {savedFlash ? <Check className="h-3.5 w-3.5" /> : null}
            {savedFlash ? 'Ready' : 'Connect'}
          </button>
          <button
            type="button"
            onClick={() => setShowSetup(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 text-xs font-medium whitespace-nowrap text-slate-200 hover:bg-slate-700"
          >
            <Wrench className="h-3.5 w-3.5" />
            ApiRouter.gs
          </button>
        </form>
      </header>

      {urlError && (
        <div className="shrink-0 border-b border-red-900/60 bg-red-950/70 px-4 py-1.5 text-xs text-red-200">
          {urlError}
        </div>
      )}

      <iframe
        key={frameKey}
        title="ANON Dashboard"
        src={dashboardSrc}
        className="w-full flex-1 border-0 bg-slate-50"
      />
    </div>
  );
}
