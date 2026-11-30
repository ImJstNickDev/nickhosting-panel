import { z } from 'zod';
export const recoveryGroupIds = ['worlds', 'blueprints', 'settings', 'mods', 'other'] as const;
export type RecoveryGroup = (typeof recoveryGroupIds)[number];
export const satisfactoryRecoverySchema = z.strictObject({
  version: z.literal(1),
  preset: z.string().max(64),
  observedAt: z.iso.datetime(),
  gameBuild: z.number().int().positive().nullable(),
  groups: z
    .array(
      z.strictObject({
        id: z.enum(recoveryGroupIds),
        files: z.number().int().nonnegative(),
        bytes: z.number().int().nonnegative(),
      }),
    )
    .max(5),
  modProfileId: z.uuid().nullable(),
  modRevision: z.number().int().nonnegative().nullable(),
  lockedMods: z
    .array(
      z.strictObject({
        reference: z.string().min(1).max(128),
        version: z.string().min(1).max(256),
      }),
    )
    .max(512)
    .nullable(),
});
export type SatisfactoryRecoveryPoint = z.infer<typeof satisfactoryRecoverySchema>;

type PrivateModFields = 'lockedMods' | 'modProfileId' | 'modRevision';
export type PublicRecoveryPoint = Omit<SatisfactoryRecoveryPoint, PrivateModFields> &
  Partial<Pick<SatisfactoryRecoveryPoint, PrivateModFields>>;
export function publicRecoveryPoint(
  point: SatisfactoryRecoveryPoint,
  permissions: readonly string[],
): PublicRecoveryPoint {
  if (permissions.includes('game.satisfactory.mods.read')) return point;
  const { lockedMods: _mods, modRevision: _revision, modProfileId: _profile, ...summary } = point;
  return summary;
}

export type RecoveryVerification = {
  status:
    | 'verified'
    | 'incomplete'
    | 'unsupported-format'
    | 'unsupported-checksum'
    | 'checksum-mismatch'
    | 'invalid-archive'
    | 'inventory-mismatch'
    | 'invalid-save'
    | 'limit-exceeded';
  files: number;
  bytes: number;
  checkedHeaders: number;
  unsupportedHeaders: number;
};
