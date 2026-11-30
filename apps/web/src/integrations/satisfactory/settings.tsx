import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { useT } from '../../app/i18n.js';
import { useSession } from '../../app/session.js';
import { useUnsavedChanges } from '../../components/navigation-guard.js';
import { ErrorNotice, Input, Loading } from '../../components/ui.js';
import { fileSaveScope } from '../../features/file-background-save.js';
import '../../components/workspace-controls.css';
import type { GameSectionViewProps } from '../../features/game-section-view.js';
import { FicsitHeader } from './ficsit.js';
import { type SettingsData, SettingsForm } from './settings-form.js';
import './settings.css';

const key = (name: string) => `games.satisfactory.api.${name}`;
type Options = {
  serverOptions: Record<string, string>;
  pendingServerOptions: Record<string, string>;
};
export function SatisfactorySettingsSection(props: GameSectionViewProps) {
  const identity = useSession();
  if (identity.error)
    return <ErrorNotice error={identity.error} retry={() => void identity.refetch()} />;
  if (!identity.data) return <Loading />;
  const scope = JSON.stringify([
    props.serverId,
    props.canManage,
    props.permissionKeys.includes('game.satisfactory.settings.credentials'),
    ...fileSaveScope(identity.data),
  ]);
  return <SettingsPanel key={scope} {...props} scope={scope} />;
}
function SettingsPanel(props: GameSectionViewProps & { scope: string }) {
  const t = useT(),
    base = `/v1/servers/${encodeURIComponent(props.serverId)}/satisfactory/api`;
  const [token, setToken] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(),
    [saved, setSaved] = useState(false);
  const submitting = useRef(false);
  const [replaceToken, setReplaceToken] = useState(false);
  useUnsavedChanges(token.length > 0, busy);
  const config = useQuery({
    queryKey: ['satisfactory-api', props.serverId, props.scope],
    queryFn: ({ signal }) => api<{ configured: boolean }>(base, { signal }),
  });
  const online = props.runtimeState === 'running' || props.runtimeState === 'online';
  const enabled = config.data?.configured === true && online;
  const options = useQuery({
    queryKey: ['satisfactory-options', props.serverId, props.runtimeState, props.scope],
    enabled,
    queryFn: ({ signal }) => api<Options>(`${base}/options`, { signal }),
  });
  const advanced = useQuery({
    queryKey: ['satisfactory-advanced-settings', props.serverId, props.runtimeState, props.scope],
    enabled,
    queryFn: ({ signal }) =>
      api<{
        sessionName: string | null;
        creativeModeEnabled: boolean;
        advancedGameSettings: Record<string, string>;
      }>(`${base}/advanced-settings`, { signal }),
  });
  const observation = useQuery({
    queryKey: ['satisfactory-settings-observation', props.serverId, props.scope],
    enabled: config.data?.configured === true && !online,
    queryFn: ({ signal }) =>
      api<{
        options: (Options & { observedAt: string }) | null;
        advanced: {
          sessionName: string | null;
          observedAt: string;
          creativeModeEnabled: boolean;
          advancedGameSettings: Record<string, string>;
        } | null;
      }>(`${base}/settings-observation`, { signal }),
  });
  const historical = online ? undefined : observation.data;
  const serverOptions = online ? options.data : historical?.options;
  const worldOptions = online ? advanced.data : historical?.advanced;
  const canEdit =
    props.canManage && !props.pending && config.data?.configured === true && !config.error;
  const canManageToken = props.permissionKeys.includes('game.satisfactory.settings.credentials');
  const editable = canManageToken && !props.pending && !busy;
  async function saveToken() {
    if (!editable || !online || token.length === 0) return;
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      await api(`${base}/token`, { method: 'PUT', body: { token } });
      setToken('');
      setReplaceToken(false);
      setSaved(true);
      await config.refetch();
      await Promise.all([options.refetch(), advanced.refetch()]);
    } catch (cause) {
      setError(cause);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  async function applySettings(
    mode: 'options' | 'advanced',
    updates: Parameters<React.ComponentProps<typeof SettingsForm>['onApply']>[0],
  ) {
    const query = mode === 'options' ? options : advanced;
    if (!canEdit || !online || busy || submitting.current || query.isError || !query.isSuccess)
      return false;
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      const body =
        mode === 'options'
          ? { options: updates.changes, expected: updates.expected }
          : {
              settings: updates.changes,
              expected: updates.expected,
              expectedSessionName: updates.sessionName,
              confirmEnable: updates.confirmEnable,
            };
      await api(`${base}/${mode === 'options' ? 'options' : 'advanced-settings'}`, {
        method: 'PUT',
        body,
      });
      setSaved(true);
      await query.refetch();
      return true;
    } catch (failure) {
      setError(failure);
      await query.refetch();
      return false;
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const serverValues: SettingsData | undefined = serverOptions
    ? {
        values: serverOptions.serverOptions,
        pending: serverOptions.pendingServerOptions,
        observedAt: historical?.options?.observedAt,
      }
    : undefined;
  const worldValues: SettingsData | undefined = worldOptions
    ? {
        values: worldOptions.advancedGameSettings,
        creativeModeEnabled: worldOptions.creativeModeEnabled,
        sessionName: worldOptions.sessionName,
        observedAt: historical?.advanced?.observedAt,
      }
    : undefined;
  return (
    <section className="workspace-surface ficsit-surface satisfactory-settings">
      <FicsitHeader title={t(key('title'))} />
      <div className="satisfactory-settings-body">
        {(error ??
          config.error ??
          (online ? (options.error ?? advanced.error) : observation.error)) != null && (
          <ErrorNotice
            error={
              error ??
              config.error ??
              (online ? (options.error ?? advanced.error) : observation.error)
            }
          />
        )}
        {config.isPending ? (
          <p role="status">{t('web.loading')}</p>
        ) : (
          <p>
            {t(
              key(
                config.data?.configured
                  ? online && options.isSuccess && !options.isError
                    ? 'connected'
                    : 'configured'
                  : 'unconfigured',
              ),
            )}
          </p>
        )}
        {canManageToken && config.data?.configured && !replaceToken && (
          <button
            type="button"
            className="secondary satisfactory-token-toggle"
            onClick={() => setReplaceToken(true)}
          >
            {t(key('replaceToken'))}
          </button>
        )}
        {canManageToken && (!config.data?.configured || replaceToken) && (
          <form
            className="satisfactory-settings-connection"
            aria-busy={busy}
            onSubmit={(event) => {
              event.preventDefault();
              void saveToken();
            }}
          >
            <Input
              label={t(key('token'))}
              hint={
                online && options.isSuccess && !options.isError ? undefined : t(key('tokenHelp'))
              }
              type="password"
              autoComplete="off"
              value={token}
              maxLength={8192}
              onChange={(event) => setToken(event.target.value)}
              disabled={!editable}
            />
            <div className="form-footer">
              <button type="submit" disabled={!editable || !online || token.length === 0}>
                {t('web.save')}
              </button>
            </div>
          </form>
        )}
        {!online && !serverValues && !worldValues && !observation.isFetching && (
          <p>{t(key('startFirst'))}</p>
        )}
        {saved && <p role="status">{t(key('saved'))}</p>}
        {((enabled && (options.isPending || advanced.isPending)) ||
          (!online && config.data?.configured && observation.isPending)) && (
          <p role="status">{t('web.loading')}</p>
        )}
        {(config.isError ||
          (online ? options.isError || advanced.isError : observation.isError)) && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              void config.refetch();
              if (enabled) {
                void options.refetch();
                void advanced.refetch();
              } else if (!online && config.data?.configured) void observation.refetch();
            }}
          >
            {t(key('retry'))}
          </button>
        )}
        <SettingsForm
          mode="options"
          data={serverValues}
          canEdit={canEdit}
          canApply={online && options.isSuccess && !options.isError}
          busy={busy}
          onApply={(updates) => applySettings('options', updates)}
        />
        <SettingsForm
          mode="advanced"
          data={worldValues}
          canEdit={canEdit}
          canApply={online && advanced.isSuccess && !advanced.isError}
          busy={busy}
          onApply={(updates) => applySettings('advanced', updates)}
        />
      </div>
    </section>
  );
}
