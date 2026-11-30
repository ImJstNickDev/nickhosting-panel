import { DomainError } from '@nickhosting/core';
import type { ServerFile } from '@nickhosting/pterodactyl-adapter';
import type { Hono } from 'hono';
import {
  blueprintFileName,
  blueprintSessionDirectory,
} from '../../../games/satisfactory/src/blueprints.js';
import type { Variables } from './app.js';
import { downloadServerArchive } from './file-browsing.js';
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
  options: Pick<ServerRouteOptions, 'principal'> & Partial<Pick<ServerRouteOptions, 'management'>>,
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
      validate: async (_id, db, _current, server) => {
        const mapping = await db
          .selectFrom('runtime_egg_mappings')
          .select('game_id')
          .where('id', '=', server.mapping_id)
          .executeTakeFirst();
        if (mapping?.game_id !== 'satisfactory') throw new DomainError('not_found');
      },
    });
  });
}
