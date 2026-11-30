import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { DomainError } from '@nickhosting/core';
import { createTestDatabase } from '@nickhosting/database/testing';
import type { ServerFile } from '@nickhosting/pterodactyl-adapter';
import type { ManagementRuntime } from '@nickhosting/server-management';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { blueprintSessionDirectory } from '../../../games/satisfactory/src/blueprints.js';
import { satisfactoryManifest } from '../../../games/satisfactory/src/manifest.js';
import { authorizeServer } from '../../../packages/server-management/src/registry.js';
import { managementFixture } from '../../../packages/server-management/src/test-fixtures.js';
import type { Variables } from './app.js';
import { registerSatisfactoryBlueprintRoutes } from './satisfactory-blueprints.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(async () => {
  await database?.destroy();
});
it('persists and binds paired transfer receipts across API requests and enforces the Fileman grants', async () => {
  const f = await managementFixture(database.db, { interactive: true });
  const serverId = await f.server();
  await f.db
    .insertInto('game_integrations')
    .values({
      id: 'satisfactory',
      version: satisfactoryManifest.version,
      manifest: satisfactoryManifest,
    })
    .onConflict((c) => c.column('id').doNothing())
    .execute();
  await f.db
    .updateTable('runtime_egg_mappings')
    .set({ game_id: 'satisfactory', runtime_id: 'dedicated' })
    .where('id', '=', f.mappingId)
    .execute();
  await f.db
    .updateTable('physical_hosts')
    .set({
      local_disk_path: '/tmp',
      disk_headroom_mib: '1',
      upload_policy: JSON.stringify({
        providerMaxFileBytes: 1024 ** 2,
        temporaryDiskPath: '/tmp',
        temporaryDiskBudgetBytes: 32 * 1024 ** 2,
        temporaryDiskHeadroomBytes: 0,
      }),
    })
    .where('id', '=', f.hostId)
    .execute();
  const modified_at = '2026-11-30T00:00:00.000Z';
  const files = new Map<string, Buffer | null>();
  const src = blueprintSessionDirectory('Mill')!,
    dst = blueprintSessionDirectory('Hill')!;
  for (const directory of [src, dst]) {
    let root = '';
    for (const part of directory.split('/')) {
      root = [root, part].filter(Boolean).join('/');
      files.set(root, null);
    }
  }
  files.set(`${src}/Pier.sbp`, Buffer.from('layout'));
  files.set(`${src}/Pier.sbpcfg`, Buffer.from('configuration'));
  const listFiles = async (_id: string, directory: string): Promise<ServerFile[]> =>
    [...files].flatMap(([path, bytes]) => {
      if ((posix.dirname(path) === '.' ? '' : posix.dirname(path)) !== directory) return [];
      return [
        {
          name: posix.basename(path),
          size: bytes?.length ?? 0,
          is_file: bytes !== null,
          is_symlink: false,
          modified_at,
          created_at: modified_at,
          mode: 'rw-r--r--',
          mode_bits: '644',
          mimetype: 'application/octet-stream',
        },
      ];
    });
  let denyDelete = false;
  const access: ManagementRuntime['access'] = async (
    actor,
    id,
    write,
    work,
    _timing,
    permission,
  ) => {
    const s = await authorizeServer(
      f.db,
      actor,
      id,
      permission ?? (write ? 'files.write' : 'files.read'),
    );
    return work('fixture', f.db, actor, s);
  };
  let actor = f.context;
  let hold = false;
  const delayed: { from: string; to: string }[] = [];
  const moves = vi.fn(
    async (_id: string, _root: string, entries: { from: string; to: string }[]) => {
      for (const e of entries) {
        if (hold) {
          hold = false;
          delayed.push(e);
          throw Error('response lost before visible effect');
        }
        const value = files.get(e.from);
        if (!value || files.has(e.to)) throw Error('wrong move');
        files.delete(e.from);
        files.set(e.to, value);
      }
    },
  );
  const runtime = {
    access,
    cleanupAccess: (actor, id, work) => access(actor, id, true, work, undefined, 'files.delete'),
    fileMutationAccess: (actor, id, work) => access(actor, id, true, work),
    authorizeTransfer: async (actor, id, write, _db, _timing, _server, _cleanup, permission) => {
      if (denyDelete && permission === 'files.delete') throw new DomainError('forbidden');
      await authorizeServer(f.db, actor, id, permission ?? (write ? 'files.write' : 'files.read'));
    },
    assertFileMutation: async () => {},
    fileDiskUsage: async () => 0,
    fileDirectoryBatch: async (id, _server, paths) =>
      Promise.all(
        paths.map(async (directory) => ({ directory, files: await listFiles(id, directory) })),
      ),
    adapter: {
      listFiles,
      downloadFile: async (_id, path) => ({
        contentType: 'application/octet-stream',
        body: new Response(files.get(path)?.toString() ?? '').body!,
      }),
      prepareUpload: async (_id, path) => async (input) => {
        files.set(path, Buffer.from(await new Response(input.body).arrayBuffer()));
      },
      renameFiles: moves,
      deleteFiles: async (_id, root, names) => {
        for (const n of names) files.delete(`${root}/${n}`);
      },
    },
  } satisfies Partial<Omit<ManagementRuntime, 'adapter'>> & {
    adapter: Partial<ManagementRuntime['adapter']>;
  };
  const app = new Hono<{ Variables: Variables }>();
  app.onError((e, c) =>
    c.json(
      { code: e instanceof DomainError ? e.code : 'internal_error' },
      e instanceof DomainError ? (e.status as 400) : 500,
    ),
  );
  registerSatisfactoryBlueprintRoutes(app, {
    principal: async () => actor,
    management: async () => runtime as unknown as ManagementRuntime,
    env: { NH_OBSERVER_ID: 'isolated-observer' },
  });
  const url = `/v1/servers/${serverId}/satisfactory/blueprints/operations`;
  const post = (body: unknown) =>
    app.request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const copy = {
    action: 'copy',
    operationId: randomUUID(),
    session: 'Mill',
    name: 'Pier',
    destinationSession: 'Hill',
    observed: [
      { name: 'Pier.sbp', size: 6, modified_at },
      { name: 'Pier.sbpcfg', size: 13, modified_at },
    ],
  };
  expect(await (await app.request(`${url}/capabilities`)).json()).toEqual({
    available: true,
    actions: ['copy', 'rename', 'delete'],
  });
  expect(await (await post(copy)).json()).toEqual({ state: 'completed' });
  expect(files.get(`${dst}/Pier.sbpcfg`)).toEqual(files.get(`${src}/Pier.sbpcfg`));
  expect(moves).toHaveBeenCalledTimes(2);
  expect(await (await post(copy)).json()).toEqual({ state: 'completed' });
  expect(moves).toHaveBeenCalledTimes(2);
  expect((await post({ ...copy, destinationName: 'Other' })).status).toBe(409);
  const { destinationSession, ...base } = copy;
  void destinationSession;
  const remove = { ...base, action: 'delete', session: 'Hill', operationId: randomUUID() };
  denyDelete = true;
  expect((await post(remove)).status).toBe(403);
  expect(files.has(`${dst}/Pier.sbp`)).toBe(true);
  denyDelete = false;
  expect(await (await post(remove)).json()).toEqual({ state: 'completed' });
  expect(files.has(`${dst}/Pier.sbp`)).toBe(false);
  expect(files.has(`${src}/Pier.sbp`)).toBe(true);
  const pendingCopy = { ...copy, operationId: randomUUID() };
  hold = true;
  expect(await (await post(pendingCopy)).json()).toEqual({ code: 'operation_uncertain' });
  expect(await (await post({ ...pendingCopy, operationId: randomUUID() })).json()).toEqual({
    code: 'operation_busy',
  });
  const pending = (session: string) => app.request(`${url}/pending?session=${session}`);
  for (const session of ['Mill', 'Hill'])
    expect(await (await pending(session)).json()).toMatchObject({
      operations: [
        {
          state: 'running',
          command: { operationId: pendingCopy.operationId, observed: pendingCopy.observed },
        },
      ],
    });
  actor = f.owner;
  expect(await (await pending('Mill')).json()).toEqual({ operations: [] });
  actor = f.context;
  expect(delayed).toHaveLength(1);
  await moves('fixture', '', delayed);
  expect(await (await post(pendingCopy)).json()).toEqual({ state: 'completed' });
  expect(await (await pending('Mill')).json()).toEqual({ operations: [] });
  const rows = await f.db
    .selectFrom('satisfactory_blueprint_operations')
    .select('state')
    .where('server_id', '=', serverId)
    .execute();
  expect(rows).toEqual(Array.from({ length: 3 }, () => ({ state: 'completed' })));
});
