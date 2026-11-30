import { createHash, randomUUID } from 'node:crypto';
import { DomainError } from '@nickhosting/core';
import { type Database, recordAudit } from '@nickhosting/database';
import { authorizeServer } from '@nickhosting/server-management';
import type { Hono } from 'hono';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  satisfactoryModLockSchema,
  satisfactoryModReferenceSchema,
  satisfactoryModSelectionSchema,
} from '../../../games/satisfactory/src/mods-model.js';
import type { Variables } from './app.js';
import type { ServerRouteOptions } from './servers.js';

const label = z
  .string()
  .min(1)
  .max(4096)
  .refine((s) => !s.includes('\0'));
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const snapshot = z.object({
  name: z.string().max(80).nullable(),
  external: z.boolean(),
  profileRevision: z.number().int().nonnegative(),
  mods: z
    .array(
      z.object({
        reference: satisfactoryModReferenceSchema,
        version: z.string().max(256),
        policy: z.string().max(256).nullable(),
        targets: z.array(z.enum(['Windows', 'WindowsServer', 'LinuxServer'])).max(3),
      }),
    )
    .max(1024),
});
export async function savedSatisfactoryWorldProfile(
  db: Kysely<Database>,
  id: string,
  session: string,
) {
  const row = await db
    .selectFrom('satisfactory_world_mod_snapshots')
    .select(['profile', 'revision', 'observed_at'])
    .where('server_id', '=', id)
    .where('session_key', '=', digest(session))
    .where('session_name', '=', session)
    .executeTakeFirst();
  return row
    ? { ...snapshot.parse(row.profile), revision: row.revision, at: row.observed_at.toISOString() }
    : null;
}
export function registerSatisfactoryWorldProfile(
  app: Hono<{ Variables: Variables }>,
  options: Pick<ServerRouteOptions, 'db' | 'principal'>,
) {
  const path = '/v1/servers/:id/satisfactory/api/worlds/mod-profile';
  async function access(
    db: typeof options.db,
    actor: Awaited<ReturnType<typeof options.principal>>,
    id: string,
    write: boolean,
  ) {
    const server = await authorizeServer(
      db,
      actor,
      id,
      write ? 'game.satisfactory.worlds.write' : 'game.satisfactory.worlds.read',
    );
    await authorizeServer(db, actor, id, 'files.read');
    await authorizeServer(db, actor, id, 'game.satisfactory.mods.read');
    const mapping = await db
      .selectFrom('runtime_egg_mappings')
      .select('game_id')
      .where('id', '=', server.mapping_id)
      .executeTakeFirst();
    if (mapping?.game_id !== 'satisfactory') throw new DomainError('not_found');
  }
  app.get(path, async (c) => {
    c.header('cache-control', 'no-store');
    const id = c.req.param('id'),
      session = label.safeParse(c.req.query('session'));
    if (!session.success) throw new DomainError('validation_failed');
    await access(options.db, await options.principal(c), id, false);
    const [profile, state] = await Promise.all([
      savedSatisfactoryWorldProfile(options.db, id, session.data),
      options.db
        .selectFrom('satisfactory_mod_states')
        .select('inventory_fingerprint')
        .where('server_id', '=', id)
        .executeTakeFirst(),
    ]);
    return c.json({ profile, recordable: Boolean(state?.inventory_fingerprint) });
  });
  app.put(path, async (c) => {
    c.header('cache-control', 'no-store');
    const actor = await options.principal(c),
      id = c.req.param('id');
    const input = z
      .strictObject({
        session: label,
        revision: z.uuid().nullable(),
        action: z.enum(['record', 'remove']),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!input.success) throw new DomainError('validation_failed');
    const { session, revision, action } = input.data;
    const profile = await options.db.transaction().execute(async (tx) => {
      await access(tx, actor, id, true);
      const lock = await sql<{
        ok: boolean;
      }>`select pg_try_advisory_xact_lock(hashtextextended(current_schema() || ${`:nickhosting:server:${id}`},0)) as ok`.execute(
        tx,
      );
      if (!lock.rows[0]?.ok) throw new DomainError('conflict');
      const current = await savedSatisfactoryWorldProfile(tx, id, session);
      if ((current?.revision ?? null) !== revision) throw new DomainError('conflict');
      if (action === 'remove') {
        await tx
          .deleteFrom('satisfactory_world_mod_snapshots')
          .where('server_id', '=', id)
          .where('session_key', '=', digest(session))
          .where('session_name', '=', session)
          .execute();
      } else {
        const state = await tx
          .selectFrom('satisfactory_mod_states as s')
          .leftJoin('satisfactory_mod_profiles as p', (join) =>
            join.onRef('p.id', '=', 's.active_profile_id').onRef('p.server_id', '=', 's.server_id'),
          )
          .select([
            'p.name',
            's.lock',
            's.selection',
            's.external_mode',
            's.revision',
            's.inventory_fingerprint',
          ])
          .where('s.server_id', '=', id)
          .executeTakeFirst();
        if (!state?.inventory_fingerprint) throw new DomainError('conflict');
        const choices = satisfactoryModSelectionSchema.parse(state.selection);
        const versions = satisfactoryModLockSchema.parse(state.lock);
        const mods = Object.entries(versions.mods)
          .map(([reference, mod]) => ({
            reference,
            version: mod.version,
            policy: choices.find((item) => item.reference === reference)?.version ?? null,
            targets: Object.keys(mod.targets).filter((t) =>
              ['Windows', 'WindowsServer', 'LinuxServer'].includes(t),
            ),
          }))
          .sort((a, b) => a.reference.localeCompare(b.reference));
        const values = snapshot.parse({
          name: state.name,
          external: state.external_mode,
          profileRevision: state.revision,
          mods,
        });
        if (!current) {
          const count = await tx
            .selectFrom('satisfactory_world_mod_snapshots')
            .select((eb) => eb.fn.countAll<number>().as('total'))
            .where('server_id', '=', id)
            .executeTakeFirstOrThrow();
          if (Number(count.total) >= 512) throw new DomainError('conflict');
        }
        const data = {
          profile: JSON.stringify(values),
          revision: randomUUID(),
          observed_at: new Date(),
        };
        await tx
          .insertInto('satisfactory_world_mod_snapshots')
          .values({ server_id: id, session_key: digest(session), session_name: session, ...data })
          .onConflict((oc) =>
            oc
              .columns(['server_id', 'session_key'])
              .doUpdateSet(data)
              .where('satisfactory_world_mod_snapshots.session_name', '=', session),
          )
          .execute();
      }
      await recordAudit(tx, actor, 'satisfactory.worlds.mod-profile.updated', {
        serverId: id,
        sessionName: session,
        action,
      });
      return savedSatisfactoryWorldProfile(tx, id, session);
    });
    return c.json({ profile });
  });
}
