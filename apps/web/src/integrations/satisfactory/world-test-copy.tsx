import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { satisfactoryServerSaves } from '../../../../../games/satisfactory/src/world-paths.js';
import { api } from '../../api/client.js';
import { useT } from '../../app/i18n.js';
import { ConfirmDialog, ErrorNotice, Input } from '../../components/ui.js';
export function WorldTestCopy({
  id,
  name,
  onClose,
}: {
  id: string;
  name: string;
  onClose(): void;
}) {
  const t = useT(),
    client = useQueryClient(),
    [target, setTarget] = useState((name.slice(0, 60) + '-test').replace(/[^A-Za-z0-9_-]/g, '_')),
    [error, setError] = useState<unknown>();
  const valid =
    /^[a-zA-Z0-9_-]{1,80}$/.test(target) &&
    name.toLowerCase() !== target.toLowerCase() &&
    !/^nh-stop-/i.test(target) &&
    target.toLowerCase() !== 'serversettings';
  return (
    <ConfirmDialog
      open
      title={t('games.satisfactory.worlds.testCopy')}
      onClose={onClose}
      submitDisabled={!valid}
      onConfirm={async () => {
        try {
          await api(`/v1/servers/${encodeURIComponent(id)}/files/copy`, {
            method: 'POST',
            body: {
              root: satisfactoryServerSaves,
              files: [name + '.sav'],
              destination: satisfactoryServerSaves,
              destinationName: target + '.sav',
            },
          });
          await Promise.all([
            client.invalidateQueries({ queryKey: ['files', id, satisfactoryServerSaves] }),
            client.invalidateQueries({ queryKey: ['satisfactory-worlds', id] }),
          ]);
          onClose();
        } catch (cause) {
          setError(cause);
        }
      }}
    >
      <p>{t('games.satisfactory.worlds.testCopyHint', { name })}</p>
      <Input
        label={t('games.satisfactory.worlds.saveName')}
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      />
      {error != null && <ErrorNotice error={error} />}
    </ConfirmDialog>
  );
}
