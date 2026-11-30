import { DomainError } from '@nickhosting/core';
import type { DirectoryBatchResult } from '@nickhosting/pterodactyl-adapter';
import { satisfactoryBackupGroups } from '../../../games/satisfactory/src/backup-presets.js';
import { isSatisfactoryServerSettings } from '../../../games/satisfactory/src/fileman.js';
import { satisfactorySaveDirectory } from '../../../games/satisfactory/src/world-paths.js';

const roots = {
  saves: satisfactoryBackupGroups.worlds,
  blueprints: satisfactoryBackupGroups.blueprints,
  mods: satisfactoryBackupGroups.mods,
  configuration: satisfactoryBackupGroups.settings,
  logs: ['FactoryGame/Saved/Logs'],
  crashes: ['FactoryGame/Saved/Crashes'],
};
type Category = keyof typeof roots;
type Item = { path: string; category?: Category };
type Size = { files: number; bytes: number };
const entries = Object.entries(roots) as [Category, readonly string[]][];
const clean = (name: string) =>
  name.length > 0 && name !== '.' && name !== '..' && !/[\\/%\p{C}]/u.test(name);
export async function inspectGameStorage(
  list: (paths: string[], signal: AbortSignal) => Promise<DirectoryBatchResult[]>,
  signal: AbortSignal,
  limits = { directories: 1024, entries: 100000, timeMs: 20000 },
) {
  const sums = Object.fromEntries(
    entries.map(([category]) => [category, { files: 0, bytes: 0 }]),
  ) as Record<Category, Size>;
  const queue: Item[] = [{ path: '' }];
  const seen = new Set(['']);
  let directories = 0,
    filesVisited = 0,
    incomplete = false;
  const deadline = AbortSignal.timeout(limits.timeMs);
  const scanSignal = AbortSignal.any([deadline, signal]);
  while (
    queue.length &&
    directories < limits.directories &&
    filesVisited < limits.entries &&
    !deadline.aborted
  ) {
    signal.throwIfAborted();
    const nodes = queue.splice(0, Math.min(16, limits.directories - directories));
    let batch: DirectoryBatchResult[];
    try {
      batch = await list(
        nodes.map((n) => n.path),
        scanSignal,
      );
    } catch (failure) {
      signal.throwIfAborted();
      if (!deadline.aborted) throw failure;
      incomplete = true;
      break;
    }
    signal.throwIfAborted();
    if (batch.length !== nodes.length || batch.some((r, i) => r.directory !== nodes[i]?.path))
      throw new DomainError('integration_unavailable');
    directories += nodes.length;
    for (const [i, result] of batch.entries()) {
      const node = nodes[i];
      if (!node) throw new DomainError('integration_unavailable');
      if ('error' in result) {
        incomplete = true;
        continue;
      }
      for (const file of result.files) {
        if (filesVisited >= limits.entries) {
          incomplete = true;
          break;
        }
        filesVisited++;
        if (file.is_symlink) continue;
        if (!clean(file.name)) {
          if (node.category) incomplete = true;
          continue;
        }
        if (file.is_file) {
          const category =
            node.path === satisfactorySaveDirectory && isSatisfactoryServerSettings(file.name)
              ? 'configuration'
              : node.category;
          if (!category) continue;
          const sum = sums[category];
          if (
            !Number.isSafeInteger(file.size) ||
            file.size < 0 ||
            !Number.isSafeInteger(sum.bytes + file.size)
          ) {
            incomplete = true;
            continue;
          }
          sum.files++;
          sum.bytes += file.size;
          continue;
        }
        const path = node.path ? `${node.path}/${file.name}` : file.name;
        const category = node.category ?? entries.find(([, paths]) => paths.includes(path))?.[0];
        if (
          !category &&
          !entries.some(([, paths]) => paths.some((root) => root.startsWith(`${path}/`)))
        )
          continue;
        if (seen.has(path)) continue;
        if (seen.size >= limits.directories || new TextEncoder().encode(path).length > 4096) {
          incomplete = true;
          continue;
        }
        seen.add(path);
        queue.push({ path, category });
      }
    }
  }
  return {
    observedAt: new Date().toISOString(),
    categories: sums,
    directories,
    incomplete: incomplete || queue.length > 0 || deadline.aborted,
  };
}
