import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { inspectGameStorage } from '../../../../../apps/api/src/satisfactory-storage-diagnostics.js';
import { api } from '../../api/client.js';
import { useFormat, useT } from '../../app/i18n.js';
import { Dialog, ErrorNotice, Loading } from '../../components/ui.js';
import { IconAction } from '../../components/workspace-controls.js';
import { fileDirectoryQuery, serverPath } from '../../features/service-contracts.js';

type Report = Awaited<ReturnType<typeof inspectGameStorage>>;
const key = (name: string) => `games.satisfactory.storage.${name}`;
function Scan({ serverId }: { serverId: string }) {
  const t = useT(),
    format = useFormat(),
    scope = fileDirectoryQuery(serverId, '').queryKey[3];
  const scan = useQuery({
    queryKey: ['satisfactory-storage-breakdown', serverId, scope],
    queryFn: ({ signal }) =>
      api<Report>(`${serverPath(serverId)}/satisfactory/diagnostics/storage`, { signal }),
    staleTime: 30000,
    gcTime: 60000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (scan.error) return <ErrorNotice error={scan.error} retry={() => void scan.refetch()} />;
  if (!scan.data) return <Loading />;
  return (
    <div className="stack">
      <dl className="sf-storage-lines">
        {Object.entries(scan.data.categories).map(([category, value]) => (
          <div key={category}>
            <dt>{t(key(category))}</dt>
            <dd>
              {format.bytes(value.bytes)} <small>{t(key('files'), { count: value.files })}</small>
            </dd>
          </div>
        ))}
      </dl>
      {scan.data.incomplete && <p role="status">{t(key('incomplete'))}</p>}
      <div className="actions">
        <button
          type="button"
          className="secondary"
          disabled={scan.isFetching}
          onClick={() => void scan.refetch()}
        >
          {t('games.satisfactory.worlds.refresh')}
        </button>
        <time className="muted" dateTime={scan.data.observedAt}>
          {format.date(scan.data.observedAt)}
        </time>
      </div>
    </div>
  );
}
export function GameStorageDiagnostics({ serverId }: { serverId: string }) {
  const t = useT(),
    [open, setOpen] = useState(false);
  return (
    <>
      <IconAction label={t(key('title'))} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <path d="M5 4h14l2 11v5H3v-5L5 4Zm-2 11h18M16 17.5h2" />
        </svg>
      </IconAction>
      <Dialog open={open} title={t(key('title'))} onClose={() => setOpen(false)} closeIcon>
        {open && <Scan serverId={serverId} />}
      </Dialog>
    </>
  );
}
