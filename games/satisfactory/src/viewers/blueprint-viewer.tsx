import type { GameViewerProps } from '@nickhosting/game-sdk/ui';
import { useEffect, useState } from 'react';
import { blueprintFileName } from '../blueprints.js';
import { blueprintConfigPrefixLimit, inspectBlueprintPrefix } from './blueprint-header.js';
import './diagnostic-viewer.css';
import './blueprint-viewer.css';

const key = (name: string) => `games.satisfactory.viewers.blueprint.${name}`;
type File = { name: string; size: number };
type Details = {
  files: File[];
  checkedDirectory: boolean;
  metadata: ReturnType<typeof inspectBlueprintPrefix>;
};

export default function BlueprintViewer({ source, host }: GameViewerProps) {
  const [state, setState] = useState<{ details?: Details; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    void attempt;
    const controller = new AbortController();
    const { signal } = controller;
    setState({});
    const load = async () => {
      const file = blueprintFileName(source.name);
      if (!file || !host.readPrefix) throw new Error('unavailable');
      const list = !source.entry && !source.archives?.length && host.listSiblingFiles;
      const [bytes, siblings] = await Promise.all([
        host.readPrefix(file.kind === 'blueprint' ? 24 : blueprintConfigPrefixLimit, signal),
        list ? list(signal) : [{ name: source.name, size: source.size }],
      ]);
      if (signal.aborted) return;
      const files = siblings.filter((item) => blueprintFileName(item.name)?.name === file.name);
      if (!files.some((item) => item.name === source.name)) throw new Error('source_changed');
      setState({
        details: {
          files,
          checkedDirectory: Boolean(list),
          metadata: inspectBlueprintPrefix(bytes, file.kind),
        },
      });
    };
    void load().catch((error: unknown) => {
      if (!signal.aborted)
        setState({
          error:
            error &&
            typeof error === 'object' &&
            'messageKey' in error &&
            typeof error.messageKey === 'string'
              ? error.messageKey
              : key('unavailable'),
        });
    });
    return () => controller.abort();
  }, [host, source.name, source.size, source.entry, source.archives, attempt]);
  const t = (field: string) => host.t(key(field));
  if (state.error)
    return (
      <div className="satisfactory-diagnostic-viewer">
        <p role="alert">{host.t(state.error)}</p>
        <button className="secondary" type="button" onClick={() => setAttempt((n) => n + 1)}>
          {host.t('web.retry')}
        </button>
      </div>
    );
  if (!state.details) return <p role="status">{t('loading')}</p>;
  const { files, checkedDirectory, metadata } = state.details;
  const formatBytes = new Intl.NumberFormat(host.locale, {
    style: 'unit',
    unit: 'byte',
    unitDisplay: 'short',
  });
  return (
    <div className="satisfactory-diagnostic-viewer satisfactory-blueprint-viewer">
      <section>
        <h3>{t(checkedDirectory ? 'files' : 'selected')}</h3>
        <dl>
          {(['blueprint', 'config'] as const).map((kind) => {
            const members = files.filter((item) => blueprintFileName(item.name)?.kind === kind);
            if (!members.length && !checkedDirectory) return null;
            return (
              <div key={kind}>
                <dt>{t(kind)}</dt>
                {members.length ? (
                  members.map((item) => (
                    <dd key={item.name}>
                      <bdi>{item.name}</bdi> <small>{formatBytes.format(item.size)}</small>
                    </dd>
                  ))
                ) : (
                  <dd>{t(kind === 'blueprint' ? 'noLayout' : 'optional')}</dd>
                )}
              </div>
            );
          })}
        </dl>
      </section>
      <section>
        <h3>
          <bdi>{source.name}</bdi>
        </h3>
        {!metadata ? (
          <p>{t('unsupported')}</p>
        ) : metadata.kind === 'blueprint' ? (
          <dl>
            <div>
              <dt>{t('dimensions')}</dt>
              <dd>{metadata.dimensions.join(' × ')}</dd>
            </div>
            <div>
              <dt>{t('build')}</dt>
              <dd>{metadata.build}</dd>
            </div>
            <div>
              <dt>{t('saveVersion')}</dt>
              <dd>{metadata.saveVersion}</dd>
            </div>
          </dl>
        ) : (
          <dl>
            <div>
              <dt>{t('description')}</dt>
              <dd>{metadata.description || t('emptyDescription')}</dd>
            </div>
          </dl>
        )}
      </section>
    </div>
  );
}
