import { DomainError } from '@nickhosting/core';
import { authorizeServer, getServerPermissionKeys } from '@nickhosting/server-management';
import type { Hono } from 'hono';
import {
  blueprintFileName,
  blueprintSessionDirectory,
  satisfactoryBlueprintDirectory,
} from '../../../games/satisfactory/src/blueprints.js';
import { isSatisfactoryServerSettings } from '../../../games/satisfactory/src/fileman.js';
import {
  parseSaveHeader,
  saveHeaderReadLimit,
} from '../../../games/satisfactory/src/viewers/save-header.js';
import { satisfactoryServerSaves } from '../../../games/satisfactory/src/world-paths.js';
import type { Variables } from './app.js';
import {
  type ArchiveEntry,
  collectArchiveEntries,
  inspectFilePath,
  openArchiveFile,
  streamFileZip,
} from './file-browsing.js';
import { fileAttachment } from './file-disposition.js';
import { assertBlueprintServer } from './satisfactory-blueprints-store.js';
import { savedSatisfactoryWorldProfile } from './satisfactory-world-profile.js';
import type { ServerRouteOptions } from './servers.js';

async function verifiedWorldSession(stream: ReadableStream<Uint8Array>, session: string) {
  const reader = stream.getReader(),
    data = new Uint8Array(saveHeaderReadLimit);
  let length = 0;
  try {
    while (length < data.length) {
      const { value, done } = await reader.read();
      if (done) break;
      const take = value.subarray(0, data.length - length);
      data.set(take, length);
      length += take.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  try {
    if (parseSaveHeader(data.subarray(0, length)).sessionName !== session) throw new Error();
  } catch {
    throw new DomainError('conflict');
  }
}
export function registerSatisfactoryWorldBundle(
  app: Hono<{ Variables: Variables }>,
  options: Pick<ServerRouteOptions, 'db' | 'principal'> &
    Partial<Pick<ServerRouteOptions, 'management'>>,
) {
  app.get('/v1/servers/:id/satisfactory/api/worlds/archive', async (c) => {
    const actor = await options.principal(c),
      id = c.req.param('id'),
      session = c.req.query('session') ?? '',
      name = c.req.query('save') ?? '';
    const sessionDir = blueprintSessionDirectory(session);
    if (
      !name ||
      name.length > 240 ||
      /[\\/:\p{C}]/u.test(name) ||
      name === '.' ||
      name === '..' ||
      isSatisfactoryServerSettings(name + '.sav') ||
      !session ||
      session.length > 4096 ||
      session.includes('\0')
    )
      throw new DomainError('validation_failed');
    if (!options.management) throw new DomainError('integration_unavailable');
    const service = await options.management();
    const bundle = await service.access(
      actor,
      id,
      false,
      async (identifier, db, current, server) => {
        await assertBlueprintServer(db, server);
        await authorizeServer(db, current, id, 'game.satisfactory.worlds.read');
        const guard = async () => {
          await service.authorizeTransfer(
            current,
            id,
            false,
            db,
            undefined,
            server,
            false,
            'files.read',
            ['game.satisfactory.worlds.read'],
          );
        };
        const [save] = await collectArchiveEntries(
          service.adapter,
          identifier,
          satisfactoryServerSaves,
          (list) => {
            if (!list.some((f) => f.name === name + '.sav' && f.is_file && !f.is_symlink))
              throw new DomainError('not_found');
            return [name + '.sav'];
          },
          guard,
          c.req.raw.signal,
        );
        if (!save) throw new DomainError('not_found');
        await verifiedWorldSession(
          await openArchiveFile(service.adapter, identifier, save, guard, c.req.raw.signal),
          session,
        );
        const entries: ArchiveEntry[] = [{ ...save, name: `server/${save.name}` }];
        const root =
          sessionDir &&
          (await inspectFilePath(service.adapter, identifier, satisfactoryBlueprintDirectory));
        if (root && !root.is_file && sessionDir) {
          const folder = await inspectFilePath(service.adapter, identifier, sessionDir);
          if (folder?.is_file) throw new DomainError('conflict');
          if (folder) {
            const files = await collectArchiveEntries(
              service.adapter,
              identifier,
              sessionDir,
              (list) =>
                list
                  .filter((f) => f.is_file && !f.is_symlink && blueprintFileName(f.name))
                  .map((f) => f.name),
              guard,
              c.req.raw.signal,
            );
            for (const file of files)
              entries.push({ ...file, name: `blueprints/${session}/${file.name}` });
          }
        }
        const includeMods = (await getServerPermissionKeys(db, current, server)).includes(
          'game.satisfactory.mods.read',
        );
        const profile = includeMods ? await savedSatisfactoryWorldProfile(db, id, session) : null;
        const metadata = JSON.stringify(
          { format: 1, session, save: save.name, modProfile: profile },
          null,
          2,
        );
        return { identifier, server, entries, metadata, includeMods };
      },
      undefined,
      'files.read',
    );
    const authorize = async (includeMods = false) => {
      await service.authorizeTransfer(
        actor,
        id,
        false,
        undefined,
        undefined,
        bundle.server,
        false,
        'files.read',
        includeMods
          ? ['game.satisfactory.worlds.read', 'game.satisfactory.mods.read']
          : ['game.satisfactory.worlds.read'],
      );
    };
    const metadata = {
      name: 'world.json',
      file: { is_file: true, size: Buffer.byteLength(bundle.metadata) },
    };
    const stream = streamFileZip<ArchiveEntry | typeof metadata>(
      [...bundle.entries, metadata],
      async (entry, signal) => {
        if ('path' in entry)
          return openArchiveFile(service.adapter, bundle.identifier, entry, authorize, signal);
        await authorize(bundle.includeMods);
        return new Response(bundle.metadata).body!;
      },
      c.req.raw.signal,
    );
    return new Response(stream, {
      headers: {
        'content-type': 'application/zip',
        'content-disposition': fileAttachment(name + '.zip'),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  });
}
