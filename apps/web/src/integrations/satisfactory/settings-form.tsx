import { useState } from 'react';
import {
  nativeBooleanChoices,
  networkQualities,
  numericSetting,
  type ObservedSetting,
  validSettingValue,
} from '../../../../../games/satisfactory/src/setting-values.js';
import { useFormat, useT } from '../../app/i18n.js';
import { useUnsavedChanges } from '../../components/navigation-guard.js';
import { Input, Select } from '../../components/ui.js';

const key = (name: string) => `games.satisfactory.api.${name}`;
const optionLabels: Record<string, string> = {
  'FG.DSAutoPause': 'autoPause',
  'FG.AutosaveInterval': 'autosaveInterval',
  'FG.DSAutoSaveOnDisconnect': 'saveOnDisconnect',
  'FG.ServerRestartTimeSlot': 'restartTime',
  'FG.EnableSeasonalEvents': 'seasonalEvents',
  'FG.AgreeToCrashUpload': 'crashReports',
  'FG.SendGameplayData': 'gameplayData',
  'FG.NetworkQuality': 'networkQuality',
  'FG.WeatherPreset': 'weatherPreset',
  'FG.GameRules.NoBuildCost': 'noBuildCost',
  'FG.GameRules.NoPower': 'noPower',
  'FG.GameRules.NoFuel': 'noFuel',
  'FG.GameRules.DisableArachnidCreatures': 'disableArachnids',
};

function formatSetting(name: string, value: string, t: ReturnType<typeof useT>) {
  const choices = nativeBooleanChoices(name, value);
  if (choices) return t(key(choices[1] === value ? 'enabled' : 'disabled'));
  if (name === 'FG.NetworkQuality' && /^[0-3]$/.test(value))
    return t(key(`quality.${networkQualities[Number(value)]}`));
  if (name === 'FG.WeatherPreset' && value === '0') return t(key('defaultWeather'));
  return value;
}
function settingLabel(name: string, t: ReturnType<typeof useT>) {
  if (name === 'FG.GameRules.NoBuildCost') return t(key('advanced.noBuildCost'));
  return Object.hasOwn(optionLabels, name) ? t(key(`option.${optionLabels[name]}`)) : name;
}
function SettingField({
  name,
  value,
  original,
  disabled,
  hint,
  onChange,
}: {
  name: string;
  value: string;
  original: string;
  disabled: boolean;
  hint?: string;
  onChange: (event: { target: { value: string } }) => void;
}) {
  const t = useT();
  const label = settingLabel(name, t);
  const choices =
    nativeBooleanChoices(name, value) ??
    (name === 'FG.NetworkQuality' && /^[0-3]$/.test(value)
      ? networkQualities.map((_, i) => String(i))
      : undefined);
  const numeric = numericSetting(name, original);
  return choices ? (
    <div className="satisfactory-setting-choice">
      <Select label={label} value={value} disabled={disabled} onChange={onChange}>
        {choices.map((item) => (
          <option key={item} value={item}>
            {formatSetting(name, item, t)}
          </option>
        ))}
      </Select>
      {hint && <small>{hint}</small>}
    </div>
  ) : (
    <Input
      label={label}
      hint={
        hint ??
        (name === 'FG.WeatherPreset' && value === '0' ? t(key('defaultWeather')) : undefined)
      }
      {...(numeric ? { type: 'number', ...numeric } : {})}
      value={value}
      disabled={disabled}
      maxLength={4096}
      onChange={onChange}
    />
  );
}

type Change = ObservedSetting & { to: string };
export type SettingsData = {
  values: Record<string, string>;
  pending?: Record<string, string>;
  sessionName?: string | null;
  creativeModeEnabled?: boolean;
  observedAt?: string;
};
type Update = {
  changes: Record<string, string>;
  expected: Record<string, ObservedSetting>;
  sessionName?: string;
  confirmEnable: boolean;
};
export function SettingsForm({
  mode,
  data,
  canEdit,
  canApply,
  busy,
  onApply,
}: {
  mode: 'options' | 'advanced';
  data?: SettingsData;
  canEdit: boolean;
  canApply: boolean;
  busy: boolean;
  onApply: (update: Update) => Promise<boolean>;
}) {
  const t = useT(),
    format = useFormat();
  const [changes, setChanges] = useState<Record<string, Change>>({});
  const [draftSession, setSession] = useState<string>();
  const [confirmEnable, setEnable] = useState(false);
  const dirty = Object.entries(changes);
  useUnsavedChanges(dirty.length > 0, busy);
  if (!data) return null;
  const advanced = mode === 'advanced';
  const worldChanged = advanced && dirty.length > 0 && draftSession !== data.sessionName;
  const conflict = dirty.some(
    ([name, c]) => c.value !== data.values[name] || c.pending !== (data.pending?.[name] ?? null),
  );
  const invalid = dirty.some(([name, c]) => !validSettingValue(name, c.value, c.to));
  const editable = canEdit && !busy && (!advanced || Boolean(data.sessionName)) && !worldChanged;
  const canSubmit =
    editable &&
    canApply &&
    dirty.length > 0 &&
    !conflict &&
    !invalid &&
    (!advanced || data.creativeModeEnabled || confirmEnable);
  const reset = () => {
    setChanges({});
    setEnable(false);
    setSession(undefined);
  };
  return (
    <form
      className="satisfactory-settings-options"
      aria-busy={busy}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!canSubmit) return;
        const expected = Object.fromEntries(
          dirty.map(([name, { value, pending }]) => [name, { value, pending }]),
        );
        const updates = Object.fromEntries(dirty.map(([name, c]) => [name, c.to]));
        if (await onApply({ changes: updates, expected, sessionName: draftSession, confirmEnable }))
          reset();
      }}
    >
      <h3>{t(key(advanced ? 'advancedTitle' : 'options'))}</h3>
      {data.observedAt && (
        <small className="muted">
          <time dateTime={data.observedAt}>
            {t(key('lastObservation'), { time: format.date(data.observedAt) })}
          </time>
        </small>
      )}
      {advanced && !data.sessionName && (
        <p>{t(key(data.observedAt ? 'unboundObservation' : 'advancedNoWorld'))}</p>
      )}
      {advanced && data.sessionName && (
        <p>{t(key(data.creativeModeEnabled ? 'advancedEnabled' : 'advancedDisabled'))}</p>
      )}
      {worldChanged && <p role="alert">{t(key('advancedWorldChanged'))}</p>}
      {!worldChanged && conflict && <p role="alert">{t(key('changedSinceReview'))}</p>}
      {Object.keys(data.values).length === 0 && (
        <p>{t(key(advanced ? 'advancedEmpty' : 'optionsEmpty'))}</p>
      )}
      <div className="satisfactory-option-fields">
        {Object.entries(data.values).map(([name, value]) => (
          <SettingField
            key={name}
            name={name}
            original={value}
            value={changes[name]?.to ?? data.pending?.[name] ?? value}
            hint={
              data.pending?.[name] !== undefined
                ? t(key('pendingValue'), { value: formatSetting(name, data.pending[name], t) })
                : undefined
            }
            disabled={!editable}
            onChange={(event) => {
              if (!dirty.length && advanced) setSession(data.sessionName ?? undefined);
              const to = event.target.value;
              setChanges((previous) => {
                const next = { ...previous };
                if (to === (data.pending?.[name] ?? value)) delete next[name];
                else
                  next[name] = {
                    value: previous[name]?.value ?? value,
                    pending:
                      previous[name]?.pending !== undefined
                        ? previous[name].pending
                        : (data.pending?.[name] ?? null),
                    to,
                  };
                return next;
              });
            }}
          />
        ))}
      </div>
      {dirty.length > 0 && (
        <div className="sf-settings-review">
          <h4>{t(key('changesToApply'))}</h4>
          <dl>
            {dirty.map(([name, change]) => (
              <div key={name}>
                <dt>{settingLabel(name, t)}</dt>
                <dd>
                  <span className="sr-only">{t(key('priorValue'))} </span>
                  <del>{formatSetting(name, change.pending ?? change.value, t)}</del>{' '}
                  <span aria-hidden="true">→</span>{' '}
                  <span className="sr-only">{t(key('newValue'))} </span>
                  <ins>{formatSetting(name, change.to, t)}</ins>
                </dd>
              </div>
            ))}
          </dl>
          {data.observedAt && <p>{t(key('draftOffline'))}</p>}
        </div>
      )}
      {advanced && data.sessionName && !data.creativeModeEnabled && (
        <label className="satisfactory-settings-confirm">
          <input
            type="checkbox"
            checked={confirmEnable}
            disabled={!editable}
            onChange={(event) => setEnable(event.target.checked)}
          />
          {t(key('advancedConfirm'))}
        </label>
      )}
      {canEdit && (
        <div className="form-footer">
          <button
            type="button"
            className="secondary"
            disabled={busy || !dirty.length}
            onClick={reset}
          >
            {t('web.cancel')}
          </button>
          <button type="submit" disabled={!canSubmit}>
            {t('web.save')}
          </button>
        </div>
      )}
    </form>
  );
}
