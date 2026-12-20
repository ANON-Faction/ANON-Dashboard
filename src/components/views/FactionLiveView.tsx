import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import { formatNumber, formatUtcTimestamp } from '../../lib/format';
import type { FactionOnlineData, UserSession } from '../../lib/types';
import { ErrorBanner, PageHeader, RefreshButton, SectionCard, SheetMatrixTable, StatCell, StatStrip, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface ChainWatchSlot {
  t?: number;
  start?: number;
  id?: string;
  name?: string;
  mine?: boolean;
}

interface ChainWatchResponse {
  slots?: ChainWatchSlot[];
  rows?: ChainWatchSlot[];
  chains?: Array<{ start: number; end: number; slots?: ChainWatchSlot[] }>;
  error?: string;
}

export function FactionLiveView({ apiUrl, session, onExpired }: ViewProps) {
  const [subTab, setSubTab] = useState<'online' | 'overview' | 'watch'>('online');
  const [online, setOnline] = useState<FactionOnlineData | null>(null);
  const [overview, setOverview] = useState<unknown[][]>([]);
  const [respectGoal, setRespectGoal] = useState<unknown[][]>([]);
  const [watch, setWatch] = useState<ChainWatchResponse | null>(null);
  const [filter, setFilter] = useState<'All' | 'Online' | 'Idle' | 'Offline'>('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [onRes, ovRes, rgRes, cwRes] = await Promise.all([
        callGasApi<FactionOnlineData>(apiUrl, 'getFactionOnline', [], session.token, onExpired),
        callGasApi<unknown[][]>(apiUrl, 'getFactionOverviewData', [], session.token, onExpired).catch(() => []),
        callGasApi<unknown[][]>(apiUrl, 'getRespectGoalData', [], session.token, onExpired).catch(() => []),
        callGasApi<ChainWatchResponse>(apiUrl, 'getChainWatch', [], session.token, onExpired).catch(() => null),
      ]);
      if (onRes?.error) throw new Error(onRes.error);
      setOnline(onRes || null);
      setOverview(Array.isArray(ovRes) ? ovRes : []);
      setRespectGoal(Array.isArray(rgRes) ? rgRes : []);
      setWatch(cwRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load faction live data.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const members = (online?.members || []).filter((m) => (filter === 'All' ? true : m.status === filter));

  const handleJoin = async (slot: number) => {
    try {
      await callGasApi(apiUrl, 'joinChainWatch', [slot], session.token, onExpired);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join chain watch slot.');
    }
  };

  const handleLeave = async (slot: number) => {
    try {
      await callGasApi(apiUrl, 'leaveChainWatch', [slot], session.token, onExpired);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not leave chain watch slot.');
    }
  };

  const watchSlots = watch?.slots || watch?.rows || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Faction Live"
        subtitle="Member presence, faction overview tables, and scheduled chain watch"
        actions={<RefreshButton onClick={load} loading={loading} />}
      />

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit dark:bg-slate-800/70">
        {(
          [
            { id: 'online', label: 'Presence' },
            { id: 'overview', label: 'Sheet Overview' },
            { id: 'watch', label: 'Chain Watch' },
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
      ) : subTab === 'online' ? (
        <>
          <StatStrip>
            <StatCell label="Total Members" value={formatNumber(online?.total ?? 0)} />
            <StatCell label="Online" value={formatNumber(online?.online ?? 0)} />
            <StatCell label="Idle" value={formatNumber(online?.idle ?? 0)} />
            <StatCell label="Offline" value={formatNumber(online?.offline ?? 0)} />
          </StatStrip>

          <SectionCard
            title="Member Presence"
            actions={
              <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
                {(['All', 'Online', 'Idle', 'Offline'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFilter(st)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                      filter === st
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {st}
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
                    <th className="h-9 px-3 font-medium">Torn ID</th>
                    <th className="h-9 px-3 font-medium">Presence</th>
                    <th className="h-9 px-3 font-medium">State</th>
                    <th className="h-9 px-3 text-right font-medium">Last Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {members.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="h-9 px-3 font-medium text-slate-900 dark:text-slate-100">{m.name}</td>
                      <td className="h-9 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">{m.id}</td>
                      <td
                        className={`h-9 px-3 font-medium ${
                          m.status === 'Online'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : m.status === 'Idle'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {m.status}
                      </td>
                      <td className="h-9 px-3 text-slate-600 dark:text-slate-300">{m.state || 'Okay'}</td>
                      <td className="h-9 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {m.relative || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      ) : subTab === 'overview' ? (
        <div className="space-y-6">
          <SectionCard title="Faction Overview Table" meta="Synced from sheet range J2:U16">
            <SheetMatrixTable rows={overview} />
          </SectionCard>
          <SectionCard title="Respect Goal Table" meta="Synced from sheet range W2:AC16">
            <SheetMatrixTable rows={respectGoal} />
          </SectionCard>
        </div>
      ) : (
        <SectionCard title="Chain Watch Slots" meta="Hourly shift sign-ups synced to the ChainWatch sheet">
          {watchSlots.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No scheduled chain watch slots returned.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="h-9 px-3 font-medium">Slot (UTC)</th>
                    <th className="h-9 px-3 font-medium">Assigned Member</th>
                    <th className="h-9 px-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {watchSlots.map((s, idx) => {
                    const ts = Number(s.t ?? s.start ?? 0);
                    const taken = Boolean(s.id);
                    const isMine = taken && String(s.id) === String(session.id);
                    return (
                      <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="h-9 px-3 font-mono tabular-nums">{formatUtcTimestamp(ts)}</td>
                        <td className="h-9 px-3 text-slate-700 dark:text-slate-300">
                          {taken ? `${s.name} [${s.id}]` : 'Open'}
                        </td>
                        <td className="h-9 px-3 text-right">
                          {isMine ? (
                            <button
                              type="button"
                              onClick={() => handleLeave(ts)}
                              className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                            >
                              Leave
                            </button>
                          ) : !taken && ts > 0 ? (
                            <button
                              type="button"
                              onClick={() => handleJoin(ts)}
                              className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                            >
                              Sign up
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
}
