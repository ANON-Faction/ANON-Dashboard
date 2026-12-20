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

interface RoleMember {
  id: string;
  name: string;
  rank: string;
  should: string;
  action: string;
  avg: number;
  hits: number;
  days: number;
  total: number;
  mode: string;
  paid: boolean;
}

interface RoleReviewPayload {
  error?: string;
  members?: RoleMember[];
  counts?: { promote?: number; demote?: number; check?: number };
  price?: number;
  updated?: string;
}

export function RoleReviewView({ apiUrl, session, onExpired }: ViewProps) {
  const [data, setData] = useState<RoleReviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | 'promote' | 'demote' | 'check'>('all');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await callGasApi<RoleReviewPayload>(apiUrl, 'getRoleReview', [], session.token, onExpired);
      if (res?.error) throw new Error(res.error);
      setData(res || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load role review.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const togglePaid = async (m: RoleMember) => {
    try {
      await callGasApi(apiUrl, 'setEoyPaid', [m.id, !m.paid], session.token, onExpired);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update paid status.');
    }
  };

  const changeMode = async (m: RoleMember, mode: string) => {
    try {
      await callGasApi(apiUrl, 'setEoyMode', [m.id, mode], session.token, onExpired);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update payout mode.');
    }
  };

  const members = (data?.members || []).filter((m) => (filter === 'all' ? true : m.action === filter));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Role Review"
        subtitle={data?.updated ? `Updated ${data.updated} · Xanax ref ${formatMoney(data.price ?? 0)}` : 'Annual promotion review and EOY reward tracking'}
        actions={<RefreshButton onClick={load} loading={loading} />}
      />

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={8} />
      ) : (
        <>
          <StatStrip>
            <StatCell label="Total Reviewed" value={formatNumber(data?.members?.length ?? 0)} />
            <StatCell label="Promote" value={formatNumber(data?.counts?.promote ?? 0)} />
            <StatCell label="Demote" value={formatNumber(data?.counts?.demote ?? 0)} />
            <StatCell label="Check" value={formatNumber(data?.counts?.check ?? 0)} />
          </StatStrip>

          <SectionCard
            title="Member Review"
            actions={
              <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
                {(['all', 'promote', 'demote', 'check'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilter(f)}
                    className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                      filter === f
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="h-9 px-3 font-medium">Member</th>
                    <th className="h-9 px-3 font-medium">Current</th>
                    <th className="h-9 px-3 font-medium">Suggested</th>
                    <th className="h-9 px-3 font-medium">Status</th>
                    <th className="h-9 px-3 text-right font-medium">Hits</th>
                    <th className="h-9 px-3 text-right font-medium">EOY Total</th>
                    <th className="h-9 px-3 font-medium">Mode</th>
                    <th className="h-9 px-3 text-right font-medium">Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {members.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="h-9 px-3 font-medium text-slate-900 dark:text-slate-100">{m.name}</td>
                      <td className="h-9 px-3 text-slate-600 dark:text-slate-300">{m.rank}</td>
                      <td className="h-9 px-3 text-slate-600 dark:text-slate-300">{m.should}</td>
                      <td
                        className={`h-9 px-3 font-medium capitalize ${
                          m.action === 'promote'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : m.action === 'demote'
                            ? 'text-red-600 dark:text-red-400'
                            : m.action === 'check'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {m.action}
                      </td>
                      <td className="h-9 px-3 text-right font-mono tabular-nums">{formatNumber(m.hits)}</td>
                      <td className="h-9 px-3 text-right font-mono tabular-nums">{formatMoney(m.total)}</td>
                      <td className="h-9 px-3">
                        <select
                          value={m.mode}
                          onChange={(e) => changeMode(m, e.target.value)}
                          className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="Split">Split</option>
                          <option value="Cash">Cash</option>
                          <option value="Xanax">Xanax</option>
                        </select>
                      </td>
                      <td className="h-9 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => togglePaid(m)}
                          className={`text-xs font-medium hover:underline ${
                            m.paid ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {m.paid ? 'Paid' : 'Mark paid'}
                        </button>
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
