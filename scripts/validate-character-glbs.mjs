#!/usr/bin/env node
/**
 * Repeatable, zero-external-network character GLB validation script.
 * Inspects all 11 flagship Mixamo character GLBs in `public/models/characters/`
 * and enforces strict binary, budget, rig, texture, and PBR material invariants.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODELS_DIR = path.resolve(__dirname, '../public/models');
const CHARACTERS_DIR = path.join(MODELS_DIR, 'characters');
const FURNITURE_DIR = path.join(MODELS_DIR, 'furniture');

export const FLAGSHIP_CHARACTER_FILES = [
  'clara.glb',
  'dev-lead.glb',
  'artist.glb',
  'receptionist.glb',
  'perf.glb',
  'pm.glb',
  'qa-lead.glb',
  'a11y.glb',
  'dev-eng.glb',
  'qa-eng.glb',
  'ops.glb',
];

export const FURNITURE_GLB_FILES = [
  'glam-velvet-sofa.glb',
  'sheen-chair.glb',
  'potted-plant.glb',
  'coffee-mug.glb',
  'mech-keyboard.glb',
];

export const MAX_CHARACTER_BYTES = 750 * 1024; // 750 KiB per character
export const MAX_FURNITURE_BYTES = 300 * 1024; // 300 KiB per furniture asset
export const MAX_TOTAL_MODELS_BYTES = 4.5 * 1024 * 1024; // 4.5 MiB total public/models/
export const MAX_CHARACTER_TRIANGLES = 45_000;
export const MAX_FURNITURE_TRIANGLES = 15_000;
const MIN_SKIN_JOINTS = 44; // Supports both standard 52-joint and 4-finger 44–46-joint Mixamo rigs

// Explicit per-asset allowlist for skirted female character GLBs whose skirt/body
// and fitted dark modesty shorts materials are intentionally opaque + doubleSided=true
// to protect seated privacy from low-angle camera views. Male trousered GLBs remain strict.
const CHARACTER_DOUBLE_SIDED_ALLOWLIST = {
  'clara.glb': new Set(['clara_pbr', 'modesty_shorts_pbr']),
  'artist.glb': new Set(['artist_pbr', 'modesty_shorts_pbr']),
  'receptionist.glb': new Set(['receptionist_pbr', 'modesty_shorts_pbr']),
  'perf.glb': new Set(['PerfPBRMaterial', 'modesty_shorts_pbr']),
};

// Explicit per-asset allowlist for existing furniture GLB doubleSided=true materials.
// Any other furniture file or new doubleSided material fails CI validation.
const FURNITURE_DOUBLE_SIDED_ALLOWLIST = {
  'potted-plant.glb': new Set(['Material.030', 'Material.007', 'Material.028']),
  'coffee-mug.glb': new Set(['Material.002']),
  'mech-keyboard.glb': new Set(['Black rubber', 'Keycap material']),
};

export const MAX_BASE_COLOR_DIMENSION = 1024;
export const MAX_NORMAL_DIMENSION = 256;
export const MAX_METALLIC_ROUGHNESS_DIMENSION = 256;
export const MAX_FURNITURE_TEXTURE_DIMENSION = 256;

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
const CHUNK_TYPE_BIN = 0x004e4942; // 'BIN\0'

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
 * Parses and validates the binary GLB 2.0 header, JSON chunk, and optional BIN chunk.
 */
function parseGlbChunks(buf, fileName) {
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
  let gltf;
  try {
    gltf = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`${fileName}: invalid JSON chunk (${err.message})`);
  }

  let binChunk = null;
  const binHeaderOffset = 20 + jsonChunkLength;
  if (binHeaderOffset + 8 <= buf.length) {
    const binChunkLength = buf.readUInt32LE(binHeaderOffset);
    const binChunkType = buf.readUInt32LE(binHeaderOffset + 4);
    if (binChunkType === CHUNK_TYPE_BIN) {
      const binStart = binHeaderOffset + 8;
      if (binStart + binChunkLength > buf.length) {
        throw new Error(
          `${fileName}: BIN chunk (${binChunkLength} B) exceeds file size (${buf.length} B)`,
        );
      }
      binChunk = buf.subarray(binStart, binStart + binChunkLength);
    }
  }

  return { gltf, binChunk };
}

/**
 * Parses width and height from a WebP container buffer (VP8, VP8L, or VP8X).
 */
function parseWebpDimensions(buf) {
  if (!buf || buf.length < 30) {
    return null;
  }
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunkType = buf.toString('ascii', 12, 16);
  if (chunkType === 'VP8X') {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  if (chunkType === 'VP8 ') {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) {
      return null;
    }
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunkType === 'VP8L') {
    if (buf[20] !== 0x2f) {
      return null;
    }
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return null;
}

/**
 * Resolves the image index for a glTF texture index (supporting EXT_texture_webp).
 */
function resolveTextureImageIndex(gltf, textureIndex) {
  if (textureIndex == null) return null;
  const tex = gltf.textures?.[textureIndex];
  if (!tex) return null;
  const webpSource = tex.extensions?.EXT_texture_webp?.source;
  return webpSource ?? tex.source ?? null;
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
  let binChunk;
  try {
    ({ gltf, binChunk } = parseGlbChunks(buf, fileName));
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

  // Embedded WebP textures & PBR-slot resolution budgets
  const images = Array.isArray(gltf.images) ? gltf.images : [];
  const bufferViews = Array.isArray(gltf.bufferViews) ? gltf.bufferViews : [];
  const imageDimensions = new Map();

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
      if (img.bufferView != null && binChunk) {
        const bv = bufferViews[img.bufferView];
        if (!bv) {
          errors.push(`images[${i}] references invalid bufferView[${img.bufferView}]`);
        } else {
          const start = bv.byteOffset ?? 0;
          const end = start + (bv.byteLength ?? 0);
          if (end > binChunk.length) {
            errors.push(`images[${i}] bufferView range [${start}, ${end}] exceeds BIN chunk`);
          } else {
            const dims = parseWebpDimensions(binChunk.subarray(start, end));
            if (!dims) {
              errors.push(`images[${i}] failed to parse embedded WebP dimensions`);
            } else {
              imageDimensions.set(i, dims);
            }
          }
        }
      }
    }
  }

  // PBR normalTexture, slot dimension budgets & doubleSided checks
  const materials = Array.isArray(gltf.materials) ? gltf.materials : [];
  const hasNormalTexture = materials.some((mat) => Boolean(mat?.normalTexture));
  if (!hasNormalTexture) {
    errors.push('no material defines a PBR normalTexture');
  }

  const slotChecks = [
    {
      slotName: 'baseColorTexture',
      maxDim: MAX_BASE_COLOR_DIMENSION,
      getTexIndex: (mat) => mat?.pbrMetallicRoughness?.baseColorTexture?.index,
    },
    {
      slotName: 'normalTexture',
      maxDim: MAX_NORMAL_DIMENSION,
      getTexIndex: (mat) => mat?.normalTexture?.index,
    },
    {
      slotName: 'metallicRoughnessTexture',
      maxDim: MAX_METALLIC_ROUGHNESS_DIMENSION,
      getTexIndex: (mat) => mat?.pbrMetallicRoughness?.metallicRoughnessTexture?.index,
    },
  ];

  const checkedImageIndices = new Set();
  const slotSummary = [];

  for (let mIdx = 0; mIdx < materials.length; mIdx++) {
    const mat = materials[mIdx];
    const matLabel = mat?.name || `material[${mIdx}]`;
    for (const check of slotChecks) {
      const texIndex = check.getTexIndex(mat);
      const imgIndex = resolveTextureImageIndex(gltf, texIndex);
      if (imgIndex == null) continue;
      checkedImageIndices.add(imgIndex);
      const dims = imageDimensions.get(imgIndex);
      if (!dims) {
        errors.push(`${matLabel}.${check.slotName} (images[${imgIndex}]) has unknown dimensions`);
        continue;
      }
      slotSummary.push(`${check.slotName.replace('Texture', '')}=${dims.width}x${dims.height}`);
      if (dims.width > check.maxDim || dims.height > check.maxDim) {
        errors.push(
          `${matLabel}.${check.slotName} is ${dims.width}x${dims.height}, exceeding budget ${check.maxDim}x${check.maxDim}`,
        );
      }
    }
  }

  // Guard any remaining embedded WebP images against exceeding the max albedo ceiling
  for (const [imgIndex, dims] of imageDimensions.entries()) {
    if (checkedImageIndices.has(imgIndex)) continue;
    if (dims.width > MAX_BASE_COLOR_DIMENSION || dims.height > MAX_BASE_COLOR_DIMENSION) {
      errors.push(
        `images[${imgIndex}] is ${dims.width}x${dims.height}, exceeding maximum budget ${MAX_BASE_COLOR_DIMENSION}x${MAX_BASE_COLOR_DIMENSION}`,
      );
    }
  }

  const allowedDoubleSided = CHARACTER_DOUBLE_SIDED_ALLOWLIST[fileName] ?? new Set();
  const doubleSidedMaterials = materials
    .map((mat, idx) => (mat?.doubleSided === true ? mat.name || `material[${idx}]` : null))
    .filter(Boolean);
  const disallowedDoubleSided = doubleSidedMaterials.filter(
    (name) => !allowedDoubleSided.has(name),
  );
  if (disallowedDoubleSided.length > 0) {
    errors.push(
      `unexpected doubleSided=true on material(s): ${disallowedDoubleSided.join(', ')}`,
    );
  }

  return {
    fileName,
    sizeKiB,
    triangles,
    jointsCount,
    imageCount: images.length,
    slotSummary,
    hasNormalTexture,
    doubleSidedCount: doubleSidedMaterials.length,
    ok: errors.length === 0,
    errors,
  };
}

function validateFurnitureFile(fileName) {
  const errors = [];
  const filePath = path.join(FURNITURE_DIR, fileName);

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

  if (sizeBytes > MAX_FURNITURE_BYTES) {
    errors.push(
      `file size ${sizeKiB.toFixed(1)} KiB exceeds budget ${(MAX_FURNITURE_BYTES / 1024).toFixed(0)} KiB`,
    );
  }

  let gltf;
  let binChunk;
  try {
    ({ gltf, binChunk } = parseGlbChunks(buf, fileName));
  } catch (err) {
    return { fileName, sizeKiB, ok: false, errors: [err.message] };
  }

  const triangles = countTriangles(gltf);
  if (triangles <= 0) {
    errors.push('mesh has 0 triangles');
  } else if (triangles > MAX_FURNITURE_TRIANGLES) {
    errors.push(
      `triangle count ${triangles.toLocaleString()} exceeds budget ${MAX_FURNITURE_TRIANGLES.toLocaleString()}`,
    );
  }

  const extensionsUsed = Array.isArray(gltf.extensionsUsed) ? gltf.extensionsUsed : [];
  const extensionsRequired = Array.isArray(gltf.extensionsRequired) ? gltf.extensionsRequired : [];
  const hasRootVariantsExt =
    extensionsUsed.includes('KHR_materials_variants') ||
    extensionsRequired.includes('KHR_materials_variants') ||
    Boolean(gltf.extensions?.KHR_materials_variants);
  const hasPrimVariantsExt = (Array.isArray(gltf.meshes) ? gltf.meshes : []).some((mesh) =>
    (mesh.primitives ?? []).some((prim) => Boolean(prim.extensions?.KHR_materials_variants)),
  );
  if (hasRootVariantsExt || hasPrimVariantsExt) {
    errors.push('unexpected KHR_materials_variants extension on furniture GLB');
  }

  const images = Array.isArray(gltf.images) ? gltf.images : [];
  const bufferViews = Array.isArray(gltf.bufferViews) ? gltf.bufferViews : [];
  const imageDimensions = new Map();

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
    if (img.bufferView != null && binChunk) {
      const bv = bufferViews[img.bufferView];
      if (!bv) {
        errors.push(`images[${i}] references invalid bufferView[${img.bufferView}]`);
      } else {
        const start = bv.byteOffset ?? 0;
        const end = start + (bv.byteLength ?? 0);
        if (end > binChunk.length) {
          errors.push(`images[${i}] bufferView range [${start}, ${end}] exceeds BIN chunk`);
        } else {
          const dims = parseWebpDimensions(binChunk.subarray(start, end));
          if (!dims) {
            errors.push(`images[${i}] failed to parse embedded WebP dimensions`);
          } else {
            imageDimensions.set(i, dims);
            if (
              dims.width > MAX_FURNITURE_TEXTURE_DIMENSION ||
              dims.height > MAX_FURNITURE_TEXTURE_DIMENSION
            ) {
              errors.push(
                `images[${i}] is ${dims.width}x${dims.height}, exceeding furniture budget ${MAX_FURNITURE_TEXTURE_DIMENSION}x${MAX_FURNITURE_TEXTURE_DIMENSION}`,
              );
            }
          }
        }
      }
    }
  }

  const materials = Array.isArray(gltf.materials) ? gltf.materials : [];
  const allowedDoubleSided = FURNITURE_DOUBLE_SIDED_ALLOWLIST[fileName] ?? new Set();
  const doubleSidedMaterials = materials
    .map((mat, idx) => (mat?.doubleSided === true ? mat.name || `material[${idx}]` : null))
    .filter(Boolean);
  const disallowedDoubleSided = doubleSidedMaterials.filter(
    (name) => !allowedDoubleSided.has(name),
  );
  if (disallowedDoubleSided.length > 0) {
    errors.push(
      `unexpected doubleSided=true on furniture material(s): ${disallowedDoubleSided.join(', ')}`,
    );
  }

  return {
    fileName,
    sizeKiB,
    triangles,
    imageCount: images.length,
    doubleSidedCount: doubleSidedMaterials.length,
    ok: errors.length === 0,
    errors,
  };
}

export function discoverModelGlbs(modelsDir = MODELS_DIR) {
  const charactersDir = path.join(modelsDir, 'characters');
  const furnitureDir = path.join(modelsDir, 'furniture');

  const discoveredCharacters = new Set(FLAGSHIP_CHARACTER_FILES);
  const discoveredFurniture = new Set(FURNITURE_GLB_FILES);
  const unexpectedGlbs = [];

  function walk(dir, relPrefix = '') {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.glb')) {
        if (dir === charactersDir) {
          discoveredCharacters.add(entry.name);
        } else if (dir === furnitureDir) {
          discoveredFurniture.add(entry.name);
        } else {
          unexpectedGlbs.push(relPath);
        }
      }
    }
  }

  walk(modelsDir);

  const orderedCharacters = [
    ...FLAGSHIP_CHARACTER_FILES,
    ...[...discoveredCharacters]
      .filter((f) => !FLAGSHIP_CHARACTER_FILES.includes(f))
      .sort(),
  ];
  const orderedFurniture = [
    ...FURNITURE_GLB_FILES,
    ...[...discoveredFurniture]
      .filter((f) => !FURNITURE_GLB_FILES.includes(f))
      .sort(),
  ];

  return {
    characterFiles: orderedCharacters,
    furnitureFiles: orderedFurniture,
    unexpectedGlbs: unexpectedGlbs.sort(),
  };
}

function main() {
  const { characterFiles, furnitureFiles, unexpectedGlbs } = discoverModelGlbs(MODELS_DIR);
  const results = characterFiles.map(validateCharacterFile);
  const furnitureResults = furnitureFiles.map(validateFurnitureFile);
  const totalModelsBytes = computeDirectoryBytes(MODELS_DIR);
  const totalModelsMiB = totalModelsBytes / (1024 * 1024);

  const globalErrors = [];
  if (unexpectedGlbs.length > 0) {
    globalErrors.push(
      `unexpected .glb file(s) outside public/models/characters/ and public/models/furniture/: ${unexpectedGlbs.join(', ')}`,
    );
  }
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
        ? `${r.sizeKiB.toFixed(1)} KiB | ${r.triangles.toLocaleString()} tris | ${r.jointsCount} joints | ${r.imageCount} webp (${r.slotSummary?.join(', ') || 'n/a'}) | normal=${r.hasNormalTexture ? 'yes' : 'no'} | doubleSided=${r.doubleSidedCount}`
        : '';
    console.log(`[${status}] ${r.fileName.padEnd(18)} ${meta}`);
    for (const err of r.errors) {
      console.error(`       - ${err}`);
    }
  }
  console.log('');
  console.log('Furniture GLB Validation Report');
  console.log('================================');
  for (const r of furnitureResults) {
    const status = r.ok ? 'PASS' : 'FAIL';
    const meta =
      r.triangles != null
        ? `${r.sizeKiB.toFixed(1)} KiB | ${r.triangles.toLocaleString()} tris | ${r.imageCount} webp | doubleSided=${r.doubleSidedCount}`
        : '';
    console.log(`[${status}] ${r.fileName.padEnd(22)} ${meta}`);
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

  const failed =
    results.some((r) => !r.ok) ||
    furnitureResults.some((r) => !r.ok) ||
    globalErrors.length > 0;
  if (failed) {
    process.exit(1);
  }
  console.log(
    `All ${characterFiles.length} character GLBs (${FLAGSHIP_CHARACTER_FILES.length} required flagship) and ${furnitureFiles.length} furniture GLBs (${FURNITURE_GLB_FILES.length} required) passed validation.`,
  );
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main();
}
