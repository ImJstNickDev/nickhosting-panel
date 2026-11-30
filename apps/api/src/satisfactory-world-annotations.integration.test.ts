import { randomUUID } from 'node:crypto';
import { readArchiveFile, visitArchive } from '@nickhosting/content-providers';
import { DomainError } from '@nickhosting/core';
import { createTestDatabase } from '@nickhosting/database/testing';
import type { ServerFile } from '@nickhosting/pterodactyl-adapter';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { blueprintSessionDirectory } from '../../../games/satisfactory/src/blueprints.js';
import { satisfactoryManifest } from '../../../games/satisfactory/src/manifest.js';
import { satisfactoryServerSaves } from '../../../games/satisfactory/src/world-paths.js';
import { ensureSatisfactoryModState } from '../../../packages/server-management/src/satisfactory-mod-manager.js';
import { managementFixture } from '../../../packages/server-management/src/test-fixtures.js';
import { sampleWorldFile } from '../../web/tests/fixtures/satisfactory-save-file.js';
import type { Variables } from './app.js';
import { registerSatisfactoryWorldAnnotations } from './satisfactory-world-annotations.js';
import { registerSatisfactoryWorldBundle } from './satisfactory-world-bundle.js';
import { registerSatisfactoryWorldProfile } from './satisfactory-world-profile.js';
import type { ServerRouteOptions } from './servers.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(async () => {
  await database?.destroy();
});
async function fixture() {
  const f = await managementFixture(database.db, { interactive: true }),
    id = await f.server();
  await f.db
    .insertInto('game_integrations')
    .values({
      id: 'satisfactory',
      version: satisfactoryManifest.version,
      manifest: satisfactoryManifest,
    })
    .onConflict((oc) => oc.column('id').doNothing())
    .execute();
  await f.db
    .updateTable('runtime_egg_mappings')
    .set({ game_id: 'satisfactory', runtime_id: 'dedicated' })
    .where('id', '=', f.mappingId)
    .execute();
  const app = new Hono<{ Variables: Variables }>();
  app.onError((e, c) =>
    c.json(
      { code: e instanceof DomainError ? e.code : 'internal_error' },
      e instanceof DomainError ? (e.status as 409) : 500,
    ),
  );
  const options = { db: f.db, principal: async () => f.context };
  registerSatisfactoryWorldAnnotations(app, options);
  registerSatisfactoryWorldProfile(app, options);
  const send = (route: string, data: unknown) =>
    app.request(`/v1/servers/${id}/satisfactory/api/worlds/${route}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
  return { f, id, app, send };
}
it('pins and unpins one exact save and rejects an old revision even after recreation', async () => {
  const { send, app, id } = await fixture(),
    data = {
      session: 'α Factory',
      save: 'north',
      note: 'before rebuild',
      pinned: true,
      revision: null,
    };
  const saved = await send('annotations', data);
  expect(saved.status).toBe(200);
  const original = await saved.json();
  expect((await send('annotations', { ...data, note: 'stale' })).status).toBe(409);
  const removed = await send('annotations', {
    ...data,
    pinned: false,
    note: '',
    revision: original.revision,
  });
  expect(removed.status).toBe(200);
  const recreated = await (await send('annotations', data)).json();
  expect(recreated.revision).not.toBe(original.revision);
  expect((await send('annotations', { ...data, revision: original.revision })).status).toBe(409);
  expect(
    await (
      await app.request(`/v1/servers/${id}/satisfactory/api/worlds/annotations?session=Other`)
    ).json(),
  ).toEqual([]);
});
it('records a mod set by value and excludes download sources, refuses mismatched revisions', async () => {
  const { send, f, id } = await fixture();
  const data = { session: 'Factory', action: 'record', revision: null };
  expect((await send('mod-profile', data)).status).toBe(409);
  await ensureSatisfactoryModState(f.db, id);
  await f.db
    .updateTable('satisfactory_mod_states')
    .set({
      inventory_fingerprint: 'a'.repeat(64),
      lock: JSON.stringify({
        version: 1,
        mods: {
          SML: {
            version: '3.0.0',
            dependencies: null,
            targets: { LinuxServer: { hash: 'abc', link: 'https://example.test/never-export' } },
          },
        },
      }),
    })
    .where('server_id', '=', id)
    .execute();
  const res = await send('mod-profile', data);
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.profile.mods).toEqual([
    { reference: 'SML', version: '3.0.0', targets: ['LinuxServer'], policy: null },
  ]);
  expect(JSON.stringify(body)).not.toContain('never-export');
  expect(
    (await send('mod-profile', { ...data, action: 'remove', revision: randomUUID() })).status,
  ).toBe(409);
  expect(
    (await send('mod-profile', { ...data, action: 'remove', revision: body.profile.revision }))
      .status,
  ).toBe(200);
});

it('streams a world with its own blueprints and scrubbed metadata only after checking the actual save header', async () => {
  const { f, id, app } = await fixture(),
    world = 'Northern Factory';
  const saves = satisfactoryServerSaves,
    blueprints = blueprintSessionDirectory(world)!;
  const data = new Map([
    [saves + '/Main.sav', sampleWorldFile(world)],
    [saves + '/Other.sav', sampleWorldFile('Other')],
    [blueprints + '/Assembler.sbp', Buffer.from('layout')],
    [blueprints + '/Assembler.sbpcfg', Buffer.from('companion')],
    [blueprints + '/unrelated.log', Buffer.from('ignored')],
  ]);
  const dirs = new Map<string, ServerFile[]>();
  for (const [path, bytes] of data) {
    let directory = '';
    const parts = path.split('/');
    parts.forEach((name, index) => {
      const listing = dirs.get(directory) ?? [],
        is_file = index === parts.length - 1;
      if (!listing.some((item) => item.name === name))
        listing.push({
          name,
          is_file,
          is_symlink: false,
          size: is_file ? bytes.length : 0,
          mode: 'rw-------',
          mimetype: 'application/octet-stream',
          created_at: '',
          modified_at: '2026-01-02T00:00:00Z',
        });
      dirs.set(directory, listing);
      directory = [directory, name].filter(Boolean).join('/');
    });
  }
  const server = await f.db
    .selectFrom('managed_servers')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  let transfers = 0,
    metadataGrant = false;
  const downloads: string[] = [];
  const opts = {
    db: f.db,
    principal: async () => f.context,
    management: async () => ({
      adapter: {
        listFiles: async (_id: string, path: string) => dirs.get(path) ?? [],
        downloadFile: async (_id: string, path: string) => {
          downloads.push(path);
          return { body: new Response(new Uint8Array(data.get(path)!)).body! };
        },
      },
      authorizeTransfer: async (...args: unknown[]) => {
        expect(args[5]).toMatchObject({ id });
        expect(args[8]).toContain('game.satisfactory.worlds.read');
        if ((args[8] as string[]).includes('game.satisfactory.mods.read')) metadataGrant = true;
        transfers++;
      },
      access: async (
        _who: unknown,
        _id: string,
        _write: boolean,
        work: (
          id: string,
          db: typeof f.db,
          who: typeof f.context,
          serverRow: typeof server,
        ) => Promise<unknown>,
      ) => work('provider', f.db, f.context, server),
    }),
  };
  registerSatisfactoryWorldBundle(app, opts as unknown as ServerRouteOptions);
  const get = (save: string, session = world) =>
    app.request(
      '/v1/servers/' +
        id +
        '/satisfactory/api/worlds/archive?' +
        new URLSearchParams({ save, session }),
    );
  expect((await get('../outside')).status).toBe(400);
  expect((await get('Other')).status).toBe(409);
  expect(downloads).toEqual([saves + '/Other.sav']);
  const response = await get('Main');
  expect(response.status).toBe(200);
  const files = new Map<string, Buffer>();
  await visitArchive(Buffer.from(await response.arrayBuffer()), async (entry) => {
    files.set(entry.path, await readArchiveFile(entry, 10000));
  });
  expect(files.get('server/Main.sav')).toEqual(data.get(saves + '/Main.sav'));
  expect(files.get('blueprints/Northern Factory/Assembler.sbpcfg')?.toString()).toBe('companion');
  expect(files.size).toBe(4);
  expect(JSON.parse(files.get('world.json')!.toString())).toEqual({
    format: 1,
    session: world,
    save: 'Main.sav',
    modProfile: null,
  });
  expect(transfers).toBeGreaterThanOrEqual(5);
  expect(metadataGrant).toBe(true);
});
