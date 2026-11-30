import { execFileSync } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FilemanEntry } from '@nickhosting/game-sdk';
import { backupPresetForFiles, backupPresetIgnored } from '@nickhosting/game-sdk';
import { afterEach, expect, it } from 'vitest';
import { satisfactoryBackupPresets } from '../../../games/satisfactory/src/backup-presets.js';
import { satisfactorySaveDirectory as saveDir } from '../../../games/satisfactory/src/world-paths.js';
import {
  backupOptionsSchema,
  resolveBackupOptions,
  retainedBackupDeletions,
} from './backup-policy.js';
import { inspectSatisfactoryBackupTrees, recoveryPresetRules } from './satisfactory-recovery.js';

const trees: string[] = [];
afterEach(async () => {
  for (const root of trees.splice(0)) await rm(root, { recursive: true, force: true });
});
async function temporary() {
  const root = await mkdtemp(join(tmpdir(), 'nh-recovery-'));
  trees.push(root);
  return root;
}
async function put(root: string, path: string, content: string) {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content);
}
const policy = { offline: 'required' as const, presets: satisfactoryBackupPresets };
function list(root: string) {
  return (paths: readonly string[]) =>
    Promise.all(
      paths.map(async (directory) => ({
        directory,
        files: await Promise.all(
          (await readdir(join(root, directory))).map(async (name): Promise<FilemanEntry> => {
            const stat = await lstat(join(root, directory, name));
            return {
              name,
              size: stat.size,
              kind: stat.isSymbolicLink() ? 'symlink' : stat.isFile() ? 'file' : 'directory',
            };
          }),
        ),
      })),
    );
}
it('classifies genuine archive contents and overlays exactly the selected game files on isolated disk', async () => {
  const source = await temporary(),
    target = await temporary(),
    archive = join(await temporary(), 'selection.tar.gz');
  const game = [
    `${saveDir}/server/world/save.sav`,
    `${saveDir}/ServerSettings.7777.sav`,
    `${saveDir}/blueprints/Factory/Hall.sbp`,
    'FactoryGame/Mods/Example/mod.uplugin',
    'FactoryGame/Configs/Example.cfg',
    'FactoryGame/Saved/Config/LinuxServer/Engine.ini',
    '.config/Epic/FactoryGame/Saved/Config/LinuxServer/Game.ini',
  ];
  const unrelated = [
    'FactoryGame/Certificates/private_key.pem',
    'Engine/Binaries/Linux/FactoryServer',
    'FactoryGame/Saved/ConfigOther/secret.ini',
    '.config/private.txt',
    `${saveDir}Extra/other.sav`,
  ];
  for (const file of [...game, ...unrelated]) {
    await put(source, file, `archived:${file}`);
    await put(target, file, `current:${file}`);
  }
  const preset = satisfactoryBackupPresets.find((item) => item.id === 'game-data');
  if (!preset) throw new Error('missing fixture preset');
  const ignored = resolveBackupOptions(
    backupOptionsSchema.parse({ preset: 'game-data' }),
    policy,
  ).ignored;
  if (!ignored) throw new Error('missing fixture rules');
  expect(backupPresetForFiles(ignored.split('\n'), policy)?.id).toBe('game-data');
  await writeFile(join(source, '.gitignore'), ignored);
  execFileSync('git', ['init', '-q'], { cwd: source });
  const selected = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], {
    cwd: source,
  });
  expect(selected.toString().split('\0').filter(Boolean).sort()).toEqual([...game].sort());
  execFileSync('tar', ['-czf', archive, '--null', '-T', '-'], { cwd: source, input: selected });
  execFileSync('tar', ['-xzf', archive], { cwd: target });
  for (const path of game)
    expect(await readFile(join(target, path), 'utf8')).toBe(`archived:${path}`);
  for (const path of unrelated)
    expect(await readFile(join(target, path), 'utf8')).toBe(`current:${path}`);
  const { groups } = await inspectSatisfactoryBackupTrees(preset.paths, list(source));
  expect(Object.fromEntries(groups.map((group) => [group.id, group.files]))).toEqual({
    worlds: 1,
    settings: 4,
    blueprints: 1,
    mods: 1,
  });
  expect(groups.reduce((sum, g) => sum + g.bytes, 0)).toBe(
    game.reduce((sum, p) => sum + Buffer.byteLength(`archived:${p}`), 0),
  );
  for (const preset of satisfactoryBackupPresets.filter((p) => p.id !== 'game-data')) {
    await writeFile(join(source, '.gitignore'), backupPresetIgnored(preset.paths));
    const matched = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], {
      cwd: source,
    })
      .toString()
      .split('\0')
      .filter(Boolean);
    expect(matched.sort()).toEqual(
      game.filter((file) => preset.paths.some((path) => file.startsWith(`${path}/`))).sort(),
    );
  }
});
it('rejects links and collisions at a trusted ancestor or inside a selected directory', async () => {
  const root = await temporary();
  await mkdir(join(root, 'elsewhere'));
  await symlink('elsewhere', join(root, 'FactoryGame'));
  await expect(
    inspectSatisfactoryBackupTrees(['FactoryGame/Mods'], list(root)),
  ).rejects.toMatchObject({ code: 'conflict' });
  await rm(join(root, 'FactoryGame'));
  await put(root, 'FactoryGame/Mods/Example.uplugin', 'a');
  await put(root, 'FactoryGame/Mods/example.uplugin', 'b');
  await expect(
    inspectSatisfactoryBackupTrees(['FactoryGame/Mods'], list(root)),
  ).rejects.toMatchObject({ code: 'conflict' });
});
it('uses only declared presets, refuses mixed exclusions and keeps both young and newest recovery points', () => {
  expect(() =>
    resolveBackupOptions(backupOptionsSchema.parse({ preset: 'invented' }), policy),
  ).toThrow();
  expect(() =>
    resolveBackupOptions(
      backupOptionsSchema.parse({ preset: 'worlds', ignored: 'private*' }),
      policy,
    ),
  ).toThrow();
  const now = new Date('2026-11-18T12:00Z');
  expect(
    retainedBackupDeletions(
      ['18', '16', '11', '01'].map((day) => ({
        id: day,
        completedAt: new Date(`2026-11-${day}T12:00Z`),
      })),
      { enabled: true, keepLast: 2, minAgeDays: 7 },
      now,
    ),
  ).toEqual(['11', '01']);
});

it('protects pre-upgrade game data even with an explicit false lock flag', () => {
  const input = backupOptionsSchema.parse({ preset: 'pre-upgrade', isLocked: false });
  expect(resolveBackupOptions(input, policy)).toMatchObject({
    isLocked: true,
    ignored: backupPresetIgnored(
      satisfactoryBackupPresets.find((item) => item.id === 'game-data')?.paths ?? [],
    ),
  });
});

it('captures only validated native settings files directly under SaveGames in a settings-only archive', async () => {
  const root = await temporary(),
    preset = satisfactoryBackupPresets.find((item) => item.id === 'settings');
  if (!preset) throw new Error('missing fixture preset');
  const nativePath = `${saveDir}/ServerSettings.sav`;
  const included = [
    saveDir + '/ServerSettings.sav',
    saveDir + '/ServerSettings.28014.sav',
    'FactoryGame/Configs/Mod.cfg',
  ];
  const excluded = [
    saveDir + '/Unrelated.sav',
    saveDir + '/ServerSettings.28014.sav.bak',
    saveDir + '/server/world.sav',
    saveDir + '/nested/ServerSettings.8888.sav',
  ];
  for (const file of [...included, ...excluded]) await put(root, file, 'live');
  const inspected = await inspectSatisfactoryBackupTrees(preset.paths, list(root), true);
  expect(inspected.groups).toEqual([{ id: 'settings', files: 3, bytes: 12 }]);
  const rules = recoveryPresetRules(preset.paths, inspected.nativeSettings);
  await writeFile(join(root, '.gitignore'), rules);
  execFileSync('git', ['init', '-q'], { cwd: root });
  const selected = () =>
    execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd: root })
      .toString()
      .split('\0')
      .filter(Boolean)
      .sort();
  expect(selected()).toEqual(included.sort());
  await rm(join(root, nativePath));
  await put(root, nativePath + '/unrelated.txt', 'secret');
  expect(selected()).not.toContain(nativePath + '/unrelated.txt');
  await expect(
    inspectSatisfactoryBackupTrees(preset.paths, list(root), true),
  ).rejects.toMatchObject({ code: 'conflict' });
  await rm(join(root, nativePath), { recursive: true });
  await symlink('Unrelated.sav', join(root, nativePath));
  await expect(
    inspectSatisfactoryBackupTrees(preset.paths, list(root), true),
  ).rejects.toMatchObject({ code: 'conflict' });
});
