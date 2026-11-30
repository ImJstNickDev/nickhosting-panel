import { Worker } from 'node:worker_threads';
import { DomainError } from '@nickhosting/core';

const idleWorkers = new Map<Worker, NodeJS.Timeout>();

function forget(worker: Worker) {
  clearTimeout(idleWorkers.get(worker));
  idleWorkers.delete(worker);
}

function acquireWorker() {
  const idle = idleWorkers.keys().next().value;
  if (idle) {
    forget(idle);
    idle.ref();
    return idle;
  }
  const worker = new Worker(new URL('./openworld-thumbnail-worker.cjs', import.meta.url), {
    execArgv: [],
  });
  worker.once('error', () => forget(worker));
  worker.once('exit', () => forget(worker));
  return worker;
}

function releaseWorker(worker: Worker) {
  if (idleWorkers.size >= 2) {
    void worker.terminate();
    return;
  }
  worker.unref();
  idleWorkers.set(
    worker,
    setTimeout(() => {
      forget(worker);
      void worker.terminate();
    }, 30_000).unref(),
  );
}

export function resizeOpenworldScreenshot(
  image: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const worker = acquireWorker();
    const timer = setTimeout(fail, 8000);
    function cleanup() {
      clearTimeout(timer);
      worker.off('message', complete);
      worker.off('error', fail);
      worker.off('exit', fail);
    }
    function fail() {
      cleanup();
      void worker.terminate();
      reject(new DomainError('integration_unavailable'));
    }
    function complete(bytes: unknown) {
      if (!(bytes instanceof Uint8Array) || bytes.byteLength > 512 * 1024) return fail();
      cleanup();
      releaseWorker(worker);
      resolve(bytes as Uint8Array<ArrayBuffer>);
    }
    worker.once('message', complete);
    worker.once('error', fail);
    worker.once('exit', fail);
    try {
      worker.postMessage(image, [image.buffer]);
    } catch {
      fail();
    }
  });
}
