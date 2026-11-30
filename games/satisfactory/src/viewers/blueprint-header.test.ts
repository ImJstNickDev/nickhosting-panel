import { expect, it } from 'vitest';
import { inspectBlueprintPrefix } from './blueprint-header.js';

function config(bytes: Uint8Array, length: number, version = 6) {
  const result = new Uint8Array(8 + bytes.length + 20);
  const view = new DataView(result.buffer);
  view.setInt32(0, version, true);
  view.setInt32(4, length, true);
  result.set(bytes, 8);
  return result;
}

it('reads designer dimensions from the header of the selected layout', () => {
  const buffer = new ArrayBuffer(26);
  const fields = [2, 58, 481836, 5, 5, 5];
  const view = new DataView(buffer);
  for (const [i, value] of fields.entries()) view.setInt32(2 + i * 4, value, true);
  const prefix = new Uint8Array(buffer, 2);
  expect(inspectBlueprintPrefix(prefix, 'blueprint')).toEqual({
    kind: 'blueprint',
    saveVersion: 58,
    build: 481836,
    dimensions: [5, 5, 5],
  });
  expect(inspectBlueprintPrefix(prefix.subarray(0, 23), 'blueprint')).toBeUndefined();
  prefix[0] = 9;
  expect(inspectBlueprintPrefix(prefix, 'blueprint')).toBeUndefined();
});

it('reads bounded narrow and wide config descriptions without requiring a description', () => {
  const narrow = new TextEncoder().encode('Copper works\0');
  expect(inspectBlueprintPrefix(config(narrow, narrow.length), 'config')).toEqual({
    kind: 'config',
    description: 'Copper works',
  });
  const legacy = new TextEncoder().encode('Workshop');
  expect(inspectBlueprintPrefix(config(legacy, legacy.length, 0), 'config')).toEqual({
    kind: 'config',
    description: 'Workshop',
  });
  const wide = Uint8Array.from([0x42, 0x92, 0, 0]);
  expect(inspectBlueprintPrefix(config(wide, -2), 'config')).toEqual({
    kind: 'config',
    description: '鉂',
  });
  expect(inspectBlueprintPrefix(config(new Uint8Array(), 0), 'config')).toEqual({
    kind: 'config',
    description: '',
  });
});

it('does not present malformed, truncated or unfamiliar config prefixes as recognized metadata', () => {
  const bytes = Uint8Array.from([65, 66]);
  expect(inspectBlueprintPrefix(config(bytes, 2), 'config')).toBeUndefined();
  expect(inspectBlueprintPrefix(config(bytes, -2147483648), 'config')).toBeUndefined();
  expect(inspectBlueprintPrefix(config(bytes, 0, 99), 'config')).toBeUndefined();
  expect(inspectBlueprintPrefix(config(bytes, 0).subarray(0, 10), 'config')).toBeUndefined();
});
