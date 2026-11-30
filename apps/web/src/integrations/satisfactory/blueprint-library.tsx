import {
  blueprintSessionDirectory,
  pairBlueprintFiles,
  satisfactoryBlueprintDirectory,
} from '@nickhosting/satisfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useFormat, useT } from '../../app/i18n.js';
import { ErrorNotice, Loading } from '../../components/ui.js';
import { IconAction, Pagination, SearchField } from '../../components/workspace-controls.js';
import { FilemanToolbarIcon } from '../../features/fileman/presentation.js';
import {
  fileDirectoryQuery,
  type ServerFile,
  useTransfers,
} from '../../features/service-contracts.js';
import { BlueprintActionButton, useBlueprintActions } from './blueprint-actions.js';
import { BlueprintExport } from './blueprint-export.js';
import { BlueprintNotes, useBlueprintNotes } from './blueprint-notes.js';
import { SaveFolderPrepare } from './blueprint-prepare.js';
import { FicsitHeader } from './ficsit.js';
import { gameDirectoryExists } from './fileman-location.js';

const key = (name: string) => `games.satisfactory.worlds.${name}`;
const pageSize = 20;
function fileHref(id: string, directory: string, file?: string) {
  const params = new URLSearchParams({ directory });
  if (file) params.set('file', file);
  return `/servers/${encodeURIComponent(id)}/files?${params}`;
}
export function blueprintSearch(params: URLSearchParams, session?: string) {
  const next = new URLSearchParams(params);
  if (session === undefined) next.delete('blueprints');
  else next.set('blueprints', session);
  return { search: next.toString() };
}

function BlueprintItems({
  serverId,
  session,
  path,
  files,
  canWrite,
  canDelete,
  destinations,
}: {
  canWrite: boolean;
  canDelete: boolean;
  destinations: string[];
  serverId: string;
  session: string;
  path: string;
  files: ServerFile[];
}) {
  const t = useT(),
    format = useFormat();
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(0);
  const transfers = useTransfers(serverId);
  const { notes, prefix, changed } = useBlueprintNotes(serverId, session);
  const operations = useBlueprintActions(serverId, session, destinations, { canWrite, canDelete });
  const pairs = useMemo(() => pairBlueprintFiles(files), [files]);
  const filtered = useMemo(
    () =>
      pairs.filter((item) =>
        [item.name, ...(notes.get(item.name)?.tags ?? [])].some((label) =>
          label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
        ),
      ),
    [pairs, search, notes],
  );
  const pages = Math.ceil(filtered.length / pageSize),
    current = Math.min(page, Math.max(0, pages - 1));
  return (
    <>
      <div className="sf-blueprint-tools">
        {pairs.length > 0 && (
          <SearchField
            label={t(key('searchBlueprints'))}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
        )}
        {canWrite && !transfers.error && transfers.data?.upload.available && (
          <Link className="button secondary" to={`${fileHref(serverId, path)}&blueprintImport=1`}>
            {t('games.satisfactory.viewers.blueprint.import')}
          </Link>
        )}
      </div>
      {operations.render}
      {!filtered.length ? (
        <p role="status">{t(key(search.trim() ? 'noBlueprintMatches' : 'noBlueprints'))}</p>
      ) : (
        <ul className="sf-blueprint-rows">
          {filtered.slice(current * pageSize, (current + 1) * pageSize).map((item) => {
            const file = item.blueprint ?? item.config;
            if (!file) return null;
            return (
              <li key={item.name}>
                <div className="sf-blueprint-item">
                  <span className="sf-blueprint-mark" aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="square"
                      aria-hidden="true"
                    >
                      <path d="M3 3h18v18H3zM3 13h7m3 0h8M13 3v5m0 3v2M8 13v8" />
                    </svg>
                  </span>
                  <div className="sf-blueprint-identity">
                    {item.ambiguous ? (
                      <strong>{item.name}</strong>
                    ) : (
                      <Link to={fileHref(serverId, path, file.name)}>{item.name}</Link>
                    )}
                    <div className="sf-blueprint-files">
                      {item.ambiguous ? (
                        item.files.map((part) => (
                          <Link key={part.name} to={fileHref(serverId, path, part.name)}>
                            {part.name}
                          </Link>
                        ))
                      ) : (
                        <>
                          {notes.get(item.name)?.tags.map((tag) => (
                            <span className="sf-blueprint-tag" key={tag}>
                              {tag}
                            </span>
                          ))}
                          <span>{format.bytes(file.size)}</span>
                          {Number.isFinite(Date.parse(file.modified_at)) && (
                            <time dateTime={file.modified_at}>{format.date(file.modified_at)}</time>
                          )}
                          {item.config &&
                            (item.blueprint ? (
                              <Link to={fileHref(serverId, path, item.config.name)}>
                                {t(key('blueprintConfig'))}
                              </Link>
                            ) : (
                              <span>{t(key('blueprintConfigOnly'))}</span>
                            ))}
                        </>
                      )}
                    </div>
                  </div>
                </div>
                {item.blueprint && !item.ambiguous && (
                  <div className="actions">
                    {prefix && (
                      <BlueprintNotes
                        key={prefix}
                        name={item.name}
                        prefix={prefix}
                        changed={changed}
                      />
                    )}
                    <BlueprintExport
                      serverId={serverId}
                      session={session}
                      blueprintName={item.name}
                      disabled={!transfers.data?.download.available || !!transfers.error}
                    />
                    {operations.available && (
                      <BlueprintActionButton
                        name={item.name}
                        files={item.files}
                        onOpen={operations.open}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {transfers.error && (
        <ErrorNotice error={transfers.error} retry={() => void transfers.refetch()} />
      )}
      {pages > 1 && (
        <Pagination
          label={t(key('blueprintPages'))}
          previousLabel={t(key('previous'))}
          nextLabel={t(key('next'))}
          summary={t(key('page'), { page: current + 1, total: pages })}
          canPrevious={current > 0}
          canNext={current + 1 < pages}
          onPrevious={() => setPage(current - 1)}
          onNext={() => setPage(current + 1)}
        />
      )}
    </>
  );
}

function SessionList({ files }: { files: ServerFile[] }) {
  const t = useT(),
    [params] = useSearchParams();
  const sessions = useMemo(
    () =>
      files
        .filter(
          (entry) => !entry.is_symlink && !entry.is_file && blueprintSessionDirectory(entry.name),
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
    [files],
  );
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(0);
  const filtered = sessions.filter((entry) =>
    entry.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const pages = Math.ceil(filtered.length / pageSize),
    current = Math.min(page, Math.max(0, pages - 1));
  return (
    <>
      {sessions.length > pageSize && (
        <SearchField
          label={t(key('searchBlueprintSessions'))}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(0);
          }}
        />
      )}
      {filtered.length ? (
        <ul className="sf-blueprint-rows sf-blueprint-sessions">
          {filtered.slice(current * pageSize, (current + 1) * pageSize).map((entry) => (
            <li key={entry.name}>
              <Link to={blueprintSearch(params, entry.name)}>
                {entry.name}
                <span aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">{t(key(sessions.length ? 'noSessionMatches' : 'noBlueprintSessions'))}</p>
      )}
      {pages > 1 && (
        <Pagination
          label={t(key('blueprintPages'))}
          previousLabel={t(key('previous'))}
          nextLabel={t(key('next'))}
          summary={t(key('page'), { page: current + 1, total: pages })}
          canPrevious={current > 0}
          canNext={current + 1 < pages}
          onPrevious={() => setPage(current - 1)}
          onNext={() => setPage(current + 1)}
        />
      )}
    </>
  );
}

export function BlueprintLibrary({
  serverId,
  session,
  canWrite,
  canDelete,
}: {
  serverId: string;
  session: string;
  canWrite: boolean;
  canDelete: boolean;
}) {
  const t = useT(),
    client = useQueryClient(),
    [params] = useSearchParams();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const path = session ? blueprintSessionDirectory(session) : satisfactoryBlueprintDirectory;
  const scope = fileDirectoryQuery(serverId, '').queryKey[3];
  const root = useQuery({
    queryKey: ['satisfactory-blueprint-root', serverId, scope],
    queryFn: ({ signal }) =>
      gameDirectoryExists(
        satisfactoryBlueprintDirectory,
        (directory) =>
          client.fetchQuery({
            ...fileDirectoryQuery(serverId, directory, { prepareDownloads: false }),
            staleTime: 0,
          }),
        signal,
      ),
    staleTime: 15_000,
    retry: false,
  });
  const sessions = useQuery({
    ...fileDirectoryQuery(serverId, satisfactoryBlueprintDirectory, { prepareDownloads: false }),
    enabled: root.data === true && !root.error,
    staleTime: 0,
    retry: false,
  });
  const destinations = useMemo(() => {
    const folders = sessions.data ?? [];
    const counts = new Map<string, number>();
    for (const entry of folders)
      counts.set(entry.name.toLowerCase(), (counts.get(entry.name.toLowerCase()) ?? 0) + 1);
    return folders
      .filter(
        (entry) =>
          entry.name !== session &&
          !entry.is_file &&
          !entry.is_symlink &&
          blueprintSessionDirectory(entry.name) &&
          counts.get(entry.name.toLowerCase()) === 1,
      )
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  }, [sessions.data, session]);
  const exists =
    !!path &&
    !!sessions.data?.some((entry) => entry.name === session && !entry.is_file && !entry.is_symlink);
  const contents = useQuery({
    ...fileDirectoryQuery(serverId, path ?? '', { prepareDownloads: false }),
    enabled: !!session && exists && root.data === true && !root.error && !sessions.error,
    staleTime: 0,
    retry: false,
  });
  const error = root.error ?? sessions.error ?? (session && exists ? contents.error : undefined);
  const loading =
    root.isPending ||
    (root.data && sessions.isPending) ||
    (!!session && exists && contents.isPending);
  const refreshing = root.isFetching || sessions.isFetching || contents.isFetching;
  async function refresh() {
    const checked = await root.refetch();
    if (checked.error || !checked.data) return;
    const listed = await sessions.refetch();
    if (
      !listed.error &&
      path &&
      session &&
      listed.data?.some((entry) => entry.name === session && !entry.is_symlink && !entry.is_file)
    )
      await contents.refetch();
  }
  return (
    <section className="workspace-surface ficsit-surface satisfactory-worlds">
      <FicsitHeader title={t(key('heading'))} />
      <div className="satisfactory-worlds-body">
        <nav className="sf-blueprint-back" aria-label={t(key('blueprintNavigation'))}>
          <Link to={blueprintSearch(params)}>{params.get('world') || t(key('back'))}</Link>
          {session && (
            <>
              <span aria-hidden="true">/</span>
              <Link to={blueprintSearch(params, '')}>{t(key('blueprintLibrary'))}</Link>
            </>
          )}
        </nav>
        <header className="satisfactory-world-card-header sf-blueprint-heading">
          <h3 ref={heading} tabIndex={-1}>
            {session || t(key('blueprintLibrary'))}
          </h3>
          <div className="actions">
            {!error && root.data && sessions.data && path && (!session || exists) && (
              <Link className="button secondary" to={fileHref(serverId, path)}>
                {t(key('blueprintFolder'))}
              </Link>
            )}
            <IconAction
              label={t(key('refresh'))}
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <FilemanToolbarIcon kind="refresh" />
            </IconAction>
          </div>
        </header>
        {error ? (
          <ErrorNotice error={error} retry={() => void refresh()} />
        ) : loading ? (
          <Loading />
        ) : !root.data || (!!session && (!exists || !path)) ? (
          <>
            <p role="status">{t(key(session ? 'noBlueprints' : 'noBlueprintSessions'))}</p>
            {session && path && canWrite && params.get('world') === session && (
              <SaveFolderPrepare serverId={serverId} session={session} onPrepared={refresh} />
            )}
          </>
        ) : !session || !path ? (
          <SessionList files={sessions.data ?? []} />
        ) : (
          <BlueprintItems
            canWrite={canWrite}
            key={JSON.stringify([serverId, session, scope])}
            canDelete={canDelete}
            destinations={destinations}
            session={session}
            serverId={serverId}
            path={path}
            files={contents.data ?? []}
          />
        )}
      </div>
    </section>
  );
}
