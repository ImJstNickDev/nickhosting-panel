import { DomainError } from '@nickhosting/core';
import {
  type SatisfactoryModLock,
  type SatisfactoryModSelection,
  satisfiesSatisfactoryModVersion,
} from '../../../games/satisfactory/src/mods.js';
import {
  latestSatisfactoryModVersion,
  satisfactoryModVersions,
} from '../../../games/satisfactory/src/mods-catalog.js';

export async function satisfactoryAvailableUpdates(
  selection: SatisfactoryModSelection,
  lock: SatisfactoryModLock,
  build: number,
  signal: AbortSignal,
) {
  const items: { reference: string; currentVersion: string; version: string }[] = [];
  let cursor = 0;
  try {
    await Promise.all(
      Array.from({ length: Math.min(4, selection.length) }, async () => {
        while (cursor < selection.length) {
          signal.throwIfAborted();
          const mod = selection[cursor++]!;
          const installed = lock.mods[mod.reference]?.version;
          if (!installed || mod.enabled === false) continue;
          const versions = await satisfactoryModVersions(mod.reference, signal, {
            gameBuild: build,
          });
          signal.throwIfAborted();
          const latest = latestSatisfactoryModVersion(versions);
          if (latest && satisfiesSatisfactoryModVersion(latest.version, `>${installed}`))
            items.push({
              reference: mod.reference,
              currentVersion: installed,
              version: latest.version,
            });
        }
      }),
    );
  } catch {
    throw new DomainError('integration_unavailable');
  }
  return items.sort((a, b) => a.reference.localeCompare(b.reference));
}
