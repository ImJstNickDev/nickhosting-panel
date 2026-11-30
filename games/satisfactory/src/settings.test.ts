import { expect, it } from 'vitest';
import {
  checkSatisfactorySettings,
  satisfactoryAdvancedSettingsSchema,
  satisfactoryAdvancedSettingsUpdateSchema,
} from './settings.js';

it('validates the actual native creative-mode envelope and string settings', () => {
  expect(
    satisfactoryAdvancedSettingsSchema.parse({
      creativeModeEnabled: false,
      advancedGameSettings: { 'FG.GameRules.NoBuildCost': 'False' },
    }).creativeModeEnabled,
  ).toBe(false);
  expect(satisfactoryAdvancedSettingsSchema.safeParse({ advancedGameSettings: {} }).success).toBe(
    false,
  );
  expect(
    satisfactoryAdvancedSettingsSchema.safeParse({
      creativeModeEnabled: true,
      advancedGameSettings: { setting: true },
    }).success,
  ).toBe(false);
});
it('requires bounded nonempty updates and explicit boolean enable consent', () => {
  expect(
    satisfactoryAdvancedSettingsUpdateSchema.parse({
      settings: { option: 'value' },
      expectedSessionName: 'Factory',
    }).confirmEnable,
  ).toBe(false);
  for (const input of [
    { settings: {} },
    { settings: { option: 'value' }, confirmEnable: 'true' },
    { settings: { option: 'value' }, injected: true },
    { settings: { option: 'x'.repeat(4097) } },
    {
      settings: Object.fromEntries(Array.from({ length: 129 }, (_, i) => [`option${i}`, 'value'])),
    },
  ])
    expect(
      satisfactoryAdvancedSettingsUpdateSchema.safeParse({
        expectedSessionName: 'Factory',
        ...input,
      }).success,
    ).toBe(false);
});

it('revalidates each reviewed base and queued value and rejects an unknown target or invalid control value', () => {
  const values = {
    'FG.NetworkQuality': '1',
    Custom: 'abc',
    'FG.AutosaveInterval': '300.0',
    'FG.ServerRestartTimeSlot': '1440.0',
  };
  const expected = { 'FG.NetworkQuality': { value: '1', pending: null } };
  expect(() =>
    checkSatisfactorySettings({ 'FG.NetworkQuality': '2' }, values, {}, expected),
  ).not.toThrow();
  expect(() =>
    checkSatisfactorySettings(
      { 'FG.NetworkQuality': '2' },
      values,
      { 'FG.NetworkQuality': '3' },
      expected,
    ),
  ).toThrow();
  expect(() =>
    checkSatisfactorySettings(
      { 'FG.NetworkQuality': '2' },
      { ...values, 'FG.NetworkQuality': '0' },
      {},
      expected,
    ),
  ).toThrow();
  const invalidCases: Record<string, string>[] = [
    { Unobserved: 'text' },
    { 'FG.NetworkQuality': '9' },
    { 'FG.AutosaveInterval': '-2' },
    { 'FG.ServerRestartTimeSlot': '1440.5' },
  ];
  for (const changes of invalidCases) {
    expect(() => checkSatisfactorySettings(changes, values, {})).toThrow();
  }
  expect(() =>
    checkSatisfactorySettings(
      {
        Custom: 'unmapped text',
        'FG.ServerRestartTimeSlot': '1440',
        'FG.AutosaveInterval': '7200',
      },
      values,
      {},
    ),
  ).not.toThrow();
});
