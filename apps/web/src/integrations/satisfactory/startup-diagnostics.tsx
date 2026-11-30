import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { startupReport } from '../../../../../apps/api/src/satisfactory-diagnostics.js';
import { api } from '../../api/client.js';
import { useFormat, useT } from '../../app/i18n.js';
import { Dialog, ErrorNotice, Loading } from '../../components/ui.js';
import { IconAction } from '../../components/workspace-controls.js';
import { fileDirectoryQuery, serverPath } from '../../features/service-contracts.js';

type Report = ReturnType<typeof startupReport>;
const key = (name: string) => `games.satisfactory.diagnostics.${name}`;
function Preview({ report }: { report: Report }) {
  const t = useT(),
    format = useFormat(),
    [url, setUrl] = useState('');
  const json = JSON.stringify(report, null, 2);
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [json]);
  return (
    <div className="stack">
      <p>
        {report.startup ? (
          <>
            {t(key(report.startup.kind))}{' '}
            <time dateTime={report.startup.at}>{format.date(report.startup.at)}</time>
            {report.startup.errorCode && <> · {t(`errors.${report.startup.errorCode}`)}</>}
          </>
        ) : (
          t(key('noFailure'))
        )}
      </p>
      {report.nativeCrash.at && report.startup?.kind !== 'crashNearStart' && (
        <p>{t(key('crashAt'), { time: format.date(report.nativeCrash.at) })}</p>
      )}
      {report.nativeCrash.status === 'unavailable' && <p>{t(key('nativeUnavailable'))}</p>}
      <div>
        <h4>{t(key('changes'), { time: format.date(report.changesSince) })}</h4>
        {report.changes.length ? (
          <ul className="satisfactory-save-list sf-diagnostic-events">
            {report.changes.map((change) => (
              <li key={`${change.at}-${change.kind}-${change.outcome}`}>
                <span>
                  {t(key(change.kind))} · {t(`activity.state.${change.outcome}`)}
                  {change.count > 1 ? ` ×${change.count}` : ''}
                </span>
                <time dateTime={change.at}>{format.date(change.at)}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t(key('noChanges'))}</p>
        )}
      </div>
      {report.truncated && <small>{t(key('limited'))}</small>}
      <details>
        <summary>{t(key('preview'))}</summary>
        <pre className="sf-diagnostics-preview">{json}</pre>
      </details>
      {url && (
        <div className="actions">
          <a className="button secondary" href={url} download="satisfactory-startup.json">
            {t(key('download'))}
          </a>
        </div>
      )}
    </div>
  );
}
export function StartupDiagnostics({ serverId }: { serverId: string }) {
  const t = useT(),
    [open, setOpen] = useState(false),
    scope = fileDirectoryQuery(serverId, '').queryKey[3];
  const report = useQuery({
    queryKey: ['satisfactory-startup-diagnostics', serverId, scope],
    enabled: open,
    queryFn: ({ signal }) =>
      api<Report>(`${serverPath(serverId)}/satisfactory/diagnostics/startup`, { signal }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <IconAction label={t(key('title'))} onClick={() => setOpen(true)} aria-haspopup="dialog">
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
          <path d="M4 13h4l2-6 4 11 2-5h4M4 4h16v16H4z" />
        </svg>
      </IconAction>
      <Dialog open={open} title={t(key('title'))} onClose={() => setOpen(false)} closeIcon>
        {open &&
          (report.error ? (
            <ErrorNotice error={report.error} retry={() => void report.refetch()} />
          ) : report.isPending || report.isFetching ? (
            <Loading />
          ) : (
            <Preview report={report.data} />
          ))}
        {open && (
          <Link
            className="sf-diagnostics-activity"
            to={`/servers/${encodeURIComponent(serverId)}/activity`}
          >
            {t('web.activity')}
          </Link>
        )}
      </Dialog>
    </>
  );
}
