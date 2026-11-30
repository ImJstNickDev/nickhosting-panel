import { DomainError } from '@nickhosting/core';
import { z } from 'zod';
import {
  blueprintFileName,
  blueprintSessionDirectory,
} from '../../../games/satisfactory/src/blueprints.js';

const session = z.string().refine((value) => blueprintSessionDirectory(value) !== undefined);
const name = z
  .string()
  .refine(
    (value) => blueprintFileName(`${value}.sbpcfg`)?.name === value && value.trim() === value,
  );
const common = {
  operationId: z.uuid(),
  session,
  name,
  observed: z
    .array(
      z.strictObject({
        name: z.string().refine((value) => blueprintFileName(value) !== undefined),
        size: z.number().int().nonnegative().safe(),
        modified_at: z
          .string()
          .max(64)
          .refine((value) => Number.isFinite(Date.parse(value))),
      }),
    )
    .min(1)
    .max(2),
};
const schema = z.discriminatedUnion('action', [
  z.strictObject({
    ...common,
    action: z.literal('copy'),
    destinationSession: session,
    destinationName: name.optional(),
  }),
  z.strictObject({ ...common, action: z.literal('rename'), destinationName: name }),
  z.strictObject({ ...common, action: z.literal('delete') }),
]);
export type BlueprintCommand = z.infer<typeof schema>;

export function parseBlueprintCommand(input: unknown): BlueprintCommand {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new DomainError('validation_failed');
  const value = parsed.data;
  const kinds = new Set<string>();
  for (const observed of value.observed) {
    const member = blueprintFileName(observed.name);
    if (!member || member.name !== value.name || kinds.has(member.kind))
      throw new DomainError('validation_failed');
    kinds.add(member.kind);
  }
  if (
    !kinds.has('blueprint') ||
    (value.action === 'rename' && value.destinationName === value.name) ||
    (value.action === 'copy' &&
      value.destinationSession === value.session &&
      (value.destinationName ?? value.name) === value.name)
  )
    throw new DomainError('validation_failed');
  value.observed.sort((a, b) => (a.name < b.name ? -1 : a.name === b.name ? 0 : 1));
  return value;
}
