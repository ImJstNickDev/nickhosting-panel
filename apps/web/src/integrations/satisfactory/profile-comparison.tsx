import { useEffect, useMemo, useRef, useState } from 'react';
import { compareSatisfactoryProfile } from '../../../../../games/satisfactory/src/mods-comparison.js';
import type { ModInventory } from '../../../../../games/satisfactory/src/ui/mods-controller.js';
import { useT } from '../../app/i18n.js';
import { ErrorNotice, Input } from '../../components/ui.js';
import { Pagination } from '../../components/workspace-controls.js';

const key = (name: string) => `games.satisfactory.mods.compare.${name}`;

export function ProfileComparison({
  inventory,
  inventoryError,
}: {
  inventory?: Pick<ModInventory, 'items' | 'gameVersion'>;
  inventoryError?: unknown;
}) {
  const t = useT(),
    sequence = useRef(0);
  const [document, setDocument] = useState<unknown>(undefined),
    [error, setError] = useState(false),
    [page, setPage] = useState(0);
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  const result = useMemo(() => {
    if (document === undefined || !inventory) return;
    try {
      return compareSatisfactoryProfile(document, inventory);
    } catch {
      return null;
    }
  }, [document, inventory]);
  const pages = Math.max(1, Math.ceil((result?.rows.length ?? 0) / 20)),
    current = Math.min(page, pages - 1);
  return (
    <section className="sf-profile-comparison">
      <Input
        type="file"
        label={t(key('title'))}
        accept=".smmprofile,application/json"
        onChange={async (event) => {
          const file = event.target.files?.[0],
            id = ++sequence.current;
          event.target.value = '';
          setDocument(undefined);
          setError(false);
          setPage(0);
          if (!file) return;
          try {
            if (file.size > 2097152) throw new Error();
            const value: unknown = JSON.parse(await file.text());
            if (id === sequence.current) setDocument(value);
          } catch {
            if (id === sequence.current) setError(true);
          }
        }}
      />
      {(error || result === null) && <p role="alert">{t(key('invalid'))}</p>}
      {document !== undefined && inventoryError != null && <ErrorNotice error={inventoryError} />}
      {document !== undefined && !inventory && !inventoryError && (
        <p role="status">{t('web.loading')}</p>
      )}
      {result && (
        <>
          <h4>{result.name}</h4>
          {result.clientBuild && result.serverBuild && result.clientBuild !== result.serverBuild ? (
            <p>{t(key('builds'), { client: result.clientBuild, server: result.serverBuild })}</p>
          ) : null}
          {!result.rows.length ? (
            <p>{t(key('empty'))}</p>
          ) : (
            <ul className="satisfactory-profile-list">
              {result.rows.slice(current * 20, (current + 1) * 20).map((row) => (
                <li key={row.reference}>
                  <div>
                    <strong>{row.reference}</strong>
                    <small>{t(key(row.status))}</small>
                    {(row.exact || row.policy) && (
                      <small>
                        {t(key('profile'), {
                          value: [row.exact, row.policy].filter(Boolean).join(' · '),
                        })}
                      </small>
                    )}
                    {row.version && <small>{t(key('server'), { value: row.version })}</small>}
                    {row.targets.length > 0 && (
                      <small>{t(key('targets'), { value: row.targets.join(', ') })}</small>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {pages > 1 && (
            <Pagination
              label={t(key('title'))}
              previousLabel={t('games.satisfactory.worlds.previous')}
              nextLabel={t('games.satisfactory.worlds.next')}
              summary={t('games.satisfactory.worlds.page', { page: current + 1, total: pages })}
              canPrevious={current > 0}
              canNext={current + 1 < pages}
              onPrevious={() => setPage(current - 1)}
              onNext={() => setPage(current + 1)}
            />
          )}
        </>
      )}
    </section>
  );
}
