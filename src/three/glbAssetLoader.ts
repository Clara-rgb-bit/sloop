import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MToonMaterial, VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import type { Box2DAABB } from './officeLayout';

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
  /** Optional inset padding on X/Z so the object sits comfortably inside the AABB (default: 0.02) */
  padding?: number;
  /** Whether to enable castShadow & receiveShadow on meshes (default: true) */
  shadows?: boolean;
  /** Maximum allowed emissiveIntensity to prevent studio lighting blowouts (default: 0.85) */
  maxEmissiveIntensity?: number;
}

export interface FitGlbResult {
  wrapper: THREE.Group;
  scale: number;
  fittedBox: THREE.Box3;
}

/**
 * Normalizes materials on an imported GLB to match the cyber-obsidian PBR studio lighting:
 * - Enables shadow casting/receiving
 * - Strips or tames unstable `transmission` (which can cause depth/flicker artifacts with OrbitControls)
 * - Clamps excessive `emissiveIntensity` to avoid bloom/specular blowouts
 */
export function normalizeGlbMaterials(
  object: THREE.Object3D,
  options: Pick<FitGlbToAABBOptions, 'shadows' | 'maxEmissiveIntensity'> = {},
): void {
  const enableShadows = options.shadows ?? true;
  const maxEmissive = options.maxEmissiveIntensity ?? 0.85;

  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    if (enableShadows) {
      child.castShadow = true;
      child.receiveShadow = true;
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
// Singleton Cached GLTFLoader + DRACOLoader + VRMLoaderPlugin
// ============================================================================

let sharedDracoLoader: DRACOLoader | null = null;
let sharedGltfLoader: GLTFLoader | null = null;
let sharedVrmLoader: GLTFLoader | null = null;

const glbTemplateCache = new Map<string, Promise<GLTF>>();

function getDracoLoader(): DRACOLoader {
  if (!sharedDracoLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath(resolvePublicAssetUrl('draco/'));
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

export function getSharedVrmLoader(): GLTFLoader {
  if (!sharedVrmLoader) {
    sharedVrmLoader = new GLTFLoader();
    sharedVrmLoader.setDRACOLoader(getDracoLoader());
    sharedVrmLoader.register((parser) => new VRMLoaderPlugin(parser));
  }
  return sharedVrmLoader;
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
  const promise = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
      return res.arrayBuffer();
    })
    .then((buf) => getSharedGltfLoader().parseAsync(buf, resourceBase))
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

let sharedAnimsPromise: Promise<SharedAnimationLibrary> | null = null;

/**
 * Loads the shared CC0 humanoid animation library (`public/models/animations/office-anims.glb`)
 * once and caches its rest skeleton and 10 core `AnimationClip`s.
 */
export function loadSharedOfficeAnimations(): Promise<SharedAnimationLibrary> {
  if (sharedAnimsPromise) return sharedAnimsPromise;
  sharedAnimsPromise = loadCachedGlb('models/animations/office-anims.glb')
    .then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      return {
        scene: gltf.scene,
        clips: gltf.animations,
      };
    })
    .catch((err) => {
      sharedAnimsPromise = null;
      throw err;
    });
  return sharedAnimsPromise;
}

/**
 * Balances VRM `MToonMaterial` shading for the bright cyber-obsidian studio lights
 * (key directional + rim + hemisphere + accent point lights):
 * - Scales lit/shade albedo factors so white outfits & skin retain facial/fabric detail without clipping
 * - Softens overly harsh cel-banding (`shadingToonyFactor`) and lifts shadow bounce (`giEqualizationFactor`)
 * - Caps thick dark outline widths and excessive emissive intensity
 * Deduplicates shared materials so each material instance is adjusted once.
 */
export function normalizeVrmMaterials(root: THREE.Object3D): void {
  const visited = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || visited.has(mat)) continue;
      visited.add(mat);

      if (mat instanceof MToonMaterial) {
        mat.color.multiplyScalar(0.62);
        mat.shadeColorFactor.multiplyScalar(0.78);
        if (mat.shadingToonyFactor > 0.72) {
          mat.shadingToonyFactor = 0.72;
        }
        if (mat.giEqualizationFactor < 0.35) {
          mat.giEqualizationFactor = 0.35;
        }
        if (mat.outlineWidthFactor > 0.0022) {
          mat.outlineWidthFactor = 0.0022;
        }
        if (mat.emissiveIntensity > 0.5) {
          mat.emissiveIntensity = 0.5;
        }
        mat.needsUpdate = true;
      }
    }
  });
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
        // Keep IBL fill natural without washing out dark garments or blowing out highlights
        if (mat.envMapIntensity > 0.85) {
          mat.envMapIntensity = 0.85;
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
 * Loads a fresh skinned `.glb` character instance via `GLTFLoader` + `DRACOLoader`
 * (each character instance gets its own independent skeleton and scene graph so multiple
 * animations never collide).
 */
export async function loadCharacterGlb(relativePath: string): Promise<THREE.Group> {
  const url = resolvePublicAssetUrl(relativePath);
  const resourceBase = url.slice(0, url.lastIndexOf('/') + 1);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const buf = await res.arrayBuffer();
  const gltf = await getSharedGltfLoader().parseAsync(buf, resourceBase);
  gltf.scene.traverse((obj) => {
    obj.frustumCulled = false;
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  normalizeCharacterPbrMaterials(gltf.scene, { anisotropy: 4 });
  return gltf.scene;
}

/**
 * Loads a fresh VRM avatar instance (each character instance needs its own skeleton,
 * expressionManager, and SpringBone simulation state).
 */
export async function loadVrmAvatar(relativePath: string): Promise<VRM> {
  const url = resolvePublicAssetUrl(relativePath);
  const resourceBase = url.slice(0, url.lastIndexOf('/') + 1);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const buf = await res.arrayBuffer();
  const gltf = await getSharedVrmLoader().parseAsync(buf, resourceBase);
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) {
    throw new Error(`Loaded asset "${relativePath}" did not contain a valid VRM payload`);
  }
  VRMUtils.removeUnnecessaryVertices(vrm.scene);
  VRMUtils.combineSkeletons(vrm.scene);
  // Rotate VRM 0.x models 180° around Y so all VRM avatars consistently face +Z
  VRMUtils.rotateVRM0(vrm);
  vrm.scene.traverse((obj) => {
    obj.frustumCulled = false;
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  normalizeVrmMaterials(vrm.scene);
  return vrm;
}

/**
 * Deeply disposes GPU geometries, materials, and textures on a cloned or owned Object3D.
 */
export function disposeObject3DResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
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

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}
