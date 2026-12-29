import { describe, expect, it } from 'vitest';

interface DecodedPng {
  width: number;
  height: number;
  channels: number;
  pixels: Uint8Array;
}

interface PngPixelStats {
  totalSamples: number;
  nonZeroRgbSamples: number;
  nonBackgroundSamples: number;
  nonBackgroundRatio: number;
  meanLuminance: number;
  rgbVariance: number;
  distinctColors: number;
}

interface WebglSmokeModule {
  paethPredictor(a: number, b: number, c: number): number;
  decodePng(pngBuffer: Uint8Array, label?: string): DecodedPng;
  analyzePngPixels(decoded: DecodedPng): PngPixelStats;
  assertPngNonBlank(pngBuffer: Uint8Array, label?: string): PngPixelStats;
  assertLuminanceStable(prevStats: PngPixelStats, nextStats: PngPixelStats, label: string): void;
  assertPngFramesDiffer(beforePng: Uint8Array, afterPng: Uint8Array, label?: string): void;
}

interface MinimalZlib {
  deflateSync(buf: Uint8Array): Uint8Array;
}

interface MinimalBufferConstructor {
  from(input: Uint8Array | number[] | string, encoding?: string): Uint8Array & {
    writeUInt32BE(value: number, offset: number): number;
  };
  alloc(size: number): Uint8Array & {
    writeUInt32BE(value: number, offset: number): number;
  };
  concat(list: Uint8Array[]): Uint8Array;
}

async function loadWebglSmoke(): Promise<WebglSmokeModule> {
  const specifier = '../../scripts/webgl-smoke.mjs';
  return (await import(/* @vite-ignore */ specifier)) as WebglSmokeModule;
}

async function loadZlib(): Promise<MinimalZlib> {
  const specifier = 'node:zlib';
  const mod = (await import(/* @vite-ignore */ specifier)) as {
    default?: MinimalZlib;
    deflateSync?: MinimalZlib['deflateSync'];
  };
  return mod.default ?? (mod as unknown as MinimalZlib);
}

function getBufferCtor(): MinimalBufferConstructor {
  const buf = (globalThis as { Buffer?: MinimalBufferConstructor }).Buffer;
  if (!buf) {
    throw new Error('Node Buffer global is required for PNG synthesis tests');
  }
  return buf;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const Buf = getBufferCtor();
  const lenBuf = Buf.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buf.from(type, 'ascii');
  const crcInput = Buf.concat([typeBuf, data]);
  const crcBuf = Buf.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buf.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Encodes raw RGBA pixels into a valid 8-bit PNG using the specified PNG filter type
 * (0=None, 1=Sub, 2=Up, 3=Average, 4=Paeth) for every scanline.
 */
async function encodeSyntheticPng(
  width: number,
  height: number,
  rgbaPixels: Uint8Array,
  filterType: 0 | 1 | 2 | 3 | 4,
  paethPredictor: (a: number, b: number, c: number) => number,
): Promise<Uint8Array> {
  const Buf = getBufferCtor();
  const zlib = await loadZlib();
  const bpp = 4;
  const stride = width * bpp;
  const raw = Buf.alloc(height * (1 + stride));

  for (let y = 0; y < height; y += 1) {
    const rawRowStart = y * (1 + stride);
    raw[rawRowStart] = filterType;
    const srcRowStart = y * stride;
    const prevRowStart = (y - 1) * stride;

    for (let i = 0; i < stride; i += 1) {
      const x = rgbaPixels[srcRowStart + i];
      const left = i >= bpp ? rgbaPixels[srcRowStart + i - bpp] : 0;
      const up = y > 0 ? rgbaPixels[prevRowStart + i] : 0;
      const upLeft = y > 0 && i >= bpp ? rgbaPixels[prevRowStart + i - bpp] : 0;

      let encoded = x;
      if (filterType === 1) {
        encoded = (x - left) & 0xff;
      } else if (filterType === 2) {
        encoded = (x - up) & 0xff;
      } else if (filterType === 3) {
        encoded = (x - ((left + up) >> 1)) & 0xff;
      } else if (filterType === 4) {
        encoded = (x - paethPredictor(left, up, upLeft)) & 0xff;
      }
      raw[rawRowStart + 1 + i] = encoded;
    }
  }

  const ihdr = Buf.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buf.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw);

  return Buf.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buf.alloc(0)),
  ]);
}

function makeRichScenePixels(width: number, height: number, offset = 0): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      pixels[idx] = (40 + x * 3 + offset) & 0xff;
      pixels[idx + 1] = (60 + y * 4 + offset) & 0xff;
      pixels[idx + 2] = (90 + ((x + y) * 2) + offset) & 0xff;
      pixels[idx + 3] = 255;
    }
  }
  return pixels;
}

describe('WebGL smoke PNG unfiltering and blank-frame detection', () => {
  it('reverses all 5 PNG scanline filter types (None, Sub, Up, Average, Paeth) accurately', async () => {
    const smoke = await loadWebglSmoke();
    const width = 48;
    const height = 40;
    const expected = makeRichScenePixels(width, height);

    for (const filterType of [0, 1, 2, 3, 4] as const) {
      const png = await encodeSyntheticPng(
        width,
        height,
        expected,
        filterType,
        smoke.paethPredictor,
      );
      const decoded = smoke.decodePng(png, `filter-${filterType}`);
      expect(decoded.width).toBe(width);
      expect(decoded.height).toBe(height);
      expect(decoded.channels).toBe(4);
      expect(Array.from(decoded.pixels)).toEqual(Array.from(expected));
    }
  });

  it('rejects solid #0f172a clearColor and near-black RGB 0..3 Sub-filtered PNGs while passing valid rendered frames', async () => {
    const smoke = await loadWebglSmoke();
    const width = 80;
    const height = 80;

    // 1. Solid Three.js clearColor #0f172a (15, 23, 42) with Sub filter
    const clearColorPixels = new Uint8Array(width * height * 4);
    for (let i = 0; i < clearColorPixels.length; i += 4) {
      clearColorPixels[i] = 15;
      clearColorPixels[i + 1] = 23;
      clearColorPixels[i + 2] = 42;
      clearColorPixels[i + 3] = 255;
    }
    const clearColorPng = await encodeSyntheticPng(
      width,
      height,
      clearColorPixels,
      1,
      smoke.paethPredictor,
    );
    expect(() => smoke.assertPngNonBlank(clearColorPng, 'solid-clearcolor')).toThrow(/blank|clearColor|near-black/i);

    // 2. Near-black RGB 0..3 noise with Sub filter
    const nearBlackPixels = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = (y * width + x) * 4;
        nearBlackPixels[idx] = (x + y) % 4;
        nearBlackPixels[idx + 1] = (x * 2 + y) % 4;
        nearBlackPixels[idx + 2] = (x + y * 3) % 4;
        nearBlackPixels[idx + 3] = 255;
      }
    }
    const nearBlackPng = await encodeSyntheticPng(
      width,
      height,
      nearBlackPixels,
      1,
      smoke.paethPredictor,
    );
    expect(() => smoke.assertPngNonBlank(nearBlackPng, 'near-black-rgb-0-3')).toThrow(/blank|clearColor|near-black/i);

    // 3. Solid flat non-black color (zero RGB variance) must also fail
    const flatGrayPixels = new Uint8Array(width * height * 4);
    for (let i = 0; i < flatGrayPixels.length; i += 4) {
      flatGrayPixels[i] = 80;
      flatGrayPixels[i + 1] = 80;
      flatGrayPixels[i + 2] = 80;
      flatGrayPixels[i + 3] = 255;
    }
    const flatGrayPng = await encodeSyntheticPng(
      width,
      height,
      flatGrayPixels,
      4,
      smoke.paethPredictor,
    );
    expect(() => smoke.assertPngNonBlank(flatGrayPng, 'flat-gray')).toThrow(/blank|clearColor|near-black/i);

    // 4. Valid textured 3D-like scene passes and reports healthy luminance, non-background ratio, and RGB variance
    const validPixels = makeRichScenePixels(width, height);
    const validPng = await encodeSyntheticPng(
      width,
      height,
      validPixels,
      4,
      smoke.paethPredictor,
    );
    const stats = smoke.assertPngNonBlank(validPng, 'valid-scene');
    expect(stats.meanLuminance).toBeGreaterThan(40);
    expect(stats.nonBackgroundRatio).toBeGreaterThan(0.8);
    expect(stats.rgbVariance).toBeGreaterThan(100);
  });

  it('detects frame differences and sudden black-frame luminance drops during orbit interaction', async () => {
    const smoke = await loadWebglSmoke();
    const width = 80;
    const height = 80;

    const frameA = await encodeSyntheticPng(
      width,
      height,
      makeRichScenePixels(width, height, 0),
      1,
      smoke.paethPredictor,
    );
    const frameB = await encodeSyntheticPng(
      width,
      height,
      makeRichScenePixels(width, height, 35),
      4,
      smoke.paethPredictor,
    );

    expect(() => smoke.assertPngFramesDiffer(frameA, frameA, 'identical')).toThrow(/nearly identical/i);
    expect(() => smoke.assertPngFramesDiffer(frameA, frameB, 'orbit-moved')).not.toThrow();

    const statsA = smoke.assertPngNonBlank(frameA, 'frame-a');
    const statsB = smoke.assertPngNonBlank(frameB, 'frame-b');
    expect(() => smoke.assertLuminanceStable(statsA, statsB, 'normal-orbit')).not.toThrow();

    // Sudden black-frame drop must fail luminance stability
    expect(() =>
      smoke.assertLuminanceStable(
        statsA,
        { ...statsB, meanLuminance: statsA.meanLuminance * 0.2 },
        'black-flicker',
      ),
    ).toThrow(/Luminance stability check failed/i);

    // Sharp luminance drop below 0.65 threshold (e.g. 0.55) must also fail
    expect(() =>
      smoke.assertLuminanceStable(
        statsA,
        { ...statsB, meanLuminance: statsA.meanLuminance * 0.55 },
        'sharp-drop',
      ),
    ).toThrow(/Luminance stability check failed/i);

    // Mismatched frame dimensions must throw instead of silently passing
    const differentSizeFrame = await encodeSyntheticPng(
      64,
      48,
      makeRichScenePixels(64, 48, 10),
      1,
      smoke.paethPredictor,
    );
    expect(() =>
      smoke.assertPngFramesDiffer(frameA, differentSizeFrame, 'dimension-mismatch'),
    ).toThrow(/dimension mismatch/i);
  });
});
