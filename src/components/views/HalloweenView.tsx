import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import { formatNumber, stripHtmlToText } from '../../lib/format';
import type { UserSession } from '../../lib/types';
import { ErrorBanner, PageHeader, RefreshButton, SectionCard, SheetMatrixTable, StatCell, StatStrip, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface HalloweenPayload {
  error?: string;
  headers?: unknown[];
  rows?: unknown[][];
  stats?: { totalHits?: number; totalRespect?: string | number; topHitter?: string };
  rules?: unknown[];
  rewards?: unknown[];
  keys?: unknown[];
  totals?: unknown[];
  lastUpdated?: string;
}

export function HalloweenView({ apiUrl, session, onExpired }: ViewProps) {
  const [data, setData] = useState<HalloweenPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await callGasApi<HalloweenPayload>(
        apiUrl,
        'getHalloweenEventData',
        [],
        session.token,
        onExpired
      );
      if (res?.error) throw new Error(res.error);
      setData(res || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Halloween event data.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const matrix = data?.headers && data?.rows ? [data.headers, ...data.rows] : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Halloween"
        subtitle={data?.lastUpdated ? `Updated ${data.lastUpdated}` : 'Event hits, keys, and reward standings'}
        actions={<RefreshButton onClick={load} loading={loading} />}
      />

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={7} />
      ) : (
        <>
          <StatStrip>
            <StatCell label="Total Hits" value={formatNumber(data?.stats?.totalHits ?? 0)} />
            <StatCell label="Total Respect" value={formatNumber(data?.stats?.totalRespect ?? 0, 2)} />
            <StatCell label="Top Hitter" value={stripHtmlToText(data?.stats?.topHitter || '—')} />
            <StatCell label="Rows Logged" value={formatNumber(data?.rows?.length ?? 0)} />
          </StatStrip>

          <SectionCard title="Attack Feed &amp; Standings">
            <SheetMatrixTable rows={matrix} emptyText="No Halloween event rows found." />
          </SectionCard>
        </>
      )}
    </div>
  );
}
