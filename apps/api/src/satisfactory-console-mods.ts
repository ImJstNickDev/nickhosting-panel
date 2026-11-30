import type { Database } from '@nickhosting/database';
import { gatewaySatisfactoryStateSchema } from '@nickhosting/game-sdk';
import type { MessageKey } from '@nickhosting/i18n';
import type { Kysely } from 'kysely';
import type { SatisfactoryConsoleModsAction } from '../../../games/satisfactory/src/console-commands.js';
import {
  satisfactoryModLockSchema,
  satisfactoryModSelectionSchema,
} from '../../../games/satisfactory/src/mods.js';
import { satisfactoryAvailableUpdates } from './satisfactory-mod-updates.js';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export async function satisfactoryConsoleMods(
  db: Kysely<Database>,
  serverId: string,
  action: SatisfactoryConsoleModsAction | undefined,
  page: number,
  t: Translate,
  signal: AbortSignal,
) {
  if (!action) return { text: t('gateway.satisfactory.console.modsUsage'), success: true };
  const state = await db
    .selectFrom('satisfactory_mod_states')
    .select(['lock', 'selection', 'external_mode', 'inventory_fingerprint'])
    .where('server_id', '=', serverId)
    .executeTakeFirst();
  if (!state || !state.inventory_fingerprint)
    return { text: t('gateway.satisfactory.console.modsEmpty'), success: true };
  const lock = satisfactoryModLockSchema.parse(state.lock);
  const all = Object.keys(lock.mods).sort();
  if (action === 'status')
    return {
      text: t('gateway.satisfactory.console.modsStatus', {
        count: all.length,
        mode: t(
          state.external_mode
            ? 'gateway.satisfactory.console.modsExternal'
            : 'gateway.satisfactory.console.modsManaged',
        ),
      }),
      success: true,
    };
  const selection = satisfactoryModSelectionSchema
    .parse(state.selection)
    .filter((item) => item.enabled !== false && lock.mods[item.reference])
    .sort((a, b) => a.reference.localeCompare(b.reference));
  const size = 12,
    pages = Math.max(1, Math.ceil((action === 'list' ? all.length : selection.length) / size)),
    offset = (page - 1) * size;
  if (page > pages)
    return { text: t('gateway.satisfactory.console.modsPageMissing', { pages }), success: false };
  const lines = [
    t(
      action === 'list'
        ? 'gateway.satisfactory.console.modsPage'
        : 'gateway.satisfactory.console.modsUpdates',
      { page, pages },
    ),
  ];
  if (action === 'list') {
    for (const ref of all.slice(offset, offset + size))
      lines.push(`${ref}  ${displayVersion(lock.mods[ref]!.version)}`);
  } else if (selection.length) {
    const row = await db
      .selectFrom('satisfactory_server_state')
      .select('snapshot')
      .where('server_id', '=', serverId)
      .executeTakeFirst();
    const snapshot = gatewaySatisfactoryStateSchema.safeParse(row?.snapshot);
    if (!snapshot.success || !snapshot.data.netCL)
      return { text: t('gateway.satisfactory.console.modsBuildUnknown'), success: false };
    try {
      const updates = await satisfactoryAvailableUpdates(
        selection.slice(offset, offset + size),
        lock,
        snapshot.data.netCL,
        signal,
      );
      for (const item of updates)
        lines.push(
          `${item.reference}  ${displayVersion(item.currentVersion)} → ${displayVersion(item.version)}`,
        );
    } catch {
      return { text: t('gateway.satisfactory.console.modsCatalogUnavailable'), success: false };
    }
  }
  if (action === 'updates' && lines.length === 1)
    lines.push(t('gateway.satisfactory.console.modsNoUpdates'));
  return { text: lines.join('\n'), success: true };
}

function displayVersion(value: string) {
  return value.replace(/[^\x20-\x7e]/g, ' ').slice(0, 80);
}
