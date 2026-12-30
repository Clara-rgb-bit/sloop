import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import dracoWasmWrapperUrl from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';
import dracoDecoderWasmUrl from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import type { Box2DAABB } from './officeLayout';

/**
 * Build-time content-hashed manifest mapping logical public model paths
 * (e.g. `models/characters/clara.glb`) to hashed production paths
 * (e.g. `models/characters/clara-a1b2c3d4.glb`). Empty in dev/test mode.
 */
declare const __PUBLIC_MODEL_MANIFEST__: Record<string, string> | undefined;

/**
 * Resolved Vite `?url` endpoints for the glTF Draco WASM decoder.
 * Using `?url` imports in app source guarantees valid paths in both `vite dev`
 * (avoiding `node_modules/.vite/deps/` relative URL breakage) and `vite build`.
 */
export const DRACO_GLTF_DECODER_URLS = {
  js: dracoWasmWrapperUrl,
  wasm: dracoDecoderWasmUrl,
} as const;

/**
 * Resolves a public asset path cleanly under Vite's configured base URL (`/` or subpath),
 * mapping logical `models/*.glb` paths to their content-hashed production filenames when built.
 */
export function resolvePublicAssetUrl(
  relativePath: string,
  manifestOverride?: Readonly<Record<string, string>>,
): string {
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/+$/, '');
  const clean = relativePath.replace(/^\/+/, '');
  const manifest =
    manifestOverride ??
    (typeof __PUBLIC_MODEL_MANIFEST__ !== 'undefined'
      ? __PUBLIC_MODEL_MANIFEST__
      : undefined);
  const mapped = manifest?.[clean] ?? clean;
  return `${base}/${mapped}`;
}

/**
 * Freezes static world transforms by computing final world matrices once and disabling
 * per-frame `matrixAutoUpdate` on all static objects under `root`, while preserving
 * `matrixAutoUpdate = true` on actively animated subtrees (and their descendants).
 */
export function freezeStaticMatrices(
  root: THREE.Object3D,
  dynamicSubtrees?: ReadonlySet<THREE.Object3D>,
): void {
  root.updateMatrixWorld(true);
  const freezeNode = (node: THREE.Object3D): void => {
    if (dynamicSubtrees?.has(node)) {
      node.matrixAutoUpdate = true;
      return;
    }
    node.matrixAutoUpdate = false;
    for (let i = 0; i < node.children.length; i += 1) {
      freezeNode(node.children[i]);
    }
  };
  freezeNode(root);
}

export interface FitGlbToAABBOptions {
  /** Floor or tabletop Y height where object minY should rest (default: 0) */
  groundY?: number;
  /** Optional Y rotation in radians applied before measuring/fitting */
  rotationY?: number;
  /** Optional maximum allowed world height in meters */
  maxHeight?: number;
  /** Optional explicit world height in meters (scales Y independently while keeping X/Z inside targetAABB) */
  targetHeight?: number;
  /** Optional inset padding on X/Z so the object sits comfortably inside the AABB (default: 0.02) */
  padding?: number;
  /** Whether to enable castShadow & receiveShadow on meshes (default: true) */
  shadows?: boolean;
  /** Independent shadow-casting override (defaults to `shadows ?? true`) */
  castShadow?: boolean;
  /** Independent shadow-receiving override (defaults to `shadows ?? true`) */
  receiveShadow?: boolean;
  /** Maximum allowed emissiveIntensity to prevent studio lighting blowouts (default: 0.85) */
  maxEmissiveIntensity?: number;
}

export interface FitGlbResult {
  wrapper: THREE.Group;
  scale: number;
  fittedBox: THREE.Box3;
}

export interface GlbTemplateSubmesh {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  /** Transform from submesh local space into template root space */
  localMatrix: THREE.Matrix4;
}

export interface GlbTemplateMetadata {
  /** Local-space bounding box of the unrotated template root */
  localBox: THREE.Box3;
  /** Flattened list of static submeshes with their template-local transforms */
  submeshes: GlbTemplateSubmesh[];
}

export interface InstancedGlbPlacement {
  targetAABB: Pick<Box2DAABB, 'minX' | 'maxX' | 'minZ' | 'maxZ'>;
  groundY?: number;
  rotationY?: number;
  maxHeight?: number;
  targetHeight?: number;
  padding?: number;
}

function hasPhysicalSheenOrSpecularExtension(mat: THREE.MeshPhysicalMaterial): boolean {
  return (
    (typeof mat.sheen === 'number' && mat.sheen > 0) ||
    mat.sheenColorMap !== null ||
    mat.sheenRoughnessMap !== null ||
    mat.specularIntensityMap !== null ||
    mat.specularColorMap !== null ||
    (typeof mat.specularIntensity === 'number' && mat.specularIntensity !== 1)
  );
}

/**
 * Converts a `MeshPhysicalMaterial` (e.g. `KHR_materials_sheen` / `KHR_materials_specular`)
 * into an equivalent `MeshStandardMaterial` so furniture GLBs share standard PBR shader programs
 * without compiling expensive physical shader variants.
 */
function convertPhysicalMaterialToStandard(
  mat: THREE.MeshPhysicalMaterial,
  maxEmissive: number,
): THREE.MeshStandardMaterial {
  const opacity = mat.transmission > 0 ? Math.max(mat.opacity, 0.88) : mat.opacity;
  const emissiveIntensity = Math.min(mat.emissiveIntensity, maxEmissive);
  const standard = new THREE.MeshStandardMaterial({
    name: mat.name,
    color: mat.color.clone(),
    map: mat.map,
    normalMap: mat.normalMap,
    normalScale: mat.normalScale.clone(),
    roughness: mat.roughness,
    roughnessMap: mat.roughnessMap,
    metalness: mat.metalness,
    metalnessMap: mat.metalnessMap,
    aoMap: mat.aoMap,
    aoMapIntensity: mat.aoMapIntensity,
    emissive: mat.emissive.clone(),
    emissiveMap: mat.emissiveMap,
    emissiveIntensity,
    alphaMap: mat.alphaMap,
    alphaTest: mat.alphaTest,
    transparent: mat.transparent,
    opacity,
    side: mat.side,
    depthWrite: mat.depthWrite,
    depthTest: mat.depthTest,
    vertexColors: mat.vertexColors,
    envMapIntensity: mat.envMapIntensity,
    flatShading: mat.flatShading,
    polygonOffset: mat.polygonOffset,
    polygonOffsetFactor: mat.polygonOffsetFactor,
    polygonOffsetUnits: mat.polygonOffsetUnits,
    bumpMap: mat.bumpMap,
    bumpScale: mat.bumpScale,
    displacementMap: mat.displacementMap,
    displacementScale: mat.displacementScale,
    displacementBias: mat.displacementBias,
    lightMap: mat.lightMap,
    lightMapIntensity: mat.lightMapIntensity,
    wireframe: mat.wireframe,
    fog: mat.fog,
    toneMapped: mat.toneMapped,
    dithering: mat.dithering,
    blending: mat.blending,
    premultipliedAlpha: mat.premultipliedAlpha,
  });
  standard.userData = { ...mat.userData };
  mat.dispose();
  return standard;
}

function getStandardMaterialDedupKey(mat: THREE.MeshStandardMaterial): string {
  const texId = (t: THREE.Texture | null | undefined): string => (t ? t.uuid : '-');
  const hasEmissive = mat.emissive.getHex() !== 0 && mat.emissiveIntensity > 0;
  return [
    mat.color.getHexString(),
    mat.roughness.toFixed(4),
    mat.metalness.toFixed(4),
    hasEmissive ? mat.emissive.getHexString() : '000000',
    hasEmissive ? mat.emissiveIntensity.toFixed(4) : '0',
    mat.transparent ? 1 : 0,
    mat.opacity.toFixed(4),
    mat.alphaTest.toFixed(4),
    mat.side,
    mat.depthWrite ? 1 : 0,
    mat.depthTest ? 1 : 0,
    mat.vertexColors ? 1 : 0,
    mat.flatShading ? 1 : 0,
    mat.wireframe ? 1 : 0,
    mat.blending,
    mat.premultipliedAlpha ? 1 : 0,
    mat.polygonOffset ? `${mat.polygonOffsetFactor}:${mat.polygonOffsetUnits}` : '0',
    mat.envMapIntensity.toFixed(4),
    mat.aoMap ? mat.aoMapIntensity.toFixed(4) : '0',
    mat.normalMap ? `${mat.normalScale.x.toFixed(4)}:${mat.normalScale.y.toFixed(4)}` : '0',
    mat.bumpMap ? mat.bumpScale.toFixed(4) : '0',
    mat.displacementMap ? `${mat.displacementScale.toFixed(4)}:${mat.displacementBias.toFixed(4)}` : '0',
    mat.lightMap ? mat.lightMapIntensity.toFixed(4) : '0',
    mat.fog ? 1 : 0,
    mat.toneMapped ? 1 : 0,
    mat.dithering ? 1 : 0,
    texId(mat.map),
    texId(mat.normalMap),
    texId(mat.roughnessMap),
    texId(mat.metalnessMap),
    texId(mat.aoMap),
    texId(mat.emissiveMap),
    texId(mat.alphaMap),
    texId(mat.bumpMap),
    texId(mat.displacementMap),
    texId(mat.lightMap),
    texId(mat.envMap),
  ].join('|');
}

function isVertexColorBatchableTemplateMaterial(
  mat: THREE.Material,
): mat is THREE.MeshStandardMaterial {
  if (!(mat instanceof THREE.MeshStandardMaterial) || mat instanceof THREE.MeshPhysicalMaterial) {
    return false;
  }
  if (
    mat.map ||
    mat.normalMap ||
    mat.roughnessMap ||
    mat.metalnessMap ||
    mat.emissiveMap ||
    mat.alphaMap ||
    mat.bumpMap ||
    mat.displacementMap ||
    mat.lightMap ||
    mat.envMap
  ) {
    return false;
  }
  return (
    !mat.transparent &&
    mat.opacity === 1 &&
    mat.alphaTest === 0 &&
    mat.depthWrite &&
    mat.depthTest &&
    mat.blending === THREE.NormalBlending &&
    !mat.wireframe &&
    !mat.flatShading &&
    !mat.vertexColors
  );
}

/**
 * Quantizes untextured opaque PBR surfaces into 3 roughness bands × 2 metallic tiers (+ dielectric)
 * so vertex-color batching preserves specular contrast across glossy stone/ceramic, satin wood,
 * matte fabric, satin metal, and polished titanium gold without custom GLSL shaders.
 */
export function classifyPbrSurfaceBucket(roughness: number, metalness: number): string {
  const metalTier =
    metalness >= 0.8 ? 'polished-metal' : metalness >= 0.35 ? 'satin-metal' : 'dielectric';
  const roughBand = roughness < 0.35 ? 'glossy' : roughness < 0.65 ? 'satin' : 'matte';
  return `${metalTier}-${roughBand}`;
}

function getTemplateVertexColorBucketKey(mat: THREE.MeshStandardMaterial): string {
  const pbrClass = classifyPbrSurfaceBucket(mat.roughness, mat.metalness);
  const hasEmissive = mat.emissive.getHex() !== 0 && mat.emissiveIntensity > 0;
  const emissiveKey = hasEmissive
    ? `${mat.emissive.getHexString()}:${mat.emissiveIntensity.toFixed(2)}`
    : '0';
  const polyKey = mat.polygonOffset ? `${mat.polygonOffsetFactor}:${mat.polygonOffsetUnits}` : '0';
  const aoKey = mat.aoMap ? `${mat.aoMap.uuid}:${mat.aoMapIntensity.toFixed(2)}` : '0';
  return `tvc|c${pbrClass}|ao${aoKey}|e${emissiveKey}|s${mat.side}|p${polyKey}|env${mat.envMapIntensity.toFixed(2)}|f${mat.fog ? 1 : 0}|t${mat.toneMapped ? 1 : 0}|d${mat.dithering ? 1 : 0}`;
}

/**
 * Normalizes materials on an imported GLB to match the cyber-obsidian PBR studio lighting:
 * - Enables shadow casting/receiving (with independent overrides)
 * - Strips or tames unstable `transmission` (which can cause depth/flicker artifacts with OrbitControls)
 * - Converts `MeshPhysicalMaterial` using `KHR_materials_sheen` / `KHR_materials_specular` (or all
 *   physical materials when `convertPhysicalToStandard` is true) into `MeshStandardMaterial`
 * - Strips redundant no-op texture bindings (`emissiveMap` on black/zero emissive, zero-intensity `aoMap`,
 *   zero-scale `normalMap`) and unused `vertexColors` flags to reduce WebGL shader variant fragmentation
 * - Deduplicates structurally identical `MeshStandardMaterial` instances within the same GLB scene
 * - Clamps excessive `emissiveIntensity` to avoid bloom/specular blowouts
 */
export function normalizeGlbMaterials(
  object: THREE.Object3D,
  options: Pick<
    FitGlbToAABBOptions,
    'shadows' | 'castShadow' | 'receiveShadow' | 'maxEmissiveIntensity'
  > & { convertPhysicalToStandard?: boolean } = {},
): void {
  const defaultShadow = options.shadows ?? true;
  const castShadow = options.castShadow ?? defaultShadow;
  const receiveShadow = options.receiveShadow ?? defaultShadow;
  const maxEmissive = options.maxEmissiveIntensity ?? 0.85;
  const convertedPhysical = new Map<THREE.MeshPhysicalMaterial, THREE.MeshStandardMaterial>();
  const canonicalStandardByKey = new Map<string, THREE.MeshStandardMaterial>();
  const replacedMaterials = new Set<THREE.Material>();
  const finalMaterials = new Set<THREE.Material>();
  const materialsWithVertexColorGeometry = new Set<THREE.Material>();

  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.geometry?.getAttribute('color')) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (mat) materialsWithVertexColorGeometry.add(mat);
    }
  });

  const normalizeSingleMaterial = (mat: THREE.Material): THREE.Material => {
    let current: THREE.Material = mat;
    if (current instanceof THREE.MeshPhysicalMaterial) {
      const existing = convertedPhysical.get(current);
      if (existing) {
        current = existing;
      } else if (options.convertPhysicalToStandard || hasPhysicalSheenOrSpecularExtension(current)) {
        const standard = convertPhysicalMaterialToStandard(current, maxEmissive);
        convertedPhysical.set(current, standard);
        if (materialsWithVertexColorGeometry.has(current)) {
          materialsWithVertexColorGeometry.add(standard);
        }
        current = standard;
      } else {
        // Strip unstable real-time transmission passes that can flicker or break depth sorting
        if (current.transmission > 0) {
          current.transmission = 0;
          current.opacity = Math.max(current.opacity, 0.88);
        }
        if (typeof current.sheen === 'number' && current.sheen > 0.75) {
          current.sheen = 0.75;
        }
      }
    }

    if (
      current instanceof THREE.MeshStandardMaterial ||
      current instanceof THREE.MeshPhysicalMaterial
    ) {
      let changed = false;
      if (current.emissiveIntensity > maxEmissive) {
        current.emissiveIntensity = maxEmissive;
      }
      // Strip no-op texture bindings that force unused shader defines (#define USE_EMISSIVEMAP, etc.)
      if (current.emissiveMap && (current.emissive.getHex() === 0 || current.emissiveIntensity === 0)) {
        current.emissiveMap = null;
        changed = true;
      }
      if (!current.emissiveMap && current.emissive.getHex() === 0 && current.emissiveIntensity !== 1) {
        current.emissiveIntensity = 1;
      }
      if (current.aoMap && current.aoMapIntensity === 0) {
        current.aoMap = null;
        changed = true;
      }
      if (current.normalMap && current.normalScale.x === 0 && current.normalScale.y === 0) {
        current.normalMap = null;
        changed = true;
      }
      if (current.vertexColors && !materialsWithVertexColorGeometry.has(current)) {
        current.vertexColors = false;
        changed = true;
      }
      if (changed) {
        current.needsUpdate = true;
      }

      // Deduplicate structurally identical MeshStandardMaterial instances within this GLB
      if (!(current instanceof THREE.MeshPhysicalMaterial)) {
        const dedupKey = getStandardMaterialDedupKey(current);
        const canonical = canonicalStandardByKey.get(dedupKey);
        if (canonical && canonical !== current) {
          replacedMaterials.add(current);
          finalMaterials.add(canonical);
          return canonical;
        }
        if (!canonical) {
          canonicalStandardByKey.set(dedupKey, current);
        }
      }
    }

    finalMaterials.add(current);
    return current;
  };

  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    if (options.shadows !== false || options.castShadow !== undefined) {
      child.castShadow = castShadow;
    }
    if (options.shadows !== false || options.receiveShadow !== undefined) {
      child.receiveShadow = receiveShadow;
    }

    if (Array.isArray(child.material)) {
      child.material = child.material.map((mat) => (mat ? normalizeSingleMaterial(mat) : mat));
    } else if (child.material) {
      child.material = normalizeSingleMaterial(child.material);
    }
  });

  for (const replaced of replacedMaterials) {
    if (!finalMaterials.has(replaced)) {
      replaced.dispose();
    }
  }
}

const glbTemplateMetadataCache = new WeakMap<THREE.Object3D, GlbTemplateMetadata>();
const ownedMergedTemplateGeometries = new Set<THREE.BufferGeometry>();
const ownedMergedTemplateMaterials = new Set<THREE.Material>();

function prepareTemplateGeometryForMerge(
  source: THREE.BufferGeometry,
  localMatrix: THREE.Matrix4,
  includeUv: boolean,
  includeColor: boolean,
  bakeColor: THREE.Color | null = null,
): THREE.BufferGeometry {
  const base = source.index ? source.toNonIndexed() : source.clone();
  base.applyMatrix4(localMatrix);
  const posAttr = base.getAttribute('position');
  if (!base.getAttribute('normal')) {
    base.computeVertexNormals();
  }
  if (includeUv) {
    if (!base.getAttribute('uv') && posAttr) {
      base.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
    }
  } else if (base.getAttribute('uv')) {
    base.deleteAttribute('uv');
  }
  if (bakeColor && posAttr) {
    const colors = new Float32Array(posAttr.count * 3);
    const r = bakeColor.r;
    const g = bakeColor.g;
    const b = bakeColor.b;
    for (let i = 0; i < posAttr.count; i += 1) {
      const o = i * 3;
      colors[o] = r;
      colors[o + 1] = g;
      colors[o + 2] = b;
    }
    base.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  } else if (includeColor) {
    if (!base.getAttribute('color') && posAttr) {
      const ones = new Float32Array(posAttr.count * 3);
      ones.fill(1);
      base.setAttribute('color', new THREE.BufferAttribute(ones, 3));
    }
  } else if (base.getAttribute('color')) {
    base.deleteAttribute('color');
  }
  const keepColor = includeColor || Boolean(bakeColor);
  for (const attrName of Object.keys(base.attributes)) {
    if (
      attrName !== 'position' &&
      attrName !== 'normal' &&
      !(includeUv && attrName === 'uv') &&
      !(keepColor && attrName === 'color')
    ) {
      base.deleteAttribute(attrName);
    }
  }
  base.clearGroups();
  return base;
}

/**
 * Computes and caches a GLB template's local bounding box, normalized `MeshStandardMaterial`s,
 * and flattened submesh list (with same-material and compatible untextured submeshes merged per template)
 * once per template so repeated placements avoid redundant `Box3.setFromObject` traversals and extra draw calls.
 */
export function getGlbTemplateMetadata(
  template: THREE.Object3D,
  options: Pick<FitGlbToAABBOptions, 'maxEmissiveIntensity'> = {},
): GlbTemplateMetadata {
  const cached = glbTemplateMetadataCache.get(template);
  if (cached) return cached;

  normalizeGlbMaterials(template, {
    shadows: true,
    maxEmissiveIntensity: options.maxEmissiveIntensity,
    convertPhysicalToStandard: true,
  });

  const prevPos = template.position.clone();
  const prevRot = template.rotation.clone();
  const prevScale = template.scale.clone();

  template.position.set(0, 0, 0);
  template.rotation.set(0, 0, 0);
  template.scale.set(1, 1, 1);
  template.updateMatrixWorld(true);

  const localBox = new THREE.Box3().setFromObject(template);
  const rawSubmeshes: GlbTemplateSubmesh[] = [];
  template.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry) {
      rawSubmeshes.push({
        geometry: child.geometry,
        material: child.material,
        localMatrix: child.matrixWorld.clone(),
      });
    }
  });

  // Consolidate compatible untextured submeshes via vertex colors and same-material submeshes before InstancedMesh batching
  const groupedByMaterial = new Map<THREE.Material, GlbTemplateSubmesh[]>();
  const vertexColorBuckets = new Map<string, GlbTemplateSubmesh[]>();
  const submeshes: GlbTemplateSubmesh[] = [];
  for (const sub of rawSubmeshes) {
    if (Array.isArray(sub.material) || !sub.material) {
      submeshes.push(sub);
      continue;
    }
    if (isVertexColorBatchableTemplateMaterial(sub.material)) {
      const vcKey = getTemplateVertexColorBucketKey(sub.material);
      let vcGroup = vertexColorBuckets.get(vcKey);
      if (!vcGroup) {
        vcGroup = [];
        vertexColorBuckets.set(vcKey, vcGroup);
      }
      vcGroup.push(sub);
      continue;
    }
    let group = groupedByMaterial.get(sub.material);
    if (!group) {
      group = [];
      groupedByMaterial.set(sub.material, group);
    }
    group.push(sub);
  }

  for (const entries of vertexColorBuckets.values()) {
    if (entries.length === 1) {
      submeshes.push(entries[0]);
      continue;
    }
    const firstMat = entries[0].material as THREE.MeshStandardMaterial;
    const includeUv = Boolean(firstMat.aoMap);
    const hasDistinctMaterials = entries.some((e) => e.material !== firstMat);
    if (!hasDistinctMaterials) {
      const prepared = entries.map((e) =>
        prepareTemplateGeometryForMerge(e.geometry, e.localMatrix, includeUv, false, null),
      );
      const merged = mergeGeometries(prepared, false);
      prepared.forEach((g) => g.dispose());
      if (merged) {
        ownedMergedTemplateGeometries.add(merged);
        submeshes.push({ geometry: merged, material: firstMat, localMatrix: new THREE.Matrix4() });
      } else {
        submeshes.push(...entries);
      }
      continue;
    }

    let roughnessSum = 0;
    let metalnessSum = 0;
    const prepared: THREE.BufferGeometry[] = [];
    for (const entry of entries) {
      const m = entry.material as THREE.MeshStandardMaterial;
      roughnessSum += m.roughness;
      metalnessSum += m.metalness;
      prepared.push(
        prepareTemplateGeometryForMerge(entry.geometry, entry.localMatrix, includeUv, false, m.color),
      );
    }
    const merged = mergeGeometries(prepared, false);
    prepared.forEach((g) => g.dispose());
    if (merged) {
      const sharedVcMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: roughnessSum / entries.length,
        metalness: metalnessSum / entries.length,
        aoMap: firstMat.aoMap,
        aoMapIntensity: firstMat.aoMapIntensity,
        emissive: firstMat.emissive.clone(),
        emissiveIntensity: firstMat.emissiveIntensity,
        side: firstMat.side,
        envMapIntensity: firstMat.envMapIntensity,
        polygonOffset: firstMat.polygonOffset,
        polygonOffsetFactor: firstMat.polygonOffsetFactor,
        polygonOffsetUnits: firstMat.polygonOffsetUnits,
        fog: firstMat.fog,
        toneMapped: firstMat.toneMapped,
        dithering: firstMat.dithering,
      });
      ownedMergedTemplateGeometries.add(merged);
      ownedMergedTemplateMaterials.add(sharedVcMat);
      submeshes.push({ geometry: merged, material: sharedVcMat, localMatrix: new THREE.Matrix4() });
    } else {
      submeshes.push(...entries);
    }
  }

  for (const [material, entries] of groupedByMaterial.entries()) {
    if (entries.length === 1) {
      submeshes.push(entries[0]);
      continue;
    }
    const includeUv = entries.some((e) => Boolean(e.geometry.getAttribute('uv')));
    const includeColor = entries.some((e) => Boolean(e.geometry.getAttribute('color')));
    const prepared = entries.map((e) =>
      prepareTemplateGeometryForMerge(e.geometry, e.localMatrix, includeUv, includeColor),
    );
    const merged = mergeGeometries(prepared, false);
    prepared.forEach((g) => g.dispose());
    if (merged) {
      ownedMergedTemplateGeometries.add(merged);
      submeshes.push({
        geometry: merged,
        material,
        localMatrix: new THREE.Matrix4(),
      });
    } else {
      submeshes.push(...entries);
    }
  }

  template.position.copy(prevPos);
  template.rotation.copy(prevRot);
  template.scale.copy(prevScale);
  template.updateMatrixWorld(true);

  const meta: GlbTemplateMetadata = { localBox, submeshes };
  glbTemplateMetadataCache.set(template, meta);
  return meta;
}

const _analyticPos = new THREE.Vector3();
const _analyticQuat = new THREE.Quaternion();
const _analyticScale = new THREE.Vector3();
const _analyticUp = new THREE.Vector3(0, 1, 0);

/**
 * Computes exact uniform scale, translation, placement Matrix4, and resulting world Box3
 * analytically from a cached template local bounding box without traversing any meshes.
 */
export function computeAnalyticGlbPlacement(
  localBox: THREE.Box3,
  targetAABB: Pick<Box2DAABB, 'minX' | 'maxX' | 'minZ' | 'maxZ'>,
  options: Pick<
    FitGlbToAABBOptions,
    'groundY' | 'rotationY' | 'maxHeight' | 'targetHeight' | 'padding'
  > = {},
): { matrix: THREE.Matrix4; scale: number; fittedBox: THREE.Box3 } {
  const groundY = options.groundY ?? 0;
  const rotationY = options.rotationY ?? 0;
  const padding = Math.max(0, options.padding ?? 0.02);

  const cosR = Math.cos(rotationY);
  const sinR = Math.sin(rotationY);

  // Rotate the 4 XZ corners of localBox by rotationY to get exact rotated raw AABB extents
  let rotMinX = Infinity;
  let rotMaxX = -Infinity;
  let rotMinZ = Infinity;
  let rotMaxZ = -Infinity;
  const xs = [localBox.min.x, localBox.max.x];
  const zs = [localBox.min.z, localBox.max.z];
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      const rx = xs[i] * cosR + zs[j] * sinR;
      const rz = -xs[i] * sinR + zs[j] * cosR;
      if (rx < rotMinX) rotMinX = rx;
      if (rx > rotMaxX) rotMaxX = rx;
      if (rz < rotMinZ) rotMinZ = rz;
      if (rz > rotMaxZ) rotMaxZ = rz;
    }
  }

  const rawSizeX = rotMaxX - rotMinX;
  const rawSizeY = localBox.max.y - localBox.min.y;
  const rawSizeZ = rotMaxZ - rotMinZ;

  const targetW = Math.max(0.02, targetAABB.maxX - targetAABB.minX - padding * 2);
  const targetD = Math.max(0.02, targetAABB.maxZ - targetAABB.minZ - padding * 2);

  const scaleX = rawSizeX > 1e-5 ? targetW / rawSizeX : 1;
  const scaleZ = rawSizeZ > 1e-5 ? targetD / rawSizeZ : 1;
  const scaleY =
    options.maxHeight && rawSizeY > 1e-5 ? options.maxHeight / rawSizeY : Infinity;

  const uniformScale = Math.min(scaleX, scaleZ, scaleY);
  const safeScale = Number.isFinite(uniformScale) && uniformScale > 0 ? uniformScale : 1;
  const effectiveScaleY =
    options.targetHeight && options.targetHeight > 0 && rawSizeY > 1e-5
      ? options.targetHeight / rawSizeY
      : safeScale;

  const scaledCenterX = ((rotMinX + rotMaxX) * 0.5) * safeScale;
  const scaledCenterZ = ((rotMinZ + rotMaxZ) * 0.5) * safeScale;
  const scaledMinY = localBox.min.y * effectiveScaleY;

  const targetCenterX = (targetAABB.minX + targetAABB.maxX) * 0.5;
  const targetCenterZ = (targetAABB.minZ + targetAABB.maxZ) * 0.5;

  const tx = targetCenterX - scaledCenterX;
  const ty = groundY - scaledMinY;
  const tz = targetCenterZ - scaledCenterZ;

  _analyticPos.set(tx, ty, tz);
  _analyticQuat.setFromAxisAngle(_analyticUp, rotationY);
  _analyticScale.set(safeScale, effectiveScaleY, safeScale);
  const matrix = new THREE.Matrix4().compose(_analyticPos, _analyticQuat, _analyticScale);

  const fittedBox = new THREE.Box3(
    new THREE.Vector3(rotMinX * safeScale + tx, groundY, rotMinZ * safeScale + tz),
    new THREE.Vector3(
      rotMaxX * safeScale + tx,
      localBox.max.y * effectiveScaleY + ty,
      rotMaxZ * safeScale + tz,
    ),
  );

  return { matrix, scale: safeScale, fittedBox };
}

/**
 * Builds a `THREE.Group` of `THREE.InstancedMesh` batches (one per template submesh) for all
 * placements of a cached GLB template. Marks meshes with `userData.sharedTemplateResource = true`
 * so scene disposal releases instance buffers without disposing cached template GPU resources.
 */
export function buildInstancedGlbBatch(
  template: THREE.Object3D,
  placements: InstancedGlbPlacement[],
  options: Pick<
    FitGlbToAABBOptions,
    'shadows' | 'castShadow' | 'receiveShadow' | 'maxEmissiveIntensity'
  > & { name?: string } = {},
): THREE.Group {
  const group = new THREE.Group();
  if (options.name) group.name = options.name;
  if (placements.length === 0) return group;

  const meta = getGlbTemplateMetadata(template, options);
  const defaultShadow = options.shadows ?? true;
  const castShadow = options.castShadow ?? defaultShadow;
  const receiveShadow = options.receiveShadow ?? defaultShadow;

  const placementMatrices = placements.map(
    (p) =>
      computeAnalyticGlbPlacement(meta.localBox, p.targetAABB, {
        groundY: p.groundY,
        rotationY: p.rotationY,
        maxHeight: p.maxHeight,
        targetHeight: p.targetHeight,
        padding: p.padding,
      }).matrix,
  );

  const combinedMatrix = new THREE.Matrix4();
  for (let subIdx = 0; subIdx < meta.submeshes.length; subIdx++) {
    const sub = meta.submeshes[subIdx];
    const instanced = new THREE.InstancedMesh(sub.geometry, sub.material, placements.length);
    instanced.name = `${options.name ?? 'glb-batch'}-sub-${subIdx}`;
    instanced.castShadow = castShadow;
    instanced.receiveShadow = receiveShadow;
    instanced.userData.sharedTemplateResource = true;

    for (let i = 0; i < placementMatrices.length; i++) {
      combinedMatrix.multiplyMatrices(placementMatrices[i], sub.localMatrix);
      instanced.setMatrixAt(i, combinedMatrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    instanced.computeBoundingSphere();
    group.add(instanced);
  }

  return group;
}

/**
 * Wraps an imported `.glb` object in a normalized `THREE.Group`, uniformly scales it to fit
 * strictly inside `targetAABB` (respecting optional `maxHeight` and `padding`), centers X/Z
 * on the AABB center, and grounds `minY` precisely at `groundY` (default `0`).
 */
export function fitGlbToAABB(
  object: THREE.Object3D,
  targetAABB: Pick<Box2DAABB, 'minX' | 'maxX' | 'minZ' | 'maxZ'>,
  options: FitGlbToAABBOptions = {},
): FitGlbResult {
  const groundY = options.groundY ?? 0;
  const rotationY = options.rotationY ?? 0;
  const padding = Math.max(0, options.padding ?? 0.02);

  normalizeGlbMaterials(object, options);

  const wrapper = new THREE.Group();
  object.position.set(0, 0, 0);
  object.rotation.set(0, rotationY, 0);
  object.scale.set(1, 1, 1);
  wrapper.add(object);
  wrapper.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(object);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  const targetW = Math.max(0.02, targetAABB.maxX - targetAABB.minX - padding * 2);
  const targetD = Math.max(0.02, targetAABB.maxZ - targetAABB.minZ - padding * 2);

  const scaleX = rawSize.x > 1e-5 ? targetW / rawSize.x : 1;
  const scaleZ = rawSize.z > 1e-5 ? targetD / rawSize.z : 1;
  const scaleY =
    options.maxHeight && rawSize.y > 1e-5 ? options.maxHeight / rawSize.y : Infinity;

  const uniformScale = Math.min(scaleX, scaleZ, scaleY);
  const safeScale = Number.isFinite(uniformScale) && uniformScale > 0 ? uniformScale : 1;

  object.scale.setScalar(safeScale);
  wrapper.updateMatrixWorld(true);

  // Measure scaled bounds and align center X/Z + minY = groundY
  const scaledBox = new THREE.Box3().setFromObject(object);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  const targetCenterX = (targetAABB.minX + targetAABB.maxX) * 0.5;
  const targetCenterZ = (targetAABB.minZ + targetAABB.maxZ) * 0.5;

  object.position.set(
    targetCenterX - scaledCenter.x,
    groundY - scaledBox.min.y,
    targetCenterZ - scaledCenter.z,
  );
  wrapper.updateMatrixWorld(true);

  const fittedBox = new THREE.Box3().setFromObject(wrapper);
  return { wrapper, scale: safeScale, fittedBox };
}

// ============================================================================
// Singleton Cached GLTFLoader + DRACOLoader & Bounded Priority Parse Queue
// ============================================================================

export const MAX_CONCURRENT_GLB_LOADS = 2;
export const GLB_LOAD_PRIORITY_PRIMARY_CHARACTER = 100;
export const GLB_LOAD_PRIORITY_CHARACTER = 50;
export const GLB_LOAD_PRIORITY_FURNITURE = 10;

export interface GlbLoadOptions {
  priority?: number;
  signal?: AbortSignal;
}

interface BoundedGlbCacheEntry<T> {
  promise: Promise<T>;
  activeCallers: number;
  parseStarted: boolean;
  cancel: () => void;
  cancelQueuedParse: (() => void) | null;
}

interface QueuedGlbTask {
  priority: number;
  seq: number;
  cancelled: boolean;
  start: () => void;
}

let sharedDracoLoader: DRACOLoader | null = null;
let sharedGltfLoader: GLTFLoader | null = null;

const glbTemplateCache = new Map<string, BoundedGlbCacheEntry<GLTF>>();
const characterGlbTemplateCache = new Map<string, BoundedGlbCacheEntry<THREE.Group>>();
const activeCharacterTemplateClones = new Map<string, Set<THREE.Object3D>>();

let activeGlbLoads = 0;
let glbQueueSeq = 0;
const glbLoadQueue: QueuedGlbTask[] = [];

function pumpGlbLoadQueue(): void {
  while (activeGlbLoads < MAX_CONCURRENT_GLB_LOADS && glbLoadQueue.length > 0) {
    let bestIdx = -1;
    for (let i = 0; i < glbLoadQueue.length; i += 1) {
      const task = glbLoadQueue[i];
      if (task.cancelled) continue;
      if (
        bestIdx === -1 ||
        task.priority > glbLoadQueue[bestIdx].priority ||
        (task.priority === glbLoadQueue[bestIdx].priority &&
          task.seq < glbLoadQueue[bestIdx].seq)
      ) {
        bestIdx = i;
      }
    }
    if (bestIdx === -1) {
      glbLoadQueue.length = 0;
      return;
    }
    const [next] = glbLoadQueue.splice(bestIdx, 1);
    activeGlbLoads += 1;
    next.start();
  }
}

function enqueueBoundedGlbTask<T>(
  priority: number,
  run: () => Promise<T>,
  onStart?: () => void,
): { promise: Promise<T>; cancelQueued: () => boolean } {
  let resolveOuter!: (value: T) => void;
  let rejectOuter!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    resolveOuter = resolve;
    rejectOuter = reject;
  });

  const task: QueuedGlbTask = {
    priority,
    seq: glbQueueSeq++,
    cancelled: false,
    start: () => {
      onStart?.();
      Promise.resolve()
        .then(run)
        .then(
          (val) => {
            activeGlbLoads = Math.max(0, activeGlbLoads - 1);
            pumpGlbLoadQueue();
            resolveOuter(val);
          },
          (err) => {
            activeGlbLoads = Math.max(0, activeGlbLoads - 1);
            pumpGlbLoadQueue();
            rejectOuter(err);
          },
        );
    },
  };

  glbLoadQueue.push(task);
  pumpGlbLoadQueue();

  const cancelQueued = (): boolean => {
    const idx = glbLoadQueue.indexOf(task);
    if (idx === -1) return false;
    task.cancelled = true;
    glbLoadQueue.splice(idx, 1);
    rejectOuter(createAbortError());
    return true;
  };

  return { promise, cancelQueued };
}

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function raceWithAbortSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason ?? createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function getDracoLoader(): DRACOLoader {
  if (!sharedDracoLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath(DRACO_GLTF_DECODER_URLS);
    sharedDracoLoader.preload();
  }
  return sharedDracoLoader;
}

export function getSharedGltfLoader(): GLTFLoader {
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader();
    sharedGltfLoader.setDRACOLoader(getDracoLoader());
  }
  return sharedGltfLoader;
}

/**
 * Strips all embedded `THREE.Light` and `THREE.Camera` descendants from a loaded GLB scene
 * so imported assets never alter the studio lighting rig (preventing mid-load PBR shader
 * recompilations) or inject stray cameras.
 *
 * Collects nodes during traversal without mutating `parent.children`, then removes them
 * bottom-up after traversal while reparenting any non-light/non-camera children onto the
 * removed node's parent via `attach()` to preserve world transforms.
 */
export function stripEmbeddedLightsAndCameras(root: THREE.Object3D): void {
  const toRemove: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if (obj !== root && (obj instanceof THREE.Light || obj instanceof THREE.Camera)) {
      toRemove.push(obj);
    }
  });
  if (toRemove.length === 0) return;

  root.updateMatrixWorld(true);
  for (let i = toRemove.length - 1; i >= 0; i -= 1) {
    const node = toRemove[i];
    const parent = node.parent;
    if (!parent) continue;

    const children = [...node.children];
    for (const child of children) {
      if (!(child instanceof THREE.Light || child instanceof THREE.Camera)) {
        parent.attach(child);
      }
    }
    parent.remove(node);
  }
}

function createDecoupledGlbCacheEntry<T>(
  url: string,
  priority: number,
  cache: Map<string, BoundedGlbCacheEntry<T>>,
  parseBuffer: (buf: ArrayBuffer) => Promise<T>,
): BoundedGlbCacheEntry<T> {
  const fetchController = new AbortController();
  let aborted = false;

  const entry: BoundedGlbCacheEntry<T> = {
    promise: null as unknown as Promise<T>,
    activeCallers: 0,
    parseStarted: false,
    cancelQueuedParse: null,
    cancel: () => {
      if (aborted || entry.parseStarted) return;
      aborted = true;
      fetchController.abort();
      if (entry.cancelQueuedParse) {
        const cancelParse = entry.cancelQueuedParse;
        entry.cancelQueuedParse = null;
        cancelParse();
      }
      if (cache.get(url) === entry) {
        cache.delete(url);
      }
    },
  };

  const runFetchAndQueuedParse = async (): Promise<T> => {
    const res = await fetch(url, { signal: fetchController.signal });
    if (aborted || fetchController.signal.aborted) {
      throw createAbortError();
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    let buf: ArrayBuffer | null = await res.arrayBuffer();
    if (aborted || fetchController.signal.aborted) {
      buf = null;
      throw createAbortError();
    }

    const { promise: parsePromise, cancelQueued } = enqueueBoundedGlbTask(
      priority,
      async () => {
        const localBuf = buf;
        buf = null;
        if (!localBuf || aborted || fetchController.signal.aborted) {
          throw createAbortError();
        }
        return parseBuffer(localBuf);
      },
      () => {
        entry.parseStarted = true;
        entry.cancelQueuedParse = null;
      },
    );

    if (!entry.parseStarted) {
      entry.cancelQueuedParse = () => {
        buf = null;
        cancelQueued();
      };
    }

    if ((aborted || fetchController.signal.aborted) && entry.cancelQueuedParse) {
      const cancelParse = entry.cancelQueuedParse;
      entry.cancelQueuedParse = null;
      cancelParse();
    }

    return parsePromise;
  };

  entry.promise = runFetchAndQueuedParse().catch((err) => {
    if (cache.get(url) === entry) {
      cache.delete(url);
    }
    throw err;
  });
  // Prevent unhandled rejection when all callers abort an in-flight fetch or queued parse
  entry.promise.catch(() => {});

  cache.set(url, entry);
  return entry;
}

async function awaitTrackedCacheEntry<T>(
  entry: BoundedGlbCacheEntry<T>,
  signal?: AbortSignal,
): Promise<T> {
  entry.activeCallers += 1;
  let callerDone = false;
  const releaseCaller = (wasAborted: boolean) => {
    if (callerDone) return;
    callerDone = true;
    entry.activeCallers = Math.max(0, entry.activeCallers - 1);
    if (wasAborted && entry.activeCallers === 0 && !entry.parseStarted) {
      entry.cancel();
    }
  };

  const onAbort = () => releaseCaller(true);
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    return await raceWithAbortSignal(entry.promise, signal);
  } finally {
    signal?.removeEventListener('abort', onAbort);
    releaseCaller(Boolean(signal?.aborted));
  }
}

/**
 * Loads and caches a static `.glb` asset (furniture, props, or shared animations)
 * with overlapping network `fetch()` and a shared bounded Draco `parseAsync()` priority queue,
 * normalizing physical materials into `MeshStandardMaterial` once per cached template.
 */
export function loadCachedGlb(
  relativePath: string,
  options: GlbLoadOptions = {},
): Promise<GLTF> {
  if (options.signal?.aborted) {
    return Promise.reject(options.signal.reason ?? createAbortError());
  }

  const url = resolvePublicAssetUrl(relativePath);
  let entry = glbTemplateCache.get(url);
  if (!entry) {
    const resourceBase = url.slice(0, url.lastIndexOf('/') + 1);
    // Kick off Draco JS/WASM preload before fetch so decoder download overlaps GLB transfer
    const loader = getSharedGltfLoader();
    const priority = options.priority ?? GLB_LOAD_PRIORITY_FURNITURE;

    entry = createDecoupledGlbCacheEntry(url, priority, glbTemplateCache, async (buf) => {
      const gltf = await loader.parseAsync(buf, resourceBase);
      stripEmbeddedLightsAndCameras(gltf.scene);
      normalizeGlbMaterials(gltf.scene, {
        shadows: true,
        convertPhysicalToStandard: true,
      });
      return gltf;
    });
  }

  return awaitTrackedCacheEntry(entry, options.signal);
}

export interface SharedAnimationLibrary {
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
}

/**
 * Balances standard PBR character materials for the cyber-obsidian studio lights:
 * - Applies crisp anisotropic texture filtering (`anisotropy = 8` by default) for close-ups
 * - Ensures baseColor maps use sRGB color space with mipmaps preserved, keeps mipmaps enabled
 *   on normal maps, and disables mipmaps on scalar `roughnessMap`/`metalnessMap` textures
 *   (`generateMipmaps = false`, `minFilter = THREE.LinearFilter`) to eliminate 33% auxiliary VRAM
 *   overhead while preventing highlight blowout on light fabrics (e.g. Clara's white blazer)
 * - Clamps excessive `emissiveIntensity` and strips unstable `transmission`
 * Deduplicates shared materials & textures so each instance is adjusted once.
 */
export function normalizeCharacterPbrMaterials(
  root: THREE.Object3D,
  options: { anisotropy?: number; maxEmissiveIntensity?: number } = {},
): void {
  const anisotropy = options.anisotropy ?? 8;
  const maxEmissive = options.maxEmissiveIntensity ?? 0.5;
  const visitedMaterials = new Set<THREE.Material>();
  const visitedTextures = new Set<THREE.Texture>();

  const applyTextureFiltering = (
    tex: THREE.Texture | null | undefined,
    opts: { disableMipmaps?: boolean } = {},
  ) => {
    if (!tex || visitedTextures.has(tex)) return;
    visitedTextures.add(tex);
    tex.anisotropy = Math.max(tex.anisotropy, anisotropy);
    if (opts.disableMipmaps) {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
    }
    tex.needsUpdate = true;
  };

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || visitedMaterials.has(mat)) continue;
      visitedMaterials.add(mat);

      if (mat instanceof THREE.MeshPhysicalMaterial && mat.transmission > 0) {
        mat.transmission = 0;
        mat.opacity = Math.max(mat.opacity, 0.92);
      }

      if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
        if (mat.map && mat.map.colorSpace === THREE.NoColorSpace) {
          mat.map.colorSpace = THREE.SRGBColorSpace;
        }
        applyTextureFiltering(mat.map);
        applyTextureFiltering(mat.normalMap);
        applyTextureFiltering(mat.roughnessMap, { disableMipmaps: true });
        applyTextureFiltering(mat.metalnessMap, { disableMipmaps: true });
        applyTextureFiltering(mat.aoMap);

        // Gently tame pure-white albedo multiplier so white garments retain lapel/fold detail
        if (mat.map && mat.color.r > 0.94 && mat.color.g > 0.94 && mat.color.b > 0.94) {
          mat.color.setRGB(0.92, 0.92, 0.92);
        }
        // Cap facial/garment normal-map strength to prevent grazing-light stippling in close-up
        if (mat.normalMap && mat.normalScale) {
          const maxNormalScale = 0.62;
          if (Math.abs(mat.normalScale.x) > maxNormalScale) {
            mat.normalScale.x = Math.sign(mat.normalScale.x) * maxNormalScale;
          }
          if (Math.abs(mat.normalScale.y) > maxNormalScale) {
            mat.normalScale.y = Math.sign(mat.normalScale.y) * maxNormalScale;
          }
        }
        // Guard untextured skin/fabric submeshes against over-glossy plastic sheen in close-up
        if (!mat.roughnessMap && mat.roughness < 0.55) {
          mat.roughness = 0.62;
        }
        if (!mat.metalnessMap && mat.metalness > 0.25) {
          mat.metalness = 0.25;
        }
        // Keep IBL fill natural without washing out dark garments or blowing out highlights
        if (mat.envMapIntensity > 0.85) {
          mat.envMapIntensity = 0.85;
        } else if (mat.envMapIntensity < 0.6) {
          mat.envMapIntensity = 0.6;
        }
        if (mat.emissiveIntensity > maxEmissive) {
          mat.emissiveIntensity = maxEmissive;
        }
        mat.needsUpdate = true;
      }
    }
  });
}

/**
 * Enables safe frustum culling on skinned character meshes by expanding each mesh's geometry
 * bounding sphere generously (scale-invariant 1.75x radius, min 0.85 units) so seated, standing,
 * walking, and arm-swing animations never pop out near viewport edges while off-screen characters
 * skip main-pass rendering cleanly.
 */
export function applyPaddedSkinnedFrustumCulling(
  root: THREE.Object3D,
  radiusScale = 1.75,
  minRadius = 0.85,
): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geo = obj.geometry;
    if (geo) {
      if (!geo.boundingSphere) {
        geo.computeBoundingSphere();
      }
      if (geo.boundingSphere) {
        geo.boundingSphere.radius = Math.max(geo.boundingSphere.radius * radiusScale, minRadius);
      }
    }
    obj.frustumCulled = true;
  });
}

/**
 * Loads a fresh skinned `.glb` character instance through the shared bounded priority queue.
 * Fetches and parses each URL at most once (passing fetched ArrayBuffers directly to `parseAsync`
 * with zero `buf.slice(0)` copies), caches the normalized parsed template, and returns an
 * independent cloned rig via `SkeletonUtils.clone` with its own `THREE.Skeleton` while sharing
 * cached template geometries, materials, and textures (`userData.sharedTemplateResource = true`).
 */
export async function loadCharacterGlb(
  relativePath: string,
  signal?: AbortSignal,
  options: Pick<GlbLoadOptions, 'priority'> = {},
): Promise<THREE.Group> {
  if (signal?.aborted) {
    throw signal.reason ?? createAbortError();
  }

  const url = resolvePublicAssetUrl(relativePath);
  const resourceBase = url.slice(0, url.lastIndexOf('/') + 1);
  // Kick off Draco JS/WASM preload before fetch so decoder download overlaps GLB transfer
  const loader = getSharedGltfLoader();
  const priority = options.priority ?? GLB_LOAD_PRIORITY_CHARACTER;

  let entry = characterGlbTemplateCache.get(url);
  if (!entry) {
    entry = createDecoupledGlbCacheEntry(url, priority, characterGlbTemplateCache, async (buf) => {
      const gltf = await loader.parseAsync(buf, resourceBase);
      stripEmbeddedLightsAndCameras(gltf.scene);
      gltf.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = true;
        }
      });
      applyPaddedSkinnedFrustumCulling(gltf.scene);
      normalizeCharacterPbrMaterials(gltf.scene, { anisotropy: 8 });
      return gltf.scene;
    });
  }

  const template = await awaitTrackedCacheEntry(entry, signal);

  if (signal?.aborted) {
    throw signal.reason ?? createAbortError();
  }

  const cloned = SkeletonUtils.clone(template) as THREE.Group;
  cloned.userData.characterTemplateCacheUrl = url;
  let clonesForUrl = activeCharacterTemplateClones.get(url);
  if (!clonesForUrl) {
    clonesForUrl = new Set();
    activeCharacterTemplateClones.set(url, clonesForUrl);
  }
  clonesForUrl.add(cloned);
  cloned.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.userData.sharedTemplateResource = true;
      if (obj instanceof THREE.SkinnedMesh) {
        obj.userData.ownedClonedSkeleton = true;
      }
    }
  });
  return cloned;
}

/**
 * Deeply disposes GPU geometries, materials, and textures on a cloned or owned Object3D.
 * Respects `userData.sharedTemplateResource === true` so cached GLB template geometries,
 * materials, and textures remain intact across scene remounts while still releasing
 * instance-owned `THREE.InstancedMesh` buffers and per-clone `THREE.Skeleton` bone textures.
 */
export function disposeObject3DResources(
  root: THREE.Object3D,
  forceDisposeShared = false,
): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const skeletons = new Set<THREE.Skeleton>();
  const instancedMeshes: THREE.InstancedMesh[] = [];

  root.traverse((obj) => {
    const templateUrl = obj.userData?.characterTemplateCacheUrl;
    if (typeof templateUrl === 'string') {
      const clonesForUrl = activeCharacterTemplateClones.get(templateUrl);
      if (clonesForUrl) {
        clonesForUrl.delete(obj);
        if (clonesForUrl.size === 0) {
          activeCharacterTemplateClones.delete(templateUrl);
        }
      }
    }
    if (obj instanceof THREE.InstancedMesh) {
      instancedMeshes.push(obj);
    }
    if (obj instanceof THREE.Mesh) {
      if (!forceDisposeShared && obj.userData?.sharedTemplateResource) {
        if (
          obj instanceof THREE.SkinnedMesh &&
          obj.skeleton &&
          obj.userData?.ownedClonedSkeleton
        ) {
          skeletons.add(obj.skeleton);
        }
        return;
      }
      if (obj instanceof THREE.SkinnedMesh && obj.skeleton) {
        skeletons.add(obj.skeleton);
      }
      if (obj.geometry) geometries.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        materials.add(mat);
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) {
            textures.add(value);
          }
        }
      }
    }
  });

  instancedMeshes.forEach((im) => im.dispose());
  skeletons.forEach((sk) => sk.dispose());
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => {
    if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) {
      try {
        t.image.close();
      } catch {
        // Ignore already-closed or detached ImageBitmap
      }
    }
    t.dispose();
  });
}

export interface EvictCharacterGlbTemplatesOptions {
  /** Optional relative paths or resolved URLs to target; omits to inspect all cached character templates. */
  urls?: Iterable<string>;
  /** When true, evicts matching templates even if active clones remain (use only for unrecoverable teardown). */
  force?: boolean;
}

/**
 * Targeted eviction helper for `characterGlbTemplateCache`.
 * Disposes GPU resources (geometries, materials, textures) for cached character templates that
 * have no active clones and no in-flight callers (unless `force: true`), allowing WebGL context
 * loss or scene teardown to release unused VRAM without breaking active character clones.
 * Returns the number of evicted template entries.
 */
export async function evictUnusedCharacterGlbTemplates(
  options: EvictCharacterGlbTemplatesOptions = {},
): Promise<number> {
  const { urls, force = false } = options;
  let targetUrls: Set<string> | null = null;
  if (urls) {
    targetUrls = new Set<string>();
    for (const raw of urls) {
      targetUrls.add(raw);
      targetUrls.add(resolvePublicAssetUrl(raw));
    }
  }

  const evictedEntries: BoundedGlbCacheEntry<THREE.Group>[] = [];
  for (const [url, entry] of Array.from(characterGlbTemplateCache.entries())) {
    if (targetUrls && !targetUrls.has(url)) continue;
    const activeCloneCount = activeCharacterTemplateClones.get(url)?.size ?? 0;
    if (!force && (entry.activeCallers > 0 || activeCloneCount > 0)) {
      continue;
    }
    characterGlbTemplateCache.delete(url);
    if (force) {
      activeCharacterTemplateClones.delete(url);
    }
    if (!entry.parseStarted) {
      entry.cancel();
    }
    evictedEntries.push(entry);
  }

  if (evictedEntries.length === 0) {
    return 0;
  }

  const settled = await Promise.allSettled(evictedEntries.map((entry) => entry.promise));
  for (const result of settled) {
    if (result.status === 'fulfilled' && result.value) {
      disposeObject3DResources(result.value, true);
    }
  }

  return evictedEntries.length;
}

/**
 * Returns the current count of live cloned character instances referencing cached templates
 * (globally or for a specific relative asset path / resolved URL).
 */
export function getActiveCharacterCloneCount(relativePath?: string): number {
  if (relativePath !== undefined) {
    const resolved = resolvePublicAssetUrl(relativePath);
    return (
      activeCharacterTemplateClones.get(resolved)?.size ??
      activeCharacterTemplateClones.get(relativePath)?.size ??
      0
    );
  }
  let total = 0;
  for (const clones of activeCharacterTemplateClones.values()) {
    total += clones.size;
  }
  return total;
}

/**
 * Explicitly disposes all cached GLB template GPU resources (geometries, materials, textures)
 * owned by `glbTemplateCache` and `characterGlbTemplateCache` and clears both caches.
 * Intended for full teardown or test cleanup.
 */
export async function disposeGlbTemplateCache(): Promise<void> {
  const entries = Array.from(glbTemplateCache.values()).map((e) => e.promise);
  const characterEntries = Array.from(characterGlbTemplateCache.values()).map((e) => e.promise);
  glbTemplateCache.clear();
  characterGlbTemplateCache.clear();
  activeCharacterTemplateClones.clear();
  for (const mergedGeo of ownedMergedTemplateGeometries) {
    mergedGeo.dispose();
  }
  ownedMergedTemplateGeometries.clear();
  for (const mergedMat of ownedMergedTemplateMaterials) {
    mergedMat.dispose();
  }
  ownedMergedTemplateMaterials.clear();

  const [settledStatic, settledCharacters] = await Promise.all([
    Promise.allSettled(entries),
    Promise.allSettled(characterEntries),
  ]);
  for (const result of settledStatic) {
    if (result.status === 'fulfilled' && result.value?.scene) {
      disposeObject3DResources(result.value.scene, true);
    }
  }
  for (const result of settledCharacters) {
    if (result.status === 'fulfilled' && result.value) {
      disposeObject3DResources(result.value, true);
    }
  }
}

/**
 * Returns the current number of cached GLB template entries (useful for diagnostics and tests).
 */
export function getGlbTemplateCacheSize(): number {
  return glbTemplateCache.size;
}

/**
 * Returns the current number of cached parsed character GLB template entries (useful for diagnostics and tests).
 */
export function getCharacterGlbBufferCacheSize(): number {
  return characterGlbTemplateCache.size;
}
