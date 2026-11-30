import { useEffect, useRef, useState } from 'react';
import type { RecoveryVerification } from '../../../../../games/satisfactory/src/recovery.js';
import { api } from '../../api/client.js';
import { useFormat, useT } from '../../app/i18n.js';
import { ErrorNotice } from '../../components/ui.js';
export function SatisfactoryRecoveryVerification({
  serverId,
  backupId,
}: {
  serverId: string;
  backupId: string;
}) {
  const t = useT(),
    format = useFormat(),
    active = useRef<AbortController | undefined>(undefined),
    [busy, setBusy] = useState(false),
    [report, setReport] = useState<RecoveryVerification>(),
    [error, setError] = useState<unknown>();
  useEffect(
    () => () => {
      active.current?.abort();
    },
    [],
  );
  async function verify() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(undefined);
    setReport(undefined);
    try {
      const result = await api<RecoveryVerification>(
        '/v1/servers/' +
          encodeURIComponent(serverId) +
          '/satisfactory/backups/' +
          encodeURIComponent(backupId) +
          '/verify',
        { method: 'POST', signal: controller.signal },
      );
      if (!controller.signal.aborted) setReport(result);
    } catch (error) {
      if (!controller.signal.aborted) setError(error);
    } finally {
      active.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" className="secondary" disabled={busy} onClick={() => void verify()}>
        {t(busy ? 'backup.verify.pending' : 'backup.verify.action')}
      </button>
      {error != null && <ErrorNotice error={error} />}
      {report && (
        <div role="status">
          <p>{t('backup.verify.' + report.status)}</p>
          {(report.status === 'verified' || report.status === 'incomplete') && (
            <>
              <p>
                {t('backup.verify.totals', {
                  files: format.number(report.files),
                  size: format.bytes(report.bytes),
                  headers: format.number(report.checkedHeaders),
                })}
              </p>
              <small>{t('backup.verify.scope')}</small>
            </>
          )}
        </div>
      )}
    </div>
  );
}
