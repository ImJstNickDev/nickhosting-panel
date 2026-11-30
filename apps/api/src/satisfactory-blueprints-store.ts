import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import type { AuthContext } from '@nickhosting/core';
import { DomainError } from '@nickhosting/core';
import { recordAudit } from '@nickhosting/database';
import { isUploadNotDispatched, isUploadNotPublished } from '@nickhosting/pterodactyl-adapter';
import {
  assertServerStorageCapacity,
  getPlatformTransfers,
  getServerPermissionKeys,
  type ManagementRuntime,
  reserveUploadIngestion,
} from '@nickhosting/server-management';
import { sql } from 'kysely';
import {
  blueprintFileName,
  blueprintSessionDirectory,
} from '../../../games/satisfactory/src/blueprints.js';
import { createFileDirectoryPlan, fileDirectoryAncestors } from './file-directory-plan.js';
import { type BlueprintCommand, parseBlueprintCommand } from './satisfactory-blueprints-command.js';
import {
  type BlueprintFiles,
  type BlueprintJournal,
  blueprintCommandPaths,
  blueprintLogicalKeys,
  fingerprint,
  planBlueprintOperation,
  runBlueprintOperation,
} from './satisfactory-blueprints-mutations.js';
import type { ServerRouteOptions } from './servers.js';

type Access = Parameters<ManagementRuntime['access']>[3];
type Db = Parameters<Access>[1];
type Server = Parameters<Access>[3];
export async function assertBlueprintServer(db: Db, server: Server) {
  const mapping = await db
    .selectFrom('runtime_egg_mappings')
    .select('game_id')
    .where('id', '=', server.mapping_id)
    .executeTakeFirst();
  if (mapping?.game_id !== 'satisfactory') throw new DomainError('not_found');
}
export async function blueprintActions(
  db: Db,
  actor: AuthContext,
  server: Server,
  env: ServerRouteOptions['env'],
) {
  await assertBlueprintServer(db, server);
  const grants = await getServerPermissionKeys(db, actor, server);
  if (!grants.includes('files.read')) throw new DomainError('forbidden');
  const actions: BlueprintCommand['action'][] = [];
  if (
    grants.includes('files.write') &&
    (await getPlatformTransfers(db, actor, server.id, env)).upload.available
  ) {
    actions.push('copy');
    if (grants.includes('files.delete')) actions.push('rename');
  }
  if (grants.includes('files.delete')) actions.push('delete');
  return actions;
}

function actorScope(current: AuthContext, server: Server) {
  return fingerprint(
    JSON.stringify([
      current.actorUserId,
      current.subjectUserId,
      current.support?.id ?? null,
      server.pterodactyl_uuid,
      server.external_id,
      server.node_id,
    ]),
  );
}

export async function pendingBlueprintCommands(
  db: Db,
  current: AuthContext,
  server: Server,
  session: string,
) {
  await assertBlueprintServer(db, server);
  if (!blueprintSessionDirectory(session)) throw new DomainError('validation_failed');
  const grants = await getServerPermissionKeys(db, current, server);
  if (!grants.includes('files.read')) throw new DomainError('forbidden');
  const rows = await db
    .selectFrom('satisfactory_blueprint_operations')
    .select(['command', 'state'])
    .where('server_id', '=', server.id)
    .where('actor_scope', '=', actorScope(current, server))
    .where('state', 'in', ['running', 'reverting', 'committed'])
    .where(
      sql<boolean>`(command->>'session' = ${session} or command->>'destinationSession' = ${session})`,
    )
    .orderBy('updated_at', 'asc')
    .limit(50)
    .execute();
  return rows.flatMap((row) => {
    const command = parseBlueprintCommand(row.command);
    return (command.action === 'delete' || grants.includes('files.write')) &&
      (command.action === 'copy' || grants.includes('files.delete'))
      ? [{ command, state: row.state }]
      : [];
  });
}

export async function applyBlueprintCommand(
  service: ManagementRuntime,
  context: AuthContext,
  serverId: string,
  command: BlueprintCommand,
  env: ServerRouteOptions['env'],
) {
  const work: Access = async (id, db, current, server) => {
    await assertBlueprintServer(db, server);
    const authorize = async () => {
      await service.authorizeTransfer(current, serverId, false, db, undefined, server);
      if (command.action !== 'delete')
        await service.authorizeTransfer(current, serverId, true, db, undefined, server);
      if (command.action !== 'copy')
        await service.authorizeTransfer(
          current,
          serverId,
          true,
          db,
          undefined,
          server,
          command.action === 'delete',
          'files.delete',
        );
    };
    await authorize();
    const scope = actorScope(current, server);
    const binding = fingerprint(JSON.stringify([scope, command]));
    const receipt = () =>
      db
        .selectFrom('satisfactory_blueprint_operations')
        .selectAll()
        .where('server_id', '=', serverId)
        .where('operation_id', '=', command.operationId)
        .executeTakeFirst();
    const prior = await receipt();
    if (prior && prior.binding !== binding) throw new DomainError('conflict');
    if (prior?.state === 'completed') return;
    if (prior?.state === 'reverted') throw new DomainError('conflict');
    const list = async (directory: string) => {
      const directories = createFileDirectoryPlan({
        batch: (paths) => service.fileDirectoryBatch(id, server, paths),
        single: (path) => service.adapter.listFiles(id, path),
      });
      await directories.prime(fileDirectoryAncestors([directory]));
      let root = '';
      for (const component of directory.split('/').filter(Boolean)) {
        const matches = (await directories.list(root)).filter(
          (entry) => entry.name.toLowerCase() === component.toLowerCase(),
        );
        if (
          matches.length !== 1 ||
          matches[0]?.name !== component ||
          matches[0].is_file ||
          matches[0].is_symlink
        )
          throw new DomainError('conflict');
        root = [root, component].filter(Boolean).join('/');
      }
      return directories.list(directory);
    };
    const info = async (path: string) => {
      const matches = (await list(posix.dirname(path))).filter(
        (entry) => entry.name.toLowerCase() === posix.basename(path).toLowerCase(),
      );
      if (matches.length > 1 || (matches[0] && matches[0].name !== posix.basename(path)))
        throw new DomainError('conflict');
      return matches[0];
    };
    const sourceDir = blueprintSessionDirectory(command.session) as string;
    const targetDir =
      command.action === 'copy'
        ? (blueprintSessionDirectory(command.destinationSession) as string)
        : sourceDir;
    async function fileFingerprint(path: string, size: number) {
      await authorize();
      const entry = await info(path);
      if (!entry) return null;
      if (!entry.is_file || entry.is_symlink || entry.size !== size) return 'changed';
      const incoming = await service.adapter.downloadFile(id, path, { maxBytes: size, authorize });
      const reader = incoming.body.getReader(),
        hash = createHash('sha256');
      let bytes = 0;
      try {
        while (true) {
          const result = await reader.read();
          if (result.done) break;
          bytes += result.value.byteLength;
          if (bytes > size) throw new DomainError('conflict');
          hash.update(result.value);
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      if (bytes !== size) return 'changed';
      const latest = await info(path);
      return latest?.is_file &&
        !latest.is_symlink &&
        latest.modified_at === entry.modified_at &&
        latest.size === size
        ? hash.digest('hex')
        : 'changed';
    }
    const guard = async (paths: string[]) => {
      await authorize();
      await service.assertFileMutation(serverId, paths, db, {
        providerIdentifier: id,
        listFiles: list,
      });
    };
    const files: BlueprintFiles = {
      guard,
      fingerprint: fileFingerprint,
      async copy(source, stage, size, sha256, beforeSend) {
        await guard([stage]);
        const claim = await reserveUploadIngestion(db, current, serverId, size, env);
        let dispatched = false;
        try {
          const sourceFile = await info(source);
          if (!sourceFile?.is_file || sourceFile.is_symlink) throw new DomainError('conflict');
          const prepare = await service.adapter.prepareUpload(id, stage, {
            inheritModeFrom: sourceFile,
            readDirectory: async (dir) => {
              const entries = await list(dir || posix.dirname(stage));
              if (
                entries.some(
                  (entry) => entry.name.toLowerCase() === posix.basename(stage).toLowerCase(),
                )
              )
                throw new DomainError('file_exists');
              return entries;
            },
          });
          const input = await service.adapter.downloadFile(id, source, {
            maxBytes: size,
            authorize,
          });
          const hash = createHash('sha256');
          let bytes = 0;
          const body = input.body.pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>({
              transform(chunk, controller) {
                bytes += chunk.byteLength;
                if (bytes > size) throw new DomainError('conflict');
                hash.update(chunk);
                controller.enqueue(chunk);
              },
              flush() {
                if (bytes !== size || hash.digest('hex') !== sha256)
                  throw new DomainError('conflict');
              },
            }),
          );
          try {
            await beforeSend();
            dispatched = true;
            await prepare({ body, contentLength: size, maxBytes: size, authorize });
          } finally {
            if (!body.locked) await body.cancel().catch(() => {});
          }
          await claim.complete();
        } catch (error) {
          if (!dispatched || isUploadNotDispatched(error)) await claim.rejectBeforeDispatch();
          else if (isUploadNotPublished(error)) await claim.rejectBeforePublication();
          else if ((await fileFingerprint(stage, size).catch(() => null)) === sha256)
            await claim.complete();
          throw error;
        } finally {
          await claim.unlock();
        }
      },
      async move(from, to) {
        await service.adapter.renameFiles(id, '', [{ from, to }]);
      },
      async remove(path) {
        await service.adapter.deleteFiles(id, posix.dirname(path), [posix.basename(path)]);
      },
    };
    const keys = blueprintLogicalKeys(command);
    let journal: BlueprintJournal;
    const sourceNames = new Set(command.observed.map((o) => o.name));
    const expected = blueprintCommandPaths(command);
    const targetNames = new Set(
      expected.flatMap((row) => (row.target ? [posix.basename(row.target)] : [])),
    );
    const sourceStem = command.name;
    const targetStem = command.action === 'delete' ? '' : (command.destinationName ?? command.name);
    const matching = (name: string, stem: string) =>
      blueprintFileName(name)?.name.toLowerCase() === stem.toLowerCase();
    async function inspectSelection(initial: boolean, committed = false) {
      const source = await list(sourceDir),
        target =
          sourceDir === targetDir
            ? source
            : command.action === 'delete'
              ? []
              : await list(targetDir);
      for (const entry of source.filter((e) => matching(e.name, sourceStem))) {
        if (!sourceNames.has(entry.name) || entry.is_symlink || !entry.is_file)
          throw new DomainError('conflict');
      }
      if (initial)
        for (const original of command.observed) {
          const actual = source.find((e) => e.name === original.name);
          if (
            !actual ||
            actual.size !== original.size ||
            Date.parse(actual.modified_at) !== Date.parse(original.modified_at)
          )
            throw new DomainError('conflict');
        }
      if (command.action !== 'delete')
        for (const entry of target.filter((e) => matching(e.name, targetStem))) {
          if (initial || entry.is_symlink || !entry.is_file || !targetNames.has(entry.name))
            throw new DomainError('file_exists');
        }
      if (committed) {
        if (command.action !== 'copy' && source.some((e) => matching(e.name, sourceStem)))
          throw new DomainError('conflict');
        if (command.action !== 'delete')
          for (const member of journal.members)
            if (
              !member.target ||
              (await fileFingerprint(member.target, member.size)) !== member.sha256
            )
              throw new DomainError('conflict');
      }
    }
    const meta = {
      serverId,
      operationId: command.operationId,
      source: 'panel',
      action: command.action,
      root: sourceDir,
      count: command.observed.length,
      entries: expected.map((e) => ({ path: e.source, ...(e.target ? { target: e.target } : {}) })),
    };
    if (prior) {
      journal = prior.journal as BlueprintJournal;
    } else {
      const overlap = await db
        .selectFrom('satisfactory_blueprint_operations')
        .select('operation_id')
        .where('server_id', '=', serverId)
        .where('state', 'in', ['running', 'reverting', 'committed'])
        .where(sql<boolean>`(journal->'paths') ?| ${sql.val(keys)}::text[]`)
        .limit(1)
        .executeTakeFirst();
      if (overlap) throw new DomainError('operation_busy');
      await inspectSelection(true);
      if (command.action !== 'delete') {
        const transfer = await getPlatformTransfers(db, current, serverId, env);
        if (!transfer.upload.available) throw new DomainError('configuration_invalid', 409);
        if (command.observed.some((e) => e.size > (transfer.upload.providerMaxFileBytes ?? 0)))
          throw new DomainError('validation_failed', 413);
        assertServerStorageCapacity(
          server.limits.disk,
          (await service.fileDiskUsage(server, id)) +
            command.observed.reduce((sum, item) => sum + item.size, 0),
        );
      }
      journal = await planBlueprintOperation(command, files);
      await db.transaction().execute(async (tx) => {
        await tx
          .insertInto('satisfactory_blueprint_operations')
          .values({
            server_id: serverId,
            operation_id: command.operationId,
            actor_scope: scope,
            command: JSON.stringify(command),
            binding,
            journal: JSON.stringify(journal),
            state: journal.state,
          })
          .execute();
        await recordAudit(tx, current, 'server.files.requested', { ...meta, outcome: 'requested' });
      });
    }
    const save = async () => {
      await db.transaction().execute(async (tx) => {
        await tx
          .updateTable('satisfactory_blueprint_operations')
          .set({ journal: JSON.stringify(journal), state: journal.state, updated_at: new Date() })
          .where('server_id', '=', serverId)
          .where('operation_id', '=', command.operationId)
          .where('binding', '=', binding)
          .executeTakeFirstOrThrow();
        if (journal.state === 'completed')
          await recordAudit(tx, current, 'server.files.completed', {
            ...meta,
            outcome: 'succeeded',
            completed: meta.count,
          });
        if (journal.state === 'reverted')
          await recordAudit(tx, current, 'server.files.incomplete', {
            ...meta,
            outcome: 'failed',
            completed: 0,
          });
      });
    };
    await runBlueprintOperation(journal, command.action, files, save, (stage) =>
      inspectSelection(false, stage === 'committed'),
    );
  };
  if (command.action === 'delete') await service.cleanupAccess(context, serverId, work);
  else await service.fileMutationAccess(context, serverId, work);
}
