import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { useFormat, useT } from '../../app/i18n.js';
import { ErrorNotice } from '../../components/ui.js';
import { fileDirectoryQuery } from '../../features/service-contracts.js';

type Profile = {
  name: string | null;
  mods: { reference: string; version: string }[];
  at: string;
  revision: string;
};
const key = (name: string) => `games.satisfactory.worlds.modProfile.${name}`;
export function WorldModProfile({
  id,
  session,
  manage,
}: {
  id: string;
  session: string;
  manage: boolean;
}) {
  const t = useT(),
    format = useFormat(),
    client = useQueryClient();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  const lock = useRef(false);
  const endpoint = `/v1/servers/${encodeURIComponent(id)}/satisfactory/api/worlds/mod-profile`;
  const queryKey = [
    'satisfactory-world-profile',
    id,
    session,
    fileDirectoryQuery(id, '').queryKey[3],
  ];
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      api<{ profile: Profile | null; recordable: boolean }>(
        `${endpoint}?session=${encodeURIComponent(session)}`,
        { signal },
      ),
    enabled: open,
  });
  const profile = q.data?.profile;
  async function change(action: 'remove' | 'record') {
    if (lock.current || !q.data || !manage) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const data = await api<{ profile: Profile | null }>(endpoint, {
        method: 'PUT',
        body: { session, revision: profile?.revision ?? null, action },
      });
      client.setQueryData(queryKey, { ...q.data, ...data });
    } catch (cause) {
      setError(cause);
      void q.refetch();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <details
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="satisfactory-worlds-transfers"
    >
      <summary>{t(key('title'))}</summary>
      {q.error && <ErrorNotice error={q.error} />}
      {error != null && <ErrorNotice error={error} />}
      {open && q.isPending && <p role="status">{t('web.loading')}</p>}
      {q.data && (
        <>
          {profile ? (
            <>
              <p>
                {profile.name ?? t(key('managed'))} · {format.date(profile.at)}
              </p>
              <ul>
                {profile.mods.map((m) => (
                  <li key={m.reference}>
                    {m.reference} · {m.version}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>{t(key('empty'))}</p>
          )}
          {manage && (
            <div className="actions">
              {q.data.recordable && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => void change('record')}
                >
                  {t(key(profile ? 'update' : 'record'))}
                </button>
              )}
              {profile && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => void change('remove')}
                >
                  {t(key('remove'))}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </details>
  );
}
