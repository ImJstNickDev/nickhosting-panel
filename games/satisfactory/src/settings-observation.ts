import type { SatisfactoryApi } from './api.js';

/** Read on both sides of the world-scoped native operation. Standalone snapshots
 * remain usable for display when the loaded world cannot be identified. */
export async function readAdvancedForSession(
  api: Pick<SatisfactoryApi, 'advancedSettings' | 'state'>,
  before: { isGameRunning: boolean; activeSessionName: string } | undefined,
  signal?: AbortSignal,
) {
  const settings = await api.advancedSettings(signal);
  let sessionName: string | null = null;
  if (before?.isGameRunning && before.activeSessionName) {
    const after = await api.state(signal).catch(() => undefined);
    if (after?.isGameRunning && before.activeSessionName === after.activeSessionName)
      sessionName = before.activeSessionName;
  }
  return { settings, sessionName };
}
