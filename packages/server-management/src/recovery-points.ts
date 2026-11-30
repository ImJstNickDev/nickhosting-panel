import type { AuthContext } from '@nickhosting/core';
import type { Database } from '@nickhosting/database';
import type { Backup } from '@nickhosting/pterodactyl-adapter';
import { type Kysely, sql } from 'kysely';
import {
  publicRecoveryPoint,
  type SatisfactoryRecoveryPoint,
  satisfactoryRecoverySchema,
} from '../../../games/satisfactory/src/recovery.js';
import { authorizeServer, getServerPermissionKeys } from './registry.js';

/** The provider's immutable operation name, UUID and completed archive checksum must all agree. */
export async function confirmedRecoveryPoints(
  db: Kysely<Database>,
  serverId: string,
  backups: readonly Backup[],
) {
  const candidates = new Map<string, Backup>();
  for (const backup of backups) {
    const job = /^nickhosting-operation-([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/i.exec(
      backup.name,
    )?.[1];
    if (job && backup.is_successful && backup.completed_at && backup.checksum)
      candidates.set(job, backup);
  }
  const points = new Map<string, SatisfactoryRecoveryPoint>();
  if (!candidates.size) return points;
  const rows = await db
    .selectFrom('server_operations')
    .select([
      'job_id',
      sql<string>`plan->>'backupId'`.as('backupId'),
      sql<string>`plan->>'backupChecksum'`.as('checksum'),
      sql<unknown>`plan->'satisfactoryCheckpoint'`.as('point'),
    ])
    .where('server_id', '=', serverId)
    .where('action', '=', 'backup')
    .where('job_id', 'in', [...candidates.keys()])
    .where(sql<boolean>`plan->>'backupComplete' = 'true' and plan ? 'satisfactoryCheckpoint'`)
    .execute();
  for (const row of rows) {
    const backup = candidates.get(row.job_id);
    const point = satisfactoryRecoverySchema.safeParse(row.point);
    if (point.success && backup?.uuid === row.backupId && backup.checksum === row.checksum)
      points.set(backup.uuid, point.data);
  }
  return points;
}

export async function visibleRecoveryPoints(
  db: Kysely<Database>,
  context: AuthContext,
  serverId: string,
  backups: readonly Backup[],
) {
  const confirmed = await confirmedRecoveryPoints(db, serverId, backups);
  if (!confirmed.size) return new Map<string, ReturnType<typeof publicRecoveryPoint>>();
  const server = await authorizeServer(db, context, serverId, 'backups.read');
  const permissions = await getServerPermissionKeys(db, context, server);
  return new Map(
    Array.from(confirmed, ([id, point]) => [id, publicRecoveryPoint(point, permissions)] as const),
  );
}
