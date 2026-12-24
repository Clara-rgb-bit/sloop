#!/usr/bin/env node
/**
 * Repeatable character GLB PBR-slot WebP texture downscaling script.
 * Resizes embedded WebP textures in the five flagship Mixamo character GLBs
 * by PBR slot to slash uncompressed GPU VRAM from ~320 MiB to ~40 MiB (with mipmaps)
 * while preserving close-up facial, hair, and clothing sharpness:
 *
 *  - baseColorTexture (albedo):         max 1024x1024, high-quality WebP
 *  - normalTexture:                     max  512x512, tangent-space re-normalized WebP
 *  - metallicRoughnessTexture:          max  512x512, high-quality WebP
 *
 * Preserves Mixamo skinning rigs, joint hierarchies, UV coordinates, PBR material
 * parameters, doubleSided flags, triangle counts, and KHR_draco_mesh_compression.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { draco } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHARACTERS_DIR = path.resolve(__dirname, '../public/models/characters');

const FLAGSHIP_CHARACTER_FILES = [
  'a11y.glb',
  'artist.glb',
  'clara.glb',
  'dev-eng.glb',
  'dev-lead.glb',
  'ops.glb',
  'perf.glb',
  'pm.glb',
  'qa-eng.glb',
  'qa-lead.glb',
  'receptionist.glb',
];

const SLOT_LIMITS = {
  baseColor: { maxSize: 1024, quality: 90 },
  normal: { maxSize: 512, quality: 92 },
  metallicRoughness: { maxSize: 512, quality: 90 },
};

/**
 * Classifies each Texture in the document by the highest-priority PBR slot referencing it.
 * If a texture is referenced by baseColorTexture, it keeps the 1024x1024 budget.
 */
function buildTextureSlotMap(doc) {
  const slotMap = new Map();

  const assign = (tex, slot) => {
    if (!tex) return;
    const prev = slotMap.get(tex);
    if (prev === 'baseColor') return; // baseColor always retains highest resolution budget
    slotMap.set(tex, slot);
  };

  for (const mat of doc.getRoot().listMaterials()) {
    assign(mat.getBaseColorTexture(), 'baseColor');
    assign(mat.getNormalTexture(), 'normal');
    assign(mat.getMetallicRoughnessTexture(), 'metallicRoughness');
  }

  return slotMap;
}

/**
 * Re-normalizes tangent-space normal map RGB pixels after downsampling so unit-length
 * normal vectors are preserved without attenuation.
 */
function renormalizeNormalPixels(data, channels) {
  for (let i = 0; i < data.length; i += channels) {
    let nx = (data[i] / 255) * 2 - 1;
    let ny = (data[i + 1] / 255) * 2 - 1;
    let nz = (data[i + 2] / 255) * 2 - 1;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-5) {
      nx /= len;
      ny /= len;
      nz /= len;
    } else {
      nx = 0;
      ny = 0;
      nz = 1;
    }
    data[i] = Math.round(Math.min(255, Math.max(0, (nx * 0.5 + 0.5) * 255)));
    data[i + 1] = Math.round(Math.min(255, Math.max(0, (ny * 0.5 + 0.5) * 255)));
    data[i + 2] = Math.round(Math.min(255, Math.max(0, (nz * 0.5 + 0.5) * 255)));
  }
}

async function downscaleTextureToWebp(imageBytes, slot, spec) {
  const srcBuffer = Buffer.from(imageBytes.buffer, imageBytes.byteOffset, imageBytes.byteLength);

  if (slot === 'normal') {
    const { data, info } = await sharp(srcBuffer)
      .resize(spec.maxSize, spec.maxSize, {
        fit: 'inside',
        kernel: sharp.kernel.lanczos3,
        withoutEnlargement: true,
      })
      .raw()
      .toBuffer({ resolveWithObject: true });

    renormalizeNormalPixels(data, info.channels);

    const out = await sharp(data, {
      raw: {
        width: info.width,
        height: info.height,
        channels: info.channels,
      },
    })
      .webp({
        quality: spec.quality,
        effort: 6,
        smartSubsample: false,
      })
      .toBuffer();

    return { bytes: new Uint8Array(out), width: info.width, height: info.height };
  }

  const pipeline = sharp(srcBuffer)
    .resize(spec.maxSize, spec.maxSize, {
      fit: 'inside',
      kernel: sharp.kernel.lanczos3,
      withoutEnlargement: true,
    })
    .webp({
      quality: spec.quality,
      effort: 6,
    });

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return { bytes: new Uint8Array(data), width: info.width, height: info.height };
}

async function optimizeCharacterFile(io, fileName) {
  const filePath = path.join(CHARACTERS_DIR, fileName);
  const beforeBytes = fs.statSync(filePath).size;
  const doc = await io.read(filePath);

  const hadDraco = doc
    .getRoot()
    .listExtensionsUsed()
    .some((ext) => ext.extensionName === KHRDracoMeshCompression.EXTENSION_NAME);

  const slotMap = buildTextureSlotMap(doc);
  let modifiedCount = 0;
  const summaryParts = [];

  for (const tex of doc.getRoot().listTextures()) {
    const slot = slotMap.get(tex) ?? 'baseColor';
    const spec = SLOT_LIMITS[slot];
    const imageBytes = tex.getImage();
    const size = tex.getSize();
    const mimeType = tex.getMimeType();

    if (!imageBytes || !size) continue;
    const [w, h] = size;

    if (w <= spec.maxSize && h <= spec.maxSize && mimeType === 'image/webp') {
      summaryParts.push(`${slot}=${w}x${h}(ok)`);
      continue;
    }

    const resized = await downscaleTextureToWebp(imageBytes, slot, spec);
    tex.setImage(resized.bytes);
    tex.setMimeType('image/webp');
    modifiedCount += 1;
    summaryParts.push(`${slot}=${w}x${h}->${resized.width}x${resized.height}`);
  }

  if (modifiedCount === 0) {
    console.log(
      `[skip] ${fileName.padEnd(18)} already within PBR slot limits (${beforeBytes} B) | ${summaryParts.join(', ')}`,
    );
    return;
  }

  // Ensure EXT_texture_webp extension is registered and marked required/used as appropriate
  doc.createExtension(EXTTextureWebP).setRequired(true);

  // Preserve KHR_draco_mesh_compression encoding if present on source GLB
  if (hadDraco) {
    await doc.transform(
      draco({
        method: 'edgebreaker',
        encodeSpeed: 5,
        decodeSpeed: 5,
      }),
    );
  }

  await io.write(filePath, doc);
  const afterBytes = fs.statSync(filePath).size;
  console.log(
    `[ok]   ${fileName.padEnd(18)} ${(beforeBytes / 1024).toFixed(1)} KiB -> ${(afterBytes / 1024).toFixed(1)} KiB | ${summaryParts.join(', ')}`,
  );
}

async function main() {
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'draco3d.decoder': await draco3d.createDecoderModule(),
      'draco3d.encoder': await draco3d.createEncoderModule(),
    });

  for (const fileName of FLAGSHIP_CHARACTER_FILES) {
    await optimizeCharacterFile(io, fileName);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
