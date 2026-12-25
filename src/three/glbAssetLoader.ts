import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import dracoWasmWrapperUrl from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';
import dracoDecoderWasmUrl from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import type { Box2DAABB } from './officeLayout';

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
 * Resolves a public asset path cleanly under Vite's configured base URL (`/` or subpath).
 */
export function resolvePublicAssetUrl(relativePath: string): string {
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/+$/, '');
  const clean = relativePath.replace(/^\/+/, '');
  return `${base}/${clean}`;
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

/**
 * Normalizes materials on an imported GLB to match the cyber-obsidian PBR studio lighting:
 * - Enables shadow casting/receiving (with independent overrides)
 * - Strips or tames unstable `transmission` (which can cause depth/flicker artifacts with OrbitControls)
 * - Clamps excessive `emissiveIntensity` to avoid bloom/specular blowouts
 */
export function normalizeGlbMaterials(
  object: THREE.Object3D,
  options: Pick<
    FitGlbToAABBOptions,
    'shadows' | 'castShadow' | 'receiveShadow' | 'maxEmissiveIntensity'
  > = {},
): void {
  const defaultShadow = options.shadows ?? true;
  const castShadow = options.castShadow ?? defaultShadow;
  const receiveShadow = options.receiveShadow ?? defaultShadow;
  const maxEmissive = options.maxEmissiveIntensity ?? 0.85;

  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    if (options.shadows !== false || options.castShadow !== undefined) {
      child.castShadow = castShadow;
    }
    if (options.shadows !== false || options.receiveShadow !== undefined) {
      child.receiveShadow = receiveShadow;
    }

    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (mat instanceof THREE.MeshPhysicalMaterial) {
        // Strip unstable real-time transmission passes that can flicker or break depth sorting
        if (mat.transmission > 0) {
          mat.transmission = 0;
          mat.opacity = Math.max(mat.opacity, 0.88);
        }
        // Keep sheen subtle and grounded in dark studio lighting
        if (typeof mat.sheen === 'number' && mat.sheen > 0.75) {
          mat.sheen = 0.75;
        }
      }
      if (
        (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) &&
        mat.emissiveIntensity > maxEmissive
      ) {
        mat.emissiveIntensity = maxEmissive;
      }
    }
  });
}

const glbTemplateMetadataCache = new WeakMap<THREE.Object3D, GlbTemplateMetadata>();

/**
 * Computes and caches a GLB template's local bounding box, normalized materials, and flattened
 * submesh list once per template so repeated placements avoid redundant `Box3.setFromObject` traversals.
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
  });

  const prevPos = template.position.clone();
  const prevRot = template.rotation.clone();
  const prevScale = template.scale.clone();

  template.position.set(0, 0, 0);
  template.rotation.set(0, 0, 0);
  template.scale.set(1, 1, 1);
  template.updateMatrixWorld(true);

  const localBox = new THREE.Box3().setFromObject(template);
  const submeshes: GlbTemplateSubmesh[] = [];
  template.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry) {
      submeshes.push({
        geometry: child.geometry,
        material: child.material,
        localMatrix: child.matrixWorld.clone(),
      });
    }
  });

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
// Singleton Cached GLTFLoader + DRACOLoader
// ============================================================================

let sharedDracoLoader: DRACOLoader | null = null;
let sharedGltfLoader: GLTFLoader | null = null;

const glbTemplateCache = new Map<string, Promise<GLTF>>();
const characterGlbBufferCache = new Map<string, Promise<ArrayBuffer>>();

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

/**
 * Loads and caches a static `.glb` asset (furniture, props, or shared animations).
 * Callers should `.clone(true)` the returned `gltf.scene` when instancing across multiple placements.
 */
export function loadCachedGlb(relativePath: string): Promise<GLTF> {
  const url = resolvePublicAssetUrl(relativePath);
  const cached = glbTemplateCache.get(url);
  if (cached) return cached;

  const resourceBase = url.slice(0, url.lastIndexOf('/') + 1);
  // Kick off Draco JS/WASM preload before fetch so decoder download overlaps GLB transfer
  const loader = getSharedGltfLoader();
  const promise = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
      return res.arrayBuffer();
    })
    .then((buf) => loader.parseAsync(buf, resourceBase))
    .then((gltf) => {
      stripEmbeddedLightsAndCameras(gltf.scene);
      return gltf;
    })
    .catch((err) => {
      glbTemplateCache.delete(url);
      throw err;
    });
  glbTemplateCache.set(url, promise);
  return promise;
}

export interface SharedAnimationLibrary {
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
}

/**
 * Balances standard PBR character materials for the cyber-obsidian studio lights:
 * - Applies crisp anisotropic texture filtering (`anisotropy = 4` by default) for close-ups
 * - Prevents highlight blowout on light fabrics (e.g. Clara's white blazer) while keeping
 *   dark outfits rich and never crushed to black
 * - Clamps excessive `emissiveIntensity` and strips unstable `transmission`
 * Deduplicates shared materials & textures so each instance is adjusted once.
 */
export function normalizeCharacterPbrMaterials(
  root: THREE.Object3D,
  options: { anisotropy?: number; maxEmissiveIntensity?: number } = {},
): void {
  const anisotropy = options.anisotropy ?? 4;
  const maxEmissive = options.maxEmissiveIntensity ?? 0.5;
  const visitedMaterials = new Set<THREE.Material>();
  const visitedTextures = new Set<THREE.Texture>();

  const applyTextureFiltering = (tex: THREE.Texture | null | undefined) => {
    if (!tex || visitedTextures.has(tex)) return;
    visitedTextures.add(tex);
    tex.anisotropy = Math.max(tex.anisotropy, anisotropy);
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
        applyTextureFiltering(mat.map);
        applyTextureFiltering(mat.normalMap);
        applyTextureFiltering(mat.roughnessMap);
        applyTextureFiltering(mat.metalnessMap);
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
 * Loads a fresh skinned `.glb` character instance via `GLTFLoader` + `DRACOLoader`
 * (each character instance gets its own independent skeleton and scene graph so multiple
 * animations never collide). Raw `ArrayBuffer` payloads are cached per URL so remounts
 * avoid refetching multi-megabyte assets, while passing a cloned buffer (`buf.slice(0)`)
 * to `parseAsync` so Draco worker transfers never detach the cached buffer.
 */
export async function loadCharacterGlb(
  relativePath: string,
  signal?: AbortSignal,
): Promise<THREE.Group> {
  if (signal?.aborted) {
    throw signal.reason ?? createAbortError();
  }

  const url = resolvePublicAssetUrl(relativePath);
  const resourceBase = url.slice(0, url.lastIndexOf('/') + 1);
  // Kick off Draco JS/WASM preload before fetch so decoder download overlaps GLB transfer
  const loader = getSharedGltfLoader();

  let bufferPromise = characterGlbBufferCache.get(url);
  if (!bufferPromise) {
    bufferPromise = fetch(url)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} fetching ${url}`);
        }
        return res.arrayBuffer();
      })
      .catch((err) => {
        characterGlbBufferCache.delete(url);
        throw err;
      });
    characterGlbBufferCache.set(url, bufferPromise);
  }

  const buf = await raceWithAbortSignal(bufferPromise, signal);
  if (signal?.aborted) {
    throw signal.reason ?? createAbortError();
  }

  const parsePromise = loader.parseAsync(buf.slice(0), resourceBase).then((parsed) => {
    if (signal?.aborted) {
      disposeObject3DResources(parsed.scene);
    }
    return parsed;
  });
  // Prevent unhandled rejection if parseAsync fails after raceWithAbortSignal already rejected
  parsePromise.catch(() => {});

  const gltf = await raceWithAbortSignal(parsePromise, signal);
  if (signal?.aborted) {
    disposeObject3DResources(gltf.scene);
    throw signal.reason ?? createAbortError();
  }

  stripEmbeddedLightsAndCameras(gltf.scene);
  gltf.scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.receiveShadow = true;
    }
  });
  applyPaddedSkinnedFrustumCulling(gltf.scene);
  normalizeCharacterPbrMaterials(gltf.scene, { anisotropy: 4 });
  return gltf.scene;
}

/**
 * Deeply disposes GPU geometries, materials, and textures on a cloned or owned Object3D.
 * Respects `userData.sharedTemplateResource === true` so cached GLB template geometries,
 * materials, and textures remain intact across scene remounts while still releasing
 * instance-owned `THREE.InstancedMesh` buffers.
 */
export function disposeObject3DResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const skeletons = new Set<THREE.Skeleton>();
  const instancedMeshes: THREE.InstancedMesh[] = [];

  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      instancedMeshes.push(obj);
    }
    if (obj instanceof THREE.Mesh) {
      if (obj.userData?.sharedTemplateResource) {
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

/**
 * Explicitly disposes all cached GLB template GPU resources (geometries, materials, textures)
 * owned by `glbTemplateCache` and clears the cache. Intended for full teardown or test cleanup.
 */
export async function disposeGlbTemplateCache(): Promise<void> {
  const entries = Array.from(glbTemplateCache.values());
  glbTemplateCache.clear();
  characterGlbBufferCache.clear();
  const settled = await Promise.allSettled(entries);
  for (const result of settled) {
    if (result.status === 'fulfilled' && result.value?.scene) {
      disposeObject3DResources(result.value.scene);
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
 * Returns the current number of cached character GLB ArrayBuffer entries (useful for diagnostics and tests).
 */
export function getCharacterGlbBufferCacheSize(): number {
  return characterGlbBufferCache.size;
}
