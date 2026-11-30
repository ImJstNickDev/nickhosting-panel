import type { SaveHeader } from '@nickhosting/satisfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { satisfactoryServerSaves } from '../../../../../games/satisfactory/src/world-paths.js';
import { api } from '../../api/client.js';
import { useFormat, useT } from '../../app/i18n.js';
import { Tooltip } from '../../components/tooltip.js';
import { Details, Dialog, ErrorNotice, Input } from '../../components/ui.js';
import { useFilemanNavigation } from '../../features/fileman/host.js';
import { FilemanToolbarIcon } from '../../features/fileman/presentation.js';
import { fileDirectoryQuery } from '../../features/service-contracts.js';
import { gameDirectoryExists } from './fileman-location.js';
import { inspectWorldFile, worldSaveFilename } from './world-file-model.js';

const key = (part: string) => `games.satisfactory.worldFiles.${part}`;
export function WorldFileImport({ serverId }: { serverId: string }) {
  const { queueNewFiles, sections } = useFilemanNavigation(),
    enqueue = useRef(queueNewFiles);
  enqueue.current = queueNewFiles;
  const t = useT(),
    format = useFormat(),
    client = useQueryClient(),
    [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false),
    [name, setName] = useState(''),
    [selected, setSelected] = useState<File>();
  const [header, setHeader] = useState<SaveHeader>(),
    [error, setError] = useState<unknown>(),
    [busy, setBusy] = useState(false);
  const scope = JSON.stringify(fileDirectoryQuery(serverId, '').queryKey[3]),
    generation = useRef(0),
    working = useRef(false);
  useEffect(() => {
    if (params.get('worldImport') !== '1' || params.get('directory') !== satisfactoryServerSaves)
      return;
    setOpen(true);
    const next = new URLSearchParams(params);
    next.delete('worldImport');
    setParams(next, { replace: true, preventScrollReset: true });
  }, [params, setParams]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const options = fileDirectoryQuery(serverId, satisfactoryServerSaves, {
    prepareDownloads: false,
  });
  const listing = useQuery({
    ...options,
    enabled: open && !!queueNewFiles,
    staleTime: 0,
    retry: false,
  });
  const reference = useQuery({
    queryKey: ['satisfactory-world-import-reference', serverId, scope],
    enabled: open && !!header && !!queueNewFiles && sections.includes('worlds'),
    queryFn: ({ signal }) =>
      api<{ observation: { netCL: number; observedAt: string } | null }>(
        `/v1/servers/${encodeURIComponent(serverId)}/satisfactory/api/worlds/import-reference`,
        { signal },
      ),
    staleTime: 30000,
    retry: false,
  });
  const observation = reference.error ? null : reference.data?.observation;
  if (!queueNewFiles) return null;
  function close() {
    if (working.current) return;
    generation.current++;
    setOpen(false);
    setSelected(undefined);
    setHeader(undefined);
    setName('');
    setError(undefined);
  }
  async function select(file: File | undefined) {
    const current = ++generation.current;
    setError(undefined);
    setHeader(undefined);
    setSelected(file);
    setName(file?.name ?? '');
    if (!file) return;
    try {
      const metadata = await inspectWorldFile(file);
      if (generation.current === current) setHeader(metadata);
    } catch (failure) {
      if (generation.current === current) setError(failure);
    }
  }
  const occupied = (files: readonly { name: string }[]) =>
    files.some((file) => file.name.toLowerCase() === name.toLowerCase());
  const conflict = !!name && !!listing.data && occupied(listing.data);
  const valid = worldSaveFilename(name);
  async function submit() {
    if (
      !selected ||
      !header ||
      !valid ||
      conflict ||
      !listing.data ||
      listing.error ||
      working.current
    )
      return;
    const current = generation.current,
      identityMatches = () =>
        JSON.stringify(fileDirectoryQuery(serverId, '').queryKey[3]) === scope &&
        current === generation.current;
    working.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const exists = await gameDirectoryExists(
        satisfactoryServerSaves,
        async (path) => {
          if (!identityMatches()) throw { messageKey: 'errors.forbidden' };
          return client.fetchQuery({
            ...fileDirectoryQuery(serverId, path, { prepareDownloads: false }),
            staleTime: 0,
          });
        },
        AbortSignal.timeout(30000),
      );
      if (!exists) throw { messageKey: key('missing') };
      const fresh = await client.fetchQuery({ ...options, staleTime: 0 });
      if (!identityMatches() || !enqueue.current) throw { messageKey: 'errors.forbidden' };
      if (occupied(fresh)) throw { messageKey: key('occupied') };
      enqueue.current(satisfactoryServerSaves, [{ file: selected, name }]);
      working.current = false;
      close();
    } catch (failure) {
      if (identityMatches()) setError(failure);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Tooltip placement="cursor" content={t(key('import'))}>
        <button
          type="button"
          className="fm-tool"
          aria-label={t(key('import'))}
          onClick={() => setOpen(true)}
        >
          <FilemanToolbarIcon kind="upload" />
        </button>
      </Tooltip>
      <Dialog open={open} title={t(key('import'))} onClose={close} closeDisabled={busy} closeIcon>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Input
            label={t(key('choose'))}
            type="file"
            accept=".sav"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              void select(file);
            }}
          />
          {header && (
            <>
              <Details
                values={[
                  [t(key('session')), header.sessionName || '—'],
                  [t('games.satisfactory.viewers.save.build'), header.buildVersion],
                  [t('games.satisfactory.viewers.save.format'), header.saveVersion],
                ]}
              />
              <Input
                label={t(key('filename'))}
                value={name}
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
              />
              {(!valid || conflict) && (
                <p role="alert">{t(key(conflict ? 'occupied' : 'invalidFile'))}</p>
              )}
              <p className="muted">
                {observation && header.buildVersion > 0 && observation.netCL !== header.buildVersion
                  ? t(key('differentBuild'), {
                      save: header.buildVersion,
                      server: observation.netCL,
                      at: format.date(observation.observedAt),
                    })
                  : t(key('preflight'))}
              </p>
              {reference.error && (
                <ErrorNotice error={reference.error} retry={() => void reference.refetch()} />
              )}
            </>
          )}
          {listing.error && (
            <ErrorNotice error={listing.error} retry={() => void listing.refetch()} />
          )}
          {!!error && <ErrorNotice error={error} />}
          <div className="actions">
            <button type="button" className="secondary" disabled={busy} onClick={close}>
              {t('web.cancel')}
            </button>
            <button
              type="submit"
              disabled={!header || !listing.data || !!listing.error || !valid || conflict || busy}
            >
              {t(key('upload'))}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
