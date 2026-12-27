#!/usr/bin/env node
/**
 * Post-Queue Pass 2: Repeatable 11-character GLB eye & facial optimization pipeline.
 *
 * For each of the 11 flagship Mixamo character GLBs:
 *   1. Reserves a dedicated right-hand UV strip [900..1020] in the existing 1024x1024
 *      baseColorTexture (and [450..510] in 512x512 normal & metallicRoughness textures)
 *      with zero extra materials, zero extra textures, and zero extra draw calls.
 *   2. Cleans out old blurry/asymmetric AI-baked eye smudges in the eye-socket triangles
 *      using each character's own sampled eyelid skin tone with smooth feathering.
 *   3. Paints a full-bleed 120x120 high-definition almond eye atlas (warm sclera,
 *      tapered upper eyelash line, dark limbal ring, rich radial iris, centered pupil,
 *      dual studio catchlights) + convex cornea normal map + glossy cornea roughness.
 *   4. Merges strictly bilaterally symmetrical, almond-silhouette surface-conforming 3D
 *      eyes (projected onto the symmetrized orbital surface, tucked smoothly into the
 *      socket perimeter with zero rectangular flap, skinned 100% to mixamorigHead)
 *      directly into the main character primitive.
 *   5. Preserves all Mixamo skeletons (keepLeaves: true), female modesty_shorts_pbr
 *      primitives, doubleSided flags, EXT_texture_webp, and KHR_draco_mesh_compression.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { draco, prune } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import * as THREE from 'three';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, 'public/models/characters');
const DEFAULT_PAINTER = path.join(__dirname, 'paint-eye-face-textures.py');

const BODY_U_SCALE = 890 / 1024;
const EYE_U_MIN = 900 / 1024;
const EYE_U_MAX = 1020 / 1024;
const EYE_V_MIN = 4 / 1024;
const EYE_V_MAX = 124 / 1024;

/**
 * Per-character calibrated eye specs (measured in bind-pose world meters).
 * `eyeW` and `eyeH` are the exact visible almond eye opening dimensions.
 */
export const CHARACTER_EYE_SPECS = [
  {
    file: 'clara.glb',
    gender: 'female',
    dyFromTop: 0.144,
    eyeHalfX: 0.031,
    eyeW: 0.0285,
    eyeH: 0.0145,
    irisColor: [66, 38, 26],
    irisInner: [126, 82, 52],
    lashColor: [24, 16, 14],
    irisRadius: 0.55,
    cleanupRx: 0.022,
    cleanupRyUp: 0.0095,
    cleanupRyDown: 0.0125,
  },
  {
    file: 'pm.glb',
    gender: 'male',
    dyFromTop: 0.173,
    eyeHalfX: 0.032,
    eyeW: 0.0245,
    eyeH: 0.0118,
    irisColor: [48, 32, 24],
    irisInner: [96, 66, 48],
    lashColor: [20, 16, 15],
    irisRadius: 0.53,
    glassesTint: true,
    cleanupRx: 0.019,
    cleanupRyUp: 0.0085,
    cleanupRyDown: 0.0105,
  },
  {
    file: 'dev-lead.glb',
    gender: 'male',
    dyFromTop: 0.1485,
    eyeHalfX: 0.0305,
    eyeW: 0.0255,
    eyeH: 0.0122,
    irisColor: [44, 30, 24],
    irisInner: [90, 62, 48],
    lashColor: [18, 15, 15],
    irisRadius: 0.53,
    cleanupRx: 0.020,
    cleanupRyUp: 0.0085,
    cleanupRyDown: 0.011,
  },
  {
    file: 'qa-lead.glb',
    gender: 'male',
    dyFromTop: 0.159,
    eyeHalfX: 0.0305,
    eyeW: 0.0265,
    eyeH: 0.0125,
    irisColor: [58, 38, 26],
    irisInner: [112, 76, 52],
    lashColor: [26, 18, 14],
    irisRadius: 0.53,
    cleanupRx: 0.021,
    cleanupRyUp: 0.009,
    cleanupRyDown: 0.0115,
  },
  {
    file: 'artist.glb',
    gender: 'female',
    dyFromTop: 0.131,
    eyeHalfX: 0.031,
    eyeW: 0.029,
    eyeH: 0.015,
    irisColor: [62, 36, 26],
    irisInner: [120, 78, 54],
    lashColor: [22, 16, 14],
    irisRadius: 0.55,
    cleanupRx: 0.022,
    cleanupRyUp: 0.010,
    cleanupRyDown: 0.013,
  },
  {
    file: 'a11y.glb',
    gender: 'male',
    dyFromTop: 0.134,
    eyeHalfX: 0.0305,
    eyeW: 0.0265,
    eyeH: 0.0125,
    irisColor: [48, 34, 28],
    irisInner: [96, 70, 54],
    lashColor: [20, 16, 16],
    irisRadius: 0.53,
    cleanupRx: 0.022,
    cleanupRyUp: 0.009,
    cleanupRyDown: 0.012,
  },
  {
    file: 'perf.glb',
    gender: 'female',
    dyFromTop: 0.139,
    eyeHalfX: 0.0315,
    eyeW: 0.0285,
    eyeH: 0.0145,
    irisColor: [64, 38, 26],
    irisInner: [122, 80, 52],
    lashColor: [22, 16, 14],
    irisRadius: 0.55,
    cleanupRx: 0.025,
    cleanupRyUp: 0.0105,
    cleanupRyDown: 0.0135,
    // Cover perf's leftover dark horizontal wing past her viewer-right (+X) outer eye corner (y-eyeY up to +0.017)
    cleanupOuterExtra: { cx: 0.050, cyOffset: 0.007, rx: 0.022, ryUp: 0.011, ryDown: 0.014, dzExtra: 0.020 },
    // Smooth the original AI mesh's steep downward-pointing 3D ridge normals (ny ~ -0.96) on +X outer eye corner
    smoothSocketNormals: { cx: 0.044, cyOffset: 0.003, rx: 0.024, ry: 0.016, minZOffset: -0.022 },
  },
  {
    file: 'receptionist.glb',
    gender: 'female',
    dyFromTop: 0.137,
    eyeHalfX: 0.031,
    eyeW: 0.029,
    eyeH: 0.015,
    irisColor: [74, 44, 28],
    irisInner: [136, 90, 56],
    lashColor: [28, 18, 14],
    irisRadius: 0.55,
    cleanupRx: 0.023,
    cleanupRyUp: 0.010,
    cleanupRyDown: 0.013,
  },
  {
    file: 'dev-eng.glb',
    gender: 'male',
    dyFromTop: 0.168,
    eyeHalfX: 0.0305,
    eyeW: 0.025,
    eyeH: 0.012,
    irisColor: [48, 32, 24],
    irisInner: [96, 66, 48],
    lashColor: [20, 16, 15],
    irisRadius: 0.53,
    cleanupRx: 0.020,
    cleanupRyUp: 0.0085,
    cleanupRyDown: 0.011,
  },
  {
    file: 'qa-eng.glb',
    gender: 'male',
    dyFromTop: 0.179,
    eyeHalfX: 0.0315,
    eyeW: 0.028,
    eyeH: 0.014,
    irisColor: [50, 34, 26],
    irisInner: [100, 70, 50],
    lashColor: [20, 16, 15],
    irisRadius: 0.53,
    cleanupRx: 0.022,
    cleanupRyUp: 0.0095,
    cleanupRyDown: 0.012,
  },
  {
    file: 'ops.glb',
    gender: 'male',
    dyFromTop: 0.173,
    eyeHalfX: 0.0305,
    eyeW: 0.0265,
    eyeH: 0.0128,
    irisColor: [52, 36, 30],
    irisInner: [102, 74, 58],
    lashColor: [22, 18, 18],
    irisRadius: 0.53,
    cleanupRx: 0.021,
    cleanupRyUp: 0.0085,
    cleanupRyDown: 0.0115,
  },
];

function buildSceneHierarchy(doc) {
  const root = doc.getRoot();
  const nodeMap = new Map();
  const makeObj = (n) => {
    if (nodeMap.has(n)) return nodeMap.get(n);
    const o = new THREE.Object3D();
    o.name = n.getName();
    o.position.fromArray(n.getTranslation());
    o.quaternion.fromArray(n.getRotation());
    o.scale.fromArray(n.getScale());
    nodeMap.set(n, o);
    for (const c of n.listChildren()) o.add(makeObj(c));
    return o;
  };
  const scene = new THREE.Group();
  for (const s of root.listScenes()) {
    for (const n of s.listChildren()) scene.add(makeObj(n));
  }
  scene.updateMatrixWorld(true);
  return nodeMap;
}

/**
 * Builds strictly bilaterally symmetrical, almond-silhouette surface-conforming 3D eyes
 * projected directly onto the symmetrized orbital surface Z, with a subtle +1.1mm cornea
 * crown at the iris center and a clean -0.35mm perimeter tuck into the orbital socket
 * so there is ZERO rectangular flap, ZERO gap, and ZERO "pasted-on" border.
 */
function buildAlmondSurfaceConformingEyes({
  eyeY,
  fallbackZ,
  rcMesh,
  spec,
  headJointIdx,
  meshWorldMatrix,
}) {
  const invMeshWorld = meshWorldMatrix.clone().invert();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(invMeshWorld);

  const positions = [];
  const normals = [];
  const uvs = [];
  const joints = [];
  const weights = [];
  const indices = [];

  const raycaster = new THREE.Raycaster();
  const castSurface = (wx, wy) => {
    raycaster.set(new THREE.Vector3(wx, wy, 0.5), new THREE.Vector3(0, 0, -1));
    const hits = raycaster.intersectObject(rcMesh).filter((h) => h.point.z > 0.02);
    if (hits.length === 0) return null;
    let best = hits[0];
    for (const h of hits) {
      if (Math.abs(h.point.z - fallbackZ) < Math.abs(best.point.z - fallbackZ)) {
        best = h;
      }
    }
    return best.point.z;
  };

  const cols = 14;
  const rows = 8;
  const halfW = spec.eyeW * 0.5;
  const halfH = spec.eyeH * 0.5;

  // Precompute strictly bilaterally symmetrized Z & Y grid for one almond eye
  const symGridZ = new Float32Array((rows + 1) * (cols + 1));
  const symGridY = new Float32Array((rows + 1) * (cols + 1));

  for (let r = 0; r <= rows; r++) {
    const vt = r / rows;
    const vLocal = vt * 2 - 1; // -1 = upper lash, +1 = lower lid
    for (let c = 0; c <= cols; c++) {
      const ut = c / cols;
      const uSym = ut * 2 - 1; // -1 = inner corner, +1 = outer corner
      const uAbs = Math.min(1, Math.abs(uSym));
      const almondH = Math.pow(Math.max(0.0, 1 - uAbs * uAbs), 0.56);
      const lidBias = vLocal < 0 ? 1.05 : 0.95;
      const wy = eyeY - vLocal * halfH * almondH * lidBias;
      symGridY[r * (cols + 1) + c] = wy;

      const xLeft = spec.eyeHalfX + uSym * halfW;
      const xRight = -(spec.eyeHalfX + uSym * halfW);
      const zL = castSurface(xLeft, wy);
      const zR = castSurface(xRight, wy);
      let baseZ = fallbackZ;
      if (zL != null && zR != null) {
        baseZ = Math.max(zL, zR) * 0.6 + ((zL + zR) * 0.5) * 0.4;
      } else if (zL != null) {
        baseZ = zL;
      } else if (zR != null) {
        baseZ = zR;
      }

      // Smooth cornea crown at center (+1.25mm), keeping the curved upper eyelash cleanly proud
      // of the orbital surface so it never clips behind brow skin, while softly tapering the perimeter
      // flush into the socket for organic eyelid blending.
      const edgeFactor = Math.max(uAbs, Math.abs(vLocal));
      const rSq = Math.min(1, uSym * uSym * 0.78 + vLocal * vLocal * 0.78);
      const edgeFade = edgeFactor > 0.82 ? (edgeFactor - 0.82) / 0.18 : 0;
      const upperArchBoost = vLocal < -0.25 ? 0.00028 * (1 - uAbs * uAbs * 0.6) : 0;
      const corneaLift = 0.00032 + 0.00095 * (1 - rSq) + upperArchBoost - 0.00028 * edgeFade;
      symGridZ[r * (cols + 1) + c] = baseZ + corneaLift;
    }
  }

  // Gentle 2-pass smoothing on interior Z for buttery normals
  for (let pass = 0; pass < 2; pass++) {
    const copy = new Float32Array(symGridZ);
    for (let r = 1; r < rows; r++) {
      for (let c = 1; c < cols; c++) {
        const idx = r * (cols + 1) + c;
        symGridZ[idx] =
          copy[idx] * 0.5 +
          (copy[idx - 1] + copy[idx + 1] + copy[idx - (cols + 1)] + copy[idx + (cols + 1)]) * 0.125;
      }
    }
  }

  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();

  const addMirroredEye = (sideSign) => {
    const gridStart = positions.length / 3;
    for (let r = 0; r <= rows; r++) {
      const vt = r / rows;
      const vLocal = vt * 2 - 1;
      for (let c = 0; c <= cols; c++) {
        const ut = c / cols;
        const uLocal = ut * 2 - 1;
        const uSym = sideSign > 0 ? uLocal : -uLocal;
        const symCol = sideSign > 0 ? c : cols - c;

        const wx = sideSign * (spec.eyeHalfX + uSym * halfW);
        const wy = symGridY[r * (cols + 1) + symCol];
        const wz = symGridZ[r * (cols + 1) + symCol];

        // Smooth outward eyeball normal following orbital curve; scale vertical component
        // by almondH so all vertices meeting at inner/outer almond corners share identical normals
        const uAbs = Math.min(1, Math.abs(uSym));
        const almondH = Math.pow(Math.max(0.0, 1 - uAbs * uAbs), 0.56);
        const wnx = sideSign * (uSym * 0.28 + 0.12);
        const wny = -vLocal * 0.26 * almondH;
        const wnz = 1.0;

        tmpPos.set(wx, wy, wz).applyMatrix4(invMeshWorld);
        tmpNorm.set(wnx, wny, wnz).normalize().applyMatrix3(normalMatrix).normalize();

        positions.push(tmpPos.x, tmpPos.y, tmpPos.z);
        normals.push(tmpNorm.x, tmpNorm.y, tmpNorm.z);

        const uTex = EYE_U_MIN + ut * (EYE_U_MAX - EYE_U_MIN);
        const vTex = EYE_V_MIN + vt * (EYE_V_MAX - EYE_V_MIN);
        uvs.push(uTex, vTex);
        joints.push(headJointIdx, 0, 0, 0);
        weights.push(1, 0, 0, 0);
      }
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = gridStart + r * (cols + 1) + c;
        const b = a + 1;
        const d = a + (cols + 1);
        const e = d + 1;
        indices.push(a, d, b);
        indices.push(b, d, e);
      }
    }
  };

  addMirroredEye(1);
  addMirroredEye(-1);

  return { positions, normals, uvs, joints, weights, indices };
}

function sampleSkinRgbFromTexture(baseWebpPath, sampleUvs) {
  const pyCode = `
import json, sys
from PIL import Image
img = Image.open(sys.argv[1]).convert('RGB')
w, h = img.size
uvs = json.loads(sys.argv[2])
rs, gs, bs = [], [], []
for u, v in uvs:
    px = max(0, min(w - 1, int(u * w)))
    py = max(0, min(h - 1, int(v * h)))
    r, g, b = img.getpixel((px, py))
    if r > 135 and g > 100 and b > 80 and r >= b:
        rs.append(r); gs.append(g); bs.append(b)
if not rs:
    print(json.dumps([228, 196, 178]))
else:
    rs.sort(); gs.sort(); bs.sort()
    m = len(rs) // 2
    print(json.dumps([rs[m], gs[m], bs[m]]))
`;
  const out = execFileSync('python3', ['-c', pyCode, baseWebpPath, JSON.stringify(sampleUvs)], {
    encoding: 'utf8',
  });
  return JSON.parse(out.trim());
}

async function processCharacter(io, spec, sourceDir, outDir, tmpDir) {
  const srcPath = path.join(sourceDir, spec.file);
  const dstPath = path.join(outDir, spec.file);
  const beforeBytes = fs.statSync(srcPath).size;

  const doc = await io.read(srcPath);
  const root = doc.getRoot();
  const extras = root.getExtras() || {};
  if (extras.pass2EyeOptimized && sourceDir === outDir) {
    console.log(`[skip] ${spec.file.padEnd(18)} already pass2EyeOptimized (pass --source-dir to re-run)`);
    return;
  }

  const hadDraco = root
    .listExtensionsUsed()
    .some((ext) => ext.extensionName === KHRDracoMeshCompression.EXTENSION_NAME);

  const meshNode = root.listNodes().find((n) => n.getMesh());
  if (!meshNode) throw new Error(`${spec.file}: no mesh node`);
  const mesh = meshNode.getMesh();
  const skin = meshNode.getSkin();
  if (!skin) throw new Error(`${spec.file}: no skin`);
  const prim = mesh.listPrimitives()[0];
  const mat = prim.getMaterial();

  const nodeMap = buildSceneHierarchy(doc);
  const meshWorldMatrix = nodeMap.get(meshNode).matrixWorld;
  const joints = skin.listJoints();
  const headJointIdx = joints.findIndex((j) => j.getName().replace(/:/g, '') === 'mixamorigHead');
  if (headJointIdx < 0) throw new Error(`${spec.file}: missing mixamorigHead`);

  const posAcc = prim.getAttribute('POSITION');
  const normAcc = prim.getAttribute('NORMAL');
  const uvAcc = prim.getAttribute('TEXCOORD_0');
  const jntAcc = prim.getAttribute('JOINTS_0');
  const wgtAcc = prim.getAttribute('WEIGHTS_0');
  const idxAcc = prim.getIndices();

  const origVertCount = posAcc.getCount();
  const worldPositions = new Float32Array(origVertCount * 3);
  const v = new THREE.Vector3();
  let topY = -Infinity;
  for (let i = 0; i < origVertCount; i++) {
    v.fromArray(posAcc.getElement(i, [0, 0, 0])).applyMatrix4(meshWorldMatrix);
    worldPositions[i * 3] = v.x;
    worldPositions[i * 3 + 1] = v.y;
    worldPositions[i * 3 + 2] = v.z;
    if (v.y > topY) topY = v.y;
  }

  const eyeY = topY - spec.dyFromTop;

  const rcGeo = new THREE.BufferGeometry();
  rcGeo.setAttribute('position', new THREE.BufferAttribute(worldPositions, 3));
  rcGeo.setIndex(new THREE.BufferAttribute(new Uint32Array(idxAcc.getArray()), 1));
  const rcMesh = new THREE.Mesh(rcGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const raycaster = new THREE.Raycaster();
  const castZ = (x, y) => {
    raycaster.set(new THREE.Vector3(x, y, 0.5), new THREE.Vector3(0, 0, -1));
    const hits = raycaster.intersectObject(rcMesh).filter((h) => h.point.z > 0.02);
    return hits.length > 0 ? hits[0].point.z : null;
  };
  const zL = castZ(spec.eyeHalfX, eyeY);
  const zR = castZ(-spec.eyeHalfX, eyeY);
  if (zL == null || zR == null) {
    throw new Error(`${spec.file}: failed to raycast eye Z (zL=${zL}, zR=${zR})`);
  }
  const fallbackZ = (zL + zR) * 0.5;

  const sampleUvs = [];
  const socketTris = [];
  const origIdxArr = idxAcc.getArray();
  const u0 = [0, 0];
  const u1 = [0, 0];
  const u2 = [0, 0];

  for (let i = 0; i < origVertCount; i++) {
    const wx = worldPositions[i * 3];
    const wy = worldPositions[i * 3 + 1];
    const wz = worldPositions[i * 3 + 2];
    if (
      wz > fallbackZ - 0.015 &&
      Math.abs(wx) > 0.014 &&
      Math.abs(wx) < 0.044 &&
      wy < eyeY - 0.016 &&
      wy > eyeY - 0.038
    ) {
      uvAcc.getElement(i, u0);
      sampleUvs.push([u0[0], u0[1]]);
    }
  }

  const cleanupRyUp = spec.cleanupRyUp ?? spec.eyeH * 0.68;
  const cleanupRyDown = spec.cleanupRyDown ?? spec.eyeH * 0.88;
  const extra = spec.cleanupOuterExtra ?? null;
  const minCleanZ = fallbackZ - 0.025 - (extra?.dzExtra ?? 0);

  for (let t = 0; t < origIdxArr.length; t += 3) {
    const i0 = origIdxArr[t];
    const i1 = origIdxArr[t + 1];
    const i2 = origIdxArr[t + 2];
    const cx = (worldPositions[i0 * 3] + worldPositions[i1 * 3] + worldPositions[i2 * 3]) / 3;
    const cy = (worldPositions[i0 * 3 + 1] + worldPositions[i1 * 3 + 1] + worldPositions[i2 * 3 + 1]) / 3;
    const cz = (worldPositions[i0 * 3 + 2] + worldPositions[i1 * 3 + 2] + worldPositions[i2 * 3 + 2]) / 3;
    if (cz < minCleanZ) continue;

    const ry = cy >= eyeY ? cleanupRyUp : cleanupRyDown;
    const dxL = (cx - spec.eyeHalfX) / spec.cleanupRx;
    const dxR = (cx + spec.eyeHalfX) / spec.cleanupRx;
    const dyE = (cy - eyeY) / ry;
    let d2 = cz >= fallbackZ - 0.025 ? Math.min(dxL * dxL + dyE * dyE, dxR * dxR + dyE * dyE) : 99;

    if (extra) {
      const exRy = cy >= eyeY + extra.cyOffset ? extra.ryUp : extra.ryDown;
      const exDx = (cx - extra.cx) / extra.rx;
      const exDy = (cy - (eyeY + extra.cyOffset)) / exRy;
      d2 = Math.min(d2, exDx * exDx + exDy * exDy);
    }

    if (d2 < 1.15) {
      const alpha = d2 < 0.65 ? 1.0 : Math.max(0, 1.0 - (d2 - 0.65) / 0.50);
      uvAcc.getElement(i0, u0);
      uvAcc.getElement(i1, u1);
      uvAcc.getElement(i2, u2);
      socketTris.push([
        u0[0] * BODY_U_SCALE, u0[1],
        u1[0] * BODY_U_SCALE, u1[1],
        u2[0] * BODY_U_SCALE, u2[1],
        alpha,
      ]);
    }
  }

  const baseTex = mat.getBaseColorTexture();
  const normTex = mat.getNormalTexture();
  const mrTex = mat.getMetallicRoughnessTexture();

  const stem = path.basename(spec.file, '.glb');
  const baseIn = path.join(tmpDir, `${stem}_base_in.webp`);
  const normIn = path.join(tmpDir, `${stem}_norm_in.webp`);
  const mrIn = path.join(tmpDir, `${stem}_mr_in.webp`);
  const baseOut = path.join(tmpDir, `${stem}_base_out.webp`);
  const normOut = path.join(tmpDir, `${stem}_norm_out.webp`);
  const mrOut = path.join(tmpDir, `${stem}_mr_out.webp`);
  const jobPath = path.join(tmpDir, `${stem}_job.json`);

  fs.writeFileSync(baseIn, Buffer.from(baseTex.getImage()));
  fs.writeFileSync(normIn, Buffer.from(normTex.getImage()));
  fs.writeFileSync(mrIn, Buffer.from(mrTex.getImage()));

  const skinColor = sampleSkinRgbFromTexture(baseIn, sampleUvs);
  const job = {
    baseIn,
    normIn,
    mrIn,
    baseOut,
    normOut,
    mrOut,
    socketTris,
    spec: {
      ...spec,
      skinColor,
      eyeAspect: spec.eyeW / spec.eyeH,
    },
  };
  fs.writeFileSync(jobPath, JSON.stringify(job));
  execFileSync('python3', [DEFAULT_PAINTER, jobPath], { stdio: 'inherit' });

  baseTex.setImage(new Uint8Array(fs.readFileSync(baseOut))).setMimeType('image/webp');
  normTex.setImage(new Uint8Array(fs.readFileSync(normOut))).setMimeType('image/webp');
  mrTex.setImage(new Uint8Array(fs.readFileSync(mrOut))).setMimeType('image/webp');

  const eyeGeo = buildAlmondSurfaceConformingEyes({
    eyeY,
    fallbackZ,
    rcMesh,
    spec,
    headJointIdx,
    meshWorldMatrix,
  });

  const addVertCount = eyeGeo.positions.length / 3;
  const totalVerts = origVertCount + addVertCount;

  const newPos = new Float32Array(totalVerts * 3);
  newPos.set(posAcc.getArray(), 0);
  newPos.set(eyeGeo.positions, origVertCount * 3);

  const newNorm = new Float32Array(totalVerts * 3);
  newNorm.set(normAcc.getArray(), 0);
  if (spec.smoothSocketNormals) {
    const s = spec.smoothSocketNormals;
    const worldNormMat = new THREE.Matrix3().getNormalMatrix(meshWorldMatrix);
    const invNormMat = new THREE.Matrix3().getNormalMatrix(meshWorldMatrix.clone().invert());
    const wn = new THREE.Vector3();
    const targetN = new THREE.Vector3();
    for (let i = 0; i < origVertCount; i++) {
      const wx = worldPositions[i * 3];
      const wy = worldPositions[i * 3 + 1];
      const wz = worldPositions[i * 3 + 2];
      if (wz < fallbackZ + s.minZOffset) continue;
      const dx = (wx - s.cx) / s.rx;
      const dy = (wy - (eyeY + s.cyOffset)) / s.ry;
      const d2 = dx * dx + dy * dy;
      if (d2 >= 1.25) continue;
      wn.set(newNorm[i * 3], newNorm[i * 3 + 1], newNorm[i * 3 + 2]).applyMatrix3(worldNormMat).normalize();
      if (wn.y < -0.10 || wn.z < 0.65) {
        const blend = d2 < 0.65 ? 0.92 : 0.92 * Math.max(0, 1 - (d2 - 0.65) / 0.60);
        targetN.set(Math.min(0.45, Math.max(0.05, wx * 5.0)), 0.04, 1.0).normalize();
        wn.lerp(targetN, blend).normalize().applyMatrix3(invNormMat).normalize();
        newNorm[i * 3] = wn.x;
        newNorm[i * 3 + 1] = wn.y;
        newNorm[i * 3 + 2] = wn.z;
      }
    }
  }
  newNorm.set(eyeGeo.normals, origVertCount * 3);

  const newUv = new Float32Array(totalVerts * 2);
  const origUvArr = uvAcc.getArray();
  for (let i = 0; i < origVertCount; i++) {
    newUv[i * 2] = origUvArr[i * 2] * BODY_U_SCALE;
    newUv[i * 2 + 1] = origUvArr[i * 2 + 1];
  }
  newUv.set(eyeGeo.uvs, origVertCount * 2);

  const origJntArr = jntAcc.getArray();
  const newJnt = new Uint16Array(totalVerts * 4);
  for (let i = 0; i < origJntArr.length; i++) newJnt[i] = origJntArr[i];
  newJnt.set(eyeGeo.joints, origVertCount * 4);

  const newWgt = new Float32Array(totalVerts * 4);
  newWgt.set(wgtAcc.getArray(), 0);
  newWgt.set(eyeGeo.weights, origVertCount * 4);

  const newIdx = new Uint32Array(origIdxArr.length + eyeGeo.indices.length);
  for (let i = 0; i < origIdxArr.length; i++) newIdx[i] = origIdxArr[i];
  for (let i = 0; i < eyeGeo.indices.length; i++) {
    newIdx[origIdxArr.length + i] = origVertCount + eyeGeo.indices[i];
  }

  posAcc.setArray(newPos);
  normAcc.setArray(newNorm);
  uvAcc.setArray(newUv);
  jntAcc.setArray(newJnt);
  wgtAcc.setArray(newWgt);
  idxAcc.setArray(newIdx);

  root.setExtras({ ...extras, pass2EyeOptimized: true });

  await doc.transform(prune({ keepLeaves: true }));
  doc.createExtension(EXTTextureWebP).setRequired(true);
  if (hadDraco) {
    await doc.transform(
      draco({
        method: 'edgebreaker',
        encodeSpeed: 5,
        decodeSpeed: 5,
      }),
    );
  }

  await io.write(dstPath, doc);
  const afterBytes = fs.statSync(dstPath).size;
  const addedTris = eyeGeo.indices.length / 3;
  console.log(
    `[ok] ${spec.file.padEnd(17)} ${(beforeBytes / 1024).toFixed(1)} -> ${(afterBytes / 1024).toFixed(1)} KiB | +${addedTris} eye tris | eyeY=${eyeY.toFixed(4)} z=${fallbackZ.toFixed(4)} skin=${JSON.stringify(skinColor)}`,
  );
}

async function main() {
  const args = process.argv.slice(2);
  let sourceDir = DEFAULT_OUT_DIR;
  let outDir = DEFAULT_OUT_DIR;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--source-dir' && args[i + 1]) sourceDir = path.resolve(args[++i]);
    if (args[i] === '--out-dir' && args[i + 1]) outDir = path.resolve(args[++i]);
  }

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'draco3d.decoder': await draco3d.createDecoderModule(),
      'draco3d.encoder': await draco3d.createEncoderModule(),
    });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sloop-eye-opt-'));
  try {
    for (const spec of CHARACTER_EYE_SPECS) {
      await processCharacter(io, spec, sourceDir, outDir, tmpDir);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
