import { DomainError } from '@nickhosting/core';
import { backupPresetIgnored, type GameBackupPolicy } from '@nickhosting/game-sdk';
import { backupIgnoredSchema } from '@nickhosting/pterodactyl-adapter';
import { z } from 'zod';

export const backupOptionsSchema = z.strictObject({
  name: z.string().trim().min(1).max(191).optional(),
  ignored: backupIgnoredSchema.optional(),
  preset: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,63}$/)
    .optional(),
  whenEmpty: z.boolean().optional(),
  isLocked: z.boolean().default(false),
  mode: z.enum(['auto', 'offline', 'live']).default('auto'),
});
export type BackupOptions = z.infer<typeof backupOptionsSchema>;
export const backupRetentionSchema = z.strictObject({
  enabled: z.boolean().default(false),
  keepLast: z.number().int().min(1).max(100).default(7),
  minAgeDays: z.number().int().min(0).max(3650).optional(),
});

export function resolveBackupOptions(
  input: BackupOptions,
  policy?: GameBackupPolicy,
): BackupOptions {
  if (input.whenEmpty && !policy?.occupancyCheck) throw new DomainError('validation_failed');
  if (!input.preset) return input;
  const preset = policy?.presets?.find((entry) => entry.id === input.preset);
  if (!preset || input.ignored?.trim()) throw new DomainError('validation_failed');
  return {
    ...input,
    isLocked: preset.protected === true || input.isLocked,
    ignored: backupIgnoredSchema.parse(backupPresetIgnored(preset.paths)),
  };
}
/** Unknown integrations remain conservative. A request cannot weaken required policy. */
export function resolveBackupMode(
  mode: BackupOptions['mode'],
  policy: GameBackupPolicy = { offline: 'required' },
): 'offline' | 'live' {
  if (mode === 'live' && policy.offline === 'required') throw new DomainError('validation_failed');
  return mode === 'auto' ? (policy.offline === 'none' ? 'live' : 'offline') : mode;
}

/** Completion and automatic resumption are separate outcomes. A changed consent
 * generation suppresses resumption even if intent was later re-enabled. */
export function canResumeBackup(
  previous: { intent: string; generation: string | null; wasRunning: boolean },
  current: { intent: string; generation: string | null; automaticStartsPaused?: boolean },
) {
  return (
    previous.wasRunning &&
    !current.automaticStartsPaused &&
    !['manually_stopped', 'maintenance'].includes(current.intent) &&
    previous.intent === current.intent &&
    previous.generation === current.generation
  );
}

export function retainedBackupDeletions(
  previous: readonly { id: string; completedAt: Date | null }[],
  retention: z.infer<typeof backupRetentionSchema>,
  now: Date,
) {
  const cutoff = now.getTime() - (retention.minAgeDays ?? 0) * 86_400_000;
  return previous
    .slice(retention.keepLast - 1)
    .filter((row) => row.completedAt && row.completedAt.getTime() <= cutoff)
    .map((row) => row.id);
}

export type BackupSkipReason = 'players_connected' | 'occupancy_unknown';
export class MaintenanceAdmissionRefused extends Error {
  constructor(readonly rejection: DomainError) {
    super(rejection.code);
  }
}
export class SkipOccupiedMaintenance extends Error {
  constructor(readonly reason: BackupSkipReason | 'maintenance_inactive') {
    super(reason);
  }
}
/** The adapter invokes the second check immediately before it sends power. Only
 * this private pre-dispatch signal can turn an admitted stop into a skipped backup. */
export async function guardedBackupStop(
  count: (() => Promise<number | null>) | undefined,
  stop: (beforePower: () => Promise<void>) => Promise<void>,
): Promise<BackupSkipReason | null> {
  const verify = async () => {
    if (count) await assertMaintenanceEmpty(count);
  };
  try {
    await verify();
    await stop(verify);
    return null;
  } catch (error) {
    if (error instanceof SkipOccupiedMaintenance && error.reason !== 'maintenance_inactive')
      return error.reason;
    throw error;
  }
}

export async function assertMaintenanceEmpty(count: () => Promise<number | null>) {
  const players = await count();
  if (players === null || !Number.isSafeInteger(players) || players < 0)
    throw new SkipOccupiedMaintenance('occupancy_unknown');
  if (players > 0) throw new SkipOccupiedMaintenance('players_connected');
}
