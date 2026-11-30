import { expect, it } from 'vitest';
import {
  blueprintSessionDirectory,
  pairBlueprintFiles,
  satisfactoryBlueprintDirectory,
} from './blueprints.js';

it('uses exactly one verified session component', () => {
  expect(blueprintSessionDirectory('Città 01')).toBe(satisfactoryBlueprintDirectory + '/Città 01');
  for (const value of ['..', '../world', 'x/y', 'x\\y', 'a\nb', 'x'.repeat(256)])
    expect(blueprintSessionDirectory(value)).toBeUndefined();
});

it('preserves unpaired modules, orphan configs and case collisions without following links', () => {
  const file = (name: string, is_file = true, is_symlink = false) => ({
    name,
    is_file,
    is_symlink,
  });
  const result = pairBlueprintFiles([
    file('Hub.sbp'),
    file('Hub.SBP'),
    file('hub.sbpcfg'),
    file('Basic.sbp'),
    file('Basic.sbpcfg', true, true),
    file('Mall.sbp', false),
    file('foo.sav'),
  ]);
  expect(result).toHaveLength(3);
  expect(result.find((row) => row.name === 'Hub')).toMatchObject({
    ambiguous: true,
    files: [file('Hub.sbp'), file('Hub.SBP')],
  });
  expect(result.find((row) => row.name === 'hub')?.blueprint).toBeUndefined();
  expect(result.find((row) => row.name === 'Basic')).toMatchObject({ ambiguous: true });
  expect(result.find((row) => row.name === 'Basic')?.config).toBeUndefined();
});
