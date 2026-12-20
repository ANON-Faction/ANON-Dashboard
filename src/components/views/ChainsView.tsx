import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { callGasApi } from '../../lib/api';
import { formatNumber, formatUtcTimestamp } from '../../lib/format';
import { isLeaderSession } from '../../lib/nav';
import type { UserSession } from '../../lib/types';
import { ErrorBanner, PageHeader, RefreshButton, SectionCard, StatCell, StatStrip, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface ChainAlertState {
  on?: boolean;
  enabled?: boolean;
  at?: string;
  by?: string;
}

interface ChainSummaryRow {
  chainId?: string | number;
  id?: string | number;
  chain?: number;
  length?: number;
  respect?: number;
  start?: number;
  end?: number;
  date?: string;
  [key: string]: unknown;
}

export function ChainsView({ apiUrl, session, onExpired }: ViewProps) {
  const isLeader = isLeaderSession(session);
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [chains, setChains] = useState<ChainSummaryRow[]>([]);
  const [alertState, setAlertState] = useState<ChainAlertState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ov, list, al] = await Promise.all([
        callGasApi<Record<string, unknown>>(apiUrl, 'getChainDataOverview', [], session.token, onExpired).catch(() => null),
        callGasApi<{ chains?: ChainSummaryRow[]; error?: string } | ChainSummaryRow[]>(
          apiUrl,
          'getFactionChains',
          [],
          session.token,
          onExpired
        ).catch(() => []),
        callGasApi<ChainAlertState>(apiUrl, 'getChainAlertSetting', [], session.token, onExpired).catch(() => null),
      ]);
      setOverview(ov);
      if (Array.isArray(list)) {
        setChains(list);
      } else if (list && Array.isArray(list.chains)) {
        setChains(list.chains);
      } else {
        setChains([]);
      }
      setAlertState(al);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load chain data.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleAlerts = async () => {
    const next = !(alertState?.on ?? alertState?.enabled);
    setActionMsg('');
    try {
      const res = await callGasApi<ChainAlertState>(
        apiUrl,
        'setChainAlertSetting',
        [next],
        session.token,
        onExpired
      );
      setAlertState(res);
      setActionMsg(`Chain alerts turned ${next ? 'on' : 'off'}.`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Could not update alert setting.');
    }
  };

  const handleImport = async (chainId: string | number) => {
    setActionMsg(`Importing chain #${chainId}...`);
    try {
      await callGasApi(apiUrl, 'importFactionChain', [chainId], session.token, onExpired);
      setActionMsg(`Imported chain #${chainId} into Chain Log.`);
      await load();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Chain import failed.');
    }
  };

  const alertsOn = Boolean(alertState?.on ?? alertState?.enabled);
  const logRows = Array.isArray(overview?.chains)
    ? (overview.chains as ChainSummaryRow[])
    : Array.isArray(overview?.logs)
    ? (overview.logs as ChainSummaryRow[])
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Chains"
        subtitle="Recent faction chains, Chain Log records, and Discord alert switch"
        actions={
          <>
            {isLeader && alertState && (
              <button
                type="button"
                onClick={toggleAlerts}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium whitespace-nowrap text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {alertsOn ? <Bell className="h-3.5 w-3.5 text-emerald-500" /> : <BellOff className="h-3.5 w-3.5" />}
                Alerts: {alertsOn ? 'On' : 'Off'}
              </button>
            )}
            <RefreshButton onClick={load} loading={loading} />
          </>
        }
      />

      {actionMsg && (
        <div className="rounded-md border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          {actionMsg}
        </div>
      )}

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={7} />
      ) : (
        <>
          <StatStrip>
            <StatCell label="Recent Chains" value={formatNumber(chains.length)} />
            <StatCell label="Logged Chains" value={formatNumber(overview?.totalChains ?? logRows.length)} />
            <StatCell label="Discord Alerts" value={alertState ? (alertsOn ? 'Enabled' : 'Paused') : '—'} />
            <StatCell label="Last Updated" value={String(alertState?.at || 'Live')} />
          </StatStrip>

          <SectionCard title="Recent Faction Chains (Torn API)" meta="Import completed chains directly into the Chain Log sheet">
            {chains.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No recent chains returned.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <th className="h-9 px-3 font-medium">Chain ID</th>
                      <th className="h-9 px-3 font-medium">Started (UTC)</th>
                      <th className="h-9 px-3 text-right font-medium">Length</th>
                      <th className="h-9 px-3 text-right font-medium">Respect</th>
                      {isLeader && <th className="h-9 px-3 text-right font-medium">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {chains.map((c, idx) => {
                      const cid = c.chainId ?? c.id ?? idx;
                      return (
                        <tr key={String(cid)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="h-9 px-3 font-mono tabular-nums text-slate-900 dark:text-slate-100">{String(cid)}</td>
                          <td className="h-9 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {c.start ? formatUtcTimestamp(Number(c.start)) : String(c.date || '—')}
                          </td>
                          <td className="h-9 px-3 text-right font-mono tabular-nums">
                            {formatNumber(c.chain ?? c.length ?? 0)}
                          </td>
                          <td className="h-9 px-3 text-right font-mono tabular-nums">
                            {formatNumber(c.respect ?? 0, 2)}
                          </td>
                          {isLeader && (
                            <td className="h-9 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleImport(cid)}
                                className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                              >
                                Import
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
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
