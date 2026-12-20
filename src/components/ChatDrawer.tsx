import { useCallback, useEffect, useRef, useState } from 'react';
import { Send, Trash2, X } from 'lucide-react';
import { callGasApi } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import type { ChatMessage, ChatPayload, UserSession } from '../lib/types';

export function ChatDrawer({
  open,
  onClose,
  apiUrl,
  session,
  onExpired,
}: {
  open: boolean;
  onClose: () => void;
  apiUrl: string;
  session: UserSession;
  onExpired: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [ver, setVer] = useState(0);
  const [isMod, setIsMod] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const verRef = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  const fetchChat = useCallback(
    async (currentVer: number) => {
      try {
        const res = await callGasApi<ChatPayload>(
          apiUrl,
          'getChat',
          [currentVer],
          session.token,
          onExpired
        );
        if (!res) return;
        setError('');
        const nextVer = res.ver ?? currentVer;
        verRef.current = nextVer;
        setVer(nextVer);
        if (!res.same && Array.isArray(res.msgs)) {
          setMessages(res.msgs);
          setIsMod(Boolean(res.mod));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load chat.');
      }
    },
    [apiUrl, session.token, onExpired]
  );

  useEffect(() => {
    if (!open) return;
    verRef.current = 0;
    fetchChat(0);
    const id = window.setInterval(() => {
      if (!document.hidden) fetchChat(verRef.current);
    }, 6000);
    return () => window.clearInterval(id);
  }, [open, fetchChat]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, open]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError('');
    try {
      const res = await callGasApi<ChatPayload>(
        apiUrl,
        'sendChat',
        [text],
        session.token,
        onExpired
      );
      setDraft('');
      if (res && Array.isArray(res.msgs)) {
        const nextVer = res.ver ?? verRef.current;
        verRef.current = nextVer;
        setMessages(res.msgs);
        setVer(nextVer);
        setIsMod(Boolean(res.mod));
      } else {
        await fetchChat(0);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (msgId: number) => {
    setError('');
    try {
      const res = await callGasApi<ChatPayload>(
        apiUrl,
        'deleteChat',
        [msgId],
        session.token,
        onExpired
      );
      setConfirmDeleteId(null);
      if (res && Array.isArray(res.msgs)) {
        const nextVer = res.ver ?? verRef.current;
        verRef.current = nextVer;
        setMessages(res.msgs);
        setVer(nextVer);
      } else {
        await fetchChat(0);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete message.');
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-slate-950/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative flex h-full w-full max-w-sm flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Faction Chat</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Synced with Discord bridge</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No messages yet. Start the conversation below.
            </p>
          ) : (
            messages.map((m) => {
              const mine = String(m.uid) === String(session.id);
              const canDel = mine || isMod;
              return (
                <div key={m.id} className="group border-b border-slate-100 pb-2.5 last:border-b-0 dark:border-slate-800/70">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex min-w-0 items-baseline gap-1.5 text-xs">
                      <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {m.name}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500">·</span>
                      <span className="shrink-0 text-slate-500 dark:text-slate-400">
                        {m.src === 'discord' ? 'Discord' : 'Web'}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500">·</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                        {formatRelativeTime(m.t)}
                      </span>
                    </div>
                    {canDel && (
                      <div className="shrink-0">
                        {confirmDeleteId === m.id ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => handleDelete(m.id)}
                              className="font-medium text-red-600 hover:underline dark:text-red-400"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-slate-500 hover:underline"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(m.id)}
                            aria-label="Delete message"
                            className="text-slate-400 opacity-0 transition-opacity hover:text-red-500 group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="mt-1 break-words text-sm text-slate-700 dark:text-slate-300">{m.text}</p>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {error && (
          <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-300">
            {error}
          </div>
        )}

        <form
          onSubmit={handleSend}
          className="border-t border-slate-200 p-3 dark:border-slate-800"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, 400))}
              placeholder="Write a message..."
              className="h-9 flex-1 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send message"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-1 text-right font-mono text-[11px] text-slate-400 tabular-nums">
            {draft.length}/400
          </div>
        </form>
      </aside>
    </div>
  );
}
