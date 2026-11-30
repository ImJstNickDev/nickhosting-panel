import { blueprintFileName, blueprintSessionDirectory } from '@nickhosting/satisfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { ApiError, api, idempotencyKey } from '../../api/client.js';
import { useT } from '../../app/i18n.js';
import { Dialog, ErrorNotice, Input, Select } from '../../components/ui.js';
import { IconAction } from '../../components/workspace-controls.js';
import { FilemanToolbarIcon } from '../../features/fileman/presentation.js';
import {
  fileDirectoryQuery,
  type ServerFile,
  serverPath,
} from '../../features/service-contracts.js';

const key = (part: string) => `games.satisfactory.blueprintActions.${part}`;
const operationSchema = z.object({
  operationId: z.string().uuid(),
  action: z.enum(['copy', 'rename', 'delete']),
  session: z.string().refine((value) => Boolean(blueprintSessionDirectory(value))),
  name: z.string().min(1).max(255),
  observed: z
    .array(
      z.object({ name: z.string(), size: z.number().int().nonnegative(), modified_at: z.string() }),
    )
    .min(1)
    .max(2),
  destinationName: z.string().max(255).optional(),
  destinationSession: z
    .string()
    .refine((value) => Boolean(blueprintSessionDirectory(value)))
    .optional(),
});
type Operation = z.infer<typeof operationSchema>;
type Action = Operation['action'];
type Selection = Pick<Operation, 'name' | 'observed'>;
type Access = { canWrite: boolean; canDelete: boolean };
type PermittedActions = readonly Action[];
const label = { copy: 'web.copy', rename: 'service.rename', delete: 'web.delete' } as const;

function hasGrant(action: Action, access: Access) {
  if (action === 'rename') return access.canWrite && access.canDelete;
  return action === 'delete' ? access.canDelete : access.canWrite;
}
function recoverable(error: unknown) {
  return (
    !(error instanceof ApiError) ||
    !error.status ||
    error.status >= 500 ||
    error.code === 'operation_uncertain' ||
    error.code === 'operation_busy'
  );
}

export function BlueprintActionButton({
  name,
  files,
  onOpen,
}: {
  name: string;
  files: ServerFile[];
  onOpen(selection: Selection): void;
}) {
  const t = useT();
  return (
    <IconAction
      label={t('file.actionsFor', { name })}
      aria-haspopup="dialog"
      onClick={() =>
        onOpen({
          name,
          observed: files.map(({ name, size, modified_at }) => ({ name, size, modified_at })),
        })
      }
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="5" cy="12" r="1.8" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="19" cy="12" r="1.8" />
      </svg>
    </IconAction>
  );
}

function ActionDialog({
  selection,
  previous,
  session,
  destinations,
  access,
  onClose,
  run,
}: {
  selection: Selection;
  previous?: Operation;
  session: string;
  destinations: string[];
  access: PermittedActions;
  onClose(): void;
  run(operation: Operation): Promise<void>;
}) {
  const t = useT(),
    lock = useRef(false);
  const [action, setAction] = useState<Action | undefined>(previous?.action);
  const [destination, setDestination] = useState(
    previous?.destinationSession ?? destinations[0] ?? '',
  );
  const [name, setName] = useState(previous?.destinationName ?? selection.name);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  const [receipt, setReceipt] = useState(previous);
  const nameValid = selection.observed.every(
    (file) => blueprintFileName(name + file.name.slice(selection.name.length))?.name === name,
  );
  const valid =
    !!action &&
    access.includes(action) &&
    (receipt ||
      action === 'delete' ||
      (nameValid &&
        (action === 'copy' ? destinations.includes(destination) : name !== selection.name)));
  async function submit() {
    if (lock.current || !action || !valid) return;
    lock.current = true;
    const request: Operation = receipt ?? {
      operationId: idempotencyKey(),
      action,
      session,
      name: selection.name,
      observed: selection.observed,
      ...(action === 'copy' ? { destinationSession: destination } : {}),
      ...(action !== 'delete' ? { destinationName: name } : {}),
    };
    setBusy(true);
    setError(undefined);
    try {
      await run(request);
      onClose();
    } catch (failure) {
      if (recoverable(failure)) setReceipt(request);
      else setReceipt(undefined);
      setError(
        failure instanceof ApiError &&
          (failure.code === 'conflict' || failure.code === 'file_exists')
          ? new ApiError(failure.code, key('conflict'), failure.requestId, failure.status)
          : failure,
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const title = action
    ? t(key(action), { name: selection.name })
    : t('file.actionsFor', { name: selection.name });
  return (
    <Dialog
      open
      title={title}
      onClose={() => {
        if (!lock.current) onClose();
      }}
      closeIcon
      closeDisabled={busy}
    >
      {!action ? (
        <div className="sf-blueprint-actions-list">
          {(['copy', 'rename', 'delete'] as const)
            .filter(
              (choice) => access.includes(choice) && (choice !== 'copy' || destinations.length > 0),
            )
            .map((choice) => (
              <button
                type="button"
                className={choice === 'delete' ? 'secondary destructive' : 'secondary'}
                key={choice}
                onClick={() => setAction(choice)}
              >
                <FilemanToolbarIcon kind={choice} />
                {t(label[choice])}
              </button>
            ))}
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {action === 'copy' && (
            <Select
              label={t(key('destination'))}
              value={destination}
              disabled={busy || !!receipt}
              onChange={(e) => setDestination(e.target.value)}
            >
              {[...new Set(receipt ? [destination, ...destinations] : destinations)].map(
                (world) => (
                  <option key={world} value={world}>
                    {world}
                  </option>
                ),
              )}
            </Select>
          )}
          {action !== 'delete' && (
            <Input
              label={t(key('name'))}
              value={name}
              disabled={busy || !!receipt}
              maxLength={255}
              onChange={(event) => setName(event.target.value)}
            />
          )}
          {action === 'delete' && <p>{t(key('deleteFiles'))}</p>}
          <ul className="sf-blueprint-members">
            {selection.observed.map((file) => (
              <li key={file.name}>{file.name}</li>
            ))}
          </ul>
          {receipt && <p role="status">{t(key('uncertain'))}</p>}
          {!!error && (!receipt || error instanceof ApiError) && <ErrorNotice error={error} />}
          <div className="actions">
            <button type="button" className="secondary" disabled={busy} onClick={onClose}>
              {t(receipt ? 'web.close' : 'web.cancel')}
            </button>
            <button
              type="submit"
              className={action === 'delete' && !receipt ? 'danger' : undefined}
              disabled={busy || !valid}
              aria-busy={busy}
            >
              {t(busy ? 'web.pending' : receipt ? key('check') : label[action])}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function useBlueprintActions(
  serverId: string,
  session: string,
  destinations: string[],
  access: Access,
) {
  const t = useT(),
    client = useQueryClient();
  const identity = fileDirectoryQuery(serverId, '').queryKey[3];
  const endpoint = `${serverPath(serverId)}/satisfactory/blueprints/operations`;
  const capabilities = useQuery({
    queryKey: ['satisfactory-blueprint-operations', serverId, identity],
    queryFn: async ({ signal }) => {
      try {
        return await api<{ available: boolean; actions: Action[] }>(`${endpoint}/capabilities`, {
          signal,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404)
          return { available: false, actions: [] };
        throw error;
      }
    },
    enabled: access.canDelete || access.canWrite,
    staleTime: 60_000,
    retry: false,
  });
  const permitted =
    capabilities.data?.available && !capabilities.error
      ? capabilities.data.actions.filter((action) => hasGrant(action, access))
      : [];
  const storageFor = (folder: string) =>
    identity
      ? JSON.stringify(['satisfactory-blueprint-operations', identity, serverId, folder])
      : undefined;
  const storageKey = storageFor(session);
  const touchesSession = (op: Operation) =>
    op.session === session || op.destinationSession === session;
  const pendingKey = ['satisfactory-blueprint-pending', serverId, identity, session];
  const remote = useQuery({
    queryKey: pendingKey,
    enabled: permitted.length > 0,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const response = await api<{ operations: { command: Operation }[] }>(
        `${endpoint}/pending?${new URLSearchParams({ session })}`,
        { signal },
      );
      return z
        .array(operationSchema)
        .max(50)
        .parse(response.operations.map((entry) => entry.command))
        .filter(touchesSession);
    },
  });
  const [local, setPending] = useState<Operation[]>(() => {
    if (!storageKey) return [];
    try {
      const result = z
        .array(operationSchema)
        .safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? '[]'));
      return result.success ? result.data.filter(touchesSession) : [];
    } catch {
      return [];
    }
  });
  const pending = [
    ...new Map(
      [...local, ...(remote.error ? [] : (remote.data ?? []))].map((op) => [op.operationId, op]),
    ).values(),
  ];
  const retained = useRef(local);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [selection, setSelection] = useState<
      Selection & { operationId?: string; session?: string }
    >(),
    [result, setResult] = useState('');
  function remember(operation: Operation, keep: boolean) {
    const next = retained.current.filter((op) => op.operationId !== operation.operationId);
    if (keep) next.push(operation);
    retained.current = next;
    if (active.current) setPending(next);
    if (storageKey)
      try {
        if (!keep)
          for (const folder of [operation.session, operation.destinationSession]) {
            if (!folder || folder === session) continue;
            const other = storageFor(folder);
            if (!other) continue;
            const result = z
              .array(operationSchema)
              .safeParse(JSON.parse(sessionStorage.getItem(other) ?? '[]'));
            if (!result.success) continue;
            const remaining = result.data.filter((op) => op.operationId !== operation.operationId);
            if (remaining.length) sessionStorage.setItem(other, JSON.stringify(remaining));
            else sessionStorage.removeItem(other);
          }
        if (next.length) sessionStorage.setItem(storageKey, JSON.stringify(next));
        else sessionStorage.removeItem(storageKey);
      } catch {
        /* The mounted dialog keeps the operation ID if tab storage is unavailable. */
      }
  }
  async function run(operation: Operation) {
    if (
      JSON.stringify(fileDirectoryQuery(serverId, '').queryKey[3]) !== JSON.stringify(identity) ||
      !permitted.includes(operation.action)
    )
      throw new ApiError('forbidden', 'errors.forbidden', undefined, 403);
    remember(operation, true);
    try {
      const response = await api<{ state: string }>(endpoint, { method: 'POST', body: operation });
      if (response?.state !== 'completed')
        throw new ApiError('operation_uncertain', 'errors.operation_uncertain');
    } catch (error) {
      if (!recoverable(error)) {
        remember(operation, false);
        void client.invalidateQueries({ queryKey: pendingKey, exact: true });
      }
      throw error;
    }
    remember(operation, false);
    client.setQueryData<Operation[]>(pendingKey, (previous) =>
      previous?.filter((op) => op.operationId !== operation.operationId),
    );
    void client.invalidateQueries({ queryKey: pendingKey, exact: true });
    if (active.current)
      setResult(
        t(key(`${operation.action}Done`), {
          name: operation.name,
          target: operation.destinationName ?? operation.name,
          session: operation.destinationSession ?? session,
        }),
      );
    const folders = new Set(
      [operation.session, operation.destinationSession].filter((part): part is string => !!part),
    );
    for (const folder of folders) {
      if (folder !== session)
        void client.invalidateQueries({
          queryKey: ['satisfactory-blueprint-pending', serverId, identity, folder],
          exact: true,
        });
      const path = blueprintSessionDirectory(folder);
      if (path)
        void client.invalidateQueries({
          queryKey: ['files', serverId, path, identity],
          exact: true,
        });
    }
  }
  const open = (entry: Selection & { operationId?: string; session?: string }) => {
    setResult('');
    setSelection(entry);
  };
  const previous =
    selection &&
    pending.find((op) =>
      selection.operationId
        ? op.operationId === selection.operationId
        : op.session === session && op.name === selection.name,
    );
  const source = previous?.session ?? selection?.session ?? session;
  return {
    open,
    available:
      remote.isSuccess && permitted.some((action) => action !== 'copy' || destinations.length > 0),
    render: (
      <>
        {capabilities.error && (
          <ErrorNotice error={capabilities.error} retry={() => void capabilities.refetch()} />
        )}
        {remote.error && <ErrorNotice error={remote.error} retry={() => void remote.refetch()} />}
        {result && <p role="status">{result}</p>}
        {pending
          .filter((op) => permitted.includes(op.action) && previous?.operationId !== op.operationId)
          .map((op) => (
            <button
              className="secondary"
              type="button"
              key={op.operationId}
              onClick={() => open(op)}
            >
              {t(key(op.session === session ? 'checkNamed' : 'checkOrigin'), {
                name: op.name,
                session: op.session,
              })}
            </button>
          ))}
        {selection && (
          <ActionDialog
            key={selection.operationId ?? selection.name}
            selection={previous ?? selection}
            previous={previous}
            session={source}
            destinations={
              source === session
                ? destinations
                : [session, ...destinations].filter((folder) => folder !== source)
            }
            access={permitted}
            onClose={() => setSelection(undefined)}
            run={run}
          />
        )}
      </>
    ),
  };
}
