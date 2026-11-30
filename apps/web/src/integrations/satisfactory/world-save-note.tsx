import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { useT } from '../../app/i18n.js';
import { Dialog, ErrorNotice } from '../../components/ui.js';
import { fileDirectoryQuery } from '../../features/service-contracts.js';

export type SaveAnnotation = {
  name: string;
  note: string;
  pinned: boolean;
  revision: string | null;
};
const key = (name: string) => `games.satisfactory.worlds.annotation.${name}`;
const endpoint = (id: string) =>
  `/v1/servers/${encodeURIComponent(id)}/satisfactory/api/worlds/annotations`;
const queryKey = (id: string, session: string) => [
  'satisfactory-save-annotations',
  id,
  session,
  fileDirectoryQuery(id, '').queryKey[3],
];
export function useSaveAnnotations(id: string, session: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKey(id, session),
    queryFn: ({ signal }) =>
      api<SaveAnnotation[]>(`${endpoint(id)}?session=${encodeURIComponent(session)}`, { signal }),
    enabled,
  });
}
export function SaveNoteEditor({
  id,
  session,
  save,
  initial,
  onClose,
}: {
  id: string;
  session: string;
  save: string;
  initial?: SaveAnnotation;
  onClose(): void;
}) {
  const t = useT(),
    client = useQueryClient();
  const [base, setBase] = useState(initial?.revision ?? null),
    [note, setNote] = useState(initial?.note ?? ''),
    [pinned, setPinned] = useState(initial?.pinned ?? false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(),
    [conflict, setConflict] = useState(false);
  const lock = useRef(false);
  const load = async () => {
    const rows = await client.fetchQuery({
      queryKey: queryKey(id, session),
      queryFn: ({ signal }) =>
        api<SaveAnnotation[]>(`${endpoint(id)}?session=${encodeURIComponent(session)}`, { signal }),
      staleTime: 0,
    });
    const latest = rows.find((row) => row.name === save);
    setBase(latest?.revision ?? null);
    setPinned(latest?.pinned ?? false);
    setNote(latest?.note ?? '');
    setConflict(false);
    setError(undefined);
  };
  return (
    <Dialog
      open
      closeIcon
      title={t(key('edit'), { name: save })}
      onClose={onClose}
      closeDisabled={busy}
    >
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (lock.current || conflict) return;
          lock.current = true;
          setBusy(true);
          setError(undefined);
          try {
            const result = await api<SaveAnnotation>(endpoint(id), {
              method: 'PUT',
              body: { session, save, note: note.trim(), pinned, revision: base },
            });
            client.setQueryData<SaveAnnotation[]>(queryKey(id, session), (old) => [
              ...(old ?? []).filter((x) => x.name !== save),
              ...(result.revision ? [result] : []),
            ]);
            onClose();
          } catch (cause) {
            setError(cause);
            if (cause && typeof cause === 'object' && 'status' in cause && cause.status === 409)
              setConflict(true);
          } finally {
            lock.current = false;
            setBusy(false);
          }
        }}
      >
        <label>
          {t(key('note'))}
          <textarea
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={pinned}
            onChange={(e) => setPinned(e.target.checked)}
            disabled={busy}
          />{' '}
          {t(key('retain'))}
        </label>
        {error != null && <ErrorNotice error={error} />}
        {conflict && (
          <button type="button" className="secondary" onClick={() => void load().catch(setError)}>
            {t(key('reload'))}
          </button>
        )}
        <button type="submit" disabled={busy || conflict}>
          {t('web.save')}
        </button>
      </form>
    </Dialog>
  );
}
