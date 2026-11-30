import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../app/i18n.js';
import { useSession } from '../../app/session.js';
import { Dialog, Input } from '../../components/ui.js';
import { IconAction } from '../../components/workspace-controls.js';
import { fileSaveScope } from '../../features/file-background-save.js';

const key = (name: string) => `games.satisfactory.blueprintNotes.${name}`;
type Note = { text: string; tags: string[] };

function readNote(storageKey: string): Note {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return { text: '', tags: [] };
  const value = JSON.parse(raw);
  if (
    typeof value?.text !== 'string' ||
    !Array.isArray(value.tags) ||
    !value.tags.every((tag: unknown) => typeof tag === 'string')
  )
    throw new Error('invalid_note');
  return value;
}

function NoteEditor({
  storageKey,
  name,
  onClose,
  onSave,
}: {
  storageKey: string;
  name: string;
  onClose(): void;
  onSave(): void;
}) {
  const t = useT();
  const [initial] = useState(() => {
    try {
      return readNote(storageKey);
    } catch {
      return undefined;
    }
  });
  const [text, setText] = useState(initial?.text ?? '');
  const [labels, setLabels] = useState(initial?.tags.join(', ') ?? '');
  const [error, setError] = useState('');
  return (
    <Dialog open title={t(key('title'), { name })} onClose={onClose} closeIcon>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (!initial) return;
          const tags = [
            ...new Set(
              labels
                .split(',')
                .map((tag) => tag.trim())
                .filter(Boolean),
            ),
          ];
          try {
            const previous = readNote(storageKey);
            if (
              previous.text !== initial.text ||
              previous.tags.join(',') !== initial.tags.join(',')
            ) {
              setError('conflict');
              return;
            }
            if (text.trim() || tags.length)
              localStorage.setItem(storageKey, JSON.stringify({ text: text.trim(), tags }));
            else localStorage.removeItem(storageKey);
            onSave();
            onClose();
          } catch {
            setError('storage');
          }
        }}
      >
        <p className="muted">{t(key('local'))}</p>
        {initial && (
          <>
            <label>
              {t(key('note'))}
              <textarea
                aria-label={t(key('note'))}
                rows={4}
                maxLength={2000}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </label>
            <Input
              label={t(key('tags'))}
              hint={t(key('tagsHint'))}
              value={labels}
              maxLength={220}
              onChange={(event) => setLabels(event.target.value)}
            />
          </>
        )}
        {(error || !initial) && <p role="alert">{t(key(error || 'storage'))}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            {t('web.cancel')}
          </button>
          {initial && <button type="submit">{t('web.save')}</button>}
        </div>
      </form>
    </Dialog>
  );
}

export function useBlueprintNotes(serverId: string, session: string) {
  const identity = useSession();
  const prefix =
    identity.data && !identity.error
      ? JSON.stringify([
          'satisfactory-blueprint-note',
          ...fileSaveScope(identity.data),
          serverId,
          session,
        ]).slice(0, -1) + ','
      : undefined;
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!prefix) return;
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(prefix)) refresh((value) => value + 1);
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [prefix]);
  const notes = useMemo(() => {
    void revision;
    const found = new Map<string, Note>();
    if (!prefix) return found;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const storageKey = localStorage.key(i);
        if (!storageKey?.startsWith(prefix)) continue;
        try {
          const name: unknown = JSON.parse(storageKey).at(-1);
          if (typeof name === 'string') found.set(name, readNote(storageKey));
        } catch {
          /* The editor reports unreadable entries without hiding other notes. */
        }
      }
    } catch {
      /* Storage access is checked again when opening an editor. */
    }
    return found;
  }, [prefix, revision]);
  return { notes, prefix, changed: () => refresh((value) => value + 1) };
}

export function BlueprintNotes({
  name,
  prefix,
  changed,
}: {
  name: string;
  prefix: string;
  changed(): void;
}) {
  const [open, setOpen] = useState(false);
  const t = useT();
  const storageKey = prefix + JSON.stringify(name) + ']';
  return (
    <>
      <IconAction label={t(key('title'), { name })} onClick={() => setOpen(true)}>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 5H5v14h14v-7M10 14l1-4 8-8 3 3-8 8-4 1Z" />
        </svg>
      </IconAction>
      {open && (
        <NoteEditor
          key={storageKey}
          name={name}
          storageKey={storageKey}
          onClose={() => setOpen(false)}
          onSave={changed}
        />
      )}
    </>
  );
}
