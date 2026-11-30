import type { DirectoryBatchResult, ServerFile } from '@nickhosting/pterodactyl-adapter';
import { expect, it } from 'vitest';
import {
  satisfactorySaveDirectory,
  satisfactoryServerSaves,
} from '../../../games/satisfactory/src/world-paths.js';
import { inspectGameStorage } from './satisfactory-storage-diagnostics.js';

function directory(name: string): ServerFile {
  return {
    name,
    is_file: false,
    is_symlink: false,
    size: 0,
    modified_at: '2026-03-03',
    created_at: '2026-03-01',
    mode: 'rwxr-xr-x',
    mimetype: 'inode/directory',
  };
}
function file(name: string, size: number): ServerFile {
  return { ...directory(name), is_file: true, size };
}
function tree() {
  const data = new Map<string, ServerFile[]>();
  function add(path: string, entries: ServerFile[]) {
    let parent = '';
    for (const segment of path.split('/')) {
      const files = data.get(parent) ?? [];
      if (!files.some((entry) => entry.name === segment)) files.push(directory(segment));
      data.set(parent, files);
      parent = parent ? `${parent}/${segment}` : segment;
    }
    data.set(path, [...(data.get(path) ?? []), ...entries]);
  }
  add(satisfactoryServerSaves, [file('world.sav', 101)]);
  add(satisfactorySaveDirectory, [file('ServerSettings.7777.sav', 13)]);
  add(`${satisfactorySaveDirectory}/blueprints/Mill`, [file('B.sbp', 5), file('B.sbpcfg', 6)]);
  add('FactoryGame/Mods/Constructor', [
    file('modfile.pak', 90),
    { ...directory('untrusted'), is_symlink: true },
  ]);
  add('FactoryGame/Saved/Logs', [file('FactoryGame.log', 26)]);
  add('.config/Epic/FactoryGame/Saved/Config/LinuxServer', [file('Game.ini', 6)]);
  add('Engine/Binaries', [file('library.so', 10000)]);
  const requests: string[] = [];
  return {
    data,
    requests,
    list: async (paths: string[]): Promise<DirectoryBatchResult[]> =>
      paths.map((path) => {
        requests.push(path);
        return { directory: path, files: data.get(path) ?? [] };
      }),
  };
}
it('counts regular game files and deduplicates ancestors without following links or counting Steam binaries', async () => {
  const io = tree();
  const report = await inspectGameStorage(io.list, new AbortController().signal);
  expect(report.incomplete).toBe(false);
  expect(report.categories).toMatchObject({
    saves: { files: 1, bytes: 101 },
    mods: { files: 1, bytes: 90 },
    configuration: { files: 2, bytes: 19 },
    blueprints: { files: 2, bytes: 11 },
    logs: { files: 1, bytes: 26 },
    crashes: { files: 0, bytes: 0 },
  });
  expect(io.requests).not.toContain('Engine');
  expect(io.requests.some((path) => path.includes('untrusted'))).toBe(false);
  expect(new Set(io.requests).size).toBe(io.requests.length);
});
it('marks a denied branch or a bounded scan partial and stops issuing reads when cancelled', async () => {
  const io = tree();
  const controller = new AbortController();
  const partial = await inspectGameStorage(
    async (paths) =>
      (await io.list(paths)).map((row) =>
        row.directory === 'FactoryGame/Mods'
          ? { directory: row.directory, error: 'forbidden' }
          : row,
      ),
    controller.signal,
  );
  expect(partial.incomplete).toBe(true);
  expect(partial.categories.saves.bytes).toBe(101);
  const bounded = await inspectGameStorage(io.list, controller.signal, {
    directories: 3,
    entries: 5000,
    timeMs: 20000,
  });
  expect(bounded.incomplete).toBe(true);
  expect(bounded.directories).toBeLessThanOrEqual(3);
  controller.abort();
  const before = io.requests.length;
  await expect(inspectGameStorage(io.list, controller.signal)).rejects.toThrow();
  expect(io.requests.length).toBe(before);
});

it('cancels a slow provider listing at the scan deadline and returns partial totals', async () => {
  const io = tree();
  const report = await inspectGameStorage(
    async (paths, signal) => {
      if (paths[0] === '') return io.list(paths);
      return new Promise<DirectoryBatchResult[]>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    },
    new AbortController().signal,
    { directories: 1024, entries: 100000, timeMs: 25 },
  );
  expect(report.incomplete).toBe(true);
  expect(report.directories).toBe(1);
});
