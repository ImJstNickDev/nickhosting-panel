import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/client.js';
import { useFormat, useT } from '../../app/i18n.js';
import { ErrorNotice } from '../../components/ui.js';
import { Pagination } from '../../components/workspace-controls.js';
import { AddressCopy } from '../../features/console-summary.js';
import {
  type Connections,
  fileDirectoryQuery,
  type Metrics,
  platformPath,
  type SleepPolicy,
} from '../../features/service-contracts.js';

export function OverviewTools({
  id,
  grants,
  players,
  live,
}: {
  id: string;
  grants: readonly string[];
  players: number;
  live: boolean;
}) {
  const t = useT(),
    format = useFormat(),
    [open, setOpen] = useState(false),
    [range, setRange] = useState(1);
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1),
    scope = fileDirectoryQuery(id, '').queryKey[3];
  const canNetwork = grants.includes('network.read'),
    canMetrics = grants.includes('console.read');
  const base = platformPath(id);
  const addr = useQuery({
    queryKey: ['connections', id, scope],
    queryFn: ({ signal }) => api<Connections>(base + '/connections', { signal }),
    enabled: open && canNetwork,
  });
  const history = useQuery({
    queryKey: ['satisfactory-metric-history', id, scope, range, cursor],
    queryFn: ({ signal }) =>
      api<Metrics>(
        base +
          '/metrics?' +
          new URLSearchParams({
            limit: '100',
            ...(cursor ? { before: cursor } : {}),
            from: new Date(Date.now() - range * 3600000).toISOString(),
          }),
        { signal },
      ),
    enabled: open && canMetrics,
  });
  const policy = useQuery({
    queryKey: ['sleep-policy', id, scope],
    queryFn: ({ signal }) => api<SleepPolicy>(base + '/sleep-policy', { signal }),
    enabled: live && players > 0 && grants.includes('settings.read'),
  });
  const endpoints = addr.data?.ports.filter((p) => p.primary && p.hostname && p.port) ?? [];
  const endpoint = endpoints.find((p) => p.status === 'configured')?.displayAddress;
  const key = (name: string) => 'games.satisfactory.overview.tools.' + name;
  return (
    <>
      {live &&
        players > 0 &&
        policy.data?.policy?.enabled &&
        policy.data.policy.mode === 'auto' &&
        (policy.data.idleTimeout?.effectiveSeconds ?? -1) >= 0 && (
          <p>{t(key('occupied'), { count: players })}</p>
        )}
      {policy.error && live && players > 0 && <ErrorNotice error={policy.error} />}
      {(canNetwork || canMetrics) && (
        <details
          className="satisfactory-worlds-transfers"
          onToggle={(e) => setOpen(e.currentTarget.open)}
        >
          <summary>{t(key('connectionHistory'))}</summary>
          {canNetwork && (
            <div>
              {addr.error && <ErrorNotice error={addr.error} />}
              {addr.isFetching && !addr.data && <p role="status">{t('web.loading')}</p>}
              {endpoint ? (
                <>
                  <p>{t(key('join'))}</p>
                  <AddressCopy key={endpoint} address={endpoint} />
                </>
              ) : (
                addr.data && (
                  <Link to={`/servers/${encodeURIComponent(id)}/network`}>{t(key('network'))}</Link>
                )
              )}
            </div>
          )}
          {canMetrics && (
            <div>
              <label>
                {t(key('metrics'))}
                <select
                  value={range}
                  onChange={(e) => {
                    setRange(Number(e.target.value));
                    setCursors([]);
                  }}
                >
                  <option value={1}>{t(key('hour'))}</option>
                  <option value={24}>{t(key('day'))}</option>
                </select>
              </label>
              {history.error && <ErrorNotice error={history.error} />}
              {history.isFetching && !history.data && <p role="status">{t('web.loading')}</p>}
              {history.data?.items.length === 0 && <p>{t('service.noTelemetry')}</p>}
              {Boolean(history.data?.items.length) && (
                <div className="sf-measured-history">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{t(key('time'))}</th>
                        <th scope="col">CPU</th>
                        <th scope="col">{t('web.memory')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.data?.items.map((s) => (
                        <tr key={String(s.observed_at)}>
                          <td>{format.date(s.observed_at)}</td>
                          <td>{format.number(s.cpu_percent)}%</td>
                          <td>{format.bytes(Number(s.memory_bytes))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(cursors.length > 0 || history.data?.nextBefore) && (
                <Pagination
                  label={t(key('metrics'))}
                  previousLabel={t('games.satisfactory.worlds.previous')}
                  nextLabel={t('games.satisfactory.worlds.next')}
                  summary={t(key('page'), { page: cursors.length + 1 })}
                  canPrevious={cursors.length > 0}
                  canNext={Boolean(history.data?.nextBefore)}
                  onPrevious={() => setCursors((current) => current.slice(0, -1))}
                  onNext={() => {
                    const before = history.data?.nextBefore;
                    if (before && before !== cursor) setCursors((current) => [...current, before]);
                  }}
                />
              )}
            </div>
          )}
        </details>
      )}
    </>
  );
}
