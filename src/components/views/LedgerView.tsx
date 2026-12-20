import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { callGasApi } from '../../lib/api';
import { formatMoney, formatNumber } from '../../lib/format';
import type { UserSession } from '../../lib/types';
import { ErrorBanner, PageHeader, RefreshButton, SectionCard, StatCell, StatStrip, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface LedgerEntry {
  id: string | number;
  date: string;
  type: string;
  desc: string;
  item: string;
  qty: number;
  unit: number;
  amount: number;
  source: string;
  by: string;
}

interface LedgerSummary {
  opening?: number;
  income?: number;
  expense?: number;
  net?: number;
  closing?: number;
}

interface LedgerPayload {
  error?: string;
  year?: number;
  s?: LedgerSummary;
  projection?: number | null;
  entries?: LedgerEntry[];
  totalEntries?: number;
  updated?: string;
  types?: { income?: string[]; expense?: string[]; open?: string[] };
}

export function LedgerView({ apiUrl, session, onExpired }: ViewProps) {
  const [year, setYear] = useState(new Date().getUTCFullYear());
  const [data, setData] = useState<LedgerPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await callGasApi<LedgerPayload>(apiUrl, 'getLedger', [year], session.token, onExpired);
      if (res?.error) throw new Error(res.error);
      setData(res || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load faction ledger.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, year, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSync = async () => {
    setSyncing(true);
    setError('');
    try {
      await callGasApi(apiUrl, 'runLedgerSync', [], session.token, onExpired);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ledger sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async (id: string | number) => {
    setError('');
    try {
      await callGasApi(apiUrl, 'deleteLedgerEntry', [id], session.token, onExpired);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete ledger entry.');
    }
  };

  const entries = (data?.entries || []).filter((e) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [e.date, e.type, e.desc, e.item, e.source, e.by].some((v) => String(v || '').toLowerCase().includes(q));
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ledger"
        subtitle={data?.updated ? `Updated ${data.updated}` : 'Faction profit, expenses, and annual projections'}
        actions={
          <>
            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="h-9 rounded-md border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {[2026, 2027, 2025].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {syncing ? 'Syncing...' : 'Run Sync'}
            </button>
            <RefreshButton onClick={load} loading={loading} />
          </>
        }
      />

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={8} />
      ) : (
        <>
          <StatStrip>
            <StatCell label="Opening Balance" value={formatMoney(data?.s?.opening ?? 0)} />
            <StatCell label="Income" value={formatMoney(data?.s?.income ?? 0)} />
            <StatCell label="Expenses" value={formatMoney(data?.s?.expense ?? 0)} />
            <StatCell
              label="Net"
              value={formatMoney(data?.s?.net ?? 0)}
              meta={data?.projection != null ? `Projected EOY: ${formatMoney(data.projection)}` : undefined}
            />
          </StatStrip>

          <SectionCard
            title="Entries"
            meta={`${formatNumber(entries.length)} shown of ${formatNumber(data?.totalEntries ?? entries.length)}`}
            actions={
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter entries..."
                className="h-8 w-44 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="h-9 px-3 font-medium">Date</th>
                    <th className="h-9 px-3 font-medium">Type</th>
                    <th className="h-9 px-3 font-medium">Description</th>
                    <th className="h-9 px-3 font-medium">Source</th>
                    <th className="h-9 px-3 text-right font-medium">Amount</th>
                    <th className="h-9 px-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {entries.slice(0, 150).map((e) => (
                    <tr key={String(e.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="h-9 px-3 font-mono whitespace-nowrap tabular-nums text-slate-500">{e.date}</td>
                      <td className="h-9 px-3 whitespace-nowrap font-medium text-slate-800 dark:text-slate-200">{e.type}</td>
                      <td className="h-9 max-w-xs truncate px-3 text-slate-600 dark:text-slate-300">{e.desc || e.item || '—'}</td>
                      <td className="h-9 px-3 whitespace-nowrap text-slate-500 dark:text-slate-400">{e.source || e.by || '—'}</td>
                      <td
                        className={`h-9 px-3 text-right font-mono font-medium whitespace-nowrap tabular-nums ${
                          Number(e.amount) < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {formatMoney(e.amount)}
                      </td>
                      <td className="h-9 px-3 text-right">
                        {e.source === 'manual' ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(e.id)}
                            aria-label="Delete ledger entry"
                            className="text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}
    </div>
  );
}
