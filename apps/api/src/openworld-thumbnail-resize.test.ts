import { PNG } from 'pngjs';
import { expect, it } from 'vitest';
import { resizeOpenworldScreenshot } from './openworld-thumbnail-resize.js';

it('preserves box-averaged color and alpha across successive images and PNG scanline filters', async () => {
  const width = 641,
    height = 7;
  const source = new PNG({ width, height });
  for (let i = 0, n = 0; i < source.data.length; i += 4, n++) {
    source.data[i] = (n * 71) % 256;
    source.data[i + 1] = (n * 43) % 256;
    source.data[i + 2] = (n * 37) % 256;
    source.data[i + 3] = (n * 29) % 256;
  }
  for (const filterType of [0, 1, 2, 3, 4] as const) {
    const encoded = Uint8Array.from(PNG.sync.write(source, { filterType }));
    const thumb = PNG.sync.read(Buffer.from(await resizeOpenworldScreenshot(encoded)));
    expect([thumb.width, thumb.height]).toEqual([320, 3]);
    // Non-integral reduction includes the trailing source column and scanline.
    for (const [x, y] of [
      [0, 0],
      [97, 1],
      [319, 2],
    ] as const) {
      const sums = [0, 0, 0, 0];
      let count = 0;
      for (let j = Math.ceil((y * height) / 3); j < Math.ceil(((y + 1) * height) / 3); j++) {
        for (let i = Math.ceil((x * width) / 320); i < Math.ceil(((x + 1) * width) / 320); i++) {
          count++;
          for (const k of [0, 1, 2, 3] as const)
            sums[k] = (sums[k] ?? 0) + source.data.readUInt8((j * width + i) * 4 + k);
        }
      }
      const offset = (y * 320 + x) * 4;
      expect([...thumb.data.subarray(offset, offset + 4)]).toEqual(
        sums.map((sum) => Math.round(sum / count)),
      );
    }
  }
});
