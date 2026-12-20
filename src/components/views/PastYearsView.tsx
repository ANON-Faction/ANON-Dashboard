import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import type { UserSession } from '../../lib/types';
import { EmptyState, ErrorBanner, PageHeader, RefreshButton, SectionCard, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface YearSummaryRow {
  year: number | string;
  hits?: number;
  respect?: number;
  lost?: number;
  crimes?: number;
  chains?: number;
  [key: string]: unknown;
}

export function PastYearsView({ apiUrl, session, onExpired }: ViewProps) {
  const [rows, setRows] = useState<YearSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await callGasApi<{ rows?: YearSummaryRow[] }>(
        apiUrl,
        'getYearSummaries',
        [],
        session.token,
        onExpired
      );
      setRows(Array.isArray(res?.rows) ? res.rows : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load yearly summaries.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const columns = rows.length > 0 ? Object.keys(rows[0]).slice(0, 7) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Past Years"
        subtitle="Frozen historical summaries from the YearSummary sheet"
        actions={<RefreshButton onClick={load} loading={loading} />}
      />

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={5} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No archived years yet"
          description="Annual summaries appear here automatically after the yearlySummaryJob trigger runs."
        />
      ) : (
        <SectionCard title="Annual Summaries">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  {columns.map((col) => (
                    <th key={col} className="h-9 px-3 font-medium capitalize">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    {columns.map((col) => {
                      const val = row[col];
                      const isNum = typeof val === 'number';
                      return (
                        <td
                          key={col}
                          className={`h-9 px-3 whitespace-nowrap ${
                            isNum ? 'font-mono tabular-nums text-slate-900 dark:text-slate-100' : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {isNum ? formatNumber(val) : String(val ?? '—')}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
