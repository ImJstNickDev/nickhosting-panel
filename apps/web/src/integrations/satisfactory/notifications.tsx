import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/client.js';
import { useT } from '../../app/i18n.js';
import { useSession } from '../../app/session.js';
import { Check, Dialog, ErrorNotice, Notice } from '../../components/ui.js';
import { IconAction } from '../../components/workspace-controls.js';

type Preference = { enabled: boolean };
type Outcomes = { completed: number; failed: number };
function usePreference(serverId: string) {
  const identity = useSession();
  const url = '/v1/servers/' + encodeURIComponent(serverId) + '/satisfactory/notifications';
  const actor = identity.data?.context;
  const queryKey = [
    'satisfactory-notification-preference',
    serverId,
    actor?.actorUserId,
    actor?.subjectUserId,
    actor?.support?.id ?? '',
  ];
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api<Preference>(url, { signal }),
    enabled: !!actor && !identity.error,
    staleTime: 60000,
  });
  return {
    query,
    url,
    queryKey,
    scope: JSON.stringify(queryKey),
    authorized: !!actor && !identity.error,
  };
}

export function SatisfactoryNotificationPreference({ serverId }: { serverId: string }) {
  const t = useT(),
    client = useQueryClient(),
    { query, url, queryKey, authorized } = usePreference(serverId);
  const [open, setOpen] = useState(false);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => api<Preference>(url, { method: 'PUT', body: { enabled } }),
    onSuccess: (value) => client.setQueryData(queryKey, value),
  });
  return (
    <>
      <IconAction
        label={t('games.satisfactory.notifications.title')}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 9a6 6 0 0 0-12 0c0 6-2 7-2 8h16c0-1-2-2-2-8ZM10 21h4" />
        </svg>
      </IconAction>
      <Dialog
        open={open}
        title={t('games.satisfactory.notifications.title')}
        closeIcon
        closeDisabled={toggle.isPending}
        onClose={() => setOpen(false)}
      >
        {query.error ? (
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        ) : (
          <Check
            label={t('games.satisfactory.notifications.enable')}
            checked={toggle.isPending ? toggle.variables : !!query.data?.enabled}
            disabled={!authorized || !query.data || toggle.isPending}
            onChange={(event) => toggle.mutate(event.target.checked)}
          />
        )}
        {toggle.error && <ErrorNotice error={toggle.error} />}
      </Dialog>
    </>
  );
}

export function SatisfactoryNotificationFeed({ serverId }: { serverId: string }) {
  const { query, scope, queryKey, url, authorized } = usePreference(serverId);
  const client = useQueryClient();
  if (!authorized || query.error || !query.data?.enabled) return null;
  return (
    <Delivery
      key={scope}
      serverId={serverId}
      url={url}
      onDisabled={() => client.setQueryData(queryKey, { enabled: false })}
    />
  );
}

function Delivery({
  serverId,
  url,
  onDisabled,
}: {
  serverId: string;
  url: string;
  onDisabled: () => void;
}) {
  const t = useT(),
    [counts, setCounts] = useState<Outcomes>(),
    [error, setError] = useState<unknown>();
  const retry = useRef<() => void>(() => {}),
    disabled = useRef(onDisabled);
  disabled.current = onDisabled;
  useEffect(() => {
    const abort = new AbortController();
    let claiming = false,
      dirty = false;
    const visible = () => document.visibilityState !== 'hidden';
    async function drain() {
      dirty = true;
      if (claiming || !visible()) return;
      claiming = true;
      try {
        while (dirty && !abort.signal.aborted && visible()) {
          dirty = false;
          const result = await api<Preference & Outcomes>(url + '/claim', {
            method: 'POST',
            signal: abort.signal,
          });
          if (abort.signal.aborted) return;
          if (!result.enabled) {
            disabled.current();
            return;
          }
          setError(undefined);
          if (result.completed || result.failed)
            setCounts((prev) => ({
              completed: (prev?.completed ?? 0) + result.completed,
              failed: (prev?.failed ?? 0) + result.failed,
            }));
        }
      } catch (e) {
        if (!abort.signal.aborted) setError(e);
      } finally {
        claiming = false;
      }
    }
    const wake = () => void drain();
    retry.current = wake;
    const source = new EventSource(
      '/v1/servers/' + encodeURIComponent(serverId) + '/events/stream?after=latest',
      { withCredentials: true },
    );
    source.addEventListener('ready', wake);
    source.addEventListener('activity', (e) => {
      let data: unknown;
      try {
        data = JSON.parse((e as MessageEvent<string>).data);
      } catch {
        return;
      }
      if (
        data &&
        typeof data === 'object' &&
        'message_key' in data &&
        (data.message_key === 'servers.operation.succeeded' ||
          data.message_key === 'servers.operation.failed')
      )
        wake();
    });
    document.addEventListener('visibilitychange', wake);
    return () => {
      source.close();
      abort.abort();
      document.removeEventListener('visibilitychange', wake);
    };
  }, [serverId, url]);
  return (
    <>
      {counts && (
        <Notice>
          <p>
            {[
              counts.completed
                ? t('games.satisfactory.notifications.completed', { count: counts.completed })
                : null,
              counts.failed
                ? t('games.satisfactory.notifications.failed', { count: counts.failed })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <div className="actions">
            <Link
              to={'/servers/' + encodeURIComponent(serverId) + '/activity'}
              onClick={() => setCounts(undefined)}
            >
              {t('web.activity')}
            </Link>
            <button className="secondary" type="button" onClick={() => setCounts(undefined)}>
              {t('web.close')}
            </button>
          </div>
        </Notice>
      )}
      {error != null && <ErrorNotice error={error} retry={() => retry.current()} />}
    </>
  );
}
