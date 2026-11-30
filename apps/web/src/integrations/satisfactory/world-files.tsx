import { saveHeaderReadLimit } from '@nickhosting/satisfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { satisfactoryServerSaves } from '../../../../../games/satisfactory/src/world-paths.js';
import { useFormat, useT } from '../../app/i18n.js';
import type { WebSession } from '../../app/session.js';
import { ErrorNotice, Loading } from '../../components/ui.js';
import { IconAction, Pagination, SearchField } from '../../components/workspace-controls.js';
import { fileSaveScope } from '../../features/file-background-save.js';
import { FilemanToolbarIcon } from '../../features/fileman/presentation.js';
import {
  fileDirectoryQuery,
  type ServerFile,
  useTransfers,
} from '../../features/service-contracts.js';
import { readGameViewerPrefix } from '../../features/viewer-engine/core/game-prefix-cache.js';
import { SaveFolderPrepare } from './blueprint-prepare.js';
import { FicsitHeader } from './ficsit.js';
import { gameDirectoryExists } from './fileman-location.js';
import { describeSaveHeader, worldSaveFilename } from './world-file-model.js';

const key = (name: string) => `games.satisfactory.worldFiles.${name}`;
const pageSize = 8;
export function worldFilesSearch(params: URLSearchParams) {
  const next = new URLSearchParams(params);
  next.set('saveFiles', '1');
  return { search: next.toString() };
}
function fileHref(id: string, params: Record<string, string> = {}) {
  return `/servers/${encodeURIComponent(id)}/files?${new URLSearchParams({ directory: satisfactoryServerSaves, ...params })}`;
}
function DiskFile({
  serverId,
  file,
  scope,
}: {
  serverId: string;
  file: ServerFile;
  scope: string;
}) {
  const t = useT(),
    format = useFormat(),
    node = useRef<HTMLLIElement>(null),
    [visible, setVisible] = useState(false);
  useEffect(() => {
    const target = node.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '100px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  const metadata = useQuery({
    queryKey: ['satisfactory-disk-save', scope, serverId, file.name, file.size, file.modified_at],
    enabled: visible,
    gcTime: 0,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) =>
      describeSaveHeader(
        await readGameViewerPrefix({
          serverId,
          identity: scope,
          source: {
            name: file.name,
            path: `${satisfactoryServerSaves}/${file.name}`,
            size: file.size,
          },
          maxBytes: saveHeaderReadLimit,
          signal,
        }),
      ),
  });
  return (
    <li ref={node}>
      <div className="sf-world-file">
        <Link to={fileHref(serverId, { file: file.name })}>{file.name}</Link>
        {metadata.error ? (
          <ErrorNotice error={metadata.error} retry={() => void metadata.refetch()} />
        ) : metadata.data ? (
          <div className="sf-blueprint-files">
            <span>{metadata.data.sessionName || '—'}</span>
            <span>{t(key('build'), { build: metadata.data.buildVersion })}</span>
            <time dateTime={metadata.data.savedAt}>{format.date(metadata.data.savedAt)}</time>
          </div>
        ) : (
          <small className="muted">{t('games.satisfactory.viewers.save.loading')}</small>
        )}
      </div>
      <span className="muted">{format.bytes(file.size)}</span>
    </li>
  );
}
export function WorldSaveFiles({ serverId, canWrite }: { serverId: string; canWrite: boolean }) {
  const t = useT(),
    client = useQueryClient(),
    [params] = useSearchParams(),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(0);
  const transfers = useTransfers(serverId);
  const identity = client.getQueryData<WebSession>(['session']);
  const scope = identity ? fileSaveScope(identity).join('\0') : '';
  const root = useQuery({
    queryKey: ['satisfactory-save-folder', serverId, scope],
    staleTime: 0,
    retry: false,
    queryFn: ({ signal }) =>
      gameDirectoryExists(
        satisfactoryServerSaves,
        (path) =>
          client.fetchQuery({
            ...fileDirectoryQuery(serverId, path, { prepareDownloads: false }),
            staleTime: 0,
          }),
        signal,
      ),
  });
  const directory = useQuery({
    ...fileDirectoryQuery(serverId, satisfactoryServerSaves, { prepareDownloads: false }),
    enabled: root.data === true && !root.error,
    staleTime: 0,
    retry: false,
  });
  const back = new URLSearchParams(params);
  back.delete('saveFiles');
  const files = (directory.data ?? [])
    .filter((file) => file.is_file && !file.is_symlink && worldSaveFilename(file.name))
    .sort(
      (a, b) =>
        Date.parse(b.modified_at) - Date.parse(a.modified_at) ||
        a.name.localeCompare(b.name, undefined, { numeric: true }),
    );
  const filtered = files.filter((file) =>
    file.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const pages = Math.ceil(filtered.length / pageSize),
    current = Math.min(page, Math.max(0, pages - 1));
  const failure = root.error ?? (root.data ? directory.error : undefined);
  async function refresh() {
    const checked = await root.refetch();
    if (checked.data && !checked.error) {
      await directory.refetch();
      await client.invalidateQueries({ queryKey: ['satisfactory-disk-save', scope, serverId] });
    }
  }
  return (
    <section className="workspace-surface ficsit-surface satisfactory-worlds">
      <FicsitHeader title={t('games.satisfactory.worlds.heading')} />
      <div className="satisfactory-worlds-body">
        <nav className="sf-blueprint-back">
          <Link to={{ search: back.toString() }}>
            {params.get('world') || t('games.satisfactory.worlds.back')}
          </Link>
        </nav>
        <header className="satisfactory-world-card-header sf-blueprint-heading">
          <h3>{t(key('title'))}</h3>
          <div className="actions">
            {root.data &&
              !failure &&
              canWrite &&
              transfers.data?.upload.available &&
              !transfers.error && (
                <Link className="button secondary" to={fileHref(serverId, { worldImport: '1' })}>
                  {t(key('import'))}
                </Link>
              )}
            <IconAction
              label={t('games.satisfactory.worlds.refresh')}
              disabled={root.isFetching || directory.isFetching}
              onClick={() => void refresh()}
            >
              <FilemanToolbarIcon kind="refresh" />
            </IconAction>
          </div>
        </header>
        {failure ? (
          <ErrorNotice error={failure} retry={() => void refresh()} />
        ) : root.isPending || (root.data && directory.isPending) ? (
          <Loading />
        ) : !root.data ? (
          <>
            <p role="status">{t(key('noFolder'))}</p>
            {canWrite && <SaveFolderPrepare serverId={serverId} onPrepared={refresh} />}
          </>
        ) : (
          <>
            {files.length > 0 && (
              <SearchField
                label={t(key('search'))}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
              />
            )}
            {filtered.length > 0 ? (
              <>
                <p className="muted">{t(key('onDisk'))}</p>
                <ul className="satisfactory-save-list sf-world-files">
                  {filtered.slice(current * pageSize, (current + 1) * pageSize).map((file) => (
                    <DiskFile
                      key={JSON.stringify([scope, file.name])}
                      serverId={serverId}
                      file={file}
                      scope={scope}
                    />
                  ))}
                </ul>
                {pages > 1 && (
                  <Pagination
                    label={t(key('pages'))}
                    previousLabel={t('web.previous')}
                    nextLabel={t('web.next')}
                    summary={t('games.satisfactory.worlds.page', {
                      page: current + 1,
                      total: pages,
                    })}
                    canPrevious={current > 0}
                    canNext={current + 1 < pages}
                    onPrevious={() => setPage(current - 1)}
                    onNext={() => setPage(current + 1)}
                  />
                )}
              </>
            ) : (
              <p role="status">{t(key(search ? 'noMatches' : 'empty'))}</p>
            )}
          </>
        )}
        {canWrite && transfers.error && (
          <ErrorNotice error={transfers.error} retry={() => void transfers.refetch()} />
        )}
      </div>
    </section>
  );
}
