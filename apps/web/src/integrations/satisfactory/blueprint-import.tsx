import {
  blueprintSessionDirectory,
  satisfactoryBlueprintDirectory,
} from '@nickhosting/satisfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useT } from '../../app/i18n.js';
import { Tooltip } from '../../components/tooltip.js';
import { Dialog, ErrorNotice, Loading } from '../../components/ui.js';
import { useFilemanNavigation } from '../../features/fileman/host.js';
import { FilemanToolbarIcon } from '../../features/fileman/presentation.js';
import { fileDirectoryQuery } from '../../features/service-contracts.js';
import { blueprintImportFileLimit, planBlueprintImport } from './blueprint-import-plan.js';
import './blueprint-import.css';

export function isBlueprintSessionPath(path: string) {
  return (
    path.startsWith(`${satisfactoryBlueprintDirectory}/`) &&
    blueprintSessionDirectory(path.slice(satisfactoryBlueprintDirectory.length + 1)) === path
  );
}
const key = (name: string) => `games.satisfactory.viewers.blueprint.${name}`;
export function BlueprintImport({ serverId, path }: { serverId: string; path: string }) {
  const { queueNewFiles } = useFilemanNavigation();
  const enqueue = useRef(queueNewFiles);
  enqueue.current = queueNewFiles;
  const t = useT(),
    client = useQueryClient(),
    [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(
    params.get('blueprintImport') === '1' && params.get('directory') === path,
  );
  useEffect(() => {
    if (params.get('blueprintImport') !== '1' || params.get('directory') !== path) return;
    setOpen(true);
    const next = new URLSearchParams(params);
    next.delete('blueprintImport');
    setParams(next, { replace: true, preventScrollReset: true });
  }, [params, setParams, path]);
  const [selected, setSelected] = useState<File[]>([]);
  const [targets, setTargets] = useState<ReadonlyMap<string, string>>(new Map());
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const options = fileDirectoryQuery(serverId, path, { prepareDownloads: false });
  const listing = useQuery({
    ...options,
    enabled: Boolean(open && queueNewFiles),
    staleTime: 0,
    retry: false,
  });
  if (!queueNewFiles) return null;
  const { rows, ignored } = planBlueprintImport(selected, listing.data ?? [], targets);
  const ready = rows.filter((row) => row.status === 'ready');
  function close() {
    setSelected([]);
    setTargets(new Map());
    setError(undefined);
    setOpen(false);
    setPage(0);
  }
  async function submit() {
    if (!ready.length || !queueNewFiles || busy || !listing.data) return;
    const controller = lifetime.current;
    setError(undefined);
    setBusy(true);
    try {
      const fresh = await client.fetchQuery({ ...options, staleTime: 0 });
      if (controller?.signal.aborted) return;
      const checked = planBlueprintImport(selected, fresh, targets).rows.filter(
        (row) => row.status === 'ready',
      );
      // Keep exactly the selection the user reviewed, even if conflicts disappeared.
      if (
        checked.length !== ready.length ||
        checked.some((r, i) => r.target !== ready[i]?.target)
      ) {
        setError({ messageKey: key('changed') });
        return;
      }
      if (!enqueue.current) throw { messageKey: 'errors.forbidden' };
      enqueue.current(
        path,
        checked.flatMap((row) => row.files),
      );
      close();
    } catch (failure) {
      if (!controller?.signal.aborted) setError(failure);
    } finally {
      if (!controller?.signal.aborted) setBusy(false);
    }
  }
  return (
    <>
      <Tooltip placement="cursor" content={t(key('import'))}>
        <button
          className="fm-tool"
          type="button"
          aria-label={t(key('import'))}
          onClick={() => setOpen(true)}
        >
          <FilemanToolbarIcon kind="upload" />
        </button>
      </Tooltip>
      <Dialog
        open={open}
        title={t(key('import'))}
        onClose={close}
        closeDisabled={busy}
        closeIcon
        className="sf-blueprint-import"
      >
        <label>
          {t(key('chooseFiles'))}
          <input
            type="file"
            accept=".sbp,.sbpcfg"
            multiple
            disabled={busy}
            onChange={(event) => {
              const chosen = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              if (!chosen.length) return;
              setError(
                chosen.length > blueprintImportFileLimit
                  ? { messageKey: key('tooMany') }
                  : undefined,
              );
              setSelected(chosen.length > blueprintImportFileLimit ? [] : chosen);
              setTargets(new Map());
              setPage(0);
            }}
          />
        </label>
        {listing.error ? (
          <ErrorNotice error={listing.error} retry={() => void listing.refetch()} />
        ) : listing.isPending ? (
          <Loading />
        ) : null}
        {!!error && <ErrorNotice error={error} />}
        {ignored.length > 0 && <p role="status">{t(key('ignored'), { count: ignored.length })}</p>}
        {rows.length > 0 && listing.data && !listing.error && (
          <>
            <ul className="sf-blueprint-import-list">
              {rows.slice(page * 12, page * 12 + 12).map((row) => (
                <li key={row.source}>
                  <label>
                    <span>{t(key('importName'), { name: row.source })}</span>
                    <input
                      value={row.target}
                      disabled={busy}
                      onChange={(e) => {
                        const name = e.currentTarget.value;
                        setTargets((values) => new Map(values).set(row.source, name));
                      }}
                    />
                  </label>
                  <small>{row.files.map((entry) => entry.file.name).join(' · ')}</small>
                  {row.status !== 'ready' && <p>{t(key(row.status))}</p>}
                </li>
              ))}
            </ul>
            {rows.length > 12 && (
              <div className="form-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={page === 0}
                  onClick={() => setPage((v) => v - 1)}
                >
                  {t('web.previous')}
                </button>
                <span>
                  {page + 1} / {Math.ceil(rows.length / 12)}
                </span>
                <button
                  type="button"
                  className="secondary"
                  disabled={(page + 1) * 12 >= rows.length}
                  onClick={() => setPage((v) => v + 1)}
                >
                  {t('web.next')}
                </button>
              </div>
            )}
          </>
        )}
        <div className="form-actions">
          <button
            type="button"
            disabled={busy || !ready.length || !listing.data || Boolean(listing.error)}
            onClick={() => void submit()}
          >
            {t(key('importReady'), { ready: ready.length, total: rows.length })}
          </button>
        </div>
      </Dialog>
    </>
  );
}
