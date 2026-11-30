/** Synthetic supported header followed by sample payload; no game or player data. */
export function sampleWorldFile(session = 'Factory', build = 506000, payloadBytes = 0) {
  function int(value: number) {
    const bytes = Buffer.alloc(4);
    bytes.writeInt32LE(value);
    return bytes;
  }
  function text(value: string) {
    const bytes = Buffer.from(`${value}\0`);
    return Buffer.concat([int(bytes.length), bytes]);
  }
  const date = Buffer.alloc(9);
  date.writeBigInt64LE(621355968000000000n + 1700000000000n * 10000n);
  return Buffer.concat([
    int(14),
    int(51),
    int(build),
    text('Factory'),
    text('Persistent_Level'),
    text(''),
    text(session),
    int(3600),
    date,
    Buffer.alloc(payloadBytes, 11),
  ]);
}
