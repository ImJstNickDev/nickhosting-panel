import { download } from '../../api/client.js';
import { useT } from '../../app/i18n.js';
import { IconAction } from '../../components/workspace-controls.js';

export function BlueprintExport({
  serverId,
  session,
  blueprintName,
  disabled,
}: {
  serverId: string;
  session: string;
  blueprintName: string;
  disabled?: boolean;
}) {
  const t = useT();
  const label = `${t('file.downloadZip')} · ${blueprintName}`;
  return (
    <IconAction
      label={label}
      disabled={disabled}
      onClick={() => {
        const query = new URLSearchParams({ session, name: blueprintName });
        download(
          `/v1/servers/${encodeURIComponent(serverId)}/satisfactory/blueprints/archive?${query}`,
        );
      }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
      </svg>
    </IconAction>
  );
}
