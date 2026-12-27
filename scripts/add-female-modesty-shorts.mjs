#!/usr/bin/env node
/**
 * Repeatable, idempotent script to add fitted dark modesty/safety shorts geometry
 * (skinned to mixamorigHips, mixamorigLeftUpLeg, mixamorigRightUpLeg) and opaque
 * doubleSided=true skirt materials to all 4 skirted female character GLBs:
 *   - clara.glb
 *   - artist.glb
 *   - receptionist.glb
 *   - perf.glb
 *
 * Preserves all existing WebP textures (1024x1024 baseColor, 512x512 normal &
 * metallicRoughness), Mixamo 52-joint skeletons, and KHR_draco_mesh_compression.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { draco, prune } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import * as THREE from 'three';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHARACTERS_DIR = path.resolve(__dirname, '../public/models/characters');

export const MODESTY_SHORTS_MATERIAL_NAME = 'modesty_shorts_pbr';

/**
 * Per-character skirt hem & fitted shorts tuning (measured in world meters from bind pose).
 * Every shorts sleeve terminates cleanly ABOVE the skirt hem and stays strictly inset
 * inside the outer skirt surface so it never pokes through in standing, walking, or seated poses.
 */
const SKIRTED_FEMALE_SPECS = [
  {
    file: 'clara.glb',
    /** World Y of outer skirt hem (measured from bind pose) */
    skirtHemY: 0.67,
    /** Shorts leg bottom Y (cleanly above skirt hem) */
    legBottomY: 0.725,
    /** Pelvic brief top Y relative to mixamorigHips.y */
    topOffsetFromHips: -0.015,
    /** Crotch Y relative to mixamorigLeftUpLeg.y */
    crotchOffsetFromUpLeg: -0.095,
    /** Fitted thigh sleeve radii (meters, hugging bare thigh cleanly inside pencil skirt) */
    thighRadiusX: 0.049,
    thighRadiusZ: 0.052,
    /** Pelvic brief half-width & half-depth (strictly inset inside outer skirt shell) */
    pelvisRadiusX: 0.114,
    pelvisRadiusZFront: 0.066,
    pelvisRadiusZBack: 0.060,
  },
  {
    file: 'artist.glb',
    skirtHemY: 0.785,
    legBottomY: 0.796,
    topOffsetFromHips: -0.012,
    crotchOffsetFromUpLeg: -0.072,
    thighRadiusX: 0.062,
    thighRadiusZ: 0.062,
    pelvisRadiusX: 0.136,
    pelvisRadiusZFront: 0.088,
    pelvisRadiusZBack: 0.084,
  },
  {
    file: 'receptionist.glb',
    skirtHemY: 0.636,
    legBottomY: 0.735,
    topOffsetFromHips: -0.018,
    crotchOffsetFromUpLeg: -0.095,
    thighRadiusX: 0.047,
    thighRadiusZ: 0.050,
    pelvisRadiusX: 0.112,
    pelvisRadiusZFront: 0.066,
    pelvisRadiusZBack: 0.076,
  },
  {
    file: 'perf.glb',
    skirtHemY: 0.575,
    legBottomY: 0.780,
    topOffsetFromHips: -0.015,
    crotchOffsetFromUpLeg: -0.092,
    thighRadiusX: 0.041,
    thighRadiusZ: 0.036,
    pelvisRadiusX: 0.112,
    pelvisRadiusZFront: 0.050,
    pelvisRadiusZBack: 0.066,
  },
];

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Builds a clean, closed, skinned modesty shorts geometry in WORLD space, then transforms
 * vertices & normals into `meshNode` local space using `invMeshWorld`.
 *
 * Geometry consists of:
 *   1. Fitted pelvic/crotch brief (closed smooth loft from waistband down to crotch,
 *      with a solid underside saddle so low-angle views never see a hollow interior).
 *   2. Left & right fitted upper-thigh shorts legs (tapered capped tubes aligned along
 *      each thigh bone axis from hip socket down to `spec.legBottomY`).
 *
 * Skinning weights use ONLY `hipsIdx`, `leftUpLegIdx`, and `rightUpLegIdx` with smooth
 * transitions so the shorts move seamlessly with walking, standing, sitting, and crossed legs.
 */
function buildModestyShortsGeometry({
  hipsPos,
  leftUpLegPos,
  rightUpLegPos,
  leftKneePos,
  rightKneePos,
  hipsIdx,
  leftUpLegIdx,
  rightUpLegIdx,
  spec,
  meshWorldMatrix,
}) {
  const invMeshWorld = meshWorldMatrix.clone().invert();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(invMeshWorld);

  const positions = [];
  const normals = [];
  const joints = [];
  const weights = [];
  const indices = [];

  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();

  const pushVertex = (wx, wy, wz, nx, ny, nz, j0, j1, j2, w0, w1, w2) => {
    tmpPos.set(wx, wy, wz).applyMatrix4(invMeshWorld);
    tmpNorm.set(nx, ny, nz).normalize().applyMatrix3(normalMatrix).normalize();

    const wSum = w0 + w1 + w2;
    const nw0 = wSum > 1e-6 ? w0 / wSum : 1;
    const nw1 = wSum > 1e-6 ? w1 / wSum : 0;
    const nw2 = wSum > 1e-6 ? w2 / wSum : 0;

    positions.push(tmpPos.x, tmpPos.y, tmpPos.z);
    normals.push(tmpNorm.x, tmpNorm.y, tmpNorm.z);
    joints.push(j0, j1, j2, 0);
    weights.push(nw0, nw1, nw2, 0);
    return positions.length / 3 - 1;
  };

  // ---------------------------------------------------------------------------
  // 1. Fitted Pelvic / Crotch Brief (closed loft with top & bottom crotch caps)
  // ---------------------------------------------------------------------------
  const topY = hipsPos.y + spec.topOffsetFromHips;
  const crotchY = leftUpLegPos.y + spec.crotchOffsetFromUpLeg;
  const centerZ = (leftUpLegPos.z + rightUpLegPos.z) * 0.5;
  const radialSegs = 20;
  const briefRings = [
    { t: 0.0, y: topY, sx: 0.92, szF: 0.90, szB: 0.90 },
    { t: 0.25, y: THREE.MathUtils.lerp(topY, crotchY, 0.25), sx: 1.0, szF: 1.0, szB: 1.0 },
    { t: 0.55, y: THREE.MathUtils.lerp(topY, crotchY, 0.55), sx: 0.96, szF: 0.94, szB: 0.94 },
    { t: 0.82, y: THREE.MathUtils.lerp(topY, crotchY, 0.82), sx: 0.72, szF: 0.76, szB: 0.76 },
    { t: 1.0, y: crotchY, sx: 0.34, szF: 0.50, szB: 0.50 },
  ];

  const ringStartIndices = [];
  for (const ring of briefRings) {
    const startIdx = positions.length / 3;
    ringStartIndices.push(startIdx);
    const rx = spec.pelvisRadiusX * ring.sx;
    const rzF = spec.pelvisRadiusZFront * ring.szF;
    const rzB = spec.pelvisRadiusZBack * ring.szB;

    for (let s = 0; s < radialSegs; s++) {
      const ang = (s / radialSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const wx = ca * rx;
      const rz = sa >= 0 ? rzF : rzB;
      const wz = centerZ + sa * rz;
      const wy = ring.y;

      // Outward normal (with slight downward tilt near crotch)
      const nx = ca / Math.max(1e-4, rx);
      const nz = sa / Math.max(1e-4, rz);
      const ny = ring.t > 0.7 ? -0.45 * (ring.t - 0.7) / 0.3 : 0;

      // Smooth skinning: upper brief follows Hips, lower side transitions gently to UpLeg
      const legBlend = smoothstep(0.35, 1.0, ring.t) * 0.45 * smoothstep(0.01, 0.08, Math.abs(wx));
      const legJoint = wx >= 0 ? leftUpLegIdx : rightUpLegIdx;
      pushVertex(wx, wy, wz, nx, ny, nz, hipsIdx, legJoint, 0, 1 - legBlend, legBlend, 0);
    }
  }

  // Connect pelvic brief rings
  for (let r = 0; r < briefRings.length - 1; r++) {
    const rowA = ringStartIndices[r];
    const rowB = ringStartIndices[r + 1];
    for (let s = 0; s < radialSegs; s++) {
      const next = (s + 1) % radialSegs;
      const a0 = rowA + s;
      const a1 = rowA + next;
      const b0 = rowB + s;
      const b1 = rowB + next;
      indices.push(a0, b0, a1);
      indices.push(a1, b0, b1);
    }
  }

  // Cap crotch bottom cleanly (solid saddle closing pelvis underside)
  const crotchCenterIdx = pushVertex(
    0,
    crotchY - 0.008,
    centerZ,
    0,
    -1,
    0,
    hipsIdx,
    0,
    0,
    1,
    0,
    0,
  );
  const lastBriefRow = ringStartIndices[briefRings.length - 1];
  for (let s = 0; s < radialSegs; s++) {
    const next = (s + 1) % radialSegs;
    indices.push(lastBriefRow + s, crotchCenterIdx, lastBriefRow + next);
  }

  // ---------------------------------------------------------------------------
  // 2. Left & Right Fitted Upper-Thigh Shorts Sleeves
  // ---------------------------------------------------------------------------
  const addThighSleeve = (upLegPos, kneePos, legJointIdx, sideSign) => {
    const legSegs = 16;
    const thighDir = kneePos.clone().sub(upLegPos);
    const totalLen = Math.max(0.15, Math.abs(upLegPos.y - kneePos.y));
    const sleeveTopY = upLegPos.y + 0.008;
    const sleeveBotY = Math.min(sleeveTopY - 0.06, spec.legBottomY);
    const sleeveRings = [
      { frac: 0.0, y: sleeveTopY, scale: 1.06 },
      { frac: 0.35, y: THREE.MathUtils.lerp(sleeveTopY, sleeveBotY, 0.35), scale: 1.02 },
      { frac: 0.72, y: THREE.MathUtils.lerp(sleeveTopY, sleeveBotY, 0.72), scale: 0.96 },
      { frac: 1.0, y: sleeveBotY, scale: 0.92 },
    ];

    const sleeveRows = [];
    for (const ring of sleeveRings) {
      const startIdx = positions.length / 3;
      sleeveRows.push(startIdx);
      const distFromHip = Math.max(0, upLegPos.y - ring.y);
      const tAxis = Math.min(0.65, distFromHip / totalLen);
      const cx = upLegPos.x + thighDir.x * tAxis;
      const cz = upLegPos.z + thighDir.z * tAxis;
      const rx = spec.thighRadiusX * ring.scale;
      const rz = spec.thighRadiusZ * ring.scale;

      // Smoothly blend from Hips+UpLeg at top hip socket to 100% UpLeg along thigh
      const hipsW = 0.45 * (1 - smoothstep(0.0, 0.42, ring.frac));
      const legW = 1 - hipsW;

      for (let s = 0; s < legSegs; s++) {
        const ang = (s / legSegs) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        // Slightly flatten inner thigh edge near x=0 so left & right shorts sleeves never collide
        let wx = cx + ca * rx;
        if (sideSign > 0 && wx < 0.003) wx = 0.003;
        if (sideSign < 0 && wx > -0.003) wx = -0.003;
        const wz = cz + sa * rz;
        pushVertex(wx, ring.y, wz, ca, 0, sa, legJointIdx, hipsIdx, 0, legW, hipsW, 0);
      }
    }

    for (let r = 0; r < sleeveRings.length - 1; r++) {
      const rowA = sleeveRows[r];
      const rowB = sleeveRows[r + 1];
      for (let s = 0; s < legSegs; s++) {
        const next = (s + 1) % legSegs;
        const a0 = rowA + s;
        const a1 = rowA + next;
        const b0 = rowB + s;
        const b1 = rowB + next;
        indices.push(a0, b0, a1);
        indices.push(a1, b0, b1);
      }
    }

    // Add neat inner cuff rim (inward-tucked hem ring) so sleeve bottom looks finished, not paper-thin
    const lastRow = sleeveRows[sleeveRows.length - 1];
    const cuffRow = positions.length / 3;
    const distBot = Math.max(0, upLegPos.y - sleeveBotY);
    const tBot = Math.min(0.65, distBot / totalLen);
    const botCx = upLegPos.x + thighDir.x * tBot;
    const botCz = upLegPos.z + thighDir.z * tBot;
    for (let s = 0; s < legSegs; s++) {
      const ang = (s / legSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const innerRx = spec.thighRadiusX * 0.72;
      const innerRz = spec.thighRadiusZ * 0.72;
      let wx = botCx + ca * innerRx;
      if (sideSign > 0 && wx < 0.004) wx = 0.004;
      if (sideSign < 0 && wx > -0.004) wx = -0.004;
      const wz = botCz + sa * innerRz;
      pushVertex(wx, sleeveBotY + 0.006, wz, 0, -1, 0, legJointIdx, hipsIdx, 0, 1, 0, 0);
    }
    for (let s = 0; s < legSegs; s++) {
      const next = (s + 1) % legSegs;
      indices.push(lastRow + s, cuffRow + s, lastRow + next);
      indices.push(lastRow + next, cuffRow + s, cuffRow + next);
    }
  };

  addThighSleeve(leftUpLegPos, leftKneePos, leftUpLegIdx, 1);
  addThighSleeve(rightUpLegPos, rightKneePos, rightUpLegIdx, -1);

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    joints: new Uint16Array(joints),
    weights: new Float32Array(weights),
    indices: new Uint16Array(indices),
  };
}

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

async function processCharacter(io, spec) {
  const filePath = path.join(CHARACTERS_DIR, spec.file);
  const beforeBytes = fs.statSync(filePath).size;
  const doc = await io.read(filePath);
  const root = doc.getRoot();

  const hadDraco = root
    .listExtensionsUsed()
    .some((ext) => ext.extensionName === KHRDracoMeshCompression.EXTENSION_NAME);

  const meshNode = root.listNodes().find((n) => n.getMesh());
  if (!meshNode) throw new Error(`${spec.file}: no mesh node found`);
  const mesh = meshNode.getMesh();
  const skin = meshNode.getSkin();
  if (!skin) throw new Error(`${spec.file}: no skin found`);

  // Idempotent cleanup: remove any previously generated modesty_shorts_pbr primitive & material
  for (const prim of [...mesh.listPrimitives()]) {
    if (prim.getMaterial()?.getName() === MODESTY_SHORTS_MATERIAL_NAME) {
      mesh.removePrimitive(prim);
      prim.dispose();
    }
  }
  for (const mat of [...root.listMaterials()]) {
    if (mat.getName() === MODESTY_SHORTS_MATERIAL_NAME) {
      mat.dispose();
    }
  }

  // 1. Ensure main skirt/body material is opaque and doubleSided=true
  for (const mat of root.listMaterials()) {
    mat.setDoubleSided(true);
    mat.setAlphaMode('OPAQUE');
  }

  // 2. Resolve world-space bone positions & joint indices
  const nodeMap = buildSceneHierarchy(doc);
  const joints = skin.listJoints();
  const findJoint = (name) => {
    const idx = joints.findIndex((j) => j.getName().replace(/:/g, '') === name);
    if (idx < 0) throw new Error(`${spec.file}: missing joint ${name}`);
    const wp = nodeMap.get(joints[idx]).getWorldPosition(new THREE.Vector3());
    return { idx, wp };
  };

  const hips = findJoint('mixamorigHips');
  const leftUpLeg = findJoint('mixamorigLeftUpLeg');
  const rightUpLeg = findJoint('mixamorigRightUpLeg');
  const leftKnee = findJoint('mixamorigLeftLeg');
  const rightKnee = findJoint('mixamorigRightLeg');
  const meshWorldMatrix = nodeMap.get(meshNode).matrixWorld;

  // 3. Build fitted dark modesty shorts primitive
  const geo = buildModestyShortsGeometry({
    hipsPos: hips.wp,
    leftUpLegPos: leftUpLeg.wp,
    rightUpLegPos: rightUpLeg.wp,
    leftKneePos: leftKnee.wp,
    rightKneePos: rightKnee.wp,
    hipsIdx: hips.idx,
    leftUpLegIdx: leftUpLeg.idx,
    rightUpLegIdx: rightUpLeg.idx,
    spec,
    meshWorldMatrix,
  });

  const buffer = root.listBuffers()[0] ?? doc.createBuffer();
  const shortsMat = doc
    .createMaterial(MODESTY_SHORTS_MATERIAL_NAME)
    .setBaseColorFactor([0.045, 0.045, 0.055, 1.0])
    .setRoughnessFactor(0.92)
    .setMetallicFactor(0.0)
    .setAlphaMode('OPAQUE')
    .setDoubleSided(true);

  const posAcc = doc.createAccessor('modesty_shorts_pos').setType('VEC3').setArray(geo.positions).setBuffer(buffer);
  const normAcc = doc.createAccessor('modesty_shorts_norm').setType('VEC3').setArray(geo.normals).setBuffer(buffer);
  const jntAcc = doc.createAccessor('modesty_shorts_joints').setType('VEC4').setArray(geo.joints).setBuffer(buffer);
  const wgtAcc = doc.createAccessor('modesty_shorts_weights').setType('VEC4').setArray(geo.weights).setBuffer(buffer);
  const idxAcc = doc.createAccessor('modesty_shorts_idx').setType('SCALAR').setArray(geo.indices).setBuffer(buffer);

  const shortsPrim = doc
    .createPrimitive()
    .setAttribute('POSITION', posAcc)
    .setAttribute('NORMAL', normAcc)
    .setAttribute('JOINTS_0', jntAcc)
    .setAttribute('WEIGHTS_0', wgtAcc)
    .setIndices(idxAcc)
    .setMaterial(shortsMat);

  mesh.addPrimitive(shortsPrim);

  // Remove any orphaned accessors/materials from prior runs
  await doc.transform(prune());

  // Preserve EXT_texture_webp and KHR_draco_mesh_compression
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

  await io.write(filePath, doc);
  const afterBytes = fs.statSync(filePath).size;
  const tris = geo.indices.length / 3;
  console.log(
    `[ok] ${spec.file.padEnd(18)} ${(beforeBytes / 1024).toFixed(1)} KiB -> ${(afterBytes / 1024).toFixed(1)} KiB | +${tris} tris (${geo.positions.length / 3} verts) | doubleSided=true`,
  );
}

async function main() {
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'draco3d.decoder': await draco3d.createDecoderModule(),
      'draco3d.encoder': await draco3d.createEncoderModule(),
    });

  for (const spec of SKIRTED_FEMALE_SPECS) {
    await processCharacter(io, spec);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
