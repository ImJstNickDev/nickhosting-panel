import { DomainError } from '@nickhosting/core';
import type { ServerFile } from '@nickhosting/pterodactyl-adapter';
import type { Hono } from 'hono';
import {
  blueprintFileName,
  blueprintSessionDirectory,
} from '../../../games/satisfactory/src/blueprints.js';
import type { Variables } from './app.js';
import { downloadServerArchive } from './file-browsing.js';
import { parseBlueprintCommand } from './satisfactory-blueprints-command.js';
import {
  applyBlueprintCommand,
  assertBlueprintServer,
  blueprintActions,
  pendingBlueprintCommands,
} from './satisfactory-blueprints-store.js';
import type { ServerRouteOptions } from './servers.js';

export function blueprintExportFiles(listing: readonly ServerFile[], stem: string) {
  const members: Partial<Record<'blueprint' | 'config', string>> = {};
  for (const entry of listing) {
    const member = blueprintFileName(entry.name);
    if (!member || member.name !== stem) continue;
    if (entry.is_symlink) throw new DomainError('forbidden');
    if (!entry.is_file || members[member.kind]) throw new DomainError('conflict');
    members[member.kind] = entry.name;
  }
  if (!members.blueprint) throw new DomainError('not_found');
  return members.config ? [members.blueprint, members.config] : [members.blueprint];
}

export function registerSatisfactoryBlueprintRoutes(
  app: Hono<{ Variables: Variables }>,
  options: Pick<ServerRouteOptions, 'principal'> &
    Partial<Pick<ServerRouteOptions, 'management' | 'env' | 'acquireUploadSlot'>>,
) {
  app.get('/v1/servers/:id/satisfactory/blueprints/archive', async (c) => {
    const who = await options.principal(c);
    const session = c.req.query('session') ?? '';
    const name = c.req.query('name') ?? '';
    const root = blueprintSessionDirectory(session);
    if (!root || blueprintFileName(`${name}.sbp`)?.name !== name)
      throw new DomainError('validation_failed');
    if (!options.management) throw new DomainError('integration_unavailable');
    return downloadServerArchive(await options.management(), who, c.req.param('id'), {
      root,
      filename: `${name}.zip`,
      files: (listing) => blueprintExportFiles(listing, name),
      signal: c.req.raw.signal,
      validate: async (_id, db, _current, server) => assertBlueprintServer(db, server),
    });
  });
  const operations = '/v1/servers/:id/satisfactory/blueprints/operations';
  app.get(`${operations}/capabilities`, async (c) => {
    const who = await options.principal(c);
    if (!options.management) throw new DomainError('integration_unavailable');
    const service = await options.management();
    const actions = await service.access(
      who,
      c.req.param('id'),
      false,
      (_id, db, current, server) => blueprintActions(db, current, server, options.env ?? {}),
    );
    return c.json({ available: actions.length > 0, actions });
  });
  app.get(`${operations}/pending`, async (c) => {
    const who = await options.principal(c);
    if (!options.management) throw new DomainError('integration_unavailable');
    const service = await options.management();
    const operations = await service.access(
      who,
      c.req.param('id'),
      false,
      (_id, db, current, server) =>
        pendingBlueprintCommands(db, current, server, c.req.query('session') ?? ''),
    );
    c.header('Cache-Control', 'no-store');
    return c.json({ operations });
  });
  app.post(operations, async (c) => {
    const current = await options.principal(c);
    if (!c.req.header('content-type')?.startsWith('application/json'))
      throw new DomainError('validation_failed');
    const input = parseBlueprintCommand(await c.req.json().catch(() => null));
    if (!options.management) throw new DomainError('integration_unavailable');
    const release = options.acquireUploadSlot?.();
    try {
      await applyBlueprintCommand(
        await options.management(),
        current,
        c.req.param('id'),
        input,
        options.env ?? {},
      );
    } finally {
      release?.();
    }
    return c.json({ state: 'completed' });
  });
}
