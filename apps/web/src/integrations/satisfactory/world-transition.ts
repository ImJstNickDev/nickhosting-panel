import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../../api/client.js';

type Observation = { phase: 'requested' | 'waiting' | 'active' | 'unconfirmed'; session: string };
type NativeWorld = { activeSessionName: string; isGameRunning: boolean };

/** QueryServerState identifies the active session, even before its first save.
 * It cannot identify the particular save file loaded within that session. */
export function useWorldTransition(serverId: string, online: boolean, onActive: () => void) {
  const [request, setRequest] = useState<{ session: string; serverId: string }>();
  const [observation, setObservation] = useState<Observation>();
  const [error, setError] = useState<unknown>();
  const refresh = useRef(onActive);
  refresh.current = onActive;
  useEffect(() => {
    if (!request || request.serverId !== serverId) return;
    if (!online) {
      setObservation({ phase: 'unconfirmed', session: request.session });
      setRequest(undefined);
      return;
    }
    const controller = new AbortController();
    const deadline = Date.now() + 120_000;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      if (!request || controller.signal.aborted) return;
      try {
        const state = await api<NativeWorld>(
          `/v1/servers/${encodeURIComponent(serverId)}/satisfactory/api/state`,
          { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]) },
        );
        if (controller.signal.aborted) return;
        if (state?.isGameRunning && state.activeSessionName === request.session) {
          setObservation({ phase: 'active', session: request.session });
          setRequest(undefined);
          refresh.current();
          return;
        }
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (
          failure instanceof ApiError &&
          failure.status >= 400 &&
          failure.status < 500 &&
          failure.status !== 429
        ) {
          setError(failure);
          setObservation({ phase: 'unconfirmed', session: request.session });
          setRequest(undefined);
          return;
        }
      }
      if (Date.now() >= deadline) {
        setObservation({ phase: 'unconfirmed', session: request.session });
        setRequest(undefined);
        return;
      }
      setObservation({ phase: 'waiting', session: request.session });
      timer = setTimeout(() => void check(), 3000);
    }
    void check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [request, serverId, online]);
  return {
    observation,
    error,
    clear: () => {
      setError(undefined);
      setObservation(undefined);
      setRequest(undefined);
    },
    start: (session: string) => {
      setError(undefined);
      setObservation({ phase: 'requested', session });
      setRequest({ session, serverId });
    },
  };
}
