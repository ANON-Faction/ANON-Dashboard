import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import type { UserSession } from '../../lib/types';
import { ErrorBanner, PageHeader, RefreshButton, SectionCard, SheetMatrixTable, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

export function MemberActivityView({ apiUrl, session, onExpired }: ViewProps) {
  const [subTab, setSubTab] = useState<'year' | 'missing'>('year');
  const [activity, setActivity] = useState<Record<string, unknown> | null>(null);
  const [missing, setMissing] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [act, mis] = await Promise.all([
        callGasApi<Record<string, unknown>>(apiUrl, 'getMemberActivityYear', [false], session.token, onExpired),
        callGasApi<Record<string, unknown>>(apiUrl, 'getMembersNotInList', [], session.token, onExpired).catch(() => null),
      ]);
      setActivity(act || null);
      setMissing(mis || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load member activity.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = Array.isArray(activity?.rows)
    ? (activity.rows as unknown[][])
    : Array.isArray(activity?.table)
    ? (activity.table as unknown[][])
    : [];

  const missingList = Array.isArray(missing?.missing)
    ? (missing.missing as Array<{ id?: string; name?: string }>)
    : Array.isArray(missing?.list)
    ? (missing.list as Array<{ id?: string; name?: string }>)
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Member Activity"
        subtitle="Annual roster activity and members missing from tracking lists"
        actions={<RefreshButton onClick={load} loading={loading} />}
      />

      <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit dark:bg-slate-800/70">
        {(
          [
            { id: 'year', label: 'Year Matrix' },
            { id: 'missing', label: 'Not in List' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              subTab === t.id
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={8} />
      ) : subTab === 'year' ? (
        <SectionCard title="Annual Member Activity">
          <SheetMatrixTable rows={rows} emptyText="No yearly member activity matrix returned." />
        </SectionCard>
      ) : (
        <SectionCard title="Members Not In List">
          {missingList.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              All faction members appear to be synced on the tracking list.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="h-9 px-3 font-medium">Torn ID</th>
                    <th className="h-9 px-3 font-medium">Name</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {missingList.map((m, i) => (
                    <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="h-9 px-3 font-mono tabular-nums">{String(m.id ?? '—')}</td>
                      <td className="h-9 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {String(m.name ?? 'Unknown')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}
