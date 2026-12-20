import { useState } from 'react';
import { ChevronDown, ChevronUp, KeyRound, Moon, Sun, Wrench } from 'lucide-react';
import { callGasApi, getEnvApiUrl, validateAppsScriptUrl } from '../lib/api';
import type { LoginResponse, UserSession } from '../lib/types';
import { BrandLogo } from './ui/Primitives';

export function LoginScreen({
  apiUrl,
  onApiUrlChange,
  onSignedIn,
  onOpenSetup,
  isDark,
  onToggleTheme,
}: {
  apiUrl: string;
  onApiUrlChange: (url: string) => void;
  onSignedIn: (session: UserSession) => void;
  onOpenSetup: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}) {
  const hasEnvUrl = validateAppsScriptUrl(getEnvApiUrl()).valid;
  const [apiKey, setApiKey] = useState('');
  const [endpointDraft, setEndpointDraft] = useState(apiUrl);
  const [showEndpoint, setShowEndpoint] = useState(!apiUrl);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const urlStatus = validateAppsScriptUrl(endpointDraft);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const targetUrl = hasEnvUrl ? getEnvApiUrl() : endpointDraft;
    const check = validateAppsScriptUrl(targetUrl);
    if (!check.valid) {
      setShowEndpoint(true);
      setError(check.message || 'Please configure your Apps Script Web App URL first.');
      return;
    }

    const trimmedKey = apiKey.trim();
    if (!/^[A-Za-z0-9]{8,64}$/.test(trimmedKey)) {
      setError('Enter a valid Torn API key (8–64 letters or numbers).');
      return;
    }

    onApiUrlChange(check.normalized);
    setSubmitting(true);
    try {
      const res = await callGasApi<LoginResponse>(
        check.normalized,
        'loginWithApiKey',
        [trimmedKey]
      );
      if (!res || !res.success || !res.token || !res.id) {
        setError(res?.message || 'Sign-in was rejected.');
        return;
      }
      onSignedIn({
        token: res.token,
        userKey: trimmedKey,
        id: String(res.id),
        name: String(res.name || 'Member'),
        role: res.role === 'leader' ? 'leader' : 'member',
        position: String(res.position || 'Member'),
        tabs: Array.isArray(res.tabs) ? res.tabs : ['playerOverview', 'tornLive', 'playerCrimes', 'chat'],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-5">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <BrandLogo size={22} />
          <span className="font-display text-base font-semibold tracking-tight">ANON Dashboard</span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {!hasEnvUrl && (
            <button
              type="button"
              onClick={onOpenSetup}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Wrench className="h-3.5 w-3.5" />
              Backend Setup
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 items-stretch gap-12 px-6 py-10 lg:grid-cols-12 lg:py-20">
        <div className="flex flex-col justify-center lg:col-span-7">
          <h1 className="max-w-xl text-4xl font-semibold tracking-tight text-slate-900 [text-wrap:balance] sm:text-5xl dark:text-slate-50">
            Faction operations, backed by your Google Sheet.
          </h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-slate-600 dark:text-slate-400">
            This standalone frontend deploys to GitHub Pages and talks directly to your Google Apps
            Script Web App. Your Torn API keys, Discord webhooks, vault encryption key, and
            scheduled feeders remain inside Google Apps Script.
          </p>

          <dl className="mt-10 grid grid-cols-1 gap-6 border-t border-slate-200 pt-8 sm:grid-cols-3 dark:border-slate-800">
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Frontend Host</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">GitHub Pages</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Database &amp; Jobs</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">Google Sheets</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Session Storage</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">Memory only</dd>
            </div>
          </dl>
        </div>

        <div className="flex flex-col justify-center lg:col-span-5">
          <div className="rounded-lg border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-6">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">Sign in</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Use your Torn API key to verify faction membership and unlock your assigned views.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="torn-api-key"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Torn API Key
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="torn-api-key"
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Enter your Torn API key"
                    className="h-10 w-full rounded-md border border-slate-300 bg-white pr-3 pl-9 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Held in browser memory for your current session and cleared when you sign out or refresh.
                </p>
              </div>

              {!hasEnvUrl && (
                <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowEndpoint((s) => !s)}
                    className="flex w-full items-center justify-between text-left text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    <span>
                      Owner setup: Apps Script URL
                      <span className="ml-2 font-normal text-slate-400 dark:text-slate-500">
                        {urlStatus.valid ? '· Ready' : '· Required'}
                      </span>
                    </span>
                    {showEndpoint ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {showEndpoint && (
                    <div className="mt-3">
                      <input
                        id="apps-script-url"
                        type="url"
                        value={endpointDraft}
                        onChange={(e) => setEndpointDraft(e.target.value)}
                        placeholder="https://script.google.com/macros/s/.../exec"
                        className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                      />
                      <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Hidden from members once <code className="font-mono">VITE_APPS_SCRIPT_URL</code> is set in GitHub. Open{' '}
                        <button
                          type="button"
                          onClick={onOpenSetup}
                          className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                        >
                          Backend Setup
                        </button>{' '}
                        for the copyable <code className="font-mono">ApiRouter.gs</code>.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {error && (
                <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex h-10 w-full items-center justify-center rounded-md bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-60"
              >
                {submitting ? 'Verifying with Torn...' : 'Sign in'}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
