#!/usr/bin/env node
/**
 * Repeatable furniture GLB decimation & Draco re-compression script.
 * Reduces over-tessellated static furniture props to stay within strict per-asset
 * triangle budgets while preserving silhouettes, UV maps, and PBR materials.
 *
 * Budgets:
 *  - coffee-mug.glb:    <= 2,000 triangles (was 114,688)
 *  - mech-keyboard.glb: <= 2,000 triangles (was 46,447)
 *  - potted-plant.glb:  <= 6,000 triangles (was 26,748)
 *  - sheen-chair.glb:   <= 6,000 triangles (was 39,936)
 *  - glam-velvet-sofa.glb: unchanged (already 4,196 triangles)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FURNITURE_DIR = path.resolve(__dirname, '../public/models/furniture');

const TARGETS = [
  { file: 'coffee-mug.glb', maxTriangles: 2000, targetRatio: 0.012, error: 0.02 },
  { file: 'mech-keyboard.glb', maxTriangles: 2000, targetRatio: 0.032, error: 0.05 },
  { file: 'potted-plant.glb', maxTriangles: 4500, targetRatio: 0.15, error: 0.05 },
  { file: 'sheen-chair.glb', maxTriangles: 4500, targetRatio: 0.11, error: 0.02 },
];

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

    if (beforeTris <= spec.maxTriangles) {
      console.log(
        `[skip] ${spec.file}: already within budget (${beforeTris} <= ${spec.maxTriangles} tris, ${beforeBytes} B)`,
      );
      continue;
    }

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

    let afterTris = countTriangles(doc);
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
      `[ok] ${spec.file}: ${beforeTris} -> ${afterTris} tris (budget <= ${spec.maxTriangles}), ${beforeBytes} B -> ${afterBytes} B`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
