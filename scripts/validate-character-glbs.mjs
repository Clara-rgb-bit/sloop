#!/usr/bin/env node
/**
 * Repeatable, zero-external-network character GLB validation script.
 * Inspects all 5 flagship Mixamo character GLBs in `public/models/characters/`
 * and enforces strict binary, budget, rig, texture, and PBR material invariants.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODELS_DIR = path.resolve(__dirname, '../public/models');
const CHARACTERS_DIR = path.join(MODELS_DIR, 'characters');

const FLAGSHIP_CHARACTER_FILES = [
  'clara.glb',
  'dev-lead.glb',
  'artist.glb',
  'receptionist.glb',
  'perf.glb',
];

const MAX_CHARACTER_BYTES = 750 * 1024; // 750 KiB per character
const MAX_TOTAL_MODELS_BYTES = 4.5 * 1024 * 1024; // 4.5 MiB total public/models/
const MAX_CHARACTER_TRIANGLES = 45_000;
const MIN_SKIN_JOINTS = 50;

const REQUIRED_MIXAMO_CORE_NODES = [
  'mixamorigHips',
  'mixamorigHead',
  'mixamorigLeftArm',
  'mixamorigRightArm',
  'mixamorigLeftUpLeg',
  'mixamorigRightUpLeg',
];

const GLB_MAGIC = 'glTF';
const GLB_VERSION = 2;
const CHUNK_TYPE_JSON = 0x4e4f534a; // 'JSON'

/**
 * Recursively computes total byte size of all files under `dir`.
 */
function computeDirectoryBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += computeDirectoryBytes(fullPath);
    } else if (entry.isFile()) {
      total += fs.statSync(fullPath).size;
    }
  }
  return total;
}

/**
 * Parses and validates the binary GLB 2.0 header and JSON chunk.
 */
function parseGlbJsonChunk(buf, fileName) {
  if (buf.length < 20) {
    throw new Error(`${fileName}: file too small (${buf.length} B) to be a valid GLB`);
  }

  const magic = buf.toString('ascii', 0, 4);
  if (magic !== GLB_MAGIC) {
    throw new Error(`${fileName}: invalid GLB magic "${magic}" (expected "${GLB_MAGIC}")`);
  }

  const version = buf.readUInt32LE(4);
  if (version !== GLB_VERSION) {
    throw new Error(`${fileName}: unsupported GLB version ${version} (expected ${GLB_VERSION})`);
  }

  const declaredLength = buf.readUInt32LE(8);
  if (declaredLength !== buf.length) {
    throw new Error(
      `${fileName}: GLB header length (${declaredLength} B) does not match file size (${buf.length} B)`,
    );
  }

  const jsonChunkLength = buf.readUInt32LE(12);
  const jsonChunkType = buf.readUInt32LE(16);
  if (jsonChunkType !== CHUNK_TYPE_JSON) {
    throw new Error(
      `${fileName}: first GLB chunk type is 0x${jsonChunkType.toString(16)}, expected JSON (0x${CHUNK_TYPE_JSON.toString(16)})`,
    );
  }

  if (20 + jsonChunkLength > buf.length) {
    throw new Error(
      `${fileName}: JSON chunk (${jsonChunkLength} B) exceeds file size (${buf.length} B)`,
    );
  }

  const jsonText = buf.toString('utf8', 20, 20 + jsonChunkLength);
  try {
    return JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`${fileName}: invalid JSON chunk (${err.message})`);
  }
}

/**
 * Counts triangles across all meshes and primitives in a glTF JSON document.
 */
function countTriangles(gltf) {
  const accessors = Array.isArray(gltf.accessors) ? gltf.accessors : [];
  const meshes = Array.isArray(gltf.meshes) ? gltf.meshes : [];
  let total = 0;

  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      const mode = prim.mode ?? 4; // 4 = TRIANGLES
      const count =
        prim.indices != null
          ? (accessors[prim.indices]?.count ?? 0)
          : (accessors[prim.attributes?.POSITION]?.count ?? 0);

      if (mode === 4) {
        total += count / 3;
      } else if (mode === 5 || mode === 6) {
        // TRIANGLE_STRIP or TRIANGLE_FAN
        total += Math.max(0, count - 2);
      }
    }
  }

  return Math.round(total);
}

/**
 * Normalizes Mixamo node names (strips optional `mixamorig:` colon prefix).
 */
function normalizeMixamoName(name) {
  if (typeof name !== 'string') return '';
  return name.includes(':') ? name.replace(/:/g, '') : name;
}

function validateCharacterFile(fileName) {
  const errors = [];
  const filePath = path.join(CHARACTERS_DIR, fileName);

  if (!fs.existsSync(filePath)) {
    return {
      fileName,
      ok: false,
      errors: [`missing file at ${path.relative(process.cwd(), filePath)}`],
    };
  }

  const buf = fs.readFileSync(filePath);
  const sizeBytes = buf.length;
  const sizeKiB = sizeBytes / 1024;

  if (sizeBytes > MAX_CHARACTER_BYTES) {
    errors.push(
      `file size ${sizeKiB.toFixed(1)} KiB exceeds budget ${(MAX_CHARACTER_BYTES / 1024).toFixed(0)} KiB`,
    );
  }

  let gltf;
  try {
    gltf = parseGlbJsonChunk(buf, fileName);
  } catch (err) {
    return { fileName, sizeKiB, ok: false, errors: [err.message] };
  }

  // Triangle budget
  const triangles = countTriangles(gltf);
  if (triangles <= 0) {
    errors.push('mesh has 0 triangles');
  } else if (triangles > MAX_CHARACTER_TRIANGLES) {
    errors.push(
      `triangle count ${triangles.toLocaleString()} exceeds budget ${MAX_CHARACTER_TRIANGLES.toLocaleString()}`,
    );
  }

  // Mixamo skinned rig integrity
  const skins = Array.isArray(gltf.skins) ? gltf.skins : [];
  const jointsCount = skins[0]?.joints?.length ?? 0;
  if (skins.length === 0) {
    errors.push('missing skins[0] rig definition');
  } else if (jointsCount < MIN_SKIN_JOINTS) {
    errors.push(`skins[0].joints.length is ${jointsCount} (minimum ${MIN_SKIN_JOINTS})`);
  }

  const nodeNames = new Set(
    (Array.isArray(gltf.nodes) ? gltf.nodes : [])
      .map((n) => normalizeMixamoName(n?.name))
      .filter(Boolean),
  );
  const missingBones = REQUIRED_MIXAMO_CORE_NODES.filter((bone) => !nodeNames.has(bone));
  if (missingBones.length > 0) {
    errors.push(`missing required Mixamo core nodes: ${missingBones.join(', ')}`);
  }

  // Embedded WebP textures
  const images = Array.isArray(gltf.images) ? gltf.images : [];
  if (images.length === 0) {
    errors.push('no embedded images found');
  } else {
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      if (img.uri) {
        errors.push(`images[${i}] uses external uri "${img.uri}" instead of embedded bufferView`);
      }
      if (img.bufferView == null) {
        errors.push(`images[${i}] is missing bufferView`);
      }
      if (img.mimeType !== 'image/webp') {
        errors.push(
          `images[${i}] mimeType is "${img.mimeType ?? 'unknown'}" (expected "image/webp")`,
        );
      }
    }
  }

  // PBR normalTexture & doubleSided checks
  const materials = Array.isArray(gltf.materials) ? gltf.materials : [];
  const hasNormalTexture = materials.some((mat) => Boolean(mat?.normalTexture));
  if (!hasNormalTexture) {
    errors.push('no material defines a PBR normalTexture');
  }

  const doubleSidedMaterials = materials
    .map((mat, idx) => (mat?.doubleSided === true ? mat.name || `material[${idx}]` : null))
    .filter(Boolean);
  if (doubleSidedMaterials.length > 0) {
    errors.push(
      `unexpected doubleSided=true on material(s): ${doubleSidedMaterials.join(', ')}`,
    );
  }

  return {
    fileName,
    sizeKiB,
    triangles,
    jointsCount,
    imageCount: images.length,
    hasNormalTexture,
    doubleSidedCount: doubleSidedMaterials.length,
    ok: errors.length === 0,
    errors,
  };
}

function main() {
  const results = FLAGSHIP_CHARACTER_FILES.map(validateCharacterFile);
  const totalModelsBytes = computeDirectoryBytes(MODELS_DIR);
  const totalModelsMiB = totalModelsBytes / (1024 * 1024);

  const globalErrors = [];
  if (totalModelsBytes > MAX_TOTAL_MODELS_BYTES) {
    globalErrors.push(
      `public/models/ total size ${totalModelsMiB.toFixed(2)} MiB exceeds budget ${(MAX_TOTAL_MODELS_BYTES / (1024 * 1024)).toFixed(2)} MiB`,
    );
  }

  console.log('Character GLB Validation Report');
  console.log('================================');
  for (const r of results) {
    const status = r.ok ? 'PASS' : 'FAIL';
    const meta =
      r.triangles != null
        ? `${r.sizeKiB.toFixed(1)} KiB | ${r.triangles.toLocaleString()} tris | ${r.jointsCount} joints | ${r.imageCount} webp | normal=${r.hasNormalTexture ? 'yes' : 'no'} | doubleSided=${r.doubleSidedCount}`
        : '';
    console.log(`[${status}] ${r.fileName.padEnd(18)} ${meta}`);
    for (const err of r.errors) {
      console.error(`       - ${err}`);
    }
  }
  console.log('--------------------------------');
  console.log(
    `Total public/models/ size: ${totalModelsMiB.toFixed(2)} MiB (${totalModelsBytes.toLocaleString()} B) / limit ${(MAX_TOTAL_MODELS_BYTES / (1024 * 1024)).toFixed(2)} MiB`,
  );

  for (const err of globalErrors) {
    console.error(`[FAIL] ${err}`);
  }

  const failed = results.some((r) => !r.ok) || globalErrors.length > 0;
  if (failed) {
    process.exit(1);
  }
  console.log('All 5 flagship character GLBs passed validation.');
}

main();
