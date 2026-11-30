import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useT } from '../../app/i18n.js';
import { ErrorNotice } from '../../components/ui.js';
import { fileDirectoryQuery } from '../../features/service-contracts.js';
import { gameDirectoryExists } from './fileman-location.js';

export function InstalledModContext({
  serverId,
  reference,
  requiredBy,
}: {
  serverId: string;
  reference: string;
  requiredBy: string[];
}) {
  const t = useT(),
    client = useQueryClient();
  const directory = 'FactoryGame/Configs';
  const base = fileDirectoryQuery(serverId, directory, { prepareDownloads: false });
  const config = useQuery({
    queryKey: ['satisfactory-mod-config', serverId, base.queryKey[3], reference],
    queryFn: async ({ signal }) => {
      const list = (path: string) =>
        client.fetchQuery({
          ...fileDirectoryQuery(serverId, path, { prepareDownloads: false }),
          staleTime: 0,
        });
      if (!(await gameDirectoryExists(directory, list, signal))) return null;
      const entries = await list(directory);
      signal.throwIfAborted();
      const names = entries.filter(
        (item) => item.name.toLowerCase() === (reference + '.cfg').toLowerCase(),
      );
      if (names.length !== 1 || names[0]!.is_symlink || !names[0]!.is_file) return null;
      return names[0]!.name;
    },
    staleTime: 5000,
  });
  return (
    <>
      {requiredBy.length > 0 && (
        <p>{t('games.satisfactory.mods.requiredBy', { names: requiredBy.join(', ') })}</p>
      )}
      {config.error && <ErrorNotice error={config.error} />}
      {config.data && (
        <Link
          className="button secondary"
          to={`/servers/${encodeURIComponent(serverId)}/files?${new URLSearchParams({ directory, file: config.data })}`}
        >
          {t('games.satisfactory.mods.openConfig', { name: config.data })}
        </Link>
      )}
    </>
  );
}
