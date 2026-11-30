import { satisfies, validRange } from 'semver';
import { z } from 'zod';

export const satisfactoryModReferenceSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,127}$/);
export const satisfactoryModVersionSchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .refine(
    (value) =>
      /^[0-9A-Za-z.*+<>=~^|, -]+$/.test(value) && validRange(value.replaceAll(',', ' ')) !== null,
  );
export function satisfiesSatisfactoryModVersion(version: string, constraint: string): boolean {
  return satisfies(version, constraint.replaceAll(',', ' '));
}
export const satisfactoryModTargetsSchema = z
  .array(z.enum(['Windows', 'WindowsServer', 'LinuxServer']))
  .min(1)
  .max(3)
  .refine((targets) => new Set(targets).size === targets.length);
export const satisfactoryModSelectionSchema = z
  .array(
    z.strictObject({
      reference: satisfactoryModReferenceSchema,
      version: satisfactoryModVersionSchema,
      enabled: z.boolean().optional(),
    }),
  )
  .max(256)
  .superRefine((items, ctx) => {
    if (new Set(items.map((item) => item.reference)).size !== items.length)
      ctx.addIssue({ code: 'custom', message: 'duplicate_mod_reference' });
  });
export const satisfactoryModLockSchema = z.object({
  version: z.literal(1),
  mods: z.record(
    satisfactoryModReferenceSchema,
    z.object({
      version: z.string(),
      dependencies: z.record(z.string(), z.string()).nullable(),
      targets: z.record(z.string(), z.object({ hash: z.string(), link: z.url() })),
    }),
  ),
});
export type SatisfactoryModSelection = z.infer<typeof satisfactoryModSelectionSchema>;
export type SatisfactoryModLock = z.infer<typeof satisfactoryModLockSchema>;
