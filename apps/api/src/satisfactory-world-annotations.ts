import { createHash, randomUUID } from 'node:crypto';
import { DomainError } from '@nickhosting/core';
import { recordAudit } from '@nickhosting/database';
import { authorizeServer } from '@nickhosting/server-management';
import type { Hono } from 'hono';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Variables } from './app.js';
import type { ServerRouteOptions } from './servers.js';

const label = z
  .string()
  .min(1)
  .max(4096)
  .refine((v) => !v.includes('\0'));
const annotationsInput = z.strictObject({
  session: label,
  save: label,
  pinned: z.boolean(),
  note: z
    .string()
    .max(500)
    .refine((v) => !v.includes('\0')),
  revision: z.uuid().nullable(),
});
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function registerSatisfactoryWorldAnnotations(
  app: Hono<{ Variables: Variables }>,
  options: Pick<ServerRouteOptions, 'db' | 'principal'>,
) {
  const path = '/v1/servers/:id/satisfactory/api/worlds/annotations';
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
    return c.json(
      await options.db
        .selectFrom('satisfactory_world_annotations')
        .select(['save_name as name', 'pinned', 'note', 'revision'])
        .where('server_id', '=', id)
        .where('session_key', '=', digest(session.data))
        .where('session_name', '=', session.data)
        .execute(),
    );
  });
  app.put(path, async (c) => {
    c.header('cache-control', 'no-store');
    const actor = await options.principal(c),
      id = c.req.param('id');
    const input = annotationsInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success) throw new DomainError('validation_failed');
    const { session, save, note, pinned, revision } = input.data;
    const updated = await options.db.transaction().execute(async (tx) => {
      await access(tx, actor, id, true);
      // The stop worker holds this same per-server lock during the entire retention pass.
      const lock = await sql<{
        ok: boolean;
      }>`select pg_try_advisory_xact_lock(hashtextextended(current_schema() || ${`:nickhosting:server:${id}`},0)) as ok`.execute(
        tx,
      );
      if (!lock.rows[0]?.ok) throw new DomainError('conflict');
      const sessionKey = digest(session),
        saveKey = digest(save);
      const base = tx.selectFrom('satisfactory_world_annotations').where('server_id', '=', id);
      const existing = await base
        .select(['revision', 'session_name', 'save_name'])
        .where('session_key', '=', sessionKey)
        .where('save_key', '=', saveKey)
        .executeTakeFirst();
      if (
        (existing?.revision ?? null) !== revision ||
        (existing && (existing.session_name !== session || existing.save_name !== save))
      )
        throw new DomainError('conflict');
      if (!note && !pinned) {
        if (existing) {
          await tx
            .deleteFrom('satisfactory_world_annotations')
            .where('server_id', '=', id)
            .where('session_key', '=', sessionKey)
            .where('save_key', '=', saveKey)
            .execute();
          await recordAudit(tx, actor, 'satisfactory.worlds.annotation.removed', {
            serverId: id,
            sessionName: session,
            saveName: save,
          });
        }
        return { name: save, pinned: false, note: '', revision: null };
      }
      const nextRevision = randomUUID();
      if (!existing) {
        const count = await base
          .select((eb) => eb.fn.countAll<number>().as('total'))
          .executeTakeFirstOrThrow();
        if (Number(count.total) >= 2048) throw new DomainError('conflict');
      }
      const result = await tx
        .insertInto('satisfactory_world_annotations')
        .values({
          server_id: id,
          session_key: sessionKey,
          session_name: session,
          save_key: saveKey,
          save_name: save,
          note,
          pinned,
          revision: nextRevision,
        })
        .onConflict((oc) =>
          oc
            .columns(['server_id', 'session_key', 'save_key'])
            .doUpdateSet({ pinned, note, revision: nextRevision }),
        )
        .returning(['save_name as name', 'pinned', 'note', 'revision'])
        .executeTakeFirstOrThrow();
      await recordAudit(tx, actor, 'satisfactory.worlds.annotation.updated', {
        serverId: id,
        sessionName: session,
        saveName: save,
        pinned,
      });
      return result;
    });
    return c.json(updated);
  });
}
