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

interface BarStat {
  current?: number;
  maximum?: number;
}

interface LiveStatusResponse {
  error?: string;
  energy?: BarStat;
  nerve?: BarStat;
  happy?: BarStat;
  life?: BarStat;
  chain?: { current?: number; max?: number; timeout?: number };
  cooldowns?: { drug?: number; medical?: number; booster?: number };
  money_onhand?: number;
  player_id?: number;
  name?: string;
  status?: { description?: string; state?: string };
  [key: string]: unknown;
}

function formatCooldown(sec?: number): string {
  const s = Number(sec || 0);
  if (s <= 0) return 'Ready';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatBar(b?: BarStat): string {
  if (!b || b.current == null) return '—';
  return b.maximum != null ? `${formatNumber(b.current)} / ${formatNumber(b.maximum)}` : formatNumber(b.current);
}

export function PlayerLiveView({ apiUrl, session, onExpired }: ViewProps) {
  const [status, setStatus] = useState<LiveStatusResponse | null>(null);
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [st, pr] = await Promise.all([
        callGasApi<LiveStatusResponse>(apiUrl, 'getLiveStatus', [session.userKey], session.token, onExpired),
        callGasApi<Record<string, unknown>>(apiUrl, 'getLiveProfile', [session.userKey], session.token, onExpired),
      ]);
      if (st?.error) throw new Error(st.error);
      setStatus(st || null);
      setProfile(pr && !pr.error ? pr : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load player live data.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, session.userKey, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const bars = (status && typeof status === 'object' ? status : {}) as LiveStatusResponse;
  const cd = bars.cooldowns;
  const pf = profile || {};
  const pfName = String(pf.name || bars.name || session.name);
  const pfLevel = pf.level != null ? String(pf.level) : '—';
  const pfRank = String(pf.rank || '—');
  const pfAge = pf.age != null ? `${formatNumber(pf.age)} days` : '—';

  const battleStats = (pf.battle_stats || pf.battlestats) as Record<string, unknown> | undefined;

  return (
    <div>
      <PageHeader
        title="Player Live"
        subtitle={`${session.name} · ${session.position}`}
        actions={<RefreshButton onClick={load} loading={loading} />}
      />

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading && !status ? (
        <TableSkeleton rows={6} />
      ) : (
        <>
          <StatStrip>
            <StatCell label="Energy" value={formatBar(bars.energy)} />
            <StatCell label="Nerve" value={formatBar(bars.nerve)} />
            <StatCell label="Happy" value={formatBar(bars.happy)} />
            <StatCell label="Life" value={formatBar(bars.life)} />
          </StatStrip>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <SectionCard title="Profile Snapshot" meta={`Torn ID ${session.id}`}>
              <dl className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Name</dt>
                  <dd className="font-medium text-slate-900 dark:text-slate-100">{pfName}</dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Level</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{pfLevel}</dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Rank</dt>
                  <dd className="text-slate-900 dark:text-slate-100">{pfRank}</dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Account Age</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{pfAge}</dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Cash on Hand</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatMoney(pf.money_onhand ?? bars.money_onhand)}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                  <dd className="text-slate-900 dark:text-slate-100">
                    {String(bars.status?.description || bars.status?.state || 'Available')}
                  </dd>
                </div>
              </dl>
            </SectionCard>

            <SectionCard title="Cooldowns &amp; Chain" meta="Pulled directly from Torn via Apps Script">
              <dl className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Drug Cooldown</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatCooldown(cd?.drug)}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Medical Cooldown</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatCooldown(cd?.medical)}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Booster Cooldown</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatCooldown(cd?.booster)}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Active Chain</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {bars.chain?.current != null
                      ? `${formatNumber(bars.chain.current)} / ${formatNumber(bars.chain.max)}`
                      : 'Inactive'}
                  </dd>
                </div>
              </dl>

              {battleStats && (
                <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <h3 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Battle Stats</h3>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    {['strength', 'defense', 'speed', 'dexterity'].map((k) => (
                      <div key={k} className="flex items-center justify-between border-b border-slate-100 pb-1.5 dark:border-slate-800/70">
                        <span className="capitalize text-slate-500 dark:text-slate-400">{k}</span>
                        <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                          {formatNumber(battleStats[k])}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </SectionCard>
          </div>
        </>
      )}
    </div>
  );
}
