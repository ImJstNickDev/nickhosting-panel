import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { type AuthContext, DomainError } from '@nickhosting/core';
import {
  type Database,
  notifyGatewayChange,
  recordAudit,
  type ScheduleTiming,
} from '@nickhosting/database';
import type { GameScheduleAction } from '@nickhosting/game-sdk';
import { type Kysely, type Selectable, sql, type Transaction } from 'kysely';
import { z } from 'zod';
import { type Environment, lockResources, reserveStartInTransaction } from './admission.js';
import {
  backupOptionsSchema,
  backupRetentionSchema,
  resolveBackupOptions,
  SkipOccupiedMaintenance,
} from './backup-policy.js';
import { trustedGameModules } from './game-modules.js';
import { requireMinecraftGatewayProtocol } from './gateway-registry.js';
import { currentInteractiveContext } from './interactive-context.js';
import { authorizeServer, enqueueLockedServerOperation, parse } from './registry.js';
import { calendarOccurrence, firstScheduleRun, previewScheduleRuns } from './schedule-calendar.js';

const id = z.uuid();
const instant = z.iso.datetime({ offset: true });
const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const scheduleTimingSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('daily'), localTime }),
  z.strictObject({
    kind: z.literal('weekly'),
    localTime,
    weekdays: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .refine((values) => new Set(values).size === values.length),
  }),
  z.strictObject({ kind: z.literal('once'), at: instant }),
  z.strictObject({
    kind: z.literal('interval'),
    firstAt: instant,
    everySeconds: z.number().int().min(300).max(31_536_000),
  }),
]);
export const scheduleSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  action: z.enum(['start', 'stop', 'restart', 'backup']),
  integrationAction: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,63}$/)
    .optional(),
  backupOptions: backupOptionsSchema.optional(),
  retention: backupRetentionSchema.optional(),
  timing: scheduleTimingSchema,
  timeZone: z
    .string()
    .min(1)
    .max(100)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }),
  enabled: z.boolean(),
});
export const scheduleUpdateSchema = scheduleSchema.extend({
  revision: z.number().int().positive(),
});
export const scheduleDeleteSchema = z.strictObject({ revision: z.number().int().positive() });
type Schedule = Selectable<Database['server_schedules']>;

export const automationConsentSchema = z.strictObject({
  allowed: z.boolean(),
  expectedAllowed: z.boolean(),
  expectedIntent: z.enum(['manually_stopped', 'maintenance', 'auto_wake_enabled', 'sleeping']),
});

async function consentState(db: Kysely<Database>, context: AuthContext, serverId: string) {
  const server = await authorizeServer(db, context, serverId, 'settings.read');
  const [policy, operation, upload, installation, reservation] = await Promise.all([
    db
      .selectFrom('gateway_server_states')
      .selectAll()
      .where('server_id', '=', serverId)
      .executeTakeFirst(),
    db
      .selectFrom('server_operations as operation')
      .innerJoin('operation_jobs as job', 'job.id', 'operation.job_id')
      .select('job.id')
      .where('operation.server_id', '=', serverId)
      .where('job.state', 'in', ['queued', 'running'])
      .executeTakeFirst(),
    db
      .selectFrom('upload_ingestion_claims')
      .select('id')
      .where('server_id', '=', serverId)
      .executeTakeFirst(),
    db
      .selectFrom('installation_reservations')
      .select('server_id')
      .where('server_id', '=', serverId)
      .executeTakeFirst(),
    db
      .selectFrom('resource_reservations')
      .select('state')
      .where('server_id', '=', serverId)
      .executeTakeFirst(),
  ]);
  const grantBlockedReason =
    server.intent === 'maintenance'
      ? ('maintenance' as const)
      : server.active_operation_id || operation
        ? ('operation_active' as const)
        : upload
          ? ('upload_pending' as const)
          : installation || server.installation_state !== 'installed'
            ? ('installation_pending' as const)
            : reservation && reservation.state !== 'running'
              ? ('reservation_uncertain' as const)
              : null;
  return {
    server,
    policy: server.connection_mode === 'gateway' ? policy : undefined,
    grantBlockedReason,
  };
}

function automaticStartsAllowed(server: Selectable<Database['managed_servers']>) {
  return (
    !server.automatic_starts_paused && !['manually_stopped', 'maintenance'].includes(server.intent)
  );
}

/** Automatic-start consent is independent from idle-sleep lifecycle state. */
export async function getAutomationConsent(
  db: Kysely<Database>,
  context: AuthContext,
  serverId: string,
) {
  const { server, policy, grantBlockedReason } = await consentState(db, context, serverId);
  return {
    allowed: automaticStartsAllowed(server),
    expectedIntent: server.intent,
    gatewayConfigured: Boolean(policy),
    gatewayEnabled: policy?.enabled ?? false,
    grantBlockedReason,
  };
}

/** Revocation is immediate, including during queued work. Granting again is
 * forbidden until all unfinished effects settle; no old session or queued job
 * gains a fresh consent. Pausing preserves current lifecycle work and readiness. */
export async function setAutomationConsent(
  db: Kysely<Database>,
  previous: AuthContext,
  serverId: string,
  input: unknown,
  env: Environment = {},
) {
  const value = parse(automationConsentSchema, input);
  return db.transaction().execute(async (tx) => {
    await lockResources(tx);
    const context = await manager(tx, previous, serverId, env, 'settings.write');
    const { server, policy, grantBlockedReason } = await consentState(tx, context, serverId);
    if (
      server.intent !== value.expectedIntent ||
      automaticStartsAllowed(server) !== value.expectedAllowed
    )
      throw new DomainError('conflict');
    if (value.allowed && grantBlockedReason) throw new DomainError('conflict');
    if (value.allowed && policy?.enabled)
      await requireMinecraftGatewayProtocol(
        tx,
        serverId,
        {
          handlerId: policy.protocol_id,
          gameVersion: policy.game_version,
        },
        env,
      );
    const now = new Date();
    const rearm = value.allowed && server.intent === 'manually_stopped';
    const intent = rearm
      ? server.runtime_state === 'offline'
        ? ('sleeping' as const)
        : ('auto_wake_enabled' as const)
      : server.intent;
    if (policy && rearm) {
      const state =
        server.runtime_state === 'offline' ? ('sleeping' as const) : ('waking' as const);
      await tx
        .updateTable('gateway_server_states')
        .set({
          generation: randomUUID(),
          state,
          wake_job_id: null,
          sleep_job_id: null,
          process_started_at: null,
          readiness_observed_at: null,
          idle_since: null,
          last_observed_at: null,
          startup_deadline_at:
            state === 'waking'
              ? new Date(now.getTime() + policy.readiness_timeout_seconds * 1000)
              : null,
          error_code: null,
          blocked_until: null,
          updated_at: now,
        })
        .where('server_id', '=', serverId)
        .execute();
    }
    await tx
      .updateTable('managed_servers')
      .set({
        automatic_starts_paused: !value.allowed,
        ...(rearm ? { intent, readiness: 'unknown' as const } : {}),
        updated_at: now,
      })
      .where('id', '=', serverId)
      .execute();
    if (server.automatic_starts_paused !== !value.allowed || rearm) await notifyGatewayChange(tx);
    await recordAudit(tx, context, 'server.automation_consent.updated', {
      serverId,
      allowed: value.allowed,
      gatewayConfigured: Boolean(policy),
    });
    return getAutomationConsent(tx, context, serverId);
  });
}

/** Fixed elapsed intervals anchored to firstAt, not local wall-clock cron. DST
 * changes display only. Collapse missed intervals to the latest due instant. */
export function scheduleOccurrence(
  timing: ScheduleTiming,
  next: Date,
  now: Date,
  timeZone = 'UTC',
) {
  if (timing.kind === 'daily' || timing.kind === 'weekly')
    return calendarOccurrence(timing, timeZone, next, now);
  const missed =
    timing.kind === 'interval'
      ? Math.max(0, Math.floor((now.getTime() - next.getTime()) / (timing.everySeconds * 1000)))
      : 0;
  const due = new Date(
    next.getTime() + (timing.kind === 'interval' ? missed * timing.everySeconds * 1000 : 0),
  );
  return {
    due,
    missed,
    next: timing.kind === 'interval' ? new Date(due.getTime() + timing.everySeconds * 1000) : null,
    late: now.getTime() - due.getTime() > 300_000,
  };
}

function scheduleBackupOptions(stored: Record<string, unknown>) {
  const { retention: _retention, integrationAction: _action, ...options } = stored;
  return backupOptionsSchema.parse(options);
}

async function assertRetentionCapacity(db: Kysely<Database>, serverId: string, input: unknown) {
  const retention = backupRetentionSchema.parse(input ?? {});
  if (!retention.enabled) return;
  const mapping = await db
    .selectFrom('managed_servers as server')
    .innerJoin('runtime_egg_mappings as mapping', 'mapping.id', 'server.mapping_id')
    .select('mapping.feature_limits')
    .where('server.id', '=', serverId)
    .executeTakeFirstOrThrow();
  // A verified replacement must exist before pruning. Never ask Panel to
  // override its limit, which may delete unrelated unlocked snapshots.
  if (retention.keepLast >= mapping.feature_limits.backups)
    throw new DomainError('validation_failed');
}

async function scheduleIntegrationAction(
  db: Kysely<Database>,
  mappingId: string,
  action: Schedule['action'],
  key: unknown,
) {
  if (key === undefined) return undefined;
  const mapping = await db
    .selectFrom('runtime_egg_mappings')
    .select('game_id')
    .where('id', '=', mappingId)
    .executeTakeFirstOrThrow();
  const definition = trustedGameModules
    .get(mapping.game_id)
    ?.manifest.scheduleActions?.find((entry) => entry.id === key && entry.action === action);
  if (!definition) throw new DomainError('validation_failed');
  return definition;
}
function storedScheduleOptions(
  value: z.infer<typeof scheduleSchema>,
  definition: GameScheduleAction | undefined,
) {
  return JSON.stringify({
    ...(definition ? { integrationAction: definition.id } : {}),
    ...(value.action === 'backup'
      ? {
          ...backupOptionsSchema.parse(value.backupOptions ?? {}),
          ...(definition?.action === 'backup' ? { preset: definition.preset } : {}),
          retention: backupRetentionSchema.parse(value.retention ?? {}),
        }
      : {}),
  });
}
function publicSchedule(row: Schedule) {
  return {
    id: row.id,
    serverId: row.server_id,
    creatorId: row.creator_id,
    authorizerId: row.authorizer_id,
    status: row.next_run_at === null ? 'completed' : row.enabled ? 'active' : 'paused',
    name: row.name,
    action: row.action,
    ...(typeof row.backup_options.integrationAction === 'string'
      ? { integrationAction: row.backup_options.integrationAction }
      : {}),
    timing: row.timing,
    ...(row.action === 'backup'
      ? {
          backupOptions: scheduleBackupOptions(row.backup_options),
          retention: backupRetentionSchema.parse(
            (row.backup_options as Record<string, unknown>)?.retention ?? {},
          ),
        }
      : {}),
    timeZone: row.time_zone,
    enabled: row.enabled,
    revision: row.revision,
    nextRunAt: row.next_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function manager(
  db: Kysely<Database>,
  previous: AuthContext,
  serverId: string,
  env: Environment,
  permission = 'schedules.write',
) {
  if (previous.sessionType !== 'regular') throw new DomainError('forbidden');
  const context = await currentInteractiveContext(db, previous, env);
  await authorizeServer(db, context, serverId, permission);
  return context;
}

export async function listSchedules(db: Kysely<Database>, context: AuthContext, serverId: string) {
  await authorizeServer(db, context, serverId, 'schedules.read');
  const rows = await db
    .selectFrom('server_schedules as schedule')
    .innerJoin('user as authorizer', 'authorizer.id', 'schedule.authorizer_id')
    .innerJoin('user as creator', 'creator.id', 'schedule.creator_id')
    .selectAll('schedule')
    .select(['authorizer.name as authorizerName', 'creator.name as creatorName'])
    .where('schedule.server_id', '=', serverId)
    .where('schedule.deleted_at', 'is', null)
    .orderBy('schedule.created_at')
    .orderBy('schedule.id')
    .execute();
  const latest = rows.length
    ? await db
        .selectFrom('schedule_occurrences as occurrence')
        .leftJoin('operation_jobs as job', 'job.id', 'occurrence.job_id')
        .leftJoin('server_operations as operation', 'operation.job_id', 'occurrence.job_id')
        .select([
          'occurrence.schedule_id',
          'occurrence.due_at as dueAt',
          'occurrence.status',
          'occurrence.reason',
          'occurrence.job_id as jobId',
          'job.state as jobState',
          'job.error_code as errorCode',
          sql<string | null>`operation.plan->>'maintenanceSkippedReason'`.as('maintenanceReason'),
        ])
        .distinctOn('occurrence.schedule_id')
        .where(
          'occurrence.schedule_id',
          'in',
          rows.map((row) => row.id),
        )
        .orderBy('occurrence.schedule_id')
        .orderBy('occurrence.due_at', 'desc')
        .orderBy('occurrence.id', 'desc')
        .execute()
    : [];
  const latestBySchedule = new Map(
    latest.map(({ schedule_id, maintenanceReason, ...outcome }) => [
      schedule_id,
      {
        ...outcome,
        ...(maintenanceReason
          ? { status: 'skipped' as const, jobState: null, reason: maintenanceReason }
          : {}),
      },
    ]),
  );
  return rows.map((row) => ({
    ...publicSchedule(row),
    creatorName: row.creatorName,
    authorizerName: row.authorizerName,
    lastOutcome: latestBySchedule.get(row.id) ?? null,
  }));
}

async function authorizeScheduleAction(
  db: Kysely<Database>,
  context: AuthContext,
  serverId: string,
  action: Schedule['action'],
  retention: unknown,
) {
  const server = await authorizeServer(
    db,
    context,
    serverId,
    action === 'backup' ? 'backups.create' : 'console.power',
  );
  if (action === 'backup' && backupRetentionSchema.parse(retention ?? {}).enabled)
    await authorizeServer(db, context, serverId, 'backups.delete');
  return server;
}

export async function createSchedule(
  db: Kysely<Database>,
  previous: AuthContext,
  serverId: string,
  input: unknown,
  env: Environment = {},
) {
  const value = parse(scheduleSchema, input);
  return db.transaction().execute(async (tx) => {
    await lockResources(tx);
    const context = await manager(tx, previous, serverId, env);
    const server = await authorizeScheduleAction(
      tx,
      context,
      serverId,
      value.action,
      value.retention,
    );
    const definition = await scheduleIntegrationAction(
      tx,
      server.mapping_id,
      value.action,
      value.integrationAction,
    );
    if (
      definition?.action === 'backup' &&
      (value.backupOptions?.ignored?.trim() ||
        (value.backupOptions?.preset && value.backupOptions.preset !== definition.preset))
    )
      throw new DomainError('validation_failed');
    if (
      value.action === 'backup' &&
      (value.backupOptions?.preset || value.backupOptions?.whenEmpty)
    ) {
      const mapping = await tx
        .selectFrom('runtime_egg_mappings')
        .select('game_id')
        .where('id', '=', server.mapping_id)
        .executeTakeFirstOrThrow();
      resolveBackupOptions(
        value.backupOptions,
        trustedGameModules.get(mapping.game_id)?.manifest.backupPolicy,
      );
    }
    if (value.action === 'backup') await assertRetentionCapacity(tx, serverId, value.retention);
    const count = await tx
      .selectFrom('server_schedules')
      .select(({ fn }) => fn.countAll<string>().as('count'))
      .where('server_id', '=', serverId)
      .where('deleted_at', 'is', null)
      .executeTakeFirstOrThrow();
    if (Number(count.count) >= 100) throw new DomainError('rate_limited');
    const next = firstScheduleRun(value.timing, value.timeZone);
    if (next <= new Date()) throw new DomainError('validation_failed');
    const row = await tx
      .insertInto('server_schedules')
      .values({
        id: randomUUID(),
        server_id: serverId,
        creator_id: context.actorUserId,
        authorizer_id: context.actorUserId,
        name: value.name,
        action: value.action,
        timing: JSON.stringify(value.timing),
        backup_options: storedScheduleOptions(value, definition),
        time_zone: value.timeZone,
        enabled: value.enabled,
        next_run_at: next,
        deleted_at: null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await recordAudit(tx, context, 'schedule.created', {
      scheduleId: row.id,
      serverId,
      action: row.action,
    });
    return publicSchedule(row);
  });
}

export async function updateSchedule(
  db: Kysely<Database>,
  previous: AuthContext,
  serverId: string,
  scheduleId: string,
  input: unknown,
  env: Environment = {},
) {
  parse(id, scheduleId);
  const value = parse(scheduleUpdateSchema, input);
  return db.transaction().execute(async (tx) => {
    await lockResources(tx);
    const context = await manager(tx, previous, serverId, env);
    const server = await authorizeScheduleAction(
      tx,
      context,
      serverId,
      value.action,
      value.retention,
    );
    const definition = await scheduleIntegrationAction(
      tx,
      server.mapping_id,
      value.action,
      value.integrationAction,
    );
    if (
      definition?.action === 'backup' &&
      (value.backupOptions?.ignored?.trim() ||
        (value.backupOptions?.preset && value.backupOptions.preset !== definition.preset))
    )
      throw new DomainError('validation_failed');
    if (
      value.action === 'backup' &&
      (value.backupOptions?.preset || value.backupOptions?.whenEmpty)
    ) {
      const mapping = await tx
        .selectFrom('runtime_egg_mappings')
        .select('game_id')
        .where('id', '=', server.mapping_id)
        .executeTakeFirstOrThrow();
      resolveBackupOptions(
        value.backupOptions,
        trustedGameModules.get(mapping.game_id)?.manifest.backupPolicy,
      );
    }
    if (value.action === 'backup') await assertRetentionCapacity(tx, serverId, value.retention);
    const old = await tx
      .selectFrom('server_schedules')
      .selectAll()
      .where('id', '=', scheduleId)
      .where('server_id', '=', serverId)
      .where('deleted_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!old) throw new DomainError('not_found');
    if (old.revision !== value.revision) throw new DomainError('conflict');
    const changedTiming =
      !isDeepStrictEqual(old.timing, value.timing) ||
      ((value.timing.kind === 'daily' || value.timing.kind === 'weekly') &&
        old.time_zone !== value.timeZone);
    const now = new Date();
    let next = changedTiming
      ? firstScheduleRun(value.timing, value.timeZone, now)
      : old.next_run_at;
    if (value.enabled && !next) throw new DomainError('validation_failed');
    if (changedTiming && next && next <= now) throw new DomainError('validation_failed');
    if (!old.enabled && value.enabled && next && next <= now) {
      // Re-enabling never replays the disabled window. A consumed one-shot needs
      // a new explicit future instant; an interval advances to its next slot.
      if (value.timing.kind === 'once') throw new DomainError('validation_failed');
      next = scheduleOccurrence(value.timing, next, now, value.timeZone).next;
    }
    const row = await tx
      .updateTable('server_schedules')
      .set({
        authorizer_id: context.actorUserId,
        name: value.name,
        action: value.action,
        timing: JSON.stringify(value.timing),
        backup_options: storedScheduleOptions(value, definition),
        time_zone: value.timeZone,
        enabled: value.enabled,
        revision: old.revision + 1,
        next_run_at: next,
        updated_at: now,
      })
      .where('id', '=', scheduleId)
      .returningAll()
      .executeTakeFirstOrThrow();
    await recordAudit(tx, context, 'schedule.updated', {
      scheduleId,
      serverId,
      revision: row.revision,
      enabled: row.enabled,
    });
    return publicSchedule(row);
  });
}

export async function deleteSchedule(
  db: Kysely<Database>,
  previous: AuthContext,
  serverId: string,
  scheduleId: string,
  input: unknown,
  env: Environment = {},
) {
  parse(id, scheduleId);
  const value = parse(scheduleDeleteSchema, input);
  await db.transaction().execute(async (tx) => {
    await lockResources(tx);
    const context = await manager(tx, previous, serverId, env, 'schedules.delete');
    const row = await tx
      .updateTable('server_schedules')
      .set({
        enabled: false,
        deleted_at: new Date(),
        updated_at: new Date(),
        revision: value.revision + 1,
      })
      .where('id', '=', scheduleId)
      .where('server_id', '=', serverId)
      .where('revision', '=', value.revision)
      .where('deleted_at', 'is', null)
      .returning('id')
      .executeTakeFirst();
    if (!row) throw new DomainError('conflict');
    await recordAudit(tx, context, 'schedule.deleted', { scheduleId, serverId });
  });
}

export async function listScheduleOutcomes(
  db: Kysely<Database>,
  context: AuthContext,
  serverId: string,
  scheduleId: string,
  input: unknown = {},
) {
  await authorizeServer(db, context, serverId, 'schedules.read');
  parse(id, scheduleId);
  const query = parse(
    z.strictObject({
      before: id.optional(),
      limit: z.coerce.number().int().min(1).max(100).default(25),
    }),
    input,
  );
  if (
    !(await db
      .selectFrom('server_schedules')
      .select('id')
      .where('id', '=', scheduleId)
      .where('server_id', '=', serverId)
      .executeTakeFirst())
  )
    throw new DomainError('not_found');
  let rows = db
    .selectFrom('schedule_occurrences as occurrence')
    .leftJoin('operation_jobs as job', 'job.id', 'occurrence.job_id')
    .leftJoin('server_operations as operation', 'operation.job_id', 'occurrence.job_id')
    .select([
      'occurrence.id',
      'occurrence.revision',
      'occurrence.trigger',
      'occurrence.requester_id as requesterId',
      'occurrence.due_at as dueAt',
      'occurrence.action',
      'occurrence.status',
      'occurrence.reason',
      'occurrence.missed_count as missedCount',
      'occurrence.job_id as jobId',
      'job.state as jobState',
      'job.error_code as errorCode',
      'operation.phase',
      'operation.plan',
      'operation.effect_state as effectState',
      'job.completed_at as completedAt',
    ])
    .where('occurrence.schedule_id', '=', scheduleId);
  if (query.before) {
    const cursor = await db
      .selectFrom('schedule_occurrences')
      .select(['due_at', 'id'])
      .where('id', '=', query.before)
      .where('schedule_id', '=', scheduleId)
      .executeTakeFirst();
    if (!cursor) throw new DomainError('validation_failed');
    rows = rows.where((eb) =>
      eb.or([
        eb('occurrence.due_at', '<', cursor.due_at),
        eb.and([eb('occurrence.due_at', '=', cursor.due_at), eb('occurrence.id', '<', cursor.id)]),
      ]),
    );
  }
  const found = await rows
    .orderBy('occurrence.due_at', 'desc')
    .orderBy('occurrence.id', 'desc')
    .limit(query.limit + 1)
    .execute();
  const items = found.slice(0, query.limit).map(({ plan, ...row }) => ({
    ...row,
    ...(typeof plan?.maintenanceSkippedReason === 'string'
      ? {
          status: 'skipped' as const,
          jobState: null,
          reason: plan.maintenanceSkippedReason,
          maintenanceSafetySaveConfirmed: plan.maintenanceSafetySaveConfirmed === true,
        }
      : {}),
    backupResult:
      row.action === 'backup' && plan
        ? {
            ...(plan.backupSkippedReason === 'occupancy_unknown' ||
            plan.backupSkippedReason === 'players_connected'
              ? { skipped: plan.backupSkippedReason }
              : {}),
            state: plan.backupSkippedReason
              ? 'skipped'
              : plan.backupComplete === true
                ? 'succeeded'
                : plan.backupFailed === true
                  ? 'failed'
                  : 'pending',
            resume: ['pending', 'succeeded', 'failed', 'suppressed'].includes(
              String(plan.backupResumeOutcome),
            )
              ? String(plan.backupResumeOutcome)
              : null,
            cleanupFailed:
              typeof plan.backupCleanupError === 'string' && plan.backupCleanupComplete !== true,
            retentionFailed: typeof plan.backupRetentionError === 'string',
          }
        : null,
  }));
  return { items, nextCursor: found.length > query.limit ? (items.at(-1)?.id ?? null) : null };
}

async function creatorContext(db: Kysely<Database>, creatorId: string): Promise<AuthContext> {
  const user = await db
    .selectFrom('user')
    .select(['id', 'role', 'emailVerified'])
    .where('id', '=', creatorId)
    .executeTakeFirst();
  if (!user?.emailVerified) throw new DomainError('forbidden');
  return {
    actorUserId: user.id,
    subjectUserId: user.id,
    role: user.role,
    sessionType: 'regular',
    ownerElevation: false,
  };
}

const markerSchema = z.strictObject({
  scheduleId: id,
  occurrenceId: id,
  revision: z.number().int().positive(),
  gatewayGeneration: id.nullable(),
  integrationAction: z.string().optional(),
  retention: backupRetentionSchema.optional(),
  stopIntent: z.enum(['sleeping', 'manually_stopped', 'maintenance']).optional(),
  manual: z.boolean().optional(),
});

/** Called by the existing lifecycle authorizer before NEW provider effects.
 * Reconciliation of prepared/uncertain effects remains the lifecycle's job. */
export async function authorizeScheduledEffect(
  db: Kysely<Database>,
  jobId: string,
  serverId: string,
) {
  const operation = await db
    .selectFrom('server_operations')
    .select(['plan', 'action'])
    .where('job_id', '=', jobId)
    .where('server_id', '=', serverId)
    .executeTakeFirst();
  if (!operation) throw new DomainError('forbidden');
  const parsed = markerSchema.safeParse(operation.plan.scheduleAutomation);
  if (!parsed.success) throw new DomainError('forbidden');
  const marker = parsed.data;
  const schedule = await db
    .selectFrom('server_schedules')
    .selectAll()
    .where('id', '=', marker.scheduleId)
    .where('server_id', '=', serverId)
    .executeTakeFirst();
  const occurrence = await db
    .selectFrom('schedule_occurrences')
    .selectAll()
    .where('id', '=', marker.occurrenceId)
    .where('schedule_id', '=', marker.scheduleId)
    .where('job_id', '=', jobId)
    .executeTakeFirst();
  const job = await db
    .selectFrom('operation_jobs')
    .select(['actor_id', 'subject_id', 'support_session_id'])
    .where('id', '=', jobId)
    .executeTakeFirst();
  if (
    !schedule ||
    (!schedule.enabled && !marker.manual) ||
    schedule.deleted_at ||
    schedule.revision !== marker.revision ||
    !occurrence ||
    occurrence.revision !== marker.revision ||
    occurrence.action !== operation.action ||
    !job ||
    occurrence.trigger !== (marker.manual ? 'manual' : 'scheduled') ||
    job.actor_id !== (marker.manual ? occurrence.requester_id : schedule.authorizer_id) ||
    job.subject_id !== job.actor_id ||
    job.support_session_id
  )
    throw new DomainError('forbidden');
  const context = await creatorContext(db, job.actor_id);
  await authorizeServer(db, context, serverId, marker.manual ? 'schedules.run' : 'schedules.write');
  const server = await authorizeScheduleAction(
    db,
    context,
    serverId,
    schedule.action,
    schedule.backup_options.retention,
  );
  if (marker.integrationAction !== schedule.backup_options.integrationAction)
    throw new DomainError('forbidden');
  const definition = await scheduleIntegrationAction(
    db,
    server.mapping_id,
    operation.action as Schedule['action'],
    marker.integrationAction,
  );
  if (
    definition?.action === 'backup' &&
    (operation.plan.backupOptions as { preset?: unknown })?.preset !== definition.preset
  )
    throw new DomainError('forbidden');
  if (['start', 'restart'].includes(operation.action) || definition?.action === 'stop') {
    if (!automaticStartsAllowed(server)) throw new DomainError('forbidden');
    const policy =
      server.connection_mode === 'gateway'
        ? await db
            .selectFrom('gateway_server_states')
            .select('generation')
            .where('server_id', '=', serverId)
            .executeTakeFirst()
        : undefined;
    if ((policy?.generation ?? null) !== marker.gatewayGeneration)
      throw new DomainError('forbidden');
  }
  return definition;
}

/** PostgreSQL owns the due claim, lifecycle job and outbox in a single commit.
 * Redis loss never replays admission or a provider effect. Bounded polls skip
 * conflicts/capacity refusals; neither missed runs nor denied starts are queued. */
export async function runDueSchedules(
  db: Kysely<Database>,
  env: Environment = {},
  options: { now?: Date; limit?: number; onError?: (id: string, error: unknown) => void } = {},
) {
  const now = options.now ?? new Date();
  const limit = parse(z.number().int().min(1).max(100), options.limit ?? 25);
  const candidates = await db
    .selectFrom('server_schedules')
    .select('id')
    .where('enabled', '=', true)
    .where('deleted_at', 'is', null)
    .where('next_run_at', '<=', now)
    .orderBy('next_run_at')
    .limit(limit)
    .execute();
  let dispatched = 0,
    skipped = 0,
    failures = 0;
  for (const candidate of candidates) {
    try {
      const result = await dispatchSchedule(db, candidate.id, env, now);
      if (result?.status === 'dispatched') dispatched += 1;
      if (result?.status === 'skipped') skipped += 1;
    } catch (error) {
      // A malformed row or infrastructure error rolls back only this candidate.
      // Preserve its due time for recovery and continue unrelated schedules.
      options.onError?.(candidate.id, error);
      failures += 1;
    }
  }
  return { dispatched, skipped, ...(failures ? { failures } : {}) };
}

type ManualScheduleRequest = {
  context: AuthContext;
  serverId: string;
  revision: number;
  idempotencyKey: string;
};
async function assignScheduledPowerIntent(
  tx: Kysely<Database>,
  server: Pick<Selectable<Database['managed_servers']>, 'id' | 'intent'>,
  policy: Selectable<Database['gateway_server_states']> | undefined,
  action: Schedule['action'],
  jobId: string,
  now: Date,
) {
  let generation = policy?.generation ?? null;
  const stopIntent = ['manually_stopped', 'maintenance'].includes(server.intent)
    ? (server.intent as 'manually_stopped' | 'maintenance')
    : ('sleeping' as const);
  if (action === 'stop') {
    await tx
      .updateTable('managed_servers')
      .set({ intent: stopIntent, updated_at: now })
      .where('id', '=', server.id)
      .execute();
    if (policy)
      await tx
        .updateTable('gateway_server_states')
        .set({
          sleep_job_id: jobId,
          idle_since: null,
          readiness_observed_at: null,
          updated_at: now,
        })
        .where('server_id', '=', server.id)
        .execute();
  }
  if (policy && ['start', 'restart'].includes(action)) {
    generation = randomUUID();
    await tx
      .updateTable('gateway_server_states')
      .set({
        generation,
        state: 'waking',
        wake_job_id: jobId,
        sleep_job_id: null,
        process_started_at: null,
        readiness_observed_at: null,
        idle_since: null,
        startup_deadline_at: new Date(now.getTime() + policy.readiness_timeout_seconds * 1000),
        error_code: null,
        updated_at: now,
      })
      .where('server_id', '=', server.id)
      .execute();
    await tx
      .updateTable('managed_servers')
      .set({ intent: 'auto_wake_enabled', readiness: 'loading' })
      .where('id', '=', server.id)
      .execute();
  }
  if (policy && ['start', 'stop', 'restart'].includes(action)) await notifyGatewayChange(tx);
  return { generation, stopIntent };
}

/** Complete admission only after the native player count is known. A rejected
 * handoff leaves reservations, Gateway generation and manual consent intact. */
export async function admitScheduledMaintenance(
  tx: Transaction<Database>,
  serverId: string,
  jobId: string,
  action: 'stop' | 'restart',
  env: Environment,
  observedAt: number,
) {
  await lockResources(tx);
  const server = await tx
    .selectFrom('managed_servers')
    .selectAll()
    .where('id', '=', serverId)
    .where('active_operation_id', '=', jobId)
    .executeTakeFirstOrThrow();
  const definition = await authorizeScheduledEffect(tx, jobId, serverId);
  if (definition?.action !== action) throw new DomainError('forbidden');
  if (server.runtime_state !== 'running') throw new SkipOccupiedMaintenance('maintenance_inactive');
  const reservation = await tx
    .selectFrom('resource_reservations')
    .select(['state'])
    .where('server_id', '=', serverId)
    .executeTakeFirst();
  if (reservation?.state !== 'running') throw new DomainError('conflict');
  if (action === 'restart') await reserveStartInTransaction(tx, serverId, jobId, 'restart', env);
  else
    await tx
      .updateTable('resource_reservations')
      .set({ state: 'stopping', operation_id: jobId, updated_at: new Date() })
      .where('server_id', '=', serverId)
      .execute();
  const policy =
    server.connection_mode === 'gateway'
      ? await tx
          .selectFrom('gateway_server_states')
          .selectAll()
          .where('server_id', '=', serverId)
          .executeTakeFirst()
      : undefined;
  const intent = await assignScheduledPowerIntent(tx, server, policy, action, jobId, new Date());
  if (Date.now() - observedAt > 2000) throw new SkipOccupiedMaintenance('occupancy_unknown');
  return intent;
}
async function dispatchSchedule(
  db: Kysely<Database>,
  scheduleId: string,
  env: Environment,
  now: Date,
  request?: ManualScheduleRequest,
) {
  return db.transaction().execute(async (tx) => {
    // Same lock order as CRUD/admission prevents schedule/server deadlocks.
    await lockResources(tx);
    const schedule = await tx
      .selectFrom('server_schedules')
      .selectAll()
      .where('id', '=', scheduleId)
      .forUpdate()
      .executeTakeFirst();
    const interactive = request
      ? await manager(tx, request.context, request.serverId, env, 'schedules.run')
      : null;
    if (request && (!schedule || schedule.server_id !== request.serverId || schedule.deleted_at))
      throw new DomainError('not_found');
    if (request) {
      const previous = await tx
        .selectFrom('schedule_occurrences')
        .selectAll()
        .where('schedule_id', '=', scheduleId)
        .where('requester_id', '=', request.context.actorUserId)
        .where('request_key', '=', request.idempotencyKey)
        .executeTakeFirst();
      if (previous) {
        if (previous.revision !== request.revision) throw new DomainError('conflict');
        return {
          occurrenceId: previous.id,
          status: previous.status,
          jobId: previous.job_id,
          reason: previous.reason,
        };
      }
      if (schedule?.revision !== request.revision) throw new DomainError('conflict');
    }
    if (
      !request &&
      (!schedule?.enabled ||
        schedule.deleted_at ||
        !schedule.next_run_at ||
        schedule.next_run_at > now)
    )
      return;
    if (!schedule) return;
    const occurrence = request
      ? { due: now, missed: 0, next: schedule.next_run_at, late: false }
      : scheduleOccurrence(schedule.timing, schedule.next_run_at as Date, now, schedule.time_zone);
    const occurrenceId = randomUUID();
    let reason: string | null = occurrence.late ? 'schedule_late' : null;
    let jobId: string | null = null;
    await sql`savepoint schedule_admission`.execute(tx);
    try {
      if (!reason) {
        const context = interactive ?? (await creatorContext(tx, schedule.authorizer_id));
        await authorizeServer(
          tx,
          context,
          schedule.server_id,
          request ? 'schedules.run' : 'schedules.write',
        );
        const server = await authorizeScheduleAction(
          tx,
          context,
          schedule.server_id,
          schedule.action,
          schedule.backup_options.retention,
        );
        const definition = await scheduleIntegrationAction(
          tx,
          server.mapping_id,
          schedule.action,
          schedule.backup_options.integrationAction,
        );
        const maintenance = definition?.action === 'stop' || definition?.action === 'restart';
        if (schedule.action === 'backup')
          await assertRetentionCapacity(tx, server.id, schedule.backup_options.retention);
        if (maintenance && server.runtime_state !== 'running') reason = 'maintenance_inactive';
        else if (
          (maintenance || ['start', 'restart'].includes(schedule.action)) &&
          !automaticStartsAllowed(server)
        )
          reason = 'manual_stop_suppressed';
        else {
          const policy =
            server.connection_mode === 'gateway'
              ? await tx
                  .selectFrom('gateway_server_states')
                  .selectAll()
                  .where('server_id', '=', server.id)
                  .executeTakeFirst()
              : undefined;
          let generation = policy?.generation ?? null;
          const operation = await enqueueLockedServerOperation(
            tx,
            context,
            server.id,
            {
              action: schedule.action,
              idempotencyKey: `schedule_${occurrenceId}`,
              ...(schedule.action === 'backup'
                ? scheduleBackupOptions(schedule.backup_options)
                : {}),
            },
            env,
            undefined,
            { requestSource: 'automation', ...(maintenance ? { deferScheduledPower: true } : {}) },
          );
          jobId = operation.jobId;
          const powerIntent = maintenance
            ? { generation, stopIntent: server.intent }
            : await assignScheduledPowerIntent(tx, server, policy, schedule.action, jobId, now);
          generation = powerIntent.generation;
          const stored = await tx
            .selectFrom('server_operations')
            .select('plan')
            .where('job_id', '=', jobId)
            .executeTakeFirstOrThrow();
          await tx
            .updateTable('server_operations')
            .set({
              plan: JSON.stringify({
                ...stored.plan,
                scheduleAutomation: {
                  scheduleId: schedule.id,
                  ...(definition ? { integrationAction: definition.id } : {}),
                  ...(request ? { manual: true } : {}),
                  ...(schedule.action === 'stop'
                    ? {
                        stopIntent: ['manually_stopped', 'maintenance'].includes(
                          powerIntent.stopIntent,
                        )
                          ? powerIntent.stopIntent
                          : 'sleeping',
                      }
                    : {}),
                  ...(schedule.action === 'backup'
                    ? {
                        retention: backupRetentionSchema.parse(
                          schedule.backup_options.retention ?? {},
                        ),
                      }
                    : {}),
                  occurrenceId,
                  revision: schedule.revision,
                  gatewayGeneration: generation,
                },
              }),
            })
            .where('job_id', '=', jobId)
            .execute();
          await recordAudit(tx, context, 'schedule.dispatched', {
            serverId: server.id,
            scheduleId: schedule.id,
            occurrenceId,
            jobId,
          });
        }
      }
      await sql`release savepoint schedule_admission`.execute(tx);
    } catch (error) {
      await sql`rollback to savepoint schedule_admission`.execute(tx);
      if (!(error instanceof DomainError)) throw error;
      reason = error.code;
      jobId = null;
    }
    const status = jobId ? 'dispatched' : 'skipped';
    await tx
      .insertInto('schedule_occurrences')
      .values({
        id: occurrenceId,
        schedule_id: schedule.id,
        revision: schedule.revision,
        trigger: request ? 'manual' : 'scheduled',
        request_key: request?.idempotencyKey ?? null,
        requester_id: request?.context.actorUserId ?? null,
        due_at: occurrence.due,
        action: schedule.action,
        status,
        reason,
        missed_count: occurrence.missed,
        job_id: jobId,
      })
      .execute();
    if (!request)
      await tx
        .updateTable('server_schedules')
        .set({ next_run_at: occurrence.next, updated_at: now })
        .where('id', '=', schedule.id)
        .execute();
    return { occurrenceId, status, jobId, reason };
  });
}

export async function runScheduleNow(
  db: Kysely<Database>,
  context: AuthContext,
  serverId: string,
  scheduleId: string,
  input: unknown,
  env: Environment = {},
) {
  parse(id, scheduleId);
  const value = parse(
    z.strictObject({
      revision: z.number().int().positive(),
      idempotencyKey: z
        .string()
        .min(8)
        .max(128)
        .regex(/^[a-zA-Z0-9_-]+$/),
    }),
    input,
  );
  return dispatchSchedule(db, scheduleId, env, new Date(), { context, serverId, ...value });
}

export async function previewSchedule(
  db: Kysely<Database>,
  context: AuthContext,
  serverId: string,
  input: unknown,
) {
  await authorizeServer(db, context, serverId, 'schedules.read');
  const value = parse(scheduleSchema.pick({ timing: true, timeZone: true }), input);
  return { nextRuns: previewScheduleRuns(value.timing, value.timeZone) };
}
