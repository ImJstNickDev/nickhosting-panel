import { blueprintSessionDirectory } from '@nickhosting/satisfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { satisfactorySaveTime } from '../../../../../games/satisfactory/src/save-time.js';
import {
  type SatisfactoryStartingLocation,
  satisfactorySaveDirectory,
  satisfactoryStartingLocations,
} from '../../../../../games/satisfactory/src/world-paths.js';
import { api, download } from '../../api/client.js';
import { useFormat, useLocale, useT } from '../../app/i18n.js';
import { useUnsavedChanges } from '../../components/navigation-guard.js';
import { ConfirmDialog, ErrorNotice, Input } from '../../components/ui.js';
import { IconAction, Pagination, SearchField } from '../../components/workspace-controls.js';
import type { GameSectionViewProps } from '../../features/game-section-view.js';
import { fileDirectoryQuery } from '../../features/service-contracts.js';
import { BlueprintLibrary, blueprintSearch } from './blueprint-library.js';
import { FicsitHeader, FicsitUpdated } from './ficsit.js';
import { WorldSaveFiles, worldFilesSearch } from './world-files.js';
import { WorldModProfile } from './world-mod-profile.js';
import { type SaveAnnotation, SaveNoteEditor, useSaveAnnotations } from './world-save-note.js';
import { WorldTestCopy } from './world-test-copy.js';
import { useWorldTransition } from './world-transition.js';
import { type WorldSave as Save, useWorldsStream, type WorldSession } from './worlds-stream.js';
import './worlds.css';

const key = (name: string) => `games.satisfactory.worlds.${name}`;
type Action = { kind: 'save' | 'create' } | { kind: 'load'; save: Save };
type Retention = {
  defaultKeep: number;
  minimumKeep: number;
  maximumKeep: number;
  environmentLocked: boolean;
  policies: { sessionName: string; keep: number }[];
};
const category = (save: Save) =>
  save.safety ? 'safety' : /(?:^|_)autosave(?:_\d+)?$/i.test(save.saveName) ? 'autosave' : 'manual';

export function SatisfactoryWorldsSection(props: GameSectionViewProps) {
  const [params] = useSearchParams();
  const scope = JSON.stringify([
    props.serverId,
    fileDirectoryQuery(props.serverId, '').queryKey[3],
    props.canManage,
    ...props.permissionKeys,
  ]);
  if (params.get('saveFiles') === '1' && props.permissionKeys.includes('files.read')) {
    return (
      <WorldSaveFiles
        key={scope}
        serverId={props.serverId}
        canWrite={props.permissionKeys.includes('files.write')}
      />
    );
  }
  const session = params.get('blueprints');
  if (session !== null && props.permissionKeys.includes('files.read')) {
    return (
      <BlueprintLibrary
        key={JSON.stringify([scope, session])}
        serverId={props.serverId}
        session={session}
        canWrite={props.permissionKeys.includes('files.write')}
        canDelete={props.permissionKeys.includes('files.delete')}
      />
    );
  }
  return <WorldSessions key={scope} {...props} />;
}

function WorldSessions(props: GameSectionViewProps) {
  const t = useT(),
    format = useFormat(),
    client = useQueryClient();
  const { locale } = useLocale();
  const [params, setParams] = useSearchParams();
  const selectedName = params.get('world');
  function openWorld(name?: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (name === undefined) next.delete('world');
      else next.set('world', name);
      return next;
    });
  }
  const base = `/v1/servers/${encodeURIComponent(props.serverId)}/satisfactory/api`;
  const online = props.runtimeState === 'running' || props.runtimeState === 'online';
  const [search, setSearch] = useState(''),
    [page, setPage] = useState(0);
  const [action, setAction] = useState<Action>(),
    [name, setName] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  const [completed, setCompleted] = useState(false);
  const [startingLocation, setStartingLocation] = useState<SatisfactoryStartingLocation>('');
  const [retentionBusy, setRetentionBusy] = useState(false),
    [retentionError, setRetentionError] = useState<unknown>();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const lock = useRef(false);
  useUnsavedChanges(Boolean(action && name), busy);
  const worlds = useWorldsStream(props.serverId, props.runtimeState, false);
  const transition = useWorldTransition(props.serverId, online, () => {
    void worlds.refetch();
  });
  const changing =
    transition.observation?.phase === 'requested' || transition.observation?.phase === 'waiting';
  const retentionKey = [
    'satisfactory-worlds-retention',
    props.serverId,
    fileDirectoryQuery(props.serverId, '').queryKey[3],
  ] as const;
  const retention = useQuery({
    queryKey: retentionKey,
    queryFn: ({ signal }) => api<Retention>(`${base}/worlds/retention`, { signal }),
  });
  const editable =
    props.canManage &&
    online &&
    worlds.view.phase === 'ready' &&
    !worlds.isFetching &&
    !props.pending &&
    !busy &&
    !changing;
  const sessions = useMemo(
    () =>
      worlds.view.sessions
        .map((session, index) => ({ session, index }))
        .filter(({ session }) =>
          session.sessionName.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
        ),
    [worlds.view.sessions, search],
  );
  const selected = worlds.view.sessions.find((session) => session.sessionName === selectedName);
  const annotations = useSaveAnnotations(props.serverId, selectedName ?? '', Boolean(selected));
  const lastPage = Math.max(0, Math.ceil(sessions.length / 12) - 1),
    currentPage = Math.min(page, lastPage);
  const age = worlds.view.observedAt ? Math.max(0, (now - worlds.view.observedAt) / 1000) : 0;
  const unit = age >= 86400 ? 'day' : age >= 3600 ? 'hour' : 'minute';
  const relative =
    age < 60
      ? t('games.satisfactory.overview.justNow')
      : new Intl.RelativeTimeFormat(locale === 'it' ? 'it' : 'en', { numeric: 'always' }).format(
          -Math.floor(age / (unit === 'day' ? 86400 : unit === 'hour' ? 3600 : 60)),
          unit,
        );
  async function updateRetention(sessionName: string, keep: number) {
    if (retentionBusy || !props.canManage) return;
    setRetentionBusy(true);
    setRetentionError(undefined);
    try {
      const result = await api<Retention>(`${base}/worlds/retention`, {
        method: 'PUT',
        body: { sessionName, keep },
      });
      client.setQueryData(retentionKey, result);
    } catch (cause) {
      setRetentionError(cause);
    } finally {
      setRetentionBusy(false);
    }
  }
  const nameExists =
    worlds.view.sessions.some((session) =>
      session.saveHeaders.some((save) => save.saveName.toLowerCase() === name.toLowerCase()),
    ) === true;
  const nameValid =
    action?.kind === 'save'
      ? /^[A-Za-z0-9_-]{1,80}$/.test(name) && !nameExists
      : name.trim().length > 0 &&
        name.length <= 128 &&
        !/[\\/]/.test(name) &&
        !Array.from(name).some((character) => character.charCodeAt(0) < 32) &&
        !worlds.view.sessions.some(
          (session) => session.sessionName.toLowerCase() === name.trim().toLowerCase(),
        );
  function choose(next: Action) {
    setAction(next);
    setStartingLocation('');
    transition.clear();
    setName('');
    setError(undefined);
    setCompleted(false);
  }
  async function submit() {
    if (!action || !editable || lock.current || (action.kind !== 'load' && !nameValid)) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    setCompleted(false);
    try {
      await api(`${base}/worlds/${action.kind}`, {
        method: 'POST',
        body:
          action.kind === 'load'
            ? { saveName: action.save.saveName, confirm: true }
            : action.kind === 'save'
              ? { saveName: name }
              : {
                  sessionName: name.trim(),
                  ...(startingLocation ? { startingLocation } : {}),
                  confirm: true,
                },
      });
      if (action.kind === 'create') transition.start(name.trim());
      if (action.kind === 'load') transition.start(action.save.sessionName);
      setAction(undefined);
      setName('');
      setCompleted(true);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['satisfactory-worlds', props.serverId] }),
        client.invalidateQueries({ queryKey: ['satisfactory-state', props.serverId] }),
        client.invalidateQueries({ queryKey: ['satisfactory-overview', props.serverId] }),
        client.invalidateQueries({ queryKey: ['satisfactory-advanced-settings', props.serverId] }),
      ]);
    } catch (cause) {
      setError(cause);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="workspace-surface ficsit-surface satisfactory-worlds">
      <FicsitHeader
        title={t(key('heading'))}
        source={
          worlds.view.source
            ? t(
                key(
                  worlds.view.source === 'live' && worlds.view.phase === 'ready'
                    ? 'live'
                    : 'cached',
                ),
              )
            : undefined
        }
        live={worlds.view.source === 'live' && worlds.view.phase === 'ready'}
      />
      <div className="satisfactory-worlds-body">
        <div className="satisfactory-worlds-toolbar">
          {selectedName !== null && (
            <button type="button" className="secondary" onClick={() => openWorld()}>
              {t(key('back'))}
            </button>
          )}
          <div className="actions">
            {props.permissionKeys.includes('files.read') &&
              (selectedName === null ||
                (selected && blueprintSessionDirectory(selected.sessionName))) && (
                <Link
                  className="button secondary"
                  to={blueprintSearch(params, selected?.sessionName ?? '')}
                >
                  {t(key('blueprintLibrary'))}
                </Link>
              )}
            {props.canManage && (
              <>
                {(selectedName === null ||
                  (selected &&
                    worlds.view.sessions.indexOf(selected) ===
                      worlds.view.currentSessionIndex)) && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={!editable}
                    onClick={() => choose({ kind: 'save' })}
                  >
                    {t(key('save'))}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!editable}
                  onClick={() => choose({ kind: 'create' })}
                >
                  {t(key('create'))}
                </button>
              </>
            )}
          </div>
        </div>
        {worlds.error != null && <ErrorNotice error={worlds.error} />}
        {!worlds.view.configured && <p>{t(key('unconfigured'))}</p>}
        {worlds.view.phase === 'starting' && <p role="status">{t(key('starting'))}</p>}
        {worlds.view.phase === 'offline' && <p role="status">{t(key('startFirst'))}</p>}
        {worlds.isFetching && <p role="status">{t(key('refreshing'))}</p>}
        {!worlds.view.known && !worlds.isFetching && <p>{t(key('unknown'))}</p>}
        {!props.canManage && <p>{t(key('readOnly'))}</p>}
        {props.pending && <p role="status">{t(key('pending'))}</p>}
        {completed && !transition.observation && <p role="status">{t(key('completed'))}</p>}
        {transition.observation && (
          <p role="status">
            {t(key(`transition.${transition.observation.phase}`), {
              name: transition.observation.session,
            })}
          </p>
        )}
        {transition.error != null && <ErrorNotice error={transition.error} />}
        {selected && annotations.error != null && <ErrorNotice error={annotations.error} />}
        {retentionError != null && <ErrorNotice error={retentionError} />}
        {retention.error != null && <ErrorNotice error={retention.error} />}
        {selectedName === null && (worlds.view.known || worlds.view.sessions.length > 0) && (
          <>
            <SearchField
              label={t(key('search'))}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
            {sessions.length === 0 ? (
              <p role="status">
                {t(key(search.trim() ? 'noMatches' : worlds.view.known ? 'empty' : 'refreshing'))}
              </p>
            ) : (
              <div className="satisfactory-worlds-list">
                {sessions
                  .slice(currentPage * 12, (currentPage + 1) * 12)
                  .map(({ session, index }) => (
                    <WorldCard
                      key={session.sessionName}
                      session={session}
                      active={index === worlds.view.currentSessionIndex}
                      historical={worlds.view.source !== 'live' || worlds.view.phase !== 'ready'}
                      canManage={props.canManage}
                      editable={editable}
                      load={(save) => choose({ kind: 'load', save })}
                      retention={retention.data}
                      retentionBusy={retentionBusy}
                      updateRetention={updateRetention}
                      open={() => openWorld(session.sessionName)}
                    />
                  ))}
              </div>
            )}
            {lastPage > 0 && (
              <Pagination
                label={t(key('worldPages'))}
                previousLabel={t(key('previous'))}
                nextLabel={t(key('next'))}
                summary={t(key('page'), { page: currentPage + 1, total: lastPage + 1 })}
                canPrevious={currentPage > 0}
                canNext={currentPage < lastPage}
                onPrevious={() => setPage(currentPage - 1)}
                onNext={() => setPage(currentPage + 1)}
              />
            )}
          </>
        )}
        {selectedName !== null &&
          (selected ? (
            <WorldCard
              key={selected.sessionName}
              serverId={props.serverId}
              canExport={props.permissionKeys.includes('files.read')}
              canCopy={
                props.permissionKeys.includes('files.read') &&
                props.permissionKeys.includes('files.write')
              }
              annotations={annotations.data}
              session={selected}
              active={worlds.view.sessions.indexOf(selected) === worlds.view.currentSessionIndex}
              historical={worlds.view.source !== 'live' || worlds.view.phase !== 'ready'}
              canManage={props.canManage}
              editable={editable}
              load={(save) => choose({ kind: 'load', save })}
              retention={retention.data}
              retentionBusy={retentionBusy}
              updateRetention={updateRetention}
              detail
            />
          ) : (
            <p role="status">{t(key(worlds.isFetching ? 'refreshing' : 'missingWorld'))}</p>
          ))}
        {selected &&
          props.permissionKeys.includes('files.read') &&
          props.permissionKeys.includes('game.satisfactory.mods.read') && (
            <WorldModProfile
              key={`profile:${selected.sessionName}`}
              session={selected.sessionName}
              id={props.serverId}
              manage={props.canManage}
            />
          )}
        {props.permissionKeys.includes('files.read') && (
          <details className="satisfactory-worlds-transfers">
            <summary>{t(key('transfers'))}</summary>
            <div className="sf-world-files-links">
              <Link to={worldFilesSearch(params)}>{t('games.satisfactory.worldFiles.title')}</Link>
              <Link
                to={`/servers/${encodeURIComponent(props.serverId)}/files?directory=${encodeURIComponent(satisfactorySaveDirectory)}`}
              >
                {t(key('files'))}
              </Link>
            </div>
            <p>{t(key('filesHint'))}</p>
          </details>
        )}
      </div>
      <FicsitUpdated>
        {worlds.view.observedAt && (
          <time
            dateTime={new Date(worlds.view.observedAt).toISOString()}
            title={format.date(new Date(worlds.view.observedAt).toISOString())}
          >
            {t('games.satisfactory.overview.lastUpdated', { time: relative })}
          </time>
        )}
        <IconAction
          label={t(key('refresh'))}
          disabled={worlds.isFetching || busy}
          onClick={() => {
            setCompleted(false);
            if (online && transition.observation?.phase === 'unconfirmed')
              transition.start(transition.observation.session);
            else if (!changing) transition.clear();
            void worlds.refetch();
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <path d="M20 7v5h-5M4 17v-5h5M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 17.9 17" />
          </svg>
        </IconAction>
      </FicsitUpdated>
      <ConfirmDialog
        open={Boolean(action)}
        title={action ? t(key(action.kind)) : ''}
        confirmLabel={action ? t(key(action.kind)) : undefined}
        busy={busy}
        submitDisabled={!editable || (action?.kind !== 'load' && !nameValid)}
        onClose={() => {
          if (!lock.current) {
            setAction(undefined);
            setName('');
            setError(undefined);
          }
        }}
        onConfirm={submit}
      >
        {action && (
          <>
            {action.kind === 'load' ? (
              <p>{t(key('confirmLoad'), { name: action.save.saveName })}</p>
            ) : (
              <Input
                label={t(key(action.kind === 'save' ? 'saveName' : 'sessionName'))}
                hint={action.kind === 'save' ? t(key('saveNameHint')) : undefined}
                value={name}
                maxLength={action.kind === 'save' ? 80 : 128}
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
              />
            )}
            {action.kind !== 'save' && <p>{t(key('safetySave'))}</p>}
            {action.kind === 'create' && (
              <label>
                {t(key('startingLocation'))}
                <select
                  value={startingLocation}
                  disabled={busy}
                  onChange={(e) =>
                    setStartingLocation(e.target.value as SatisfactoryStartingLocation)
                  }
                >
                  {satisfactoryStartingLocations.map((location, index) => (
                    <option key={location} value={location}>
                      {t(key(`location.${index}`))}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {action.kind === 'save' && nameExists && <p>{t(key('replaceWarning'))}</p>}
            {error != null && (
              <>
                <ErrorNotice error={error} />
                <p>{t(key('uncertain'))}</p>
              </>
            )}
          </>
        )}
      </ConfirmDialog>
    </section>
  );
}

function WorldCard({
  serverId,
  annotations,
  canExport,
  canCopy,
  session,
  active,
  historical,
  canManage,
  editable,
  load,
  retention,
  retentionBusy,
  updateRetention,
  detail = false,
  open,
}: {
  detail?: boolean;
  open?(): void;
  serverId?: string;
  canExport?: boolean;
  canCopy?: boolean;
  annotations?: SaveAnnotation[];
  session: WorldSession;
  active: boolean;
  historical: boolean;
  canManage: boolean;
  editable: boolean;
  load(save: Save): void;
  retention?: Retention;
  retentionBusy: boolean;
  updateRetention(name: string, keep: number): Promise<void>;
}) {
  const t = useT(),
    format = useFormat();
  const [search, setSearch] = useState(''),
    [kind, setKind] = useState('all'),
    [page, setPage] = useState(0);
  const [editNote, setEditNote] = useState<string>(),
    [copy, setCopy] = useState<string>();
  const byName = useMemo(
    () => new Map((annotations ?? []).map((row) => [row.name, row])),
    [annotations],
  );
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (detail) heading.current?.focus();
  }, [detail]);
  const keep =
    retention?.policies.find((policy) => policy.sessionName === session.sessionName)?.keep ??
    retention?.defaultKeep ??
    5;
  const [draftKeep, setDraftKeep] = useState(String(keep));
  useEffect(() => setDraftKeep(String(keep)), [keep]);
  useUnsavedChanges(detail && canManage && draftKeep !== String(keep), retentionBusy);
  const sorted = useMemo(
    () =>
      session.saveHeaders
        .map((save) => {
          const time = satisfactorySaveTime(save.saveDateTime);
          return { save, time: Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY };
        })
        .sort((a, b) => b.time - a.time)
        .map(({ save }) => save),
    [session.saveHeaders],
  );
  const saves = useMemo(
    () =>
      sorted
        .filter(
          (save) =>
            (kind === 'all' || category(save) === kind) &&
            (save.saveName + ' ' + (byName.get(save.saveName)?.note ?? ''))
              .toLocaleLowerCase()
              .includes(search.trim().toLocaleLowerCase()),
        )
        .sort(
          (a, b) =>
            Number(byName.get(b.saveName)?.pinned ?? false) -
            Number(byName.get(a.saveName)?.pinned ?? false),
        ),
    [sorted, kind, search, byName],
  );
  const latest = sorted[0],
    recovery = sorted.find((save) => save.safety),
    lastPage = Math.max(0, Math.ceil(saves.length / 20) - 1),
    currentPage = Math.min(page, lastPage);
  const date = (save: Save) => {
    const time = satisfactorySaveTime(save.saveDateTime);
    return Number.isFinite(time) ? format.date(new Date(time).toISOString()) : '—';
  };
  const label = (save: Save) =>
    category(save) === 'manual' ? save.saveName : t(key(category(save)));
  return (
    <article className={`satisfactory-world-card${detail ? ' satisfactory-world-detail' : ''}`}>
      <header className="satisfactory-world-card-header">
        <div>
          <h3 ref={heading} tabIndex={detail ? -1 : undefined}>
            {session.sessionName || t(key('unnamed'))}
          </h3>
          <div className="satisfactory-worlds-meta">
            {active && (
              <span className="satisfactory-worlds-active">
                {t(key(historical ? 'lastActiveSession' : 'activeSession'))}
              </span>
            )}
            <span>{t(key('saveCount'), { count: session.saveHeaders.length })}</span>
            {latest?.isModdedSave && <span>{t(key('modded'))}</span>}
            {latest?.isCreativeModeEnabled && <span>{t(key('creative'))}</span>}
          </div>
        </div>
        {!detail && (
          <button
            type="button"
            className="secondary"
            onClick={open}
            aria-label={t(key('openNamed'), { name: session.sessionName })}
          >
            {t(key('open'))}
          </button>
        )}
        {detail && canManage && latest && (
          <button
            type="button"
            className="secondary"
            disabled={!editable}
            onClick={() => load(latest)}
            aria-label={t(key('loadLatestNamed'), { name: session.sessionName })}
          >
            {t(key('loadLatest'))}
          </button>
        )}
      </header>
      {latest && (
        <dl className="satisfactory-worlds-details">
          <div>
            <dt>{t(key('latestSave'))}</dt>
            <dd>{date(latest)}</dd>
          </div>
          {detail && recovery && (
            <div>
              <dt>{t(key('latestRecovery'))}</dt>
              <dd>{date(recovery)}</dd>
            </div>
          )}
          <div>
            <dt>{t(key('playTime'))}</dt>
            <dd>{t(key('hours'), { value: format.number(latest.playDurationSeconds / 3600) })}</dd>
          </div>
          <div>
            <dt>{t(key('build'))}</dt>
            <dd>{latest.buildVersion}</dd>
          </div>
        </dl>
      )}
      {detail && (
        <section className="satisfactory-world-history" aria-label={t(key('history'))}>
          <h4>{t(key('history'))}</h4>
          <div className="satisfactory-history-filters">
            <SearchField
              label={t(key('searchSaves'))}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
            <label>
              {t(key('saveType'))}
              <select
                aria-label={t(key('saveType'))}
                value={kind}
                onChange={(event) => {
                  setKind(event.target.value);
                  setPage(0);
                }}
              >
                {['all', 'manual', 'autosave', 'safety'].map((type) => (
                  <option key={type} value={type}>
                    {t(key(type))}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {saves.length === 0 ? (
            <p>{t(key('noSaves'))}</p>
          ) : (
            <ul className="satisfactory-save-list">
              {saves.slice(currentPage * 20, (currentPage + 1) * 20).map((save) => (
                <li key={save.saveName}>
                  <div className="satisfactory-worlds-identity">
                    <strong>
                      {label(save)}{' '}
                      {byName.get(save.saveName)?.pinned && (
                        <small>{t(key('annotation.pinned'))}</small>
                      )}
                    </strong>
                    {byName.get(save.saveName)?.note && (
                      <span>{byName.get(save.saveName)?.note}</span>
                    )}
                    <span className="satisfactory-save-date">{date(save)}</span>
                    <details className="satisfactory-save-technical">
                      <summary>{t(key('details'))}</summary>
                      <dl>
                        <div>
                          <dt>{t(key('filename'))}</dt>
                          <dd>
                            <code>{save.saveName}.sav</code>
                          </dd>
                        </div>
                        <div>
                          <dt>{t(key('build'))}</dt>
                          <dd>{save.buildVersion}</dd>
                        </div>
                        <div>
                          <dt>{t(key('playTime'))}</dt>
                          <dd>
                            {t(key('hours'), {
                              value: format.number(save.playDurationSeconds / 3600),
                            })}
                          </dd>
                        </div>
                      </dl>
                      {serverId && canCopy && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setCopy(save.saveName)}
                        >
                          {t(key('testCopy'))}
                        </button>
                      )}
                      {serverId && canExport && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() =>
                            download(
                              `/v1/servers/${encodeURIComponent(serverId)}/satisfactory/api/worlds/archive?${new URLSearchParams({ session: session.sessionName, save: save.saveName })}`,
                            )
                          }
                        >
                          {t(key('worldBundle'))}
                        </button>
                      )}
                      {canManage && serverId && annotations && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setEditNote(save.saveName)}
                        >
                          {t(key('annotation.action'))}
                        </button>
                      )}
                      <div className="satisfactory-worlds-meta">
                        {save.isModdedSave && <span>{t(key('modded'))}</span>}
                        {save.isEditedSave && <span>{t(key('edited'))}</span>}
                        {save.isCreativeModeEnabled && <span>{t(key('creative'))}</span>}
                      </div>
                    </details>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={!editable}
                      aria-label={t(key('loadNamed'), { name: save.saveName })}
                      onClick={() => load(save)}
                    >
                      {t(key('load'))}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {lastPage > 0 && (
            <Pagination
              label={t(key('pages'))}
              previousLabel={t(key('previous'))}
              nextLabel={t(key('next'))}
              summary={t(key('page'), { page: currentPage + 1, total: lastPage + 1 })}
              canPrevious={currentPage > 0}
              canNext={currentPage < lastPage}
              onPrevious={() => setPage(currentPage - 1)}
              onNext={() => setPage(currentPage + 1)}
            />
          )}
        </section>
      )}
      {copy && serverId && canCopy && (
        <WorldTestCopy id={serverId} name={copy} onClose={() => setCopy(undefined)} />
      )}
      {editNote && serverId && canManage && (
        <SaveNoteEditor
          key={editNote}
          id={serverId}
          session={session.sessionName}
          save={editNote}
          initial={byName.get(editNote)}
          onClose={() => setEditNote(undefined)}
        />
      )}
      {detail && retention && (
        <section className="satisfactory-world-retention" aria-label={t(key('retention'))}>
          <h4>{t(key('retention'))}</h4>
          <p>{t(key('retentionHint'))}</p>
          {retention.environmentLocked && <p>{t(key('retentionLocked'))}</p>}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void updateRetention(session.sessionName, Number(draftKeep));
            }}
          >
            <Input
              label={t(key('retentionKeep'))}
              type="number"
              min={retention.minimumKeep}
              max={retention.maximumKeep}
              step="1"
              value={draftKeep}
              onChange={(event) => setDraftKeep(event.target.value)}
              disabled={!canManage || retentionBusy || retention.environmentLocked}
            />
            {canManage && !retention.environmentLocked && (
              <button
                type="submit"
                className="secondary"
                disabled={
                  retentionBusy ||
                  !/^\d+$/.test(draftKeep) ||
                  Number(draftKeep) < retention.minimumKeep ||
                  Number(draftKeep) > retention.maximumKeep ||
                  Number(draftKeep) === keep
                }
              >
                {t(key('applyRetention'))}
              </button>
            )}
          </form>
        </section>
      )}
    </article>
  );
}
