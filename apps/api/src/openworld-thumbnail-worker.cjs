const { Readable } = require('node:stream');
const { parentPort } = require('node:worker_threads');
const { crc32, createInflate } = require('node:zlib');
const { PNG } = require('pngjs');

function readImage(input) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (
    input.length < 45 ||
    input.length > 16 * 1024 * 1024 ||
    !input.subarray(0, 8).equals(signature)
  )
    throw new Error('Invalid PNG');
  const width = input.readUInt32BE(16);
  const height = input.readUInt32BE(20);
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[input[25]];
  if (
    width < 1 ||
    height < 1 ||
    width > 8192 ||
    height > 8192 ||
    width * height > 8192 * 4320 ||
    !channels ||
    input[24] !== 8 ||
    input[26] !== 0 ||
    input[27] !== 0 ||
    input[28] !== 0
  )
    throw new Error('Unsupported PNG header');
  let offset = 8;
  const data = [];
  for (let chunks = 0; chunks < 16384 && offset + 12 <= input.length; chunks++) {
    const length = input.readUInt32BE(offset);
    const end = offset + length + 12;
    if (
      end > input.length ||
      crc32(input.subarray(offset + 4, end - 4)) !== input.readUInt32BE(end - 4)
    )
      break;
    const type = input.toString('latin1', offset + 4, offset + 8);
    if (chunks === 0) {
      if (type !== 'IHDR' || length !== 13) break;
    } else if (type === 'IDAT') data.push(input.subarray(offset + 8, end - 4));
    else if (type === 'IEND') {
      if (length === 0 && end === input.length && data.length)
        return { width, height, channels, data };
      break;
    } else if (
      !/^[a-z][A-Za-z][A-Z][A-Za-z]$/.test(type) ||
      ['acTL', 'fcTL', 'fdAT'].includes(type)
    )
      break;
    offset = end;
  }
  throw new Error('Invalid PNG framing');
}

function paeth(left, up, corner) {
  const a = Math.abs(up - corner),
    b = Math.abs(left - corner),
    c = Math.abs(left + up - 2 * corner);
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

function unfilter(filter, pixels, prev, channels) {
  // Choose the kernel once per scanline rather than once per channel byte.
  switch (filter) {
    case 0:
      return;
    case 1:
      for (let i = channels; i < pixels.length; i++) pixels[i] += pixels[i - channels];
      return;
    case 2:
      for (let i = 0; i < pixels.length; i++) pixels[i] += prev[i];
      return;
    case 3:
      for (let i = 0; i < channels; i++) pixels[i] += prev[i] >>> 1;
      for (let i = channels; i < pixels.length; i++)
        pixels[i] += (pixels[i - channels] + prev[i]) >>> 1;
      return;
    case 4:
      for (let i = 0; i < channels; i++) pixels[i] += prev[i];
      for (let i = channels; i < pixels.length; i++)
        pixels[i] += paeth(pixels[i - channels], prev[i], prev[i - channels]);
      return;
    default:
      throw new Error('Invalid PNG filter');
  }
}

// Decode two scanlines at a time. Two simultaneous 8K screenshots still fit the
// API's memory budget, and original pixel buffers never enter its event loop.
async function thumbnail(input) {
  const { width, height, channels, data } = readImage(input);
  const scale = Math.min(1, 320 / Math.max(width, height));
  const output = new PNG({
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  });
  const columns = Uint32Array.from({ length: output.width + 1 }, (_, x) =>
    Math.ceil((x * width) / output.width),
  );
  // Only the current destination row needs accumulators.
  const sums = new Uint32Array(output.width * 4);
  const green = channels < 3 ? 0 : 1;
  const blue = channels < 3 ? 0 : 2;
  const hasAlpha = channels === 2 || channels === 4;
  let firstSourceRow = 0;
  const stride = width * channels;
  let prior = Buffer.alloc(stride);
  let row = Buffer.alloc(stride);
  let y = 0,
    filled = -1,
    filter = 0;
  const stream = Readable.from(data).pipe(createInflate({ chunkSize: 64 * 1024 }));
  for await (const chunk of stream) {
    let at = 0;
    while (at < chunk.length) {
      if (y >= height) throw new Error('Excess PNG data');
      if (filled === -1) {
        filter = chunk[at++];
        filled = 0;
      }
      const bytes = Math.min(chunk.length - at, stride - filled);
      chunk.copy(row, filled, at, at + bytes);
      at += bytes;
      filled += bytes;
      if (filled !== stride) continue;
      unfilter(filter, row, prior, channels);
      const destY = Math.floor((y * output.height) / height);
      const finishRow = Math.floor(((y + 1) * output.height) / height) !== destY;
      for (let x = 0; x < output.width; x++) {
        const target = x * 4;
        let redSum = 0,
          greenSum = 0,
          blueSum = 0,
          alphaSum = 0;
        const end = columns[x + 1] * channels;
        for (let i = columns[x] * channels; i < end; i += channels) {
          redSum += row[i];
          greenSum += row[i + green];
          blueSum += row[i + blue];
          if (hasAlpha) alphaSum += row[i + channels - 1];
        }
        sums[target] += redSum;
        sums[target + 1] += greenSum;
        sums[target + 2] += blueSum;
        sums[target + 3] += alphaSum;
        if (finishRow) {
          const count = (columns[x + 1] - columns[x]) * (y + 1 - firstSourceRow);
          const dest = destY * output.width * 4 + target;
          output.data[dest] = Math.round(sums[target] / count);
          output.data[dest + 1] = Math.round(sums[target + 1] / count);
          output.data[dest + 2] = Math.round(sums[target + 2] / count);
          output.data[dest + 3] = hasAlpha ? Math.round(sums[target + 3] / count) : 255;
        }
      }
      y++;
      if (finishRow) {
        firstSourceRow = y;
        sums.fill(0);
      }
      filled = -1;
      [prior, row] = [row, prior];
    }
  }
  if (y !== height || filled !== -1) throw new Error('Truncated PNG');
  return PNG.sync.write(output, { filterType: 1, deflateLevel: 3, deflateStrategy: 0 });
}

parentPort.on('message', async (input) => {
  try {
    const png = await thumbnail(Buffer.from(input.buffer, input.byteOffset, input.byteLength));
    const bytes = Uint8Array.from(png);
    parentPort.postMessage(bytes, [bytes.buffer]);
  } catch {
    parentPort.postMessage(null);
  }
});
