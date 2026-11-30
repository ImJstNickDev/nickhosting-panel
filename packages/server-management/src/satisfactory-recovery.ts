import { DomainError } from '@nickhosting/core';
import {
  backupPresetIgnored,
  type FilemanEntry,
  type FilemanReadService,
} from '@nickhosting/game-sdk';
import { backupIgnoredSchema } from '@nickhosting/pterodactyl-adapter';
import {
  satisfactoryBackupGroups,
  satisfactoryBackupPresets,
} from '../../../games/satisfactory/src/backup-presets.js';
import { isSatisfactoryServerSettings } from '../../../games/satisfactory/src/fileman.js';
import { satisfactoryModLockSchema } from '../../../games/satisfactory/src/mods-model.js';
import {
  type RecoveryGroup,
  satisfactoryRecoverySchema,
} from '../../../games/satisfactory/src/recovery.js';
import { satisfactorySaveDirectory } from '../../../games/satisfactory/src/world-paths.js';
import { createFilemanReadService } from './fileman-read.js';
import type { GameLifecycleContext } from './lifecycle.js';
import { readSatisfactoryGameBuild } from './satisfactory-mod-manager.js';

type List = FilemanReadService['listMany'];
const lockPath = 'FactoryGame/Mods/nick_hosting-lock.json';
export function satisfactoryRecoveryGroup(path: string): RecoveryGroup {
  for (const [id, roots] of Object.entries(satisfactoryBackupGroups))
    if (roots.some((root) => path.startsWith(`${root}/`))) return id as RecoveryGroup;
  return path.startsWith(`${satisfactorySaveDirectory}/`) &&
    isSatisfactoryServerSettings(path.slice(satisfactorySaveDirectory.length + 1))
    ? 'settings'
    : 'other';
}
/** Uses fresh provider metadata. Each shared ancestor is inspected once; only selected trees are descended. */
export async function inspectSatisfactoryBackupTrees(
  paths: readonly string[],
  list: List,
  includeNativeSettings = false,
) {
  const cache = new Map<string, readonly FilemanEntry[]>();
  let entries = 0;
  async function listings(paths: readonly string[]) {
    const missing = paths.filter((path) => !cache.has(path));
    if (cache.size + missing.length > 2048) throw new DomainError('validation_failed', 413);
    if (missing.length) {
      const results = await list(missing);
      if (results.length !== missing.length) throw new DomainError('integration_unavailable');
      for (const [index, result] of results.entries()) {
        if (result.directory !== missing[index] || 'error' in result)
          throw new DomainError('integration_unavailable');
        entries += result.files.length;
        if (entries > 100_000) throw new DomainError('validation_failed', 413);
        cache.set(result.directory, result.files);
      }
    }
    return paths.map((path) => cache.get(path) ?? []);
  }
  async function exists(path: string) {
    let parent = '';
    for (const name of path.split('/')) {
      const [parentFiles] = await listings([parent]);
      const matches = (parentFiles ?? []).filter(
        (entry) => entry.name.toLowerCase() === name.toLowerCase(),
      );
      if (!matches.length) return false;
      const item = matches[0];
      if (matches.length !== 1 || item?.name !== name || item.kind !== 'directory')
        throw new DomainError('conflict');
      parent = parent ? `${parent}/${name}` : name;
    }
    return true;
  }
  const groups = new Map<RecoveryGroup, { id: RecoveryGroup; files: number; bytes: number }>();
  function record(id: RecoveryGroup, size: number) {
    const group = groups.get(id) ?? { id, files: 0, bytes: 0 };
    group.files++;
    group.bytes += size;
    if (!Number.isSafeInteger(size) || size < 0 || !Number.isSafeInteger(group.bytes))
      throw new DomainError('validation_failed', 413);
    groups.set(id, group);
  }
  const nativeSettings: string[] = [];
  if (includeNativeSettings && (await exists(satisfactorySaveDirectory))) {
    const [files] = await listings([satisfactorySaveDirectory]);
    const names = new Set<string>();
    for (const entry of files ?? []) {
      if (!isSatisfactoryServerSettings(entry.name)) continue;
      if (entry.kind !== 'file' || names.has(entry.name.toLowerCase()))
        throw new DomainError('conflict');
      if (nativeSettings.length >= 32 || entry.name.length > 64)
        throw new DomainError('validation_failed', 413);
      nativeSettings.push(entry.name);
      names.add(entry.name.toLowerCase());
      record('settings', entry.size);
    }
    nativeSettings.sort();
  }
  let lock: { size: number } | undefined;
  const queue: string[] = [];
  for (const path of paths) if (await exists(path)) queue.push(path);
  const batchSize = 16;
  for (let offset = 0; offset < queue.length; ) {
    const paths = queue.slice(offset, offset + batchSize);
    offset += paths.length;
    const batches = await listings(paths);
    for (const [index, files] of batches.entries()) {
      const parent = paths[index];
      const seen = new Set<string>();
      for (const entry of files) {
        if (
          !entry.name ||
          /[\\/\p{C}]/u.test(entry.name) ||
          entry.name === '.' ||
          entry.name === '..' ||
          entry.kind === 'symlink' ||
          seen.has(entry.name.toLowerCase())
        )
          throw new DomainError('conflict');
        seen.add(entry.name.toLowerCase());
        const path = `${parent}/${entry.name}`;
        if (entry.kind === 'directory') {
          if (path.split('/').length > 64) throw new DomainError('validation_failed', 413);
          queue.push(path);
          continue;
        }
        record(satisfactoryRecoveryGroup(path), entry.size);
        if (path === lockPath) lock = { size: entry.size };
      }
    }
  }
  return {
    groups: [...groups.values()].sort((a, b) => a.id.localeCompare(b.id)),
    lock,
    exists,
    nativeSettings,
  };
}

export function recoveryPresetRules(paths: readonly string[], nativeSettings: readonly string[]) {
  const base = backupPresetIgnored(paths);
  if (!nativeSettings.length) return base;
  if (nativeSettings.some((name) => !isSatisfactoryServerSettings(name)))
    throw new DomainError('validation_failed');
  // The settings preset already admits the Saved/ ancestor for its Config tree.
  // An explicit root and exact leaf keep world files and similarly named siblings excluded.
  const root = `/${satisfactorySaveDirectory}`;
  return backupIgnoredSchema.parse(
    [
      base,
      `!${root}/`,
      `${root}/*`,
      ...nativeSettings.flatMap((name) => [`!${root}/${name}`, `${root}/${name}/*`]),
    ].join('\n'),
  );
}

export async function prepareSatisfactoryRecoveryPoint(context: GameLifecycleContext) {
  const plan = context.operation().plan;
  const id = (plan.backupOptions as { preset?: unknown } | undefined)?.preset;
  if (!id || plan.satisfactoryCheckpoint) return;
  const preset = satisfactoryBackupPresets.find((item) => item.id === id);
  if (!preset) throw new DomainError('configuration_invalid');
  const identifier = context.server.pterodactyl_identifier;
  if (!identifier) throw new DomainError('integration_unavailable');
  await context.authorize();
  await context.assertStopped();
  const files =
    context.fileman?.readScope?.() ??
    createFilemanReadService({
      adapter: context.adapter,
      identifier,
      authorize: context.authorize,
    });
  let recheckAt = Date.now() + 1000;
  const inspected = await inspectSatisfactoryBackupTrees(
    preset.paths,
    async (paths) => {
      if (Date.now() >= recheckAt) {
        recheckAt = Date.now() + 1000;
        await context.authorize();
      }
      return files.listMany(paths);
    },
    id === 'settings',
  );
  if (!inspected.groups.length) throw new DomainError('validation_failed');
  const build = (await inspected.exists('Engine/Binaries/Linux'))
    ? await readSatisfactoryGameBuild(context.adapter, identifier).catch((error) => {
        if (error instanceof SyntaxError) return null;
        throw error;
      })
    : null;
  let lockedMods: null | { reference: string; version: string }[] = null;
  if (inspected.lock && inspected.lock.size <= 1024 * 1024) {
    await context.authorize();
    const raw = await context.adapter.readFile(identifier, lockPath, 1024 * 1024);
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.from(raw).toString('utf8'));
    } catch {
      /* External mod tools may use different lock formats. */
    }
    const lock = satisfactoryModLockSchema.safeParse(parsed);
    if (
      lock.success &&
      Object.keys(lock.data.mods).length <= 512 &&
      Object.entries(lock.data.mods).every(
        ([reference, mod]) => reference.length <= 128 && mod.version.length <= 256,
      )
    )
      lockedMods = Object.entries(lock.data.mods).map(([reference, mod]) => ({
        reference,
        version: mod.version,
      }));
  }
  const mods = preset.paths.includes('FactoryGame/Mods')
    ? await context.db
        .selectFrom('satisfactory_mod_states')
        .select(['active_profile_id', 'revision'])
        .where('server_id', '=', context.server.id)
        .executeTakeFirst()
    : undefined;
  const point = satisfactoryRecoverySchema.parse({
    version: 1,
    preset: id,
    observedAt: new Date().toISOString(),
    gameBuild: build,
    groups: inspected.groups,
    lockedMods,
    modProfileId: mods?.active_profile_id ?? null,
    modRevision: mods?.revision ?? null,
  });
  await context.authorize();
  await context.assertStopped();
  await context.update({
    plan: {
      ...context.operation().plan,
      ...(inspected.nativeSettings.length
        ? {
            backupOptions: {
              ...(plan.backupOptions as Record<string, unknown>),
              ignored: recoveryPresetRules(preset.paths, inspected.nativeSettings),
            },
          }
        : {}),
      satisfactoryCheckpoint: point,
    },
  });
}
