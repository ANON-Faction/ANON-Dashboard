import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import { formatMoney, formatNumber, stripHtmlToText } from '../../lib/format';
import type { UserSession } from '../../lib/types';
import { ErrorBanner, PageHeader, RefreshButton, SectionCard, StatCell, StatStrip, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface OcBreakdown {
  crimeName: string;
  count: number;
  successRate: string;
  failRate: string;
  cashReward: number;
  cost: number;
}

interface RestockRow {
  material: string;
  totalNeeded: number;
  unitPrice: number;
  totalEstCost: number;
}

interface OcDashboardPayload {
  error?: string;
  totalCrime?: number;
  totalRespect?: number;
  memberTotal?: number;
  factionTotal?: number;
  equipmentCost?: number;
  equipmentCostAfterCut?: number;
  respectPerDay?: string;
  breakdown?: OcBreakdown[];
  restockList?: RestockRow[];
}

export function OrganisedCrimesView({ apiUrl, session, onExpired }: ViewProps) {
  const [data, setData] = useState<OcDashboardPayload | null>(null);
  const [selection, setSelection] = useState('All');
  const [subTab, setSubTab] = useState<'breakdown' | 'restock' | 'fit'>('breakdown');
  const [fitMembers, setFitMembers] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dash, fit] = await Promise.all([
        callGasApi<OcDashboardPayload>(apiUrl, 'getDashboardData', [selection], session.token, onExpired),
        callGasApi<{ members?: Array<Record<string, unknown>> }>(
          apiUrl,
          'getMemberCrimeFitData',
          [],
          session.token,
          onExpired
        ).catch(() => null),
      ]);
      if (dash?.error) throw new Error(dash.error);
      setData(dash || null);
      setFitMembers(Array.isArray(fit?.members) ? fit.members : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load organised crimes data.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, selection, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const breakdown = data?.breakdown || [];
  const restock = data?.restockList || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organised Crimes"
        subtitle="Success rates, payout splits, equipment restock costs, and member fit"
        actions={
          <>
            <select
              value={selection}
              onChange={(e) => setSelection(e.target.value)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="All">All Time</option>
              <option value="CurrentMonth">Current Month</option>
              <option value="Last30">Last 30 Days</option>
            </select>
            <RefreshButton onClick={load} loading={loading} />
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit dark:bg-slate-800/70">
        {(
          [
            { id: 'breakdown', label: 'Crime Breakdown' },
            { id: 'restock', label: 'Restock List' },
            { id: 'fit', label: 'Member Fit' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              subTab === t.id
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={7} />
      ) : (
        <>
          <StatStrip>
            <StatCell label="Total Crimes" value={formatNumber(data?.totalCrime ?? 0)} />
            <StatCell
              label="Total Respect"
              value={formatNumber(data?.totalRespect ?? 0, 2)}
              meta={data?.respectPerDay ? `${data.respectPerDay} / day` : undefined}
            />
            <StatCell label="Member Payouts" value={formatMoney(data?.memberTotal ?? 0)} />
            <StatCell label="Faction Net" value={formatMoney(data?.factionTotal ?? 0)} />
          </StatStrip>

          {subTab === 'breakdown' && (
            <SectionCard title="Breakdown by Crime Type">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <th className="h-9 px-3 font-medium">Crime</th>
                      <th className="h-9 px-3 text-right font-medium">Count</th>
                      <th className="h-9 px-3 text-right font-medium">Success</th>
                      <th className="h-9 px-3 text-right font-medium">Fail</th>
                      <th className="h-9 px-3 text-right font-medium">Cash Reward</th>
                      <th className="h-9 px-3 text-right font-medium">Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {breakdown.map((b, i) => (
                      <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="h-9 px-3 font-medium text-slate-900 dark:text-slate-100">
                          {stripHtmlToText(b.crimeName)}
                        </td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatNumber(b.count)}</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{b.successRate}%</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{b.failRate}%</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatMoney(b.cashReward)}</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatMoney(b.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {subTab === 'restock' && (
            <SectionCard title="Equipment Restock Estimate">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <th className="h-9 px-3 font-medium">Material</th>
                      <th className="h-9 px-3 text-right font-medium">Needed</th>
                      <th className="h-9 px-3 text-right font-medium">Unit Price</th>
                      <th className="h-9 px-3 text-right font-medium">Est. Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {restock.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="h-9 px-3 font-medium text-slate-900 dark:text-slate-100">
                          {stripHtmlToText(r.material)}
                        </td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatNumber(r.totalNeeded)}</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatMoney(r.unitPrice)}</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatMoney(r.totalEstCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {subTab === 'fit' && (
            <SectionCard title="Member Crime Fit" meta="Plain-text safe rendering of slot suitability">
              {fitMembers.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">No member fit data returned.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                        <th className="h-9 px-3 font-medium">Member</th>
                        <th className="h-9 px-3 font-medium">Best Fit Slots</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {fitMembers.map((m, i) => (
                        <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="h-9 px-3 font-medium whitespace-nowrap text-slate-900 dark:text-slate-100">
                            {stripHtmlToText(m.name || m.player || `Member ${i + 1}`)}
                          </td>
                          <td className="h-9 px-3 text-slate-600 dark:text-slate-300">
                            {stripHtmlToText(
                              Array.isArray(m.slots) ? m.slots.join(', ') : m.best || m.summary || JSON.stringify(m)
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
