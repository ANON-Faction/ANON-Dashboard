import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { downloadTextFile } from '../../lib/format';
import {
  API_ROUTER_GS,
  ENV_EXAMPLE_TEXT,
  GITHUB_PAGES_WORKFLOW,
  SCRIPT_PROPERTIES_CHECKLIST,
  TRIGGER_HEALTH_NOTES,
} from '../../lib/setupTemplates';
import { PageHeader, SectionCard } from '../ui/Primitives';

function CodeBlock({
  filename,
  content,
  description,
}: {
  filename: string;
  content: string;
  description: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted in some frames
    }
  };

  return (
    <SectionCard
      title={filename}
      meta={description}
      actions={
        <>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={() => downloadTextFile(filename.split('/').pop() || filename, content)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </button>
        </>
      }
    >
      <pre className="max-h-96 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-4 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
        <code>{content}</code>
      </pre>
    </SectionCard>
  );
}

export function BackendSetupView() {
  const [propFilter, setPropFilter] = useState<'All' | 'Secret' | 'Config' | 'Runtime State'>('All');

  const filteredProps = SCRIPT_PROPERTIES_CHECKLIST.filter((p) =>
    propFilter === 'All' ? true : p.category === propFilter
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Backend Setup &amp; GitHub Pages Deploy"
        subtitle="Connect this standalone frontend to your existing Google Sheet and Apps Script backend."
      />

      <SectionCard title="Connection Steps" meta="One-time setup keeping all secrets inside Google Apps Script">
        <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
          <li>
            <span className="font-semibold text-slate-900 dark:text-slate-100">1. Add the API router.</span>{' '}
            In your Google Apps Script project, remove or comment out the old <code className="font-mono text-xs">doPost(e)</code> in <code className="font-mono text-xs">Code.gs</code>, create a new file named <code className="font-mono text-xs">ApiRouter.gs</code>, and paste the file below.
          </li>
          <li>
            <span className="font-semibold text-slate-900 dark:text-slate-100">2. Deploy a new Web App version.</span>{' '}
            Choose <em>Deploy → Manage deployments → Edit → New version</em> with <em>Execute as: Me</em> and <em>Who has access: Anyone</em>. Copy the resulting <code className="font-mono text-xs">/exec</code> URL.
          </li>
          <li>
            <span className="font-semibold text-slate-900 dark:text-slate-100">3. Push this project to a private GitHub repo.</span>{' '}
            In GitHub, open <em>Settings → Secrets and variables → Actions → Variables</em> and add <code className="font-mono text-xs">VITE_APPS_SCRIPT_URL</code> with your <code className="font-mono text-xs">/exec</code> URL. Enable <em>Settings → Pages → Source: GitHub Actions</em>.
          </li>
          <li>
            <span className="font-semibold text-slate-900 dark:text-slate-100">4. Leave all secrets in Apps Script.</span>{' '}
            Never put <code className="font-mono text-xs">TORN_API_KEY</code>, <code className="font-mono text-xs">VAULT_KEY</code>, <code className="font-mono text-xs">BOT_SECRET</code>, or Discord webhook URLs in GitHub or <code className="font-mono text-xs">.env</code> files.
          </li>
        </ol>
      </SectionCard>

      <CodeBlock
        filename="apps-script/ApiRouter.gs"
        description="Drop-in allowlisted JSON API router preserving Discord bot BOT_SECRET handling"
        content={API_ROUTER_GS}
      />

      <CodeBlock
        filename=".github/workflows/deploy-pages.yml"
        description="Automatic build and deploy workflow for GitHub Pages"
        content={GITHUB_PAGES_WORKFLOW}
      />

      <CodeBlock
        filename=".env.example"
        description="Public build-time endpoint configuration (no secret keys)"
        content={ENV_EXAMPLE_TEXT}
      />

      <SectionCard
        title="Script Properties Checklist (Keep in Apps Script)"
        meta="Names only — no values stored in this repository"
        actions={
          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
            {(['All', 'Secret', 'Config', 'Runtime State'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setPropFilter(cat)}
                className={`rounded px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  propFilter === cat
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="h-9 px-3 font-medium">Property</th>
                <th className="h-9 px-3 font-medium">Type</th>
                <th className="h-9 px-3 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredProps.map((item) => (
                <tr key={item.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="h-9 px-3 font-mono whitespace-nowrap text-slate-900 dark:text-slate-100">
                    {item.name}
                  </td>
                  <td className="h-9 px-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                    {item.category}
                  </td>
                  <td className="h-9 px-3 text-slate-600 dark:text-slate-300">{item.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard
        title="Existing Trigger Health Notes"
        meta="Observed from your current Apps Script Triggers screen"
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="h-9 px-3 font-medium">Function</th>
                <th className="h-9 px-3 text-right font-medium">Error Rate</th>
                <th className="h-9 px-3 font-medium">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {TRIGGER_HEALTH_NOTES.map((t) => {
                const elevated = t.errorRate === '27.45%' || t.errorRate === '14.29%';
                return (
                  <tr key={t.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="h-9 px-3 font-mono whitespace-nowrap text-slate-900 dark:text-slate-100">
                      {t.name}
                    </td>
                    <td
                      className={`h-9 px-3 text-right font-mono font-medium whitespace-nowrap tabular-nums ${
                        elevated ? 'text-amber-700 dark:text-amber-400' : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {t.errorRate}
                    </td>
                    <td className="h-9 px-3 text-slate-600 dark:text-slate-300">{t.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
