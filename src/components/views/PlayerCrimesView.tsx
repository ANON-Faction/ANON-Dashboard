import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import { formatMoney, formatNumber, stripHtmlToText } from '../../lib/format';
import { isLeaderSession } from '../../lib/nav';
import type { UserSession } from '../../lib/types';
import { EmptyState, ErrorBanner, PageHeader, RefreshButton, SectionCard, StatCell, StatStrip, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface CrimeBreakdownRow {
  crimeName?: string;
  name?: string;
  count?: number;
  successes?: number;
  failures?: number;
  successRate?: string | number;
  cashReward?: number;
  money?: number;
  respect?: number;
}

interface MemberCrimesResponse {
  error?: string;
  name?: string;
  playerName?: string;
  tornId?: string;
  totalCrimes?: number;
  total?: number;
  successRate?: string | number;
  totalCash?: number;
  totalRespect?: number;
  breakdown?: CrimeBreakdownRow[];
  crimes?: CrimeBreakdownRow[];
  rows?: unknown[][];
}

export function PlayerCrimesView({ apiUrl, session, onExpired }: ViewProps) {
  const isLeader = isLeaderSession(session);
  const [targetId, setTargetId] = useState(session.id);
  const [lookupInput, setLookupInput] = useState(session.id);
  const [data, setData] = useState<MemberCrimesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    async (tornId: string) => {
      setLoading(true);
      setError('');
      try {
        const res = await callGasApi<MemberCrimesResponse>(
          apiUrl,
          'getMemberCrimes',
          [tornId || session.id],
          session.token,
          onExpired
        );
        if (res?.error) throw new Error(res.error);
        setData(res || null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load member crime data.');
      } finally {
        setLoading(false);
      }
    },
    [apiUrl, session.token, session.id, onExpired]
  );

  useEffect(() => {
    load(targetId);
  }, [load, targetId]);

  const rows = Array.isArray(data?.breakdown)
    ? data.breakdown
    : Array.isArray(data?.crimes)
    ? data.crimes
    : [];

  return (
    <div>
      <PageHeader
        title="Player Crimes"
        subtitle="Current-year organised crime performance from your Google Sheet"
        actions={
          <>
            {isLeader && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setTargetId(lookupInput.trim() || session.id);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  placeholder="Torn ID"
                  className="h-9 w-32 rounded-md border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="h-9 rounded-md bg-blue-600 px-3 text-xs font-medium whitespace-nowrap text-white hover:bg-blue-700"
                >
                  Load
                </button>
              </form>
            )}
            <RefreshButton onClick={() => load(targetId)} loading={loading} />
          </>
        }
      />

      {error ? (
        <ErrorBanner message={error} onRetry={() => load(targetId)} />
      ) : loading ? (
        <TableSkeleton rows={6} />
      ) : !data ? (
        <EmptyState
          title="No crime records found"
          description="Once crimes are synced to the Crimes sheet tab, member totals will appear here."
        />
      ) : (
        <>
          <StatStrip>
            <StatCell
              label="Member"
              value={stripHtmlToText(data.name || data.playerName || session.name)}
              meta={`ID ${data.tornId || targetId}`}
            />
            <StatCell label="Total Crimes" value={formatNumber(data.totalCrimes ?? data.total ?? rows.reduce((s, r) => s + Number(r.count || 0), 0))} />
            <StatCell label="Success Rate" value={data.successRate != null ? `${data.successRate}%` : '—'} />
            <StatCell label="Cash Earned" value={formatMoney(data.totalCash ?? rows.reduce((s, r) => s + Number(r.cashReward ?? r.money ?? 0), 0))} />
          </StatStrip>

          <SectionCard title="Crime Breakdown">
            {rows.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No crime breakdown rows returned for this member.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <th className="h-9 px-3 font-medium">Crime</th>
                      <th className="h-9 px-3 text-right font-medium">Count</th>
                      <th className="h-9 px-3 text-right font-medium">Success Rate</th>
                      <th className="h-9 px-3 text-right font-medium">Cash</th>
                      <th className="h-9 px-3 text-right font-medium">Respect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {rows.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="h-9 px-3 font-medium text-slate-900 dark:text-slate-100">
                          {stripHtmlToText(r.crimeName || r.name || 'Crime')}
                        </td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatNumber(r.count)}</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">
                          {r.successRate != null ? `${r.successRate}%` : '—'}
                        </td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">
                          {formatMoney(r.cashReward ?? r.money ?? 0)}
                        </td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">
                          {formatNumber(r.respect ?? 0, 2)}
                        </td>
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
