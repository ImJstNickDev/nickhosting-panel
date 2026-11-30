import { randomUUID } from 'node:crypto';
import { DomainError } from '@nickhosting/core';
import { recordAudit } from '@nickhosting/database';
import { createTestDatabase } from '@nickhosting/database/testing';
import { enqueueServerOperation } from '@nickhosting/server-management';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { satisfactoryManifest } from '../../../games/satisfactory/src/manifest.js';
import { managementFixture } from '../../../packages/server-management/src/test-fixtures.js';
import type { Variables } from './app.js';
import { registerSatisfactoryDiagnostics } from './satisfactory-diagnostics.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(async () => {
  await database?.destroy();
});
it('builds a redacted report from scoped Activity and declines other games/users', async () => {
  const f = await managementFixture(database.db, { interactive: true }),
    id = await f.server();
  let current = f.context;
  const app = new Hono<{ Variables: Variables }>();
  app.onError((error, c) =>
    c.json(
      { error: 'denied' },
      error instanceof DomainError && error.code === 'not_found' ? 404 : 403,
    ),
  );
  let scans = 0;
  let afterScan: (() => void) | undefined;
  registerSatisfactoryDiagnostics(app, {
    db: f.db,
    principal: async () => current,
    management: async () => ({
      listFiles: async () => [],
      listDirectories: async (_who, _id, paths) => {
        scans++;
        afterScan?.();
        return paths.map((directory) => ({ directory, files: [] }));
      },
    }),
  });
  const url = `/v1/servers/${id}/satisfactory/diagnostics/startup`;
  const storageUrl = url.replace('/startup', '/storage');
  expect((await app.request(storageUrl)).status).toBe(404);
  expect((await app.request(url)).status).toBe(404);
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
  await recordAudit(f.db, current, 'satisfactory.options.updated', {
    serverId: id,
    keys: ['private-option'],
    password: 'private-value',
  });
  const request = await enqueueServerOperation(f.db, current, id, {
    action: 'start',
    idempotencyKey: randomUUID(),
  });
  await f.db
    .updateTable('operation_jobs')
    .set({ state: 'failed', error_code: 'game_not_ready', completed_at: new Date() })
    .where('id', '=', request.jobId)
    .execute();
  const response = await app.request(url);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  const body = await response.json();
  expect(body.startup).toMatchObject({ kind: 'failedStart', errorCode: 'game_not_ready' });
  expect(body.changes).toContainEqual(
    expect.objectContaining({ kind: 'settings', outcome: 'succeeded' }),
  );
  expect(JSON.stringify(body)).not.toContain('private');
  expect(JSON.stringify(body)).not.toContain(id);
  const disk = await app.request(storageUrl);
  expect(disk.status).toBe(200);
  expect(disk.headers.get('cache-control')).toBe('no-store');
  expect(await disk.json()).toMatchObject({
    incomplete: false,
    directories: 1,
    categories: { saves: { files: 0, bytes: 0 } },
  });
  afterScan = () => {
    current = { ...current, actorUserId: 'unknown', subjectUserId: 'unknown' };
  };
  expect([403, 404]).toContain((await app.request(storageUrl)).status);
  expect([403, 404]).toContain((await app.request(url)).status);
  expect([403, 404]).toContain((await app.request(storageUrl)).status);
  expect(scans).toBe(2);
});
