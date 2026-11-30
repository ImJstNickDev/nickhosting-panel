// Fixed prefixes verified against native captures in:
// https://github.com/etothepii4/satisfactory-file-parser/tree/main/src/test
// Body data and account identifiers are not needed to inspect a blueprint.
export const blueprintConfigPrefixLimit = 64 * 1024;
type BlueprintHeader =
  | { kind: 'blueprint'; saveVersion: number; build: number; dimensions: number[] }
  | { kind: 'config'; description: string };
export function inspectBlueprintPrefix(
  bytes: Uint8Array,
  kind: BlueprintHeader['kind'],
): BlueprintHeader | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8) return undefined;
  const version = view.getInt32(0, true);
  if (kind === 'blueprint') {
    if (version !== 2 || bytes.length < 24) return undefined;
    const saveVersion = view.getInt32(4, true);
    const build = view.getInt32(8, true);
    const dimensions = [12, 16, 20].map((offset) => view.getInt32(offset, true));
    if (build <= 0 || saveVersion <= 0 || dimensions.some((n) => n <= 0)) return undefined;
    return { kind, saveVersion, build, dimensions };
  }
  if (![0, 3, 4, 6].includes(version)) return undefined;
  const length = view.getInt32(4, true);
  const width = length < 0 ? 2 : 1;
  const end = 8 + Math.abs(length) * width;
  // Description is followed by a 32-bit icon ID and four RGBA floats.
  if (end + 20 > Math.min(bytes.length, blueprintConfigPrefixLimit)) return undefined;
  if (length === 0) return { kind, description: '' };
  const terminated = width === 2 ? view.getUint16(end - 2, true) === 0 : bytes[end - 1] === 0;
  // Early v0 configs also used an exact byte count for narrow descriptions.
  if (!terminated && !(version === 0 && width === 1)) return undefined;
  try {
    const description = new TextDecoder(width === 2 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(
      bytes.subarray(8, terminated ? end - width : end),
    );
    return description.includes('\0') ? undefined : { kind, description };
  } catch {
    return undefined;
  }
}
