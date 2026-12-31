import { createHash, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { authSessionId, createLogger, DomainError, type LogRecord } from '@nickhosting/core';
import { createTestDatabase } from '@nickhosting/database/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZipFile } from 'yazl';
import {
  createMinecraftModpacksService,
  type MinecraftModpackHooks,
} from './minecraft-modpacks.js';
import { modpackDigest, type PreparedMinecraftModpack } from './minecraft-modpacks-plan.js';
import { createMinecraftSourceStore } from './minecraft-sources.js';
import { createMinecraftModpackBridge, modpackActor } from './modpack-bridge.js';
import * as runtimeResolution from './modpack-runtime.js';
import { enqueueServerOperation } from './registry.js';
import type { ManagementRuntime } from './runtime.js';
import { minecraftManagementFixture } from './test-fixtures.js';

describe('Modpacks durable preparation and apply', () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeEach(async () => {
    database = await createTestDatabase();
  });
  afterEach(async () => {
    await database?.destroy();
  });

  async function fixture(logger?: ReturnType<typeof createLogger>) {
    const f = await minecraftManagementFixture(database.db, { interactive: true });
    const serverId = await f.server();
    const combinationId = randomUUID();
    await f.db
      .insertInto('minecraft_combinations')
      .values({
        id: combinationId,
        mapping_id: f.mappingId,
        identity_digest: '1'.repeat(64),
        mapping_digest: '2'.repeat(64),
        combination: '{}',
        resolved_runtime: '{}',
        binding: '{}',
      })
      .execute();
    await f.db
      .insertInto('minecraft_server_profiles')
      .values({
        server_id: serverId,
        combination_id: combinationId,
        configuration: '{}',
        installed: true,
      })
      .execute();
    const target = {
      minecraftVersion: '1.21.1',
      loader: 'fabric' as const,
      loaderVersion: '0.16.10',
    };
    const prepared: PreparedMinecraftModpack = {
      pack: {
        project: {
          provider: 'modrinth',
          id: 'pack',
          name: 'Pack',
          summary: '',
          websiteUrl: 'https://example.test/pack',
          authors: [],
        },
        version: {
          id: 'v1',
          projectId: 'pack',
          name: 'First',
          version: '1.0',
          minecraftVersions: ['1.21.1'],
          loaders: ['fabric'],
          channel: 'release',
          available: true,
          source: 'modrinth-index',
        },
      },
      target,
      stagingKey: '/private/staged',
      blockers: [],
      files: [{ path: 'mods/example.jar', size: 20, sha256: 'a'.repeat(64) }],
    };
    const observation = {
      combinationId,
      mappingId: f.mappingId,
      entries: [],
      worldRoots: ['world'],
      protectedPaths: ['server.jar'],
      replacePaths: [],
    };
    const calls: string[] = [];
    const scope = {
      preflightPublication: vi.fn(async () => {}),
      inspect: vi.fn(async () => observation),
      stop: vi.fn(async () => {
        calls.push('stop');
      }),
      backup: vi.fn(async () => {
        calls.push('backup');
        return 'verified-backup';
      }),
      configureRuntime: vi.fn(async () => {
        calls.push('runtime');
      }),
      assertPreparedRuntime: vi.fn(async () => {}),
      assertRuntimeResumable: vi.fn(async () => {}),
      assertPublicationResumable: vi.fn(async () => {}),
      resumePublication: vi.fn(async () => {
        calls.push('resume-publication');
      }),
      publish: vi.fn(async () => {
        calls.push('publish');
      }),
      verify: vi.fn(async () => {
        calls.push('verify');
        return prepared.files.map((file) => ({ ...file, modifiedAt: '2026-01-01T00:00:00Z' }));
      }),
    };
    const hooks: MinecraftModpackHooks = {
      wake: vi.fn(),
      authorize: vi.fn(async () => {}),
      prepare: vi.fn(async () => structuredClone(prepared)),
      inspect: vi.fn(async () => observation),
      resolveRuntime: vi.fn(async () => ({ combinationId, mappingId: f.mappingId, target })),
      withServerLock: async (_row, work) => work(scope),
      recover: vi.fn(async () => ({ state: 'unknown' as const })),
      cleanup: vi.fn(async () => {}),
    };
    const service = createMinecraftModpacksService({ db: database.db, hooks, logger });
    const selection = {
      provider: 'modrinth',
      projectId: 'pack',
      versionId: 'v1',
      mode: 'install',
      idempotencyKey: randomUUID(),
    };
    const prepare = () => service.prepare(f.context, serverId, selection);
    async function ready() {
      const queued = await prepare();
      const operationId = queued.operation?.id as string;
      await service.process(operationId);
      const operation = (await service.snapshot(f.context, serverId)).operation;
      if (!operation) throw new Error('Expected operation');
      return operation;
    }
    async function apply() {
      const operation = await ready();
      const request = {
        operationId: operation.id,
        planDigest: operation.planDigest,
        confirm: true,
        backupBefore: true,
        expectedDeletePaths: operation.deletePaths,
        idempotencyKey: randomUUID(),
      };
      await service.apply(f.context, serverId, request);
      return { operationId: operation.id, request };
    }
    return {
      ...f,
      serverId,
      combinationId,
      prepared,
      observation,
      scope,
      hooks,
      calls,
      service,
      selection,
      prepare,
      ready,
      apply,
    };
  }

  it('pages the four file groups from the reviewed plan and rejects a stale digest', async () => {
    const f = await fixture();
    const files = ['new', 'old', 'local'].map((name) => ({
      path: `mods/${name}.jar`,
      size: 12,
      sha256: 'b'.repeat(64),
    }));
    f.prepared.files = files;
    f.hooks.inspect = async () => ({
      ...f.observation,
      entries: ['mods/old.jar', 'mods/local.jar', 'mods/deleted.jar'].map((path) => ({
        path,
        kind: 'file' as const,
        size: 5,
        modifiedAt: '2026-01-01T00:00:00Z',
      })),
      replacePaths: ['mods/deleted.jar'],
    });
    const { operation } = await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      mode: 'replace',
      fileDecisions: { 'mods/local.jar': 'keep-local' },
    });
    if (!operation) throw new Error('missing operation');
    await f.service.process(operation.id);
    const digest = (await f.service.snapshot(f.context, f.serverId)).operation?.planDigest;
    if (!digest) throw new Error('missing plan');
    for (const [group, path] of [
      ['added', 'mods/new.jar'],
      ['replaced', 'mods/old.jar'],
      ['removed', 'mods/deleted.jar'],
      ['preserved', 'mods/local.jar'],
    ] as const) {
      expect(
        await f.service.reviewFiles(f.context, f.serverId, operation.id, {
          group,
          digest,
          offset: 0,
        }),
      ).toEqual({
        counts: { added: 1, replaced: 1, removed: 1, preserved: 1 },
        paths: [path],
      });
    }
    expect(
      (
        await f.service.reviewFiles(f.context, f.serverId, operation.id, {
          group: 'added',
          digest,
          offset: 100,
        })
      ).paths,
    ).toEqual([]);
    await expect(
      f.service.reviewFiles(f.context, f.serverId, operation.id, {
        group: 'added',
        digest: '0'.repeat(64),
        offset: 0,
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('returns constant-size polling data and pages the exact confirmed deletion plan for older records', async () => {
    const f = await fixture();
    const n = 4096;
    f.prepared.files = Array.from({ length: n }, (_, i) => ({
      path: `mods/${String(i).padStart(5, '0')}.jar`,
      size: 20,
      sha256: 'a'.repeat(64),
    }));
    const op = await f.ready();
    const old = await f.db
      .selectFrom('minecraft_modpack_operations')
      .select(['prepared', 'plan'])
      .where('id', '=', op.id)
      .executeTakeFirstOrThrow();
    const remove = Array.from(
      { length: n },
      (_, i) => `mods/old-${String(i).padStart(5, '0')}.jar`,
    );
    const plan = { ...(old.plan as object), remove };
    const digest = modpackDigest({ prepared: old.prepared, plan });
    await f.db
      .updateTable('minecraft_modpack_operations')
      .set({ plan: JSON.stringify(plan), plan_digest: digest })
      .where('id', '=', op.id)
      .execute();
    await f.db.deleteFrom('minecraft_modpack_reviews').where('operation_id', '=', op.id).execute();
    const service = createMinecraftModpacksService({
      db: f.db,
      hooks: f.hooks,
      compactStatus: true,
    });
    const read = () => service.snapshot(f.context, f.serverId);
    const page = () =>
      service.reviewFiles(f.context, f.serverId, op.id, {
        digest,
        group: 'deletions',
        offset: 3951,
      });
    const status = await read();
    expect(status.operation?.changes).toMatchObject({ write: n, remove: n, bytes: 20 * n });
    expect(status.operation?.reviewCounts).toEqual({
      added: n,
      replaced: 0,
      preserved: 0,
      removed: n,
    });
    expect(status.operation).not.toHaveProperty('deletePaths');
    expect(Buffer.byteLength(JSON.stringify(status))).toBeLessThan(3000);
    expect((await page()).paths).toEqual(remove.slice(3951, 4051));
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.deletePaths).toEqual(
      remove,
    );
    const request = {
      operationId: op.id,
      planDigest: digest,
      confirm: true,
      backupBefore: false,
      idempotencyKey: randomUUID(),
    };
    await expect(
      service.apply(f.context, f.serverId, { ...request, expectedDeleteCount: n - 1 }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      service.apply(f.context, f.serverId, {
        ...request,
        expectedDeleteCount: n,
        planDigest: '0'.repeat(64),
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    // A stale publication that retains the same count and stored digest still needs
    // to match the exact file plan the user reviewed before it can be enqueued.
    const changed = { ...plan, remove: ['another-path', ...remove.slice(1)] };
    const persistPlan = (value: typeof plan) =>
      f.db
        .updateTable('minecraft_modpack_operations')
        .set({ plan: JSON.stringify(value) })
        .where('id', '=', op.id)
        .execute();
    await persistPlan(changed);
    await expect(
      service.apply(f.context, f.serverId, { ...request, expectedDeleteCount: n }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await persistPlan(plan);
    const applied = await service.apply(f.context, f.serverId, {
      ...request,
      expectedDeleteCount: n,
    });
    expect(applied.operation?.state).toBe('apply_queued');
    expect(applied.operation).not.toHaveProperty('deletePaths');
  });

  it('previews a sealed server upload and persists its source receipt after explicit apply', async () => {
    const f = await fixture();
    const root = `./mountdata/test-assets/import-modpack-${randomUUID()}`;
    const env = {
      NH_MINECRAFT_SOURCE_ROOT: root,
      NH_MINECRAFT_CONTENT_ROOT: `${root}/stage`,
      NH_MINECRAFT_SOURCE_FREE_BYTES: '0',
      NH_MINECRAFT_SOURCE_FREE_PERCENT: '0',
    };
    const zip = new ZipFile();
    zip.addBuffer(
      Buffer.from(
        JSON.stringify({
          formatVersion: 1,
          components: [
            { uid: 'net.minecraft', version: '1.21.1' },
            { uid: 'net.fabricmc.fabric-loader', version: '0.16.10' },
          ],
        }),
      ),
      'mmc-pack.json',
    );
    zip.addBuffer(Buffer.from('enabled=true'), '.minecraft/config/pack.toml');
    zip.addBuffer(Buffer.from('client'), '.minecraft/options.txt');
    zip.end();
    const chunks: Buffer[] = [];
    for await (const chunk of zip.outputStream) chunks.push(Buffer.from(chunk));
    const bytes = Buffer.concat(chunks);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const sourceStore = createMinecraftSourceStore(f.db, f.context, env);
    const target = vi.spyOn(runtimeResolution, 'resolveModpackRuntime').mockResolvedValue({
      combinationId: f.combinationId,
      mappingId: f.mappingId,
      target: f.prepared.target,
    });
    const runtime = {
      lifecycle: {},
      adapter: f.adapter,
      fileReadScope: (_actor: unknown, _id: string, work: (files: unknown) => unknown) =>
        work({ list: async () => [] }),
    } as unknown as ManagementRuntime;
    const bridge = createMinecraftModpackBridge({ db: f.db, env, runtime });
    try {
      const input = { kind: 'modpack', bytes: bytes.length, sha256, idempotencyKey: randomUUID() };
      const unbound = await sourceStore.reserveUpload(input);
      const source = await sourceStore.reserveUpload({
        ...input,
        idempotencyKey: randomUUID(),
        serverId: f.serverId,
      });
      const selection = {
        ...f.selection,
        provider: 'upload',
        projectId: source.id,
        versionId: sha256,
      };
      await expect(bridge.prepare(f.context, f.serverId, selection)).rejects.toThrow('not_found');
      await sourceStore.upload(source.id, new Blob([new Uint8Array(bytes)]).stream(), bytes.length);
      await expect(
        bridge.prepare(f.context, f.serverId, { ...selection, projectId: unbound.id }),
      ).rejects.toThrow('not_found');
      await expect(
        bridge.prepare(f.context, f.serverId, { ...selection, versionId: '0'.repeat(64) }),
      ).rejects.toThrow('not_found');
      await expect(
        bridge.prepare(f.context, f.serverId, { ...selection, install: {} }),
      ).rejects.toThrow('validation_failed');
      const queued = await bridge.prepare(f.context, f.serverId, selection);
      const id = queued.operation?.id;
      if (!id) throw new Error('missing queued operation');
      await bridge.process(id);
      const ready = (await f.service.snapshot(f.context, f.serverId)).operation;
      expect(ready).toMatchObject({
        state: 'ready',
        changes: { write: 1, remove: 0 },
        pack: {
          project: { provider: 'upload', id: source.id },
          imported: {
            format: 'launcher-instance',
            excludedFiles: 1,
            excludedPaths: ['options.txt'],
          },
        },
        target: f.prepared.target,
      });
      expect(f.calls).toEqual([]);
      f.observation.protectedPaths.push('libraries', 'versions');
      f.observation.worldRoots = [];
      f.prepared.files = [
        {
          path: 'config/pack.toml',
          size: 12,
          sha256: createHash('sha256').update('enabled=true').digest('hex'),
        },
      ];
      await f.service.apply(f.context, f.serverId, {
        operationId: id,
        planDigest: ready?.planDigest,
        confirm: true,
        backupBefore: false,
        idempotencyKey: randomUUID(),
      });
      await f.service.process(id);
      expect((await bridge.snapshot(f.context, f.serverId)).installed?.pack).toEqual(ready?.pack);
      expect(f.scope.publish).toHaveBeenCalledOnce();
      expect(f.scope.backup).not.toHaveBeenCalled();
    } finally {
      target.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  });
  it('reads only the latest operation and keeps file manifests out of polling results', async () => {
    const f = await fixture();
    const first = await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      idempotencyKey: randomUUID(),
    });
    if (!first.operation) throw new Error('Expected a queued operation');
    await f.service.cancel(f.context, f.serverId, first.operation.id);
    f.prepared.files = Array.from({ length: 500 }, (_, index) => ({
      path: `mods/publication-file-${index}.jar`,
      size: 1200,
      sha256: 'a'.repeat(64),
    }));
    const latest = await f.ready();
    await f.db
      .insertInto('minecraft_modpack_receipts')
      .values({
        server_id: f.serverId,
        operation_id: latest.id,
        receipt: JSON.stringify({
          pack: f.prepared.pack,
          target: f.prepared.target,
          files: f.prepared.files,
        }),
      })
      .execute();
    const reads: Record<string, unknown>[] = [];
    const db = f.db.withPlugin({
      transformQuery: ({ node }) => node,
      transformResult: async ({ result }) => {
        reads.push(...result.rows.filter((row) => 'phase' in row || 'operation_id' in row));
        return result;
      },
    });
    const snapshot = await createMinecraftModpacksService({ db, hooks: f.hooks }).snapshot(
      f.context,
      f.serverId,
    );
    expect(snapshot.operation).toMatchObject({
      id: latest.id,
      changes: { write: 500, remove: 0, preserve: 0, bytes: 600_000 },
    });
    expect(snapshot.installed?.operationId).toBe(latest.id);
    expect(reads.filter((row) => 'phase' in row)).toHaveLength(1);
    expect(JSON.stringify(reads)).not.toContain('publication-file-');
  });

  it('requires Worlds delete for Modpacks reset and rechecks it at apply, recovery and worker authorization', async () => {
    const f = await fixture();
    const peer = await minecraftManagementFixture(f.db, { interactive: true });
    const keys = ['game.minecraft.modpacks.read', 'game.minecraft.modpacks.write'];
    const grant = async (reset: boolean) =>
      f.db
        .insertInto('server_subusers')
        .values({
          server_id: f.serverId,
          user_id: peer.context.subjectUserId,
          created_by: f.context.actorUserId,
          permission_keys: JSON.stringify(
            reset ? [...keys, 'game.minecraft.worlds.read', 'game.minecraft.worlds.delete'] : keys,
          ),
        })
        .onConflict((c) =>
          c.columns(['server_id', 'user_id']).doUpdateSet({
            permission_keys: JSON.stringify(
              reset
                ? [...keys, 'game.minecraft.worlds.read', 'game.minecraft.worlds.delete']
                : keys,
            ),
          }),
        )
        .execute();
    const selection = { ...f.selection, mode: 'replace', worldPolicy: 'reset' };
    await grant(false);
    await expect(f.service.prepare(peer.context, f.serverId, selection)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await grant(true);
    const queued = await f.service.prepare(peer.context, f.serverId, selection);
    const id = queued.operation?.id;
    if (!id) throw new Error('Missing reset operation');
    await f.service.process(id);
    const snapshot = await f.service.snapshot(peer.context, f.serverId);
    const operation = snapshot.operation;
    if (!operation) throw new Error('Missing prepared operation');
    const row = await f.db
      .selectFrom('minecraft_modpack_operations')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    await modpackActor(f.db, row, false, {});
    await grant(false);
    await expect(modpackActor(f.db, row, false, {})).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      f.service.apply(peer.context, f.serverId, {
        operationId: id,
        planDigest: operation.planDigest,
        confirm: true,
        backupBefore: false,
        expectedDeletePaths: operation.deletePaths,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await f.db
      .updateTable('minecraft_modpack_operations')
      .set({ state: 'uncertain' })
      .where('id', '=', id)
      .execute();
    await expect(f.service.recover(peer.context, f.serverId, id)).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(f.calls).toEqual([]);
  });

  it('emits bounded debug worker phases without private selection data', async () => {
    const records: LogRecord[] = [];
    const f = await fixture(createLogger((record) => records.push(record), { level: 'debug' }));
    const operation = await f.ready();
    expect(operation.state).toBe('ready');
    const record = records.find((entry) => entry.event === 'servers.modpack_worker_timing');
    expect(record?.data).toMatchObject({
      operationId: operation.id,
      serverId: f.serverId,
      mode: 'preparing',
      stages: {
        authorize: { count: expect.any(Number) },
        inventory: { count: 1 },
        resolveRuntime: { count: 1 },
        plan: { count: 1 },
      },
    });
    expect(JSON.stringify(records)).not.toContain('example.test');
  });

  it('does not let a failing debug sink change preparation', async () => {
    const f = await fixture(
      createLogger(
        () => {
          throw new Error('sink failed');
        },
        { level: 'debug' },
      ),
    );
    expect((await f.ready()).state).toBe('ready');
  });

  it('keeps an explicitly reviewed catalog plan offline until Apply, even with world reset and backup selected', async () => {
    const f = await fixture();
    f.hooks.inspect = async () => ({
      ...f.observation,
      entries: [
        { path: 'world', kind: 'directory' as const, size: 0, modifiedAt: '2026-01-01T00:00:00Z' },
      ],
    });
    const { operation } = await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      worldPolicy: 'reset',
      review: { backupBefore: true },
    });
    if (!operation) throw new Error('Missing review');
    await f.service.process(operation.id);
    const ready = (await f.service.snapshot(f.context, f.serverId)).operation;
    expect(ready).toMatchObject({
      id: operation.id,
      state: 'ready',
      deletePaths: ['world'],
      selection: { review: { backupBefore: true } },
    });
    expect(f.calls).toEqual([]);
  });
  it('checks update conflicts before stopping the server or taking a backup', async () => {
    const f = await fixture();
    const path = 'config/ftbquests/quests/chapters/welcome.snbt';
    f.prepared.files = [{ path, size: 20, sha256: 'a'.repeat(64) }];
    const { operationId } = await f.apply();
    await f.service.process(operationId);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('applied');
    f.calls.length = 0;
    f.prepared.pack.version.id = 'v2';
    f.prepared.files = [{ path, size: 30, sha256: 'c'.repeat(64) }];
    f.hooks.inspect = async () => ({
      ...f.observation,
      entries: [{ path, kind: 'file', size: 19 }],
    });
    vi.mocked(f.hooks.prepare).mockImplementation(async (input) => {
      if (input.runtimeReady) f.calls.push('early-runtime');
      return f.prepared;
    });
    const queued = await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      mode: 'update',
      versionId: 'v2',
      install: { backupBefore: true },
      idempotencyKey: randomUUID(),
    });
    if (!queued.operation) throw new Error('Expected update');
    await f.service.process(queued.operation.id);
    expect((await f.service.snapshot(f.context, f.serverId)).operation).toMatchObject({
      state: 'blocked',
      blockers: [{ path, reason: 'modified-file' }],
    });
    expect(f.calls).toEqual([]);
  });
  it('durably installs without a browser apply request and defaults to no backup', async () => {
    const f = await fixture();
    const queued = await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      install: {},
    });
    if (!queued.operation) throw new Error('Expected operation');
    const id = queued.operation.id;
    expect(await f.service.process(id)).toBe('continue');
    const prepared = await f.service.snapshot(f.context, f.serverId);
    expect(prepared.operation?.state).toBe('apply_queued');
    expect(f.calls).toEqual([]);
    const row = await f.db
      .selectFrom('minecraft_modpack_operations')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(row.apply_actor_user_id).toBe(row.actor_user_id);
    expect(row.apply_request).toMatchObject({ planDigest: row.plan_digest, backupBefore: false });
    await f.service.process(id);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('applied');
    expect(f.calls).not.toContain('backup');
    const count = f.calls.length;
    await f.service.process(id);
    expect(f.calls).toHaveLength(count);
  });

  it.each([true, false])(
    'overlaps downloads but defers provider file access until installation ends (preparation reads: %s)',
    async (readsProperties) => {
      const f = await fixture();
      const runtimeStarted = Promise.withResolvers<void>();
      const releaseRuntime = Promise.withResolvers<void>();
      const downloaded = Promise.withResolvers<void>();
      let installing = false;
      const providerFileAccess = (phase: string) => {
        // AuthenticateServerAccess rejects file APIs even for an otherwise authorized
        // caller while Pterodactyl still marks the server as installing.
        if (installing) throw new DomainError('integration_unavailable');
        f.calls.push(phase);
      };
      f.scope.configureRuntime.mockImplementation(async () => {
        f.calls.push('runtime');
        installing = true;
        runtimeStarted.resolve();
        await releaseRuntime.promise;
        installing = false;
      });
      const stagePublication = vi.fn(async () => providerFileAccess('stage'));
      f.hooks.withServerLock = async (_row, work) => work({ ...f.scope, stagePublication });
      vi.mocked(f.hooks.inspect).mockImplementation(async () => {
        providerFileAccess('inventory');
        return f.observation;
      });
      vi.mocked(f.hooks.prepare).mockImplementation(async (input) => {
        await input.runtimeReady?.({
          combinationId: f.combinationId,
          mappingId: f.mappingId,
          target: f.prepared.target,
        });
        await runtimeStarted.promise;
        await input.progress('downloading', null);
        f.calls.push('download-complete');
        downloaded.resolve();
        if (readsProperties) {
          await input.beforeInventory?.();
          providerFileAccess('properties');
        }
        return f.prepared;
      });
      const queued = await f.service.prepare(f.context, f.serverId, {
        ...f.selection,
        install: { backupBefore: true },
      });
      if (!queued.operation) throw new Error('Expected operation');
      const id = queued.operation.id;
      const processing = f.service.process(id);
      try {
        await downloaded.promise;
        await vi.waitFor(async () => {
          expect((await f.service.snapshot(f.context, f.serverId)).operation?.phase).toBe(
            'runtime',
          );
        });
        expect((await f.service.snapshot(f.context, f.serverId)).operation?.canCancel).toBe(false);
        await expect(f.service.cancel(f.context, f.serverId, id)).rejects.toMatchObject({
          code: 'operation_busy',
        });
        expect(f.calls).toEqual(['stop', 'backup', 'runtime', 'download-complete']);
        expect(f.hooks.inspect).not.toHaveBeenCalled();
        expect(stagePublication).not.toHaveBeenCalled();
        expect(f.scope.publish).not.toHaveBeenCalled();
      } finally {
        releaseRuntime.resolve();
        await processing;
      }
      expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('applied');
      expect(f.calls).toEqual([
        'stop',
        'backup',
        'runtime',
        'download-complete',
        ...(readsProperties ? ['properties'] : []),
        'inventory',
        'stage',
        'publish',
        'verify',
      ]);
      expect(f.scope.stop).toHaveBeenCalledTimes(1);
      expect(f.scope.configureRuntime).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['stopping', 'backup'] as const)(
    'reports the pending %s phase when downloads finish before runtime installation',
    async (phase) => {
      const f = await fixture();
      const phaseStarted = Promise.withResolvers<void>();
      const releasePhase = Promise.withResolvers<void>();
      const downloaded = Promise.withResolvers<void>();
      const wait = async () => {
        phaseStarted.resolve();
        await releasePhase.promise;
      };
      if (phase === 'stopping') f.scope.stop.mockImplementation(wait);
      else
        f.scope.backup.mockImplementation(async () => {
          await wait();
          return 'verified-backup';
        });
      vi.mocked(f.hooks.prepare).mockImplementation(async (input) => {
        await input.runtimeReady?.({
          combinationId: f.combinationId,
          mappingId: f.mappingId,
          target: f.prepared.target,
        });
        await phaseStarted.promise;
        await input.progress('downloading', null);
        downloaded.resolve();
        await input.beforeInventory?.();
        return f.prepared;
      });
      const queued = await f.service.prepare(f.context, f.serverId, {
        ...f.selection,
        install: { backupBefore: true },
      });
      if (!queued.operation) throw new Error('Expected operation');
      const processing = f.service.process(queued.operation.id);
      try {
        await downloaded.promise;
        await vi.waitFor(async () => {
          expect((await f.service.snapshot(f.context, f.serverId)).operation?.phase).toBe(phase);
        });
        expect(f.scope.configureRuntime).not.toHaveBeenCalled();
      } finally {
        releasePhase.resolve();
        await processing;
      }
      expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('applied');
    },
  );

  it('releases the lock and preserves uncertainty if the installer fails at the file access barrier', async () => {
    const f = await fixture();
    const waitingForFiles = Promise.withResolvers<void>();
    const failInstaller = Promise.withResolvers<void>();
    let locked = false;
    f.scope.configureRuntime.mockImplementation(async () => {
      await failInstaller.promise;
      throw new DomainError('integration_unavailable');
    });
    const stagePublication = vi.fn(async () => {});
    f.hooks.withServerLock = async (_row, work) => {
      locked = true;
      try {
        return await work({ ...f.scope, stagePublication });
      } finally {
        locked = false;
      }
    };
    vi.mocked(f.hooks.prepare).mockImplementation(async (input) => {
      await input.runtimeReady?.({
        combinationId: f.combinationId,
        mappingId: f.mappingId,
        target: f.prepared.target,
      });
      waitingForFiles.resolve();
      await input.beforeInventory?.();
      return f.prepared;
    });
    const queued = await f.service.prepare(f.context, f.serverId, { ...f.selection, install: {} });
    if (!queued.operation) throw new Error('Expected operation');
    const processing = f.service.process(queued.operation.id);
    await waitingForFiles.promise;
    expect(locked).toBe(true);
    failInstaller.resolve();
    await processing;
    expect(locked).toBe(false);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
    expect(f.hooks.inspect).not.toHaveBeenCalled();
    expect(stagePublication).not.toHaveBeenCalled();
    expect(f.scope.publish).not.toHaveBeenCalled();
    expect(f.hooks.cleanup).not.toHaveBeenCalled();
  });

  it('retains early runtime on a download failure and resumes without reinstalling or repeating backup', async () => {
    const f = await fixture();
    vi.mocked(f.hooks.prepare).mockImplementation(async (input) => {
      await input.runtimeReady?.({
        combinationId: f.combinationId,
        mappingId: f.mappingId,
        target: f.prepared.target,
      });
      await vi.waitFor(async () => {
        const row = await f.db
          .selectFrom('minecraft_modpack_operations')
          .select('runtime_preparation')
          .where('id', '=', input.operation.id)
          .executeTakeFirstOrThrow();
        expect(row.runtime_preparation).toMatchObject({ state: 'ready' });
      });
      throw new DomainError('integration_unavailable');
    });
    const queued = await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      install: { backupBefore: true },
    });
    if (!queued.operation) throw new Error('Expected operation');
    const id = queued.operation.id;
    await f.service.process(id);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
    expect(f.hooks.cleanup).not.toHaveBeenCalled();
    expect(f.scope.publish).not.toHaveBeenCalled();
    await f.service.recover(f.context, f.serverId, id);
    vi.mocked(f.hooks.prepare).mockImplementation(async (input) => {
      await input.runtimeReady?.({
        combinationId: f.combinationId,
        mappingId: f.mappingId,
        target: f.prepared.target,
      });
      return f.prepared;
    });
    await f.service.process(id);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('applied');
    expect(f.scope.configureRuntime).toHaveBeenCalledTimes(1);
    expect(f.scope.stop).toHaveBeenCalledTimes(1);
    expect(f.scope.backup).toHaveBeenCalledTimes(1);
    expect(f.scope.assertPreparedRuntime).toHaveBeenCalledTimes(1);
  });

  it('resumes an interrupted early hidden stage without another stop, backup or installer', async () => {
    const f = await fixture();
    let operationId = '';
    f.scope.configureRuntime.mockImplementation(async () => {
      f.calls.push('runtime');
      await f.db
        .updateTable('minecraft_modpack_operations')
        .set({ runtime_transition: JSON.stringify({ state: 'verified' }) })
        .where('id', '=', operationId)
        .execute();
    });
    const stagePublication = vi.fn(async () => {
      await f.db
        .updateTable('minecraft_modpack_operations')
        .set({
          publication: JSON.stringify({ state: 'staged', batches: [], rollbackCreated: false }),
        })
        .where('id', '=', operationId)
        .execute();
      throw new DomainError('integration_unavailable');
    });
    f.hooks.withServerLock = async (_row, work) => work({ ...f.scope, stagePublication });
    vi.mocked(f.hooks.prepare).mockImplementation(async (input) => {
      await input.runtimeReady?.({
        combinationId: f.combinationId,
        mappingId: f.mappingId,
        target: f.prepared.target,
      });
      return f.prepared;
    });
    const queued = await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      install: { backupBefore: true },
    });
    if (!queued.operation) throw new Error('Expected operation');
    operationId = queued.operation.id;
    await f.service.process(operationId);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
    expect(f.scope.publish).not.toHaveBeenCalled();
    f.hooks.recover = vi.fn(async () => ({ state: 'resume-publication' as const }));
    await f.service.recover(f.context, f.serverId, operationId);
    await f.service.process(operationId);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('applied');
    expect(f.scope.assertPublicationResumable).toHaveBeenCalledTimes(1);
    expect(f.scope.resumePublication).toHaveBeenCalledTimes(1);
    expect(f.scope.configureRuntime).toHaveBeenCalledTimes(1);
    expect(f.scope.stop).toHaveBeenCalledTimes(1);
    expect(f.scope.backup).toHaveBeenCalledTimes(1);
    expect(stagePublication).toHaveBeenCalledTimes(1);
  });

  it('retains an actionable conflict after early runtime and explicitly abandons without publishing', async () => {
    const f = await fixture();
    vi.mocked(f.hooks.inspect).mockResolvedValue({
      ...f.observation,
      entries: [{ path: 'mods/example.jar', kind: 'file', size: 9 }],
    });
    vi.mocked(f.hooks.prepare).mockImplementation(async (input) => {
      await input.runtimeReady?.({
        combinationId: f.combinationId,
        mappingId: f.mappingId,
        target: f.prepared.target,
      });
      return f.prepared;
    });
    const queued = await f.service.prepare(f.context, f.serverId, { ...f.selection, install: {} });
    if (!queued.operation) throw new Error('Expected operation');
    await f.service.process(queued.operation.id);
    const snapshot = await f.service.snapshot(f.context, f.serverId);
    expect(snapshot.operation).toMatchObject({
      state: 'uncertain',
      canCancel: true,
      cancellationEffect: 'runtime-retained',
      blockers: [{ reason: 'conflict', path: 'mods/example.jar' }],
    });
    expect(snapshot.operation?.pack?.project.id).toBe('pack');
    expect(f.scope.publish).not.toHaveBeenCalled();
    await f.service.cancel(f.context, f.serverId, queued.operation.id);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('cancelled');
    expect(f.hooks.cleanup).toHaveBeenCalled();
  });

  it('allows cancellation if early host initialization failed before any server effect', async () => {
    const f = await fixture();
    f.hooks.withServerLock = async () => {
      throw new DomainError('operation_busy');
    };
    vi.mocked(f.hooks.prepare).mockImplementation(async (input) => {
      await input.runtimeReady?.({
        combinationId: f.combinationId,
        mappingId: f.mappingId,
        target: f.prepared.target,
      });
      return f.prepared;
    });
    const queued = await f.service.prepare(f.context, f.serverId, { ...f.selection, install: {} });
    if (!queued.operation) throw new Error('Expected operation');
    await f.service.process(queued.operation.id);
    const snapshot = await f.service.snapshot(f.context, f.serverId);
    expect(snapshot.operation).toMatchObject({ state: 'uncertain', canCancel: true });
    expect(snapshot.operation?.cancellationEffect).toBeUndefined();
    expect(f.calls).toEqual([]);
    await f.service.cancel(f.context, f.serverId, queued.operation.id);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('cancelled');
  });

  it('fences automatic Install while queued and preparing but leaves review-only preparation independent', async () => {
    const f = await fixture();
    const queued = await f.service.prepare(f.context, f.serverId, { ...f.selection, install: {} });
    if (!queued.operation) throw new Error('Expected operation');
    await expect(
      enqueueServerOperation(f.db, f.context, f.serverId, {
        action: 'start',
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'operation_busy' });
    await f.db
      .updateTable('minecraft_modpack_operations')
      .set({ state: 'preparing' })
      .where('id', '=', queued.operation.id)
      .execute();
    await expect(
      enqueueServerOperation(f.db, f.context, f.serverId, {
        action: 'start',
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'operation_busy' });
    await f.service.cancel(f.context, f.serverId, queued.operation.id);
    await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      idempotencyKey: randomUUID(),
    });
    await expect(
      enqueueServerOperation(f.db, f.context, f.serverId, {
        action: 'start',
        idempotencyKey: randomUUID(),
      }),
    ).resolves.toBeTruthy();
  });

  it('rechecks current authority before an automatically queued apply', async () => {
    const f = await fixture();
    const queued = await f.service.prepare(f.context, f.serverId, { ...f.selection, install: {} });
    if (!queued.operation) throw new Error('Expected operation');
    await f.service.process(queued.operation.id);
    vi.mocked(f.hooks.authorize).mockRejectedValue(new DomainError('forbidden'));
    await f.service.process(queued.operation.id);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('failed');
    expect(f.calls).toEqual([]);
  });

  it('does not autoapply an Install intent when runtime resolution is blocked', async () => {
    const f = await fixture();
    vi.mocked(f.hooks.resolveRuntime).mockResolvedValue(null);
    const queued = await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      install: { backupBefore: false },
    });
    if (!queued.operation) throw new Error('Expected operation');
    await f.service.process(queued.operation.id);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('blocked');
    expect(f.calls).toEqual([]);
  });

  it('prepares without game effects, binds a durable manifest, and replays selection idempotently', async () => {
    const f = await fixture();
    const first = await f.prepare();
    expect(f.hooks.prepare).not.toHaveBeenCalled();
    expect(await f.service.pending()).toEqual([first.operation?.id]);
    expect((await f.prepare()).operation?.id).toBe(first.operation?.id);
    const privateRow = await f.db
      .selectFrom('minecraft_modpack_operations')
      .selectAll()
      .where('id', '=', first.operation?.id as string)
      .executeTakeFirstOrThrow();
    expect(privateRow.actor_session_id).toBe(f.context[authSessionId]);
    await f.service.process(first.operation?.id as string);
    const snapshot = await f.service.snapshot(f.context, f.serverId);
    expect(snapshot.operation?.state).toBe('ready');
    expect(snapshot.operation?.changes?.write).toBe(1);
    expect(JSON.stringify(snapshot)).not.toContain('/private/staged');
    expect(f.calls).toEqual([]);
    await expect(
      f.service.prepare(f.context, f.serverId, { ...f.selection, versionId: 'different' }),
    ).rejects.toThrow('conflict');
  });
  it('prioritizes queued work over repeatedly deferred private staging cleanup', async () => {
    const f = await fixture();
    const old = await f.ready();
    await f.db
      .updateTable('minecraft_modpack_operations')
      .set({
        state: 'failed',
        held_bytes: '50',
        staging_root: '/private/old',
        updated_at: new Date(Date.now() - 60000),
      })
      .where('id', '=', old.id)
      .execute();
    const next = await f.service.prepare(f.context, f.serverId, {
      ...f.selection,
      idempotencyKey: randomUUID(),
    });
    expect(await f.service.pending(1)).toEqual([next.operation?.id]);
  });
  it('refuses apply admission while a generic operation owns the server', async () => {
    const f = await fixture();
    const operation = await f.ready();
    await enqueueServerOperation(f.db, f.context, f.serverId, {
      action: 'stop',
      idempotencyKey: randomUUID(),
    });
    await expect(
      f.service.apply(f.context, f.serverId, {
        operationId: operation.id,
        planDigest: operation.planDigest,
        confirm: true,
        backupBefore: true,
        expectedDeletePaths: operation.deletePaths,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'operation_busy' });
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('ready');
    expect(f.calls).toEqual([]);
  });
  it('fences generic admission immediately after apply is queued', async () => {
    const f = await fixture();
    await f.apply();
    await expect(
      enqueueServerOperation(f.db, f.context, f.serverId, {
        action: 'stop',
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'operation_busy' });
    expect(f.calls).toEqual([]);
  });
  it('rejects archive capacity before stopping, backup, or runtime installation', async () => {
    const f = await fixture();
    f.hooks.resolveRuntime = vi.fn(async () => ({
      combinationId: randomUUID(),
      mappingId: f.mappingId,
      target: f.prepared.target,
    }));
    f.scope.preflightPublication.mockRejectedValue(new DomainError('validation_failed', 413));
    const { operationId } = await f.apply();
    await f.service.process(operationId);
    expect(f.scope.preflightPublication).toHaveBeenCalledTimes(1);
    expect(f.calls).toEqual([]);
    const row = await f.db
      .selectFrom('minecraft_modpack_operations')
      .selectAll()
      .where('id', '=', operationId)
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({ state: 'failed', error: 'validation_failed', journal: [] });
    expect(f.hooks.cleanup).toHaveBeenCalled();
  });
  it('applies once in stop/backup/publication/verification order and persists observed receipt', async () => {
    const f = await fixture();
    const { operationId, request } = await f.apply();
    await f.service.process(operationId);
    expect(f.calls).toEqual(['stop', 'backup', 'publish', 'verify']);
    const snapshot = await f.service.snapshot(f.context, f.serverId);
    expect(snapshot.operation?.state).toBe('applied');
    expect(snapshot.installed?.pack.version.id).toBe('v1');
    expect(snapshot.operation?.backupId).toBe('verified-backup');
    await f.service.apply(f.context, f.serverId, request);
    await f.service.process(operationId);
    expect(f.scope.publish).toHaveBeenCalledTimes(1);
    const row = await f.db
      .selectFrom('minecraft_modpack_receipts')
      .selectAll()
      .where('server_id', '=', f.serverId)
      .executeTakeFirstOrThrow();
    expect(row.receipt).toMatchObject({ files: [{ modifiedAt: '2026-01-01T00:00:00Z' }] });
  });
  it('prevents a second preparation while ready and accepts explicit cancellation', async () => {
    const f = await fixture();
    const operation = await f.ready();
    await expect(
      f.service.prepare(f.context, f.serverId, { ...f.selection, idempotencyKey: randomUUID() }),
    ).rejects.toThrow('operation_busy');
    await f.service.cancel(f.context, f.serverId, operation.id);
    expect(
      (
        await f.service.prepare(f.context, f.serverId, {
          ...f.selection,
          idempotencyKey: randomUUID(),
        })
      ).operation?.state,
    ).toBe('queued');
  });
  it('keeps partial publication uncertain and never blindly replays it', async () => {
    const f = await fixture();
    f.scope.publish.mockImplementation(async () => {
      throw new Error('connection lost after first rename');
    });
    const { operationId } = await f.apply();
    await f.service.process(operationId);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
    expect((await f.service.snapshot(f.context, f.serverId)).installed).toBeNull();
    await f.service.process(operationId);
    await f.service.recover(f.context, f.serverId, operationId);
    expect(f.scope.publish).toHaveBeenCalledTimes(1);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
  });
  it('recovers only after complete read-only publication proof', async () => {
    const f = await fixture();
    f.scope.verify.mockResolvedValueOnce(null as never);
    const { operationId } = await f.apply();
    await f.service.process(operationId);
    f.hooks.recover = vi.fn(async () => ({ state: 'applied' as const, files: f.prepared.files }));
    const result = await f.service.recover(f.context, f.serverId, operationId);
    expect(result.operation?.state).toBe('applied');
    expect(f.scope.publish).toHaveBeenCalledTimes(1);
  });
  it('marks expired applying leases uncertain before any further effects', async () => {
    const f = await fixture();
    const { operationId } = await f.apply();
    await f.db
      .updateTable('minecraft_modpack_operations')
      .set({ state: 'applying', lease_token: randomUUID(), lease_until: new Date(0) })
      .where('id', '=', operationId)
      .execute();
    await f.service.process(operationId);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
    expect(f.calls).toEqual([]);
  });
  it.each([false, true])(
    'resumes the same staged runtime operation without repeating stop or backup=%s',
    async (backupBefore) => {
      const f = await fixture();
      const target = {
        combinationId: randomUUID(),
        mappingId: randomUUID(),
        target: f.prepared.target,
      };
      f.hooks.resolveRuntime = vi.fn(async () => target);
      const ready = await f.ready();
      const request = {
        operationId: ready.id,
        planDigest: ready.planDigest,
        confirm: true,
        backupBefore,
        expectedDeletePaths: ready.deletePaths,
        idempotencyKey: randomUUID(),
      };
      await f.service.apply(f.context, f.serverId, request);
      f.scope.configureRuntime.mockImplementationOnce(async () => {
        f.calls.push('runtime');
        await f.db
          .updateTable('minecraft_modpack_operations')
          .set({ runtime_transition: JSON.stringify({ state: 'startup-dispatched' }) })
          .where('id', '=', ready.id)
          .execute();
        throw new Error('Interrupted startup confirmation');
      });
      await f.service.process(ready.id);
      expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
      await f.db
        .deleteFrom('session')
        .where('id', '=', f.context[authSessionId] as string)
        .execute();
      f.hooks.recover = vi.fn(async () => ({ state: 'resume-runtime' as const }));
      const recovered = await f.service.recover(f.owner, f.serverId, ready.id);
      expect(recovered.operation).toMatchObject({ id: ready.id, state: 'apply_queued' });
      const row = await f.db
        .selectFrom('minecraft_modpack_operations')
        .selectAll()
        .where('id', '=', ready.id)
        .executeTakeFirstOrThrow();
      expect(row.apply_actor_user_id).toBe(f.owner.actorUserId);
      expect(row.apply_actor_session_id).toBe(f.owner[authSessionId]);
      expect(row.apply_request).toEqual(request);
      expect(row.prepared).toEqual(f.prepared);
      expect(await f.service.pending()).toContain(ready.id);
      f.scope.inspect.mockResolvedValue({
        ...f.observation,
        combinationId: target.combinationId,
        mappingId: target.mappingId,
      });
      await f.service.process(ready.id);
      expect((await f.service.snapshot(f.owner, f.serverId)).operation?.state).toBe('applied');
      expect(f.calls).toEqual([
        'stop',
        ...(backupBefore ? ['backup'] : []),
        'runtime',
        'runtime',
        'publish',
        'verify',
      ]);
      expect(f.hooks.prepare).toHaveBeenCalledTimes(1);
      expect(f.scope.assertRuntimeResumable).toHaveBeenCalledTimes(1);
      expect(f.hooks.authorize).toHaveBeenLastCalledWith(
        expect.objectContaining({ apply_actor_user_id: f.owner.actorUserId }),
        true,
      );
      expect(f.scope.stop).toHaveBeenCalledTimes(1);
      expect(f.scope.backup).toHaveBeenCalledTimes(backupBefore ? 1 : 0);
      const final = await f.db
        .selectFrom('minecraft_modpack_operations')
        .select('journal')
        .where('id', '=', ready.id)
        .executeTakeFirstOrThrow();
      expect(
        (final.journal as { phase: string; state: string }[]).filter(
          (entry) => entry.phase === 'runtime' && entry.state === 'dispatched',
        ),
      ).toHaveLength(1);
    },
  );
  it.each([false, true])(
    'resumes publication without repeating completed runtime or prior effects, backup=%s',
    async (backupBefore) => {
      const f = await fixture();
      const target = {
        combinationId: randomUUID(),
        mappingId: randomUUID(),
        target: f.prepared.target,
      };
      f.hooks.resolveRuntime = vi.fn(async () => target);
      const ready = await f.ready();
      const request = {
        operationId: ready.id,
        planDigest: ready.planDigest,
        confirm: true,
        backupBefore,
        expectedDeletePaths: ready.deletePaths,
        idempotencyKey: randomUUID(),
      };
      await f.service.apply(f.context, f.serverId, request);
      f.scope.configureRuntime.mockImplementationOnce(async () => {
        f.calls.push('runtime');
        await f.db
          .updateTable('minecraft_modpack_operations')
          .set({ runtime_transition: JSON.stringify({ state: 'verified' }) })
          .where('id', '=', ready.id)
          .execute();
      });
      f.scope.publish.mockImplementationOnce(async () => {
        f.calls.push('publish');
        await f.db
          .updateTable('minecraft_modpack_operations')
          .set({
            publication: JSON.stringify({ state: 'staging', batches: [], rollbackCreated: false }),
          })
          .where('id', '=', ready.id)
          .execute();
        throw new Error('Archive receipt uncertain');
      });
      await f.service.process(ready.id);
      expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
      await f.db
        .deleteFrom('session')
        .where('id', '=', f.context[authSessionId] as string)
        .execute();
      f.hooks.recover = vi.fn(async () => ({ state: 'resume-publication' as const }));
      const recovered = await f.service.recover(f.owner, f.serverId, ready.id);
      expect(recovered.operation).toMatchObject({ id: ready.id, state: 'apply_queued' });
      expect(f.scope.resumePublication).not.toHaveBeenCalled();
      f.scope.inspect.mockResolvedValue({
        ...f.observation,
        combinationId: target.combinationId,
        mappingId: target.mappingId,
      });
      await f.service.process(ready.id);
      expect((await f.service.snapshot(f.owner, f.serverId)).operation?.state).toBe('applied');
      expect(f.calls).toEqual([
        'stop',
        ...(backupBefore ? ['backup'] : []),
        'runtime',
        'publish',
        'resume-publication',
        'verify',
      ]);
      expect(f.hooks.prepare).toHaveBeenCalledTimes(1);
      expect(f.scope.configureRuntime).toHaveBeenCalledTimes(1);
      expect(f.scope.assertPublicationResumable).toHaveBeenCalledTimes(1);
      expect(f.scope.stop).toHaveBeenCalledTimes(1);
      const row = await f.db
        .selectFrom('minecraft_modpack_operations')
        .selectAll()
        .where('id', '=', ready.id)
        .executeTakeFirstOrThrow();
      expect(row.apply_request).toEqual(request);
      expect(row.apply_actor_user_id).toBe(f.owner.actorUserId);
      expect(
        (row.journal as { phase: string; state: string }[]).filter(
          (entry) => entry.phase === 'publishing' && entry.state === 'dispatched',
        ),
      ).toHaveLength(1);
    },
  );

  it.each(['installer', 'batch', 'rollback', 'prefix', 'files', 'proof'] as const)(
    'keeps publication recovery uncertain after %s changes',
    async (reason) => {
      const f = await fixture();
      f.hooks.resolveRuntime = vi.fn(async () => ({
        combinationId: randomUUID(),
        mappingId: randomUUID(),
        target: f.prepared.target,
      }));
      const { operationId } = await f.apply();
      f.scope.configureRuntime.mockImplementationOnce(async () => {
        await f.db
          .updateTable('minecraft_modpack_operations')
          .set({ runtime_transition: JSON.stringify({ state: 'verified' }) })
          .where('id', '=', operationId)
          .execute();
      });
      f.scope.publish.mockImplementationOnce(async () => {
        await f.db
          .updateTable('minecraft_modpack_operations')
          .set({
            publication: JSON.stringify({ state: 'staging', batches: [], rollbackCreated: false }),
          })
          .where('id', '=', operationId)
          .execute();
        throw new Error('Interrupted publication');
      });
      await f.service.process(operationId);
      f.hooks.recover = vi.fn(async () => ({ state: 'resume-publication' as const }));
      if (['installer', 'batch', 'rollback', 'prefix'].includes(reason)) {
        await f.db
          .updateTable('minecraft_modpack_operations')
          .set(
            reason === 'installer'
              ? { runtime_transition: JSON.stringify({ state: 'installation-dispatched' }) }
              : reason === 'prefix'
                ? { journal: '[]' }
                : {
                    publication: JSON.stringify({
                      state: 'staging',
                      batches: reason === 'batch' ? [{}] : [],
                      rollbackCreated: reason === 'rollback',
                    }),
                  },
          )
          .where('id', '=', operationId)
          .execute();
        await expect(f.service.recover(f.context, f.serverId, operationId)).rejects.toMatchObject({
          code: 'operation_uncertain',
        });
      } else {
        await f.service.recover(f.context, f.serverId, operationId);
        if (reason === 'proof')
          f.scope.assertPublicationResumable.mockRejectedValueOnce(new Error('Proof changed'));
        else
          f.scope.inspect.mockResolvedValue({
            ...f.observation,
            entries: [{ path: 'mods/example.jar', kind: 'file', size: 1 }],
          } as never);
        await f.service.process(operationId);
      }
      expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
      expect(f.scope.resumePublication).not.toHaveBeenCalled();
      expect(f.scope.configureRuntime).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['installer', 'publication', 'backup', 'files', 'proof'] as const)(
    'keeps recovery uncertain when %s makes continuation unsafe',
    async (reason) => {
      const f = await fixture();
      f.hooks.resolveRuntime = vi.fn(async () => ({
        combinationId: randomUUID(),
        mappingId: f.mappingId,
        target: f.prepared.target,
      }));
      const { operationId } = await f.apply();
      f.scope.configureRuntime.mockImplementationOnce(async () => {
        await f.db
          .updateTable('minecraft_modpack_operations')
          .set({
            runtime_transition: JSON.stringify({ state: 'startup-dispatched' }),
          })
          .where('id', '=', operationId)
          .execute();
        throw new Error('Interrupted');
      });
      await f.service.process(operationId);
      f.hooks.recover = vi.fn(async () => ({ state: 'resume-runtime' as const }));
      if (['installer', 'publication', 'backup'].includes(reason)) {
        await f.db
          .updateTable('minecraft_modpack_operations')
          .set(
            reason === 'installer'
              ? { runtime_transition: JSON.stringify({ state: 'installation-dispatched' }) }
              : reason === 'publication'
                ? { publication: JSON.stringify({ dispatched: true }) }
                : { backup_id: null },
          )
          .where('id', '=', operationId)
          .execute();
        await expect(f.service.recover(f.context, f.serverId, operationId)).rejects.toMatchObject({
          code: 'operation_uncertain',
        });
      } else {
        await f.service.recover(f.context, f.serverId, operationId);
        if (reason === 'files')
          f.scope.inspect.mockResolvedValue({
            ...f.observation,
            entries: [{ path: 'mods/example.jar', kind: 'file' as never, size: 1 }],
          } as never);
        else f.scope.assertRuntimeResumable.mockRejectedValue(new Error('Provider changed'));
        await f.service.process(operationId);
      }
      expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
      expect(f.hooks.prepare).toHaveBeenCalledTimes(1);
      expect(f.scope.configureRuntime).toHaveBeenCalledTimes(1);
      expect(f.scope.publish).not.toHaveBeenCalled();
      expect(f.scope.stop).toHaveBeenCalledTimes(1);
    },
  );
  it('rejects a stale inventory after confirmed stop before any publication', async () => {
    const f = await fixture();
    const { operationId } = await f.apply();
    f.scope.inspect.mockResolvedValue({ ...f.observation, combinationId: randomUUID() });
    await f.service.process(operationId);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('failed');
    expect(f.calls).toEqual(['stop', 'backup']);
  });
  it('rejects tampered prepared bytes even if the apply request retained the approved digest', async () => {
    const f = await fixture();
    const { operationId } = await f.apply();
    await f.db
      .updateTable('minecraft_modpack_operations')
      .set({ prepared: JSON.stringify({ ...f.prepared, stagingKey: '/other-stage' }) })
      .where('id', '=', operationId)
      .execute();
    await f.service.process(operationId);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('failed');
    expect(f.calls).toEqual([]);
  });
  it('blocks unsupported loader mappings without publication', async () => {
    const f = await fixture();
    f.hooks.resolveRuntime = vi.fn(async () => null);
    const operation = await f.ready();
    expect(operation.state).toBe('blocked');
    expect(operation.blockers).toContainEqual({ reason: 'runtime' });
    expect(f.calls).toEqual([]);
  });
  it('retains reservation after failed cleanup and releases it only when cleanup succeeds', async () => {
    const f = await fixture();
    f.hooks.prepare = vi.fn(async ({ reservation }) => {
      await reservation({
        physicalHostId: f.hostId,
        bytes: 50,
        stagingRoot: '/private/owned-stage',
      });
      throw new Error('download failed');
    });
    f.hooks.cleanup = vi.fn(async () => {
      throw new Error('disk unavailable');
    });
    const queued = await f.prepare();
    await f.service.process(queued.operation?.id as string);
    let row = await f.db
      .selectFrom('minecraft_modpack_operations')
      .selectAll()
      .where('id', '=', queued.operation?.id as string)
      .executeTakeFirstOrThrow();
    expect(row.held_bytes).toBe('50');
    expect(await f.service.pending()).toEqual([row.id]);
    f.hooks.cleanup = vi.fn(async () => {});
    await f.service.process(row.id);
    row = await f.db
      .selectFrom('minecraft_modpack_operations')
      .selectAll()
      .where('id', '=', row.id)
      .executeTakeFirstOrThrow();
    expect(row.held_bytes).toBe('0');
    expect(modpackDigest(row.selection)).toHaveLength(64);
  });
  it('serializes competing workers and cancels preparation before any game effect', async () => {
    const f = await fixture();
    const started = Promise.withResolvers<void>();
    const proceed = Promise.withResolvers<void>();
    f.hooks.prepare = vi.fn(async ({ progress }) => {
      started.resolve();
      await proceed.promise;
      await progress('inspecting', null);
      return f.prepared;
    });
    const queued = await f.prepare();
    const id = queued.operation?.id as string;
    const worker = f.service.process(id);
    await started.promise;
    await f.service.process(id);
    await f.service.cancel(f.context, f.serverId, id);
    proceed.resolve();
    await worker;
    expect(f.hooks.prepare).toHaveBeenCalledTimes(1);
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('cancelled');
    expect(f.calls).toEqual([]);
  });
  it('journals restoration only after verified files and clears restart requirement on confirmed restoration', async () => {
    const f = await fixture();
    let locked = false;
    f.hooks.withServerLock = async (_row, work) => {
      locked = true;
      try {
        return await work(f.scope);
      } finally {
        locked = false;
      }
    };
    f.hooks.restoreRunningState = async (row) => {
      expect(locked).toBe(false);
      expect(row.state).toBe('applied');
      expect(row.apply_actor_session_id).toBe(f.context[authSessionId]);
      f.calls.push('restore');
      return true;
    };
    const { operationId } = await f.apply();
    await f.service.process(operationId);
    expect(f.calls).toEqual(['stop', 'backup', 'publish', 'verify', 'restore']);
    const snapshot = await f.service.snapshot(f.context, f.serverId);
    expect(snapshot.operation?.state).toBe('applied');
    expect(snapshot.operation?.restartRequired).toBe(false);
  });
  it('does not restore a running state when publication proof is incomplete', async () => {
    const f = await fixture();
    const restore = vi.fn(async () => true);
    f.scope.verify.mockResolvedValue([]);
    f.hooks.restoreRunningState = restore;
    const { operationId } = await f.apply();
    await f.service.process(operationId);
    expect(restore).not.toHaveBeenCalled();
    expect((await f.service.snapshot(f.context, f.serverId)).operation?.state).toBe('uncertain');
  });
  it('retains an applied receipt and a restart requirement when ordinary start admission fails', async () => {
    const f = await fixture();
    f.hooks.restoreRunningState = async () => {
      throw new Error('Admission refused');
    };
    const { operationId } = await f.apply();
    await f.service.process(operationId);
    const snapshot = await f.service.snapshot(f.context, f.serverId);
    expect(snapshot.installed?.operationId).toBe(operationId);
    expect(snapshot.operation).toMatchObject({
      state: 'applied',
      restartRequired: true,
      error: 'integration_unavailable',
    });
    await f.service.process(operationId);
    expect(f.scope.publish).toHaveBeenCalledTimes(1);
  });
});
