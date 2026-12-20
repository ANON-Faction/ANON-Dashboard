import { useCallback, useEffect, useState } from 'react';
import { callGasApi } from '../../lib/api';
import { formatMoney } from '../../lib/format';
import type { UserSession, VaultMember } from '../../lib/types';
import { ErrorBanner, PageHeader, RefreshButton, SectionCard, TableSkeleton } from '../ui/Primitives';

interface ViewProps {
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}

interface VaultResult {
  success: boolean;
  message?: string;
  balance?: number;
  updated?: string;
}

export function VaultView({ apiUrl, session, onExpired }: ViewProps) {
  const [members, setMembers] = useState<VaultMember[]>([]);
  const [selectedId, setSelectedId] = useState(session.id);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [balanceInfo, setBalanceInfo] = useState<VaultResult | null>(null);
  const [checking, setChecking] = useState(false);

  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [requestMsg, setRequestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await callGasApi<VaultMember[]>(
        apiUrl,
        'getMemberList',
        [],
        session.token,
        onExpired
      );
      const safeList = Array.isArray(list) && list.length > 0 ? list : [{ id: session.id, name: session.name }];
      setMembers(safeList);
      setSelectedId((prev) => (safeList.some((m) => m.id === prev) ? prev : safeList[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load vault roster.');
    } finally {
      setLoading(false);
    }
  }, [apiUrl, session.token, session.id, session.name, onExpired]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const checkBalance = async () => {
    setChecking(true);
    setError('');
    try {
      const res = await callGasApi<VaultResult>(
        apiUrl,
        'handleMemberRequest',
        [{ type: 'balance', tornId: selectedId }],
        session.token,
        onExpired
      );
      setBalanceInfo(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch balance.');
    } finally {
      setChecking(false);
    }
  };

  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(amount.replace(/,/g, '').replace(/\$/g, ''));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setRequestMsg({ ok: false, text: 'Enter a valid positive amount.' });
      return;
    }
    setSubmitting(true);
    setRequestMsg(null);
    try {
      const res = await callGasApi<VaultResult>(
        apiUrl,
        'handleMemberRequest',
        [{ type: 'request', tornId: selectedId, amount: numeric, reason: reason.trim() }],
        session.token,
        onExpired
      );
      setRequestMsg({ ok: Boolean(res?.success), text: res?.message || 'Request submitted.' });
      if (res?.success) {
        setAmount('');
        setReason('');
      }
    } catch (err) {
      setRequestMsg({ ok: false, text: err instanceof Error ? err.message : 'Request failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vault"
        subtitle="Encrypted balance lookups and withdrawal requests routed to Discord"
        actions={<RefreshButton onClick={loadMembers} loading={loading} />}
      />

      {error && <ErrorBanner message={error} onRetry={loadMembers} />}

      {loading ? (
        <TableSkeleton rows={4} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <SectionCard title="Check Balance" meta="Encrypted with VAULT_KEY inside Apps Script">
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Member
                </label>
                <select
                  value={selectedId}
                  onChange={(e) => {
                    setSelectedId(e.target.value);
                    setBalanceInfo(null);
                  }}
                  className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} [{m.id}]
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={checkBalance}
                disabled={checking}
                className="h-9 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {checking ? 'Decrypting...' : 'Check Balance'}
              </button>

              {balanceInfo && (
                <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                  {balanceInfo.success && balanceInfo.balance != null ? (
                    <>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Available vault balance</div>
                      <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                        {formatMoney(balanceInfo.balance)}
                      </div>
                      {balanceInfo.updated && (
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Updated {balanceInfo.updated}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-amber-700 dark:text-amber-300">{balanceInfo.message}</p>
                  )}
                </div>
              )}
            </div>
          </SectionCard>

          <SectionCard title="Request Funds" meta="Saved to FundRequests and posted to the leader channel">
            <form onSubmit={submitRequest} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Amount ($)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 25,000,000"
                  className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 placeholder:font-sans focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Reason
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value.slice(0, 300))}
                  placeholder="Optional note for leadership"
                  className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              {requestMsg && (
                <p
                  className={`text-xs ${
                    requestMsg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {requestMsg.text}
                </p>
              )}
              <button
                type="submit"
                disabled={submitting || !amount.trim()}
                className="h-9 rounded-md bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit Request'}
              </button>
            </form>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
