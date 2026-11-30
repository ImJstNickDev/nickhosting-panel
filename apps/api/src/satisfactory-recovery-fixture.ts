import { gzipSync } from 'node:zlib';
import { pack } from 'tar-stream';
export type TarMember = Parameters<ReturnType<typeof pack>['entry']>[0];
export async function compressedTar(entries: [TarMember, Buffer?][]) {
  const tar = pack();
  const buffer = (async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of tar) {
      if (!(chunk instanceof Uint8Array)) throw new Error('Unexpected tar chunk');
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  })();
  for (const [header, content] of entries) tar.entry(header, content ?? Buffer.alloc(0));
  tar.finalize();
  return gzipSync(await buffer);
}
