import { createHash, randomUUID } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { DomainError } from '@nickhosting/core';
import { createTestDatabase } from '@nickhosting/database/testing';
import type { ManagementRuntime } from '@nickhosting/server-management';
import { authorizeServer, enqueueServerOperation } from '@nickhosting/server-management';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { satisfactoryManifest } from '../../../games/satisfactory/src/manifest.js';
import { satisfactoryServerSaves } from '../../../games/satisfactory/src/world-paths.js';
import { currentInteractiveContext } from '../../../packages/server-management/src/interactive-context.js';
import { managementFixture } from '../../../packages/server-management/src/test-fixtures.js';
import { sampleWorldFile } from '../../web/tests/fixtures/satisfactory-save-file.js';
import type { Variables } from './app.js';
import { compressedTar } from './satisfactory-recovery-fixture.js';
import { registerSatisfactoryRecoveryVerification } from './satisfactory-recovery-verify.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
beforeAll(async () => {
  database = await createTestDatabase();
});
const root = './mountdata/test-assets/recovery-http-' + randomUUID();
afterAll(async () => {
  await database?.destroy();
  await rm(root, { recursive: true, force: true });
});
it('verifies a bound archive through the backup adapter, rejects forged metadata and requires all three grants before downloading', async () => {
  const f = await managementFixture(database.db, { interactive: true }),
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
  const job = await enqueueServerOperation(db, f.context, id, {
    action: 'backup',
    idempotencyKey: randomUUID(),
  });
  const world = sampleWorldFile('Copper'),
    archive = await compressedTar([[{ name: satisfactoryServerSaves + '/Factory.sav' }, world]]);
  const backup = {
    uuid: randomUUID(),
    name: 'nickhosting-operation-' + job.jobId,
    bytes: archive.length,
    is_successful: true,
    completed_at: new Date().toISOString(),
    checksum: 'sha1:' + createHash('sha1').update(archive).digest('hex'),
  };
  const point = {
    version: 1,
    preset: 'worlds',
    gameBuild: null,
    observedAt: new Date().toISOString(),
    modProfileId: null,
    modRevision: null,
    lockedMods: null,
    groups: [{ id: 'worlds', bytes: world.length, files: 1 }],
  };
  await db
    .updateTable('server_operations')
    .set({
      plan: JSON.stringify({
        backupId: backup.uuid,
        backupChecksum: backup.checksum,
        backupComplete: true,
        satisfactoryCheckpoint: point,
      }),
    })
    .where('job_id', '=', job.jobId)
    .execute();
  const snapshot = await authorizeServer(db, f.context, id);
  const runtime = {
    adapter: {
      getBackup: vi.fn(async () => backup),
      downloadBackup: vi.fn(async () => ({
        body: new Response(new Uint8Array(archive)).body!,
        contentLength: archive.length,
      })),
    },
    access: async (actor, id, _write, work, _timing, permission) =>
      work('fixture', db, actor, await authorizeServer(db, actor, id, permission)),
    authorizeTransfer: async (
      actor,
      id,
      _write,
      _db,
      _timing,
      expected,
      _cleanup,
      permission,
      required: readonly string[] = [],
    ) => {
      expect(expected?.pterodactyl_uuid).toBe(snapshot.pterodactyl_uuid);
      const refreshed = await currentInteractiveContext(db, actor, {});
      await authorizeServer(db, refreshed, id, permission, required);
    },
  } satisfies Partial<Omit<ManagementRuntime, 'adapter'>> & { adapter: Record<string, unknown> };
  let actor = f.context;
  const app = new Hono<{ Variables: Variables }>();
  app.onError((e, c) =>
    c.json(
      { code: e instanceof DomainError ? e.code : 'unexpected' },
      e instanceof DomainError ? (e.status as 400) : 500,
    ),
  );
  const release = vi.fn();
  registerSatisfactoryRecoveryVerification(app, {
    db,
    principal: async () => actor,
    env: { NH_FILE_OPERATIONS_ROOT: root },
    management: async () => runtime as unknown as ManagementRuntime,
    acquireUploadSlot: () => release,
  });
  const post = () =>
    app.request('/v1/servers/' + id + '/satisfactory/backups/' + backup.uuid + '/verify', {
      method: 'POST',
    });
  expect(await (await post()).json()).toMatchObject({ status: 'verified', checkedHeaders: 1 });
  expect(release).toHaveBeenCalledOnce();
  expect(await readdir(root)).toEqual([]);
  const checksum = backup.checksum;
  backup.checksum = 'sha1:' + '0'.repeat(40);
  expect((await post()).status).toBe(409);
  const other = await managementFixture(db, { interactive: true });
  actor = other.context;
  await db
    .insertInto('server_subusers')
    .values({
      server_id: id,
      user_id: actor.subjectUserId,
      created_by: f.context.actorUserId,
      permission_keys: JSON.stringify(['backups.read', 'backups.download']),
    })
    .execute();
  expect((await post()).status).toBe(403);
  expect(runtime.adapter.getBackup).toHaveBeenCalledTimes(2);
  expect(runtime.adapter.downloadBackup).toHaveBeenCalledOnce();

  // Owner at admission, then a direct member who may still download, but no longer run diagnostics.
  backup.checksum = checksum;
  actor = f.owner;
  await db
    .insertInto('server_subusers')
    .values({
      server_id: id,
      user_id: actor.actorUserId,
      created_by: f.context.actorUserId,
      permission_keys: JSON.stringify(['backups.read', 'backups.download']),
    })
    .execute();
  expect(actor.role).toBe('owner');
  runtime.adapter.downloadBackup.mockImplementationOnce(async () => {
    await db
      .updateTable('user')
      .set({ role: 'user' })
      .where('id', '=', f.owner.actorUserId)
      .execute();
    return { body: new Response(new Uint8Array(archive)).body!, contentLength: archive.length };
  });
  const denied = await post();
  expect(denied.status).toBe(403);
  expect(await denied.json()).toMatchObject({ code: 'forbidden' });
  expect(release).toHaveBeenCalledTimes(2);
  expect(await readdir(root)).toEqual([]);
});
