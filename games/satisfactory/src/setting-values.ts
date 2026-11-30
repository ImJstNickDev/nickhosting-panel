/** Native values are strings. Unknown keys and future representations remain editable as text. */
const booleans = new Set([
  'FG.DSAutoPause',
  'FG.DSAutoSaveOnDisconnect',
  'FG.EnableSeasonalEvents',
  'FG.AgreeToCrashUpload',
  'FG.SendGameplayData',
  'FG.GameRules.NoBuildCost',
  'FG.GameRules.NoPower',
  'FG.GameRules.NoFuel',
  'FG.GameRules.DisableArachnidCreatures',
]);
export const networkQualities = ['low', 'medium', 'high', 'ultra'] as const;
export type ObservedSetting = { value: string; pending: string | null };
export function nativeBooleanChoices(name: string, value: string): string[] | undefined {
  if (!booleans.has(name)) return undefined;
  if (/^[01]$/.test(value)) return ['0', '1'];
  if (!/^(true|false)$/i.test(value)) return undefined;
  const choices =
    value === value.toUpperCase()
      ? ['FALSE', 'TRUE']
      : /^[A-Z]/.test(value)
        ? ['False', 'True']
        : ['false', 'true'];
  return choices.includes(value) ? choices : undefined;
}
export function numericSetting(name: string, original: string) {
  if (!/^\d+(?:\.\d+)?$/.test(original)) return undefined;
  const observed = Number(original);
  if (name === 'FG.AutosaveInterval' && observed <= 7200)
    return { min: 0, max: 7200, step: 'any' as const };
  if (name === 'FG.ServerRestartTimeSlot' && observed <= 1440 && Number.isInteger(observed))
    return { min: 0, max: 1440, step: 1 as const };
  return undefined;
}
export function validSettingValue(name: string, current: string, next: string): boolean {
  const choices = nativeBooleanChoices(name, current);
  if (choices) return choices.includes(next);
  if (name === 'FG.NetworkQuality' && /^[0-3]$/.test(current)) return /^[0-3]$/.test(next);
  const number = numericSetting(name, current);
  if (!number) return true;
  return (
    /^\d+(?:\.\d+)?$/.test(next) &&
    Number(next) >= number.min &&
    Number(next) <= number.max &&
    (number.step === 'any' || Number.isInteger(Number(next)))
  );
}
