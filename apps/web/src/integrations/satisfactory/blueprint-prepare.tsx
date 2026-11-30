import {
  blueprintSessionDirectory,
  satisfactoryBlueprintDirectory,
  satisfactorySaveDirectory,
} from '@nickhosting/satisfactory/ui';
import { useEffect, useRef, useState } from 'react';
import { satisfactoryServerSaves } from '../../../../../games/satisfactory/src/world-paths.js';
import { ApiError, api } from '../../api/client.js';
import { useT } from '../../app/i18n.js';
import { ErrorNotice } from '../../components/ui.js';
import {
  fileDirectoryQuery,
  type ServerFile,
  serverPath,
  useTransfers,
} from '../../features/service-contracts.js';

type DirectoryEntry = Pick<ServerFile, 'name' | 'is_file' | 'is_symlink'>;
type DirectoryAccess = {
  list(path: string): Promise<DirectoryEntry[]>;
  mkdir(root: string, name: string): Promise<void>;
};
function conflict(messageKey = 'games.satisfactory.worlds.blueprintFolderConflict') {
  return new ApiError('conflict', messageKey);
}
function isDirectory(entries: DirectoryEntry[], name: string, conflictKey?: string) {
  const matches = entries.filter((entry) => entry.name.toLowerCase() === name.toLowerCase());
  if (!matches.length) return false;
  if (
    matches.length !== 1 ||
    matches[0]?.name !== name ||
    matches[0].is_file ||
    matches[0].is_symlink
  )
    throw conflict(conflictKey);
  return true;
}

/** Never synthesize the game's save tree. Only the two blueprint directories can be created. */
export async function prepareBlueprintSession(session: string, io: DirectoryAccess) {
  const directory = blueprintSessionDirectory(session);
  if (!directory) throw conflict();
  return prepareSaveDirectories([satisfactoryBlueprintDirectory, directory], io);
}

async function prepareSaveDirectories(
  directories: string[],
  io: DirectoryAccess,
  conflictKey?: string,
  missingKey = 'games.satisfactory.worlds.blueprintSaveFolderMissing',
) {
  let parent = '';
  for (const name of satisfactorySaveDirectory.split('/')) {
    if (!isDirectory(await io.list(parent), name, conflictKey)) {
      throw new ApiError('not_found', missingKey);
    }
    parent = parent ? `${parent}/${name}` : name;
  }

  // Verify each component before descent. On a retry, an existing folder is adopted;
  // no cleanup may remove a directory that the game or another user has populated.
  for (const child of directories) {
    const name = child.slice(parent.length + 1);
    if (!isDirectory(await io.list(parent), name, conflictKey)) {
      try {
        await io.mkdir(parent, name);
      } catch (error) {
        // A competing mkdir can win between list and create.
        if (!(error instanceof ApiError) || error.status !== 409) throw error;
      }
      if (!isDirectory(await io.list(parent), name, conflictKey)) throw conflict(conflictKey);
    }
    parent = child;
  }
}

export function SaveFolderPrepare({
  serverId,
  session,
  onPrepared,
}: {
  serverId: string;
  session?: string;
  onPrepared(): Promise<void>;
}) {
  const t = useT(),
    transfers = useTransfers(serverId);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );
  const scope = JSON.stringify(fileDirectoryQuery(serverId, '').queryKey[3]);
  async function prepare() {
    if (request.current || !transfers.data?.upload.available || transfers.error) return;
    const controller = new AbortController();
    request.current = controller;
    setError(undefined);
    setBusy(true);
    function checkSession() {
      if (JSON.stringify(fileDirectoryQuery(serverId, '').queryKey[3]) !== scope)
        controller.abort();
      controller.signal.throwIfAborted();
    }
    try {
      const io: DirectoryAccess = {
        list: (path) => {
          checkSession();
          return fileDirectoryQuery(serverId, path, { prepareDownloads: false }).queryFn({
            signal: controller.signal,
          });
        },
        mkdir: (root, name) => {
          checkSession();
          return api<void>(`${serverPath(serverId)}/files`, {
            method: 'POST',
            body: { action: 'mkdir', root, name },
            signal: controller.signal,
          });
        },
      };
      if (session === undefined)
        await prepareSaveDirectories(
          [satisfactoryServerSaves],
          io,
          'games.satisfactory.worldFiles.folderConflict',
          'games.satisfactory.worldFiles.missing',
        );
      else await prepareBlueprintSession(session, io);
      checkSession();
      await onPrepared();
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  if (transfers.error)
    return <ErrorNotice error={transfers.error} retry={() => void transfers.refetch()} />;
  if (!transfers.data?.upload.available) return null;
  return (
    <div>
      <button
        className="secondary"
        type="button"
        disabled={busy}
        aria-busy={busy}
        onClick={() => void prepare()}
      >
        {t(
          session === undefined
            ? 'games.satisfactory.worldFiles.createFolder'
            : 'games.satisfactory.worlds.prepareBlueprintFolder',
        )}
      </button>
      {error ? <ErrorNotice error={error} /> : null}
    </div>
  );
}
