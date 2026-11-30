import { DomainError, domainErrorCodes } from '@nickhosting/core';
import type { ServerFile } from '@nickhosting/pterodactyl-adapter';
import {
  authorizeServer,
  listPlatformActivity,
  type ManagementRuntime,
  type PlatformActivity,
} from '@nickhosting/server-management';
import type { Hono } from 'hono';
import { satisfactoryBackupGroups } from '../../../games/satisfactory/src/backup-presets.js';
import type { Variables } from './app.js';
import { inspectGameStorage } from './satisfactory-storage-diagnostics.js';
import type { ServerRouteOptions } from './servers.js';

const day = 24 * 60 * 60 * 1000;
const power = new Set(['start', 'restart', 'stop', 'kill']);
const stateNames = new Set(['succeeded', 'failed', 'partial', 'uncertain', 'dispatched']);
type Row = Pick<
  PlatformActivity,
  'kind' | 'action' | 'state' | 'createdAt' | 'updatedAt' | 'completedAt' | 'errorCode' | 'metadata'
>;
const outcomeTime = (item: Row) => (item.completedAt ?? item.updatedAt).getTime();
type ReportChange =
  | 'mods'
  | 'settings'
  | 'configurationFiles'
  | 'modFiles'
  | 'reinstall'
  | 'restore';

function changeKind(item: Row): ReportChange | undefined {
  if (item.kind === 'job') {
    if (item.action === 'satisfactory-content') return 'mods';
    if (item.action === 'configure') return 'settings';
    if (item.action === 'reinstall' || item.action === 'restore') return item.action;
    return;
  }
  if (
    item.action === 'satisfactory.options.updated' ||
    item.action === 'satisfactory.advanced-settings.updated'
  )
    return 'settings';
  const action = item.metadata.action;
  if (
    item.action === 'server.files.completed' &&
    !['edit', 'write', 'upload', 'create', 'delete', 'rename', 'move', 'extract', 'copy'].includes(
      String(action),
    )
  )
    return;
  if (
    ![
      'server.files.completed',
      'server.files.uploaded',
      'server.upload.confirmed',
      'server.sftp.file.upload',
      'server.sftp.file.delete',
      'server.sftp.file.rename',
    ].includes(item.action ?? '') ||
    action === 'download'
  )
    return;
  const paths: unknown[] = [item.metadata.path, item.metadata.root, item.metadata.target];
  if (
    item.metadata.entry &&
    typeof item.metadata.entry === 'object' &&
    'path' in item.metadata.entry
  )
    paths.push(item.metadata.entry.path);
  if (Array.isArray(item.metadata.entries))
    for (const entry of item.metadata.entries) {
      if (entry && typeof entry === 'object') paths.push(entry.path, entry.target);
    }
  for (const path of paths) {
    if (typeof path !== 'string') continue;
    const local = path.replace(/^\/+/, '');
    if (local === 'FactoryGame/Mods' || local.startsWith('FactoryGame/Mods/')) return 'modFiles';
    if (
      satisfactoryBackupGroups.settings.some(
        (root) => local === root || local.startsWith(`${root}/`),
      ) ||
      /^\.config\/Epic\/FactoryGame\/Saved\/SaveGames\/(?:server\/)?ServerSettings(?:\.\d+)?\.sav$/i.test(
        local,
      )
    )
      return 'configurationFiles';
  }
}
type NativeCrash = { status: 'checked' | 'unavailable' | 'notInspected'; at: string | null };
export async function inspectRecentCrash(
  list: (
    path: string,
  ) => Promise<readonly Pick<ServerFile, 'name' | 'is_file' | 'is_symlink' | 'modified_at'>[]>,
  now: number,
): Promise<NativeCrash> {
  const empty: NativeCrash = { status: 'checked', at: null };
  try {
    let path = '';
    for (const segment of ['FactoryGame', 'Saved', 'Crashes']) {
      const matches = (await list(path)).filter(
        (entry) => entry.name.toLowerCase() === segment.toLowerCase(),
      );
      if (!matches.length) return empty;
      if (
        matches.length !== 1 ||
        matches[0]?.name !== segment ||
        matches[0].is_file ||
        matches[0].is_symlink
      )
        return { status: 'unavailable', at: null };
      path = path ? `${path}/${segment}` : segment;
    }
    const folders = (await list(path))
      .filter(
        (entry) =>
          !entry.is_file &&
          !entry.is_symlink &&
          /^UE(?:4CC|CC)-Linux-[A-Za-z0-9_-]{1,140}$/i.test(entry.name),
      )
      .sort((a, b) => Date.parse(b.modified_at) - Date.parse(a.modified_at))
      .slice(0, 4);
    let at = 0;
    for (const folder of folders) {
      const files = await list(`${path}/${folder.name}`);
      for (const file of files)
        if (file.is_file && !file.is_symlink && file.name === 'CrashContext.runtime-xml') {
          const time = Date.parse(file.modified_at);
          if (Number.isFinite(time) && time >= now - 7 * day && time <= now)
            at = Math.max(at, time);
        }
    }
    return { status: 'checked', at: at ? new Date(at).toISOString() : null };
  } catch (error) {
    return {
      status:
        error instanceof DomainError && ['forbidden', 'not_found'].includes(error.code)
          ? 'notInspected'
          : 'unavailable',
      at: null,
    };
  }
}
export function startupReport(
  rows: readonly Row[],
  native: NativeCrash,
  now: Date,
  truncated: boolean,
) {
  const starts = rows
    .filter((row) => row.kind === 'job' && power.has(row.action ?? ''))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const failed = starts
    .filter(
      (row) =>
        (row.action === 'start' || row.action === 'restart') &&
        (row.state === 'failed' || row.state === 'uncertain'),
    )
    .sort((a, b) => outcomeTime(b) - outcomeTime(a))[0];
  const crash = native.at ? Date.parse(native.at) : 0;
  const preceding = crash ? starts.find((row) => row.createdAt.getTime() <= crash) : undefined;
  const near =
    !!preceding &&
    (preceding.action === 'start' || preceding.action === 'restart') &&
    crash - preceding.createdAt.getTime() <= 10 * 60 * 1000;
  const startup =
    near && (!failed || crash >= outcomeTime(failed))
      ? { kind: 'crashNearStart' as const, at: native.at as string, errorCode: null }
      : failed
        ? {
            kind:
              failed.state === 'uncertain'
                ? ('unconfirmedStart' as const)
                : ('failedStart' as const),
            at: new Date(outcomeTime(failed)).toISOString(),
            errorCode: domainErrorCodes.find((code) => code === failed.errorCode) ?? null,
          }
        : null;
  const end = startup ? Date.parse(startup.at) : now.getTime();
  const since = Math.max(now.getTime() - 7 * day, end - 2 * day);
  const changes = rows
    .flatMap((row) => {
      if (!stateNames.has(row.state)) return [];
      const type = changeKind(row),
        at = outcomeTime(row);
      return type && at >= since && at <= end
        ? [{ kind: type, outcome: row.state, at: new Date(at).toISOString() }]
        : [];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
  // Equal projections can come from independent jobs in the same millisecond.
  const combined = new Map<string, (typeof changes)[number] & { count: number }>();
  for (const entry of changes) {
    const key = `${entry.kind}/${entry.outcome}/${entry.at}`;
    const existing = combined.get(key);
    if (existing) existing.count++;
    else combined.set(key, { ...entry, count: 1 });
  }
  return {
    version: 1,
    game: 'satisfactory' as const,
    observedAt: now.toISOString(),
    activitySince: new Date(now.getTime() - 7 * day).toISOString(),
    changesSince: new Date(since).toISOString(),
    startup,
    nativeCrash: native,
    changes: [...combined.values()].slice(0, 20),
    truncated: truncated || combined.size > 20,
  };
}
export function registerSatisfactoryDiagnostics(
  app: Hono<{ Variables: Variables }>,
  options: Pick<ServerRouteOptions, 'db' | 'principal'> & {
    management?: () => Promise<Pick<ManagementRuntime, 'listFiles' | 'listDirectories'>>;
  },
) {
  async function access(
    id: string,
    who: Awaited<ReturnType<typeof options.principal>>,
    permission: 'activity.read' | 'files.read',
  ) {
    const server = await authorizeServer(options.db, who, id, permission);
    const mapping = await options.db
      .selectFrom('runtime_egg_mappings')
      .select('game_id')
      .where('id', '=', server.mapping_id)
      .executeTakeFirst();
    if (mapping?.game_id !== 'satisfactory') throw new DomainError('not_found');
    await authorizeServer(options.db, who, id, 'game.satisfactory.diagnostics.read');
  }
  const scanning = new Set<string>();
  app.get('/v1/servers/:id/satisfactory/diagnostics/storage', async (c) => {
    c.header('cache-control', 'no-store');
    const id = c.req.param('id'),
      who = await options.principal(c);
    await access(id, who, 'files.read');
    if (!options.management) throw new DomainError('integration_unavailable');
    if (scanning.has(id) || scanning.size >= 4) throw new DomainError('operation_busy');
    scanning.add(id);
    try {
      const service = await options.management();
      const report = await inspectGameStorage(
        (paths, signal) => service.listDirectories(who, id, paths, signal),
        c.req.raw.signal,
      );
      await access(id, await options.principal(c), 'files.read');
      return c.json(report);
    } finally {
      scanning.delete(id);
    }
  });
  app.get('/v1/servers/:id/satisfactory/diagnostics/startup', async (c) => {
    c.header('cache-control', 'no-store');
    const id = c.req.param('id'),
      who = await options.principal(c);
    await access(id, who, 'activity.read');
    const now = new Date(),
      from = new Date(now.getTime() - 7 * day).toISOString(),
      to = now.toISOString();
    const management = options.management?.();
    const [categories, native] = await Promise.all([
      Promise.all(
        (['lifecycle', 'settings', 'files', 'backups'] as const).map((category) =>
          listPlatformActivity(options.db, who, { serverId: id, category, from, to, limit: 100 }),
        ),
      ),
      management
        ? inspectRecentCrash(async (path) => {
            c.req.raw.signal.throwIfAborted();
            const service = await management;
            return service.listFiles(who, id, path, false);
          }, now.getTime())
        : Promise.resolve<NativeCrash>({ status: 'notInspected', at: null }),
    ]);
    await access(id, await options.principal(c), 'activity.read');
    return c.json(
      startupReport(
        categories.flatMap((page) => page.items),
        native,
        now,
        categories.some((page) => !!page.nextCursor),
      ),
    );
  });
}
