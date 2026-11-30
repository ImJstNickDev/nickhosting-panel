import { DomainError } from '@nickhosting/core';
import { z } from 'zod';
import { type ObservedSetting, validSettingValue } from './setting-values.js';

const values = z
  .record(z.string().min(1).max(256), z.string().max(4096))
  .refine((settings) => Object.keys(settings).length <= 128);
const expectedSettings = z
  .record(
    z.string().min(1).max(256),
    z.strictObject({
      value: z.string().max(4096),
      pending: z.string().max(4096).nullable(),
    }),
  )
  .refine((value) => Object.keys(value).length <= 128);
export const satisfactoryOptionsUpdateSchema = z.strictObject({
  options: values.refine((value) => Object.keys(value).length > 0),
  expected: expectedSettings.optional(),
});
export function checkSatisfactorySettings(
  changes: Record<string, string>,
  current: Record<string, string>,
  pending: Record<string, string>,
  expected?: Record<string, ObservedSetting>,
) {
  if (expected && Object.keys(expected).length !== Object.keys(changes).length)
    throw new DomainError('validation_failed');
  for (const [key, value] of Object.entries(changes)) {
    if (!Object.hasOwn(current, key))
      throw new DomainError(expected ? 'conflict' : 'validation_failed');
    const before = current[key] as string;
    if (
      expected &&
      (!Object.hasOwn(expected, key) ||
        expected[key]?.value !== before ||
        expected[key]?.pending !== (pending[key] ?? null))
    )
      throw new DomainError('conflict');
    if (!validSettingValue(key, before, value)) throw new DomainError('validation_failed');
  }
}
/** Native GetAdvancedGameSettings, including the session's creative-mode state. */
export const satisfactoryAdvancedSettingsSchema = z.object({
  creativeModeEnabled: z.boolean(),
  advancedGameSettings: values,
});
export const satisfactoryAdvancedSettingsUpdateSchema = z.strictObject({
  settings: values.refine((settings) => Object.keys(settings).length > 0),
  expected: expectedSettings.optional(),
  expectedSessionName: z.string().min(1).max(4096),
  confirmEnable: z.boolean().default(false),
});
