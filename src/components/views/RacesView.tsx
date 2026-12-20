import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { isLeaderSession } from '../../lib/nav';
import type { UserSession } from '../../lib/types';
import { EmptyState, ErrorBanner, PageHeader, RefreshButton, SectionCard, StatCell, StatStrip, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface DriverStat {
  driverName?: string;
  name?: string;
  totalPoints?: number;
  racesRun?: number;
  wins?: number;
  podiums?: number;
  avgPosition?: string | number;
}

interface RacingPayload {
  leaderboard?: DriverStat[];
  totalRaces?: number;
  activeRoster?: string[];
  error?: string;
}

export function RacesView({ apiUrl, session, onExpired }: ViewProps) {
  const isLeader = isLeaderSession(session);
  const [data, setData] = useState<RacingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [raceIdInput, setRaceIdInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await callGasApi<RacingPayload>(
        apiUrl,
        'getRacingLeaderboard',
        [],
        session.token,
        onExpired
      );
      if (res?.error) throw new Error(res.error);
      setData(res || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load racing leaderboard.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const handleImportById = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = raceIdInput.trim();
    if (!id) return;
    setImporting(true);
    setImportMsg('');
    try {
      const res = await callGasApi<{ message?: string } | string>(
        apiUrl,
        'importRaceById',
        [id],
        session.token,
        onExpired
      );
      setImportMsg(typeof res === 'string' ? res : res?.message || `Imported race ${id}.`);
      setRaceIdInput('');
      await load();
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'Race import failed.');
    } finally {
      setImporting(false);
    }
  };

  const leaderboard = data?.leaderboard || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Races"
        subtitle="Active season standings synced from the Race Log sheet"
        actions={<RefreshButton onClick={load} loading={loading} />}
      />

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={7} />
      ) : (
        <>
          <StatStrip>
            <StatCell label="Total Races" value={formatNumber(data?.totalRaces ?? 0)} />
            <StatCell label="Active Drivers" value={formatNumber(leaderboard.length)} />
            <StatCell label="Roster Entries" value={formatNumber(data?.activeRoster?.length ?? 0)} />
            <StatCell label="Leader" value={leaderboard[0]?.driverName || leaderboard[0]?.name || '—'} />
          </StatStrip>

          {leaderboard.length === 0 ? (
            <EmptyState
              title="No race results logged yet"
              description="Import a race by ID below or record entries in the Race Log tab."
            />
          ) : (
            <SectionCard title="Season Leaderboard">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      <th className="h-9 px-3 font-medium">Rank</th>
                      <th className="h-9 px-3 font-medium">Driver</th>
                      <th className="h-9 px-3 text-right font-medium">Points</th>
                      <th className="h-9 px-3 text-right font-medium">Races</th>
                      <th className="h-9 px-3 text-right font-medium">Wins</th>
                      <th className="h-9 px-3 text-right font-medium">Podiums</th>
                      <th className="h-9 px-3 text-right font-medium">Avg Finish</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {leaderboard.map((d, idx) => (
                      <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="h-9 px-3 font-mono tabular-nums text-slate-500">{idx + 1}</td>
                        <td className="h-9 px-3 font-medium text-slate-900 dark:text-slate-100">
                          {d.driverName || d.name}
                        </td>
                        <td className="h-9 px-3 text-right font-mono font-semibold tabular-nums">
                          {formatNumber(d.totalPoints)}
                        </td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatNumber(d.racesRun)}</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatNumber(d.wins)}</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{formatNumber(d.podiums)}</td>
                        <td className="h-9 px-3 text-right font-mono tabular-nums">{d.avgPosition ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {isLeader && (
            <SectionCard title="Import Race by ID" meta="Fetches the Torn race result into Race Log">
              <form onSubmit={handleImportById} className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={raceIdInput}
                  onChange={(e) => setRaceIdInput(e.target.value)}
                  placeholder="Race ID"
                  className="h-9 w-48 rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={importing || !raceIdInput.trim()}
                  className="h-9 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {importing ? 'Importing...' : 'Import Race'}
                </button>
                {importMsg && <span className="text-xs text-slate-500 dark:text-slate-400">{importMsg}</span>}
              </form>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
