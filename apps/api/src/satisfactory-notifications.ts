import { DomainError } from '@nickhosting/core';
import { authorizeServer } from '@nickhosting/server-management';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { Variables } from './app.js';
import type { ServerRouteOptions } from './servers.js';

const outcomes = ['servers.operation.succeeded', 'servers.operation.failed'] as const;

export function registerSatisfactoryNotifications(
  app: Hono<{ Variables: Variables }>,
  options: Pick<ServerRouteOptions, 'db' | 'principal'>,
) {
  const path = '/v1/servers/:id/satisfactory/notifications';
  type DB = typeof options.db;
  type Actor = Awaited<ReturnType<typeof options.principal>>;
  async function scope(db: DB, actor: Actor, id: string) {
    // The integration descriptor binds this grant to Satisfactory mappings.
    await authorizeServer(db, actor, id, 'game.satisfactory.overview.read');
    await authorizeServer(db, actor, id, 'activity.read');
    return {
      server_id: id,
      actor_id: actor.actorUserId,
      subject_id: actor.subjectUserId,
      support_scope: actor.support?.id ?? '',
    };
  }
  async function latest(db: DB, id: string) {
    return (
      (
        await db
          .selectFrom('server_events')
          .select('id')
          .where('server_id', '=', id)
          .orderBy('id', 'desc')
          .limit(1)
          .executeTakeFirst()
      )?.id ?? '0'
    );
  }
  app.get(path, async (c) => {
    c.header('cache-control', 'no-store');
    const key = await scope(options.db, await options.principal(c), c.req.param('id'));
    const row = await options.db
      .selectFrom('satisfactory_notification_preferences')
      .select('server_id')
      .where((eb) => eb.and(key))
      .executeTakeFirst();
    return c.json({ enabled: !!row });
  });
  app.put(path, async (c) => {
    const input = z
      .strictObject({ enabled: z.boolean() })
      .safeParse(await c.req.json().catch(() => null));
    if (!input.success) throw new DomainError('validation_failed');
    const actor = await options.principal(c),
      id = c.req.param('id');
    await options.db.transaction().execute(async (tx) => {
      const key = await scope(tx, actor, id);
      if (input.data.enabled) {
        await tx
          .insertInto('satisfactory_notification_preferences')
          .values({ ...key, last_event_id: await latest(tx, id) })
          .onConflict((c) =>
            c.columns(['server_id', 'actor_id', 'subject_id', 'support_scope']).doNothing(),
          )
          .execute();
      } else {
        await tx
          .deleteFrom('satisfactory_notification_preferences')
          .where((eb) => eb.and(key))
          .execute();
      }
    });
    return c.json(input.data);
  });
  // An SSE event is only a wake-up hint. Select actual Activity outcomes server-side.
  // Concurrent tabs serialize on the preference row; enabling twice never skips unread events.
  app.post(`${path}/claim`, async (c) => {
    c.header('cache-control', 'no-store');
    const actor = await options.principal(c),
      id = c.req.param('id');
    const delivery = await options.db.transaction().execute(async (tx) => {
      const key = await scope(tx, actor, id);
      const row = await tx
        .selectFrom('satisfactory_notification_preferences')
        .select('last_event_id')
        .where((eb) => eb.and(key))
        .forUpdate()
        .executeTakeFirst();
      if (!row) return { enabled: false, completed: 0, failed: 0 };
      const until = await latest(tx, id);
      const counts = await tx
        .selectFrom('server_events')
        .select(['message_key', (eb) => eb.fn.countAll<string>().as('total')])
        .where('server_id', '=', id)
        .where('id', '>', row.last_event_id)
        .where('id', '<=', until)
        .where('message_key', 'in', outcomes)
        .groupBy('message_key')
        .execute();
      if (BigInt(until) > BigInt(row.last_event_id))
        await tx
          .updateTable('satisfactory_notification_preferences')
          .set({ last_event_id: until })
          .where((eb) => eb.and(key))
          .execute();
      const count = (name: string) =>
        Number(counts.find((r) => r.message_key === name)?.total ?? 0);
      return { enabled: true, completed: count(outcomes[0]), failed: count(outcomes[1]) };
    });
    return c.json(delivery);
  });
}
