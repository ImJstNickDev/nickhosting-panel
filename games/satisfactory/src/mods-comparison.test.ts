import { expect, it } from 'vitest';
import { compareSatisfactoryProfile } from './mods-comparison.js';

const target = { link: 'https://example.test/never-fetch', hash: 'abc' };
it('distinguishes actual versions, declared platform targets and version ranges', () => {
  const result = compareSatisfactoryProfile(
    {
      profile: {
        name: 'Factory',
        mods: {
          Belt: { version: '^2.0.0', enabled: true },
          Spare: { version: '*', enabled: false },
          Crane: { version: '^1.0.0', enabled: true },
        },
      },
      lockfile: {
        version: 1,
        mods: {
          Belt: { version: '2.0.1', dependencies: null, targets: { Windows: target } },
          SML: { version: '3.0.0', dependencies: null, targets: { Windows: target } },
        },
      },
    },
    {
      gameVersion: 123,
      items: [
        { reference: 'Belt', version: '2.0.3' },
        { reference: 'Crane', version: '1.0.3' },
        { reference: 'ServerMod', version: '1.1.0' },
      ],
    },
  );
  expect(result.rows.map((row) => [row.reference, row.status])).toEqual([
    ['Belt', 'different'],
    ['Crane', 'withinRange'],
    ['SML', 'profileOnly'],
    ['ServerMod', 'serverOnly'],
  ]);
  expect(result.rows[0]).toMatchObject({ targets: ['Windows'], exact: '2.0.1', policy: '^2.0.0' });
  expect(JSON.stringify(result)).not.toContain('never-fetch');
});
it('keeps duplicates and unversioned descriptors unknown', () => {
  const result = compareSatisfactoryProfile(
    { profile: { name: 'X', mods: { Test: { version: '*', enabled: true } } } },
    {
      gameVersion: null,
      items: [
        { reference: 'Test', version: '1.0.0' },
        { reference: 'Test', version: '1.0.0' },
      ],
    },
  );
  expect(result.rows[0]?.status).toBe('unknown');
});
