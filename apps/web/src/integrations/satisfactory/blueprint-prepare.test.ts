import {
  satisfactoryBlueprintDirectory,
  satisfactorySaveDirectory,
} from '@nickhosting/satisfactory/ui';
import { expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client.js';
import { prepareBlueprintSession } from './blueprint-prepare.js';

function directory(name: string) {
  return { name, is_file: false, is_symlink: false };
}
function fixture() {
  const tree = new Map<string, ReturnType<typeof directory>[]>();
  function add(root: string, name: string) {
    tree.set(root, [...(tree.get(root) ?? []), directory(name)]);
    tree.set(root ? `${root}/${name}` : name, []);
  }
  let dir = '';
  for (const name of satisfactorySaveDirectory.split('/')) {
    add(dir, name);
    dir = dir ? `${dir}/${name}` : name;
  }
  return {
    tree,
    add,
    list: vi.fn(async (path: string) => {
      const children = tree.get(path);
      if (!children) throw Error('unexpected path');
      return children;
    }),
    mkdir: vi.fn(async (root: string, name: string) => {
      add(root, name);
    }),
  };
}
it('prepares just missing library folders and adopts the same session on a retry', async () => {
  const io = fixture();
  await prepareBlueprintSession('Città A', io);
  await prepareBlueprintSession('Città A', io);
  expect(io.mkdir.mock.calls).toEqual([
    [satisfactorySaveDirectory, 'blueprints'],
    [satisfactoryBlueprintDirectory, 'Città A'],
  ]);
});
it('adopts concurrent creation of a verified regular directory', async () => {
  const io = fixture();
  io.mkdir.mockImplementationOnce(async (root, name) => {
    io.add(root, name);
    throw new ApiError('conflict', 'errors.conflict', undefined, 409);
  });
  await prepareBlueprintSession('A', io);
  expect(io.tree.get(satisfactoryBlueprintDirectory)).toEqual([directory('A')]);
});
it('keeps the existing directory on a partial failure and only attempts the missing directory again', async () => {
  const io = fixture();
  io.mkdir
    .mockImplementationOnce(async (root, name) => io.add(root, name))
    .mockRejectedValueOnce(new Error('interrupted'));
  await expect(prepareBlueprintSession('A', io)).rejects.toThrow('interrupted');
  await prepareBlueprintSession('A', io);
  expect(io.mkdir.mock.calls).toEqual([
    [satisfactorySaveDirectory, 'blueprints'],
    [satisfactoryBlueprintDirectory, 'A'],
    [satisfactoryBlueprintDirectory, 'A'],
  ]);
});
it('rejects invalid names, missing game folders, symlinks, files and ambiguous names before mkdir', async () => {
  const io = fixture();
  await expect(prepareBlueprintSession('../escape', io)).rejects.toThrow();
  expect(io.list).not.toHaveBeenCalled();
  io.tree.set('', []);
  await expect(prepareBlueprintSession('A', io)).rejects.toThrow('blueprintSaveFolderMissing');
  expect(io.mkdir).not.toHaveBeenCalled();
  for (const entries of [
    [{ ...directory('blueprints'), is_file: true }],
    [{ ...directory('blueprints'), is_symlink: true }],
    [directory('BLUEPRINTS'), directory('blueprints')],
  ]) {
    const attempt = fixture();
    attempt.tree.set(satisfactorySaveDirectory, entries);
    await expect(prepareBlueprintSession('A', attempt)).rejects.toThrow('blueprintFolderConflict');
    expect(attempt.mkdir).not.toHaveBeenCalled();
  }
});
