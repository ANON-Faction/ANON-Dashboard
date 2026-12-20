import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import { formatMoney, formatNumber } from '../../lib/format';
import type { UserSession } from '../../lib/types';
import { ErrorBanner, PageHeader, RefreshButton, SectionCard, StatCell, StatStrip, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface StocksPayload {
  error?: string;
  rows?: unknown[][];
  secondaryRows?: unknown[][];
  totals?: { investment?: number; yearly?: number };
}

export function FactionStocksView({ apiUrl, session, onExpired }: ViewProps) {
  const [data, setData] = useState<StocksPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await callGasApi<StocksPayload>(
        apiUrl,
        'getFactionStocksData',
        [],
        session.token,
        onExpired
      );
      if (res?.error) throw new Error(res.error);
      setData(res || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load faction stocks.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = data?.rows || [];
  const secondary = data?.secondaryRows || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Faction Stocks"
        subtitle="Member investment balances and annual returns from FactionStocks"
        actions={<RefreshButton onClick={load} loading={loading} />}
      />

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={7} />
      ) : (
        <>
          <StatStrip>
            <StatCell label="Total Investment" value={formatMoney(data?.totals?.investment ?? 0)} />
            <StatCell label="Yearly Value" value={formatMoney(data?.totals?.yearly ?? 0)} />
            <StatCell label="Primary Entries" value={formatNumber(rows.length)} />
            <StatCell label="Secondary Entries" value={formatNumber(secondary.length)} />
          </StatStrip>

          <SectionCard title="Stock Holdings">
            {rows.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No stock entries returned.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        {(Array.isArray(row) ? row : [row]).map((cell, cIdx) => {
                          const s = String(cell ?? '');
                          const isNum = s !== '' && /^[-+$]?[\d,.]+%?$/.test(s.trim());
                          return (
                            <td
                              key={cIdx}
                              className={`h-9 px-3 whitespace-nowrap ${
                                isNum
                                  ? 'text-right font-mono tabular-nums text-slate-900 dark:text-slate-100'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {s}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}
