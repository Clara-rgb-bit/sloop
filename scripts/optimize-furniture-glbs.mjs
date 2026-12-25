#!/usr/bin/env node
/**
 * Repeatable furniture GLB decimation & Draco re-compression script.
 * Reduces over-tessellated static furniture props to stay within strict per-asset
 * triangle budgets while preserving silhouettes, UV maps, and PBR materials.
 *
 * Budgets:
 *  - coffee-mug.glb:       <= 2,000 triangles (was 114,688)
 *  - mech-keyboard.glb:    <= 2,000 triangles (was 46,447)
 *  - potted-plant.glb:     <= 6,000 triangles (was 26,748)
 *  - sheen-chair.glb:      <= 6,000 triangles (was 39,936)
 *  - glam-velvet-sofa.glb: <= 5,000 triangles (4,196 triangles; strips KHR_lights_punctual & cameras)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import {
  ALL_EXTENSIONS,
  EXTTextureWebP,
  KHRLightsPunctual,
  KHRMaterialsVariants,
} from '@gltf-transform/extensions';
import { draco, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FURNITURE_DIR = path.resolve(__dirname, '../public/models/furniture');
const MAX_FURNITURE_TEXTURE_SIZE = 256;

const TARGETS = [
  { file: 'coffee-mug.glb', maxTriangles: 2000, targetRatio: 0.012, error: 0.02 },
  { file: 'mech-keyboard.glb', maxTriangles: 2000, targetRatio: 0.032, error: 0.05 },
  { file: 'potted-plant.glb', maxTriangles: 4500, targetRatio: 0.15, error: 0.05 },
  { file: 'sheen-chair.glb', maxTriangles: 4500, targetRatio: 0.11, error: 0.02 },
  { file: 'glam-velvet-sofa.glb', maxTriangles: 5000, targetRatio: 1.0, error: 0.02 },
];

/**
 * Strips all KHR_materials_variants mappings and extension definitions from a glTF Document
 * so unused variant materials and textures can be pruned cleanly.
 */
function stripMaterialsVariants(doc) {
  const root = doc.getRoot();
  let strippedMappings = 0;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mappingList = prim.getExtension(KHRMaterialsVariants.EXTENSION_NAME);
      if (mappingList) {
        prim.setExtension(KHRMaterialsVariants.EXTENSION_NAME, null);
        if (typeof mappingList.dispose === 'function') {
          mappingList.dispose();
        }
        strippedMappings += 1;
      }
    }
  }

  for (const ext of root.listExtensionsUsed()) {
    if (ext.extensionName === KHRMaterialsVariants.EXTENSION_NAME) {
      if (typeof ext.listVariants === 'function') {
        for (const variant of ext.listVariants()) {
          variant.dispose();
        }
      }
      ext.dispose();
      if (strippedMappings === 0) strippedMappings += 1;
    }
  }

  return strippedMappings;
}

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

async function downscaleFurnitureTextures(doc, maxSize = MAX_FURNITURE_TEXTURE_SIZE) {
  const normalTextures = new Set();
  for (const mat of doc.getRoot().listMaterials()) {
    const normalTex = mat.getNormalTexture();
    if (normalTex) normalTextures.add(normalTex);
  }

  let resizedCount = 0;
  for (const tex of doc.getRoot().listTextures()) {
    const imageBytes = tex.getImage();
    const size = tex.getSize();
    const mimeType = tex.getMimeType();
    if (!imageBytes || !size) continue;

    const [w, h] = size;
    if (w <= maxSize && h <= maxSize && mimeType === 'image/webp') {
      continue;
    }

    const srcBuffer = Buffer.from(imageBytes.buffer, imageBytes.byteOffset, imageBytes.byteLength);
    let outBytes;
    if (normalTextures.has(tex)) {
      const { data, info } = await sharp(srcBuffer)
        .resize(maxSize, maxSize, {
          fit: 'inside',
          kernel: sharp.kernel.lanczos3,
          withoutEnlargement: true,
        })
        .raw()
        .toBuffer({ resolveWithObject: true });

      renormalizeNormalPixels(data, info.channels);

      const out = await sharp(data, {
        raw: { width: info.width, height: info.height, channels: info.channels },
      })
        .webp({ quality: 90, effort: 6, smartSubsample: false })
        .toBuffer();
      outBytes = new Uint8Array(out);
    } else {
      const out = await sharp(srcBuffer)
        .resize(maxSize, maxSize, {
          fit: 'inside',
          kernel: sharp.kernel.lanczos3,
          withoutEnlargement: true,
        })
        .webp({ quality: 88, effort: 6 })
        .toBuffer();
      outBytes = new Uint8Array(out);
    }

    tex.setImage(outBytes);
    tex.setMimeType('image/webp');
    resizedCount += 1;
  }

  if (resizedCount > 0) {
    doc.createExtension(EXTTextureWebP).setRequired(true);
  }

  return resizedCount;
}

/**
 * Strips all KHR_lights_punctual lights/extensions and embedded cameras from a glTF Document.
 * Returns counts of stripped lights and cameras.
 */
function stripLightsAndCameras(doc) {
  const root = doc.getRoot();
  let strippedLights = 0;
  let strippedCameras = 0;

  for (const node of root.listNodes()) {
    const lightExt = node.getExtension(KHRLightsPunctual.EXTENSION_NAME);
    if (lightExt) {
      node.setExtension(KHRLightsPunctual.EXTENSION_NAME, null);
      strippedLights += 1;
    }
    if (node.getCamera()) {
      node.setCamera(null);
      strippedCameras += 1;
    }
  }

  for (const cam of root.listCameras()) {
    cam.dispose();
    if (strippedCameras === 0) strippedCameras += 1;
  }

  for (const ext of root.listExtensionsUsed()) {
    if (ext.extensionName === KHRLightsPunctual.EXTENSION_NAME) {
      if (typeof ext.listLights === 'function') {
        for (const light of ext.listLights()) {
          light.dispose();
        }
      }
      ext.dispose();
      if (strippedLights === 0) strippedLights += 1;
    }
  }

  return { strippedLights, strippedCameras };
}

function countTriangles(doc) {
  let total = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      total += idx ? idx.getCount() / 3 : pos ? pos.getCount() / 3 : 0;
    }
  }
  return Math.round(total);
}

async function main() {
  await MeshoptSimplifier.ready;

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'draco3d.decoder': await draco3d.createDecoderModule(),
      'draco3d.encoder': await draco3d.createEncoderModule(),
    });

  for (const spec of TARGETS) {
    const filePath = path.join(FURNITURE_DIR, spec.file);
    const beforeBytes = fs.statSync(filePath).size;
    const doc = await io.read(filePath);
    const beforeTris = countTriangles(doc);
    const { strippedLights, strippedCameras } = stripLightsAndCameras(doc);
    const strippedVariants = stripMaterialsVariants(doc);
    if (strippedVariants > 0) {
      await doc.transform(prune());
    }
    const resizedTextures = await downscaleFurnitureTextures(doc, MAX_FURNITURE_TEXTURE_SIZE);
    const needsSimplify = beforeTris > spec.maxTriangles;

    if (
      !needsSimplify &&
      strippedLights === 0 &&
      strippedCameras === 0 &&
      strippedVariants === 0 &&
      resizedTextures === 0
    ) {
      console.log(
        `[skip] ${spec.file}: already within budget (${beforeTris} <= ${spec.maxTriangles} tris, 0 lights/cameras/variants, ${beforeBytes} B)`,
      );
      continue;
    }

    let afterTris = beforeTris;

    if (needsSimplify) {
      // Weld vertices so MeshoptSimplifier can collapse shared edges cleanly, then simplify
      let ratio = Math.min(spec.targetRatio, (spec.maxTriangles * 0.9) / beforeTris);
      let error = spec.error;

      await doc.transform(
        weld(),
        simplify({
          simplifier: MeshoptSimplifier,
          ratio,
          error,
          lockBorder: false,
        }),
      );

      afterTris = countTriangles(doc);
      // If the first conservative pass still exceeds budget (e.g. many disconnected keycap sub-meshes),
      // run progressive fallback passes with higher error tolerance.
      for (const fallbackError of [Math.max(error * 3, 0.2), 0.6, 1.0]) {
        if (afterTris <= spec.maxTriangles) break;
        ratio = Math.max(0.01, (spec.maxTriangles * 0.85) / afterTris);
        await doc.transform(
          simplify({
            simplifier: MeshoptSimplifier,
            ratio,
            error: fallbackError,
            lockBorder: false,
          }),
        );
        afterTris = countTriangles(doc);
      }

      // If topology-preserving simplification hits a floor (many tiny disconnected keycap islands),
      // apply MeshoptSimplifier.simplifySloppy proportionally across primitives to meet the budget.
      if (afterTris > spec.maxTriangles) {
        const targetScale = (spec.maxTriangles * 0.9) / afterTris;
        for (const mesh of doc.getRoot().listMeshes()) {
          for (const prim of mesh.listPrimitives()) {
            const idxAcc = prim.getIndices();
            const posAcc = prim.getAttribute('POSITION');
            if (!idxAcc || !posAcc) continue;
            const srcIndices = new Uint32Array(idxAcc.getArray());
            const srcPositions = new Float32Array(posAcc.getArray());
            const primTris = Math.floor(srcIndices.length / 3);
            const targetIdxCount = Math.max(12, Math.floor(primTris * targetScale) * 3);
            if (targetIdxCount >= srcIndices.length) continue;
            const [dstIndices] = MeshoptSimplifier.simplifySloppy(
              srcIndices,
              srcPositions,
              3,
              null,
              targetIdxCount,
              1.0,
            );
            if (dstIndices.length >= 3) {
              idxAcc.setArray(dstIndices);
            }
          }
        }
        afterTris = countTriangles(doc);
      }
    }

    await doc.transform(
      prune(),
      draco({
        method: 'edgebreaker',
        encodeSpeed: 5,
        decodeSpeed: 5,
      }),
    );

    await io.write(filePath, doc);
    const afterBytes = fs.statSync(filePath).size;

    if (afterTris > spec.maxTriangles) {
      throw new Error(
        `${spec.file} exceeded triangle budget after simplification: ${afterTris} > ${spec.maxTriangles}`,
      );
    }

    console.log(
      `[ok] ${spec.file}: ${beforeTris} -> ${afterTris} tris (budget <= ${spec.maxTriangles}), stripped lights=${strippedLights} cameras=${strippedCameras}, ${beforeBytes} B -> ${afterBytes} B`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
