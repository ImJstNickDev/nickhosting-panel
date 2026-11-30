import { randomUUID } from 'node:crypto';
import { DomainError } from '@nickhosting/core';
import { createTestDatabase } from '@nickhosting/database/testing';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { satisfactoryManifest } from '../../../games/satisfactory/src/manifest.js';
import {
  authorizeServer,
  getServerPermissionKeys,
} from '../../../packages/server-management/src/registry.js';
import { managementFixture } from '../../../packages/server-management/src/test-fixtures.js';
import type { Variables } from './app.js';
import { registerSatisfactoryNotifications } from './satisfactory-notifications.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(async () => {
  await database?.destroy();
});
it('grants only declared sections, opts in after existing Activity, and delivers real outcomes once across tabs and sessions', async () => {
  const f = await managementFixture(database.db),
    db = f.db,
    id = await f.server();
  await db
    .insertInto('game_integrations')
    .values({
      id: 'satisfactory',
      version: satisfactoryManifest.version,
      manifest: satisfactoryManifest,
    })
    .onConflict((c) => c.column('id').doNothing())
    .execute();
  await db
    .updateTable('runtime_egg_mappings')
    .set({ game_id: 'satisfactory', runtime_id: 'dedicated' })
    .where('id', '=', f.mappingId)
    .execute();
  const other = randomUUID();
  await db
    .insertInto('user')
    .values({
      id: other,
      name: 'Member',
      email: other + '@fixture.test',
      role: 'user',
      emailVerified: true,
    })
    .execute();
  const member = { ...f.context, actorUserId: other, subjectUserId: other };
  let actor = f.context;
  const app = new Hono<{ Variables: Variables }>();
  app.onError((e, c) =>
    c.json(
      { code: e instanceof DomainError ? e.code : 'unexpected' },
      e instanceof DomainError ? (e.status as 400) : 500,
    ),
  );
  registerSatisfactoryNotifications(app, { db, principal: async () => actor });
  const url = '/v1/servers/' + id + '/satisfactory/notifications';
  const put = (enabled: boolean) =>
    app.request(url, {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
      headers: { 'content-type': 'application/json' },
    });
  const claim = async () => await (await app.request(url + '/claim', { method: 'POST' })).json();
  const event = async (key: string) =>
    await db
      .insertInto('server_events')
      .values({
        server_id: id,
        job_id: null,
        actor_id: null,
        subject_id: null,
        support_session_id: null,
        message_key: key,
        data: '{}',
      })
      .execute();
  await event('servers.operation.failed');
  expect(await (await app.request(url)).json()).toEqual({ enabled: false });
  expect(await claim()).toEqual({ enabled: false, completed: 0, failed: 0 });
  await put(true);
  await event('servers.operation.succeeded');
  await event('servers.operation.queued');
  await put(true);
  expect(await Promise.all([claim(), claim()])).toEqual(
    expect.arrayContaining([
      { enabled: true, completed: 1, failed: 0 },
      { enabled: true, completed: 0, failed: 0 },
    ]),
  );
  actor = member;
  expect((await app.request(url)).status).toBe(403);
  const permissions = [
    'activity.read',
    'game.satisfactory.overview.read',
    'game.satisfactory.settings.read',
  ];
  await db
    .insertInto('server_subusers')
    .values({
      server_id: id,
      user_id: other,
      created_by: f.context.actorUserId,
      permission_keys: JSON.stringify(permissions),
    })
    .execute();
  const server = await authorizeServer(db, member, id, 'game.satisfactory.settings.read');
  expect(await getServerPermissionKeys(db, member, server)).toEqual(
    expect.arrayContaining(permissions),
  );
  await expect(
    authorizeServer(db, member, id, 'game.satisfactory.settings.credentials'),
  ).rejects.toMatchObject({ code: 'forbidden' });
  await expect(
    authorizeServer(db, member, id, 'game.satisfactory.worlds.read'),
  ).rejects.toMatchObject({ code: 'forbidden' });
  expect(await (await app.request(url)).json()).toEqual({ enabled: false });
  await put(true);
  await event('servers.operation.failed');
  expect(await claim()).toEqual({ enabled: true, completed: 0, failed: 1 });
  await db
    .updateTable('server_subusers')
    .set({ permission_keys: JSON.stringify(['game.satisfactory.overview.read']) })
    .where('user_id', '=', other)
    .execute();
  expect((await app.request(url + '/claim', { method: 'POST' })).status).toBe(403);
  actor = f.context;
  expect(await claim()).toEqual({ enabled: true, completed: 0, failed: 1 });
  await put(false);
  await event('servers.operation.failed');
  await put(true);
  expect(await claim()).toEqual({ enabled: true, completed: 0, failed: 0 });
});
