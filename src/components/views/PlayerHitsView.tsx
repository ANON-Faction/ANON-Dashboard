import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import type { UserSession } from '../../lib/types';
import { EmptyState, ErrorBanner, PageHeader, RefreshButton, SectionCard, SheetMatrixTable, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface PlayerHitsResponse {
  error?: string;
  lastUpdated?: string;
  tableData?: unknown[][];
}

export function PlayerHitsView({ apiUrl, session, onExpired }: ViewProps) {
  const [data, setData] = useState<PlayerHitsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rawPaste, setRawPaste] = useState('');
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await callGasApi<PlayerHitsResponse>(
        apiUrl,
        'getPlayerHits',
        [],
        session.token,
        onExpired
      );
      if (res?.error) {
        setData(null);
        setError(res.error);
      } else {
        setData(res || null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load player hits.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawPaste.trim()) return;
    setImporting(true);
    setImportMsg('');
    try {
      const res = await callGasApi<{ message?: string; success?: boolean } | string>(
        apiUrl,
        'importPlayerHits',
        [rawPaste],
        session.token,
        onExpired
      );
      const msg = typeof res === 'string' ? res : res?.message || 'Hits imported.';
      setImportMsg(msg);
      setRawPaste('');
      await load();
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Player Hits"
        subtitle={data?.lastUpdated || 'Best recorded hits per target from the PlayerHits sheet'}
        actions={<RefreshButton onClick={load} loading={loading} />}
      />

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <TableSkeleton rows={6} />
      ) : data?.tableData && data.tableData.length > 0 ? (
        <SectionCard title="Personal Best Hits" meta={`${data.tableData.length - 1} targets`}>
          <SheetMatrixTable rows={data.tableData} />
        </SectionCard>
      ) : (
        <EmptyState
          title="No hits recorded yet"
          description="Hits automatically sync from your faction attack logs, or paste logs below to import manually."
        />
      )}

      <SectionCard title="Import Attack Log" meta="Paste copied Torn attack log rows to append to PlayerHits">
        <form onSubmit={handleImport} className="space-y-3">
          <textarea
            value={rawPaste}
            onChange={(e) => setRawPaste(e.target.value)}
            rows={4}
            placeholder="Paste attack log text here..."
            className="w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">{importMsg}</span>
            <button
              type="submit"
              disabled={importing || !rawPaste.trim()}
              className="h-9 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {importing ? 'Importing...' : 'Import Hits'}
            </button>
          </div>
        </form>
      </SectionCard>
    </div>
  );
}
