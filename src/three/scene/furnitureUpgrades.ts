import * as THREE from 'three';
import { FURNITURE_AABBS, type Box2DAABB } from '../officeLayout';
import {
  buildInstancedGlbBatch,
  computeAnalyticGlbPlacement,
  getGlbTemplateMetadata,
  loadCachedGlb,
  stripEmbeddedLightsAndCameras,
} from '../glbAssetLoader';

export interface ProceduralPlantSpot {
  group: THREE.Group;
  x: number;
  z: number;
  scale: number;
  maxRadius: number;
  maxHeight: number;
  groundY?: number;
}

export interface ProceduralMeetingChairSpot {
  group: THREE.Group;
  x: number;
  z: number;
  facingY: number;
}

export interface ProceduralKeyboardSpot {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  facingY: number;
}

export interface FurnitureGlbUpgradeContext {
  glbUpgradeRoot: THREE.Group;
  proceduralSofaGroup: THREE.Group;
  proceduralPlants: readonly ProceduralPlantSpot[];
  proceduralMeetingChairs: readonly ProceduralMeetingChairSpot[];
  proceduralKeyboards: readonly ProceduralKeyboardSpot[];
  isDisposed: () => boolean;
}

export type FurnitureGlbAssetKey =
  | 'glam-velvet-sofa.glb'
  | 'sheen-chair.glb'
  | 'potted-plant.glb'
  | 'coffee-mug.glb'
  | 'mech-keyboard.glb';

export type FurnitureGlbUpgradeStatus = 'loaded' | 'partial' | 'failed';

export interface FurnitureGlbUpgradeResult {
  status: FurnitureGlbUpgradeStatus;
  loadedAssets: FurnitureGlbAssetKey[];
  failedAssets: FurnitureGlbAssetKey[];
  loadedCount: number;
  totalCount: number;
  /** True only when both seating GLBs (glam-velvet-sofa.glb and sheen-chair.glb) loaded. */
  hasSeatingGlbs: boolean;
}

export const FURNITURE_GLB_ASSETS: readonly {
  key: FurnitureGlbAssetKey;
  path: string;
}[] = [
  { key: 'glam-velvet-sofa.glb', path: 'models/furniture/glam-velvet-sofa.glb' },
  { key: 'sheen-chair.glb', path: 'models/furniture/sheen-chair.glb' },
  { key: 'potted-plant.glb', path: 'models/furniture/potted-plant.glb' },
  { key: 'coffee-mug.glb', path: 'models/furniture/coffee-mug.glb' },
  { key: 'mech-keyboard.glb', path: 'models/furniture/mech-keyboard.glb' },
];

export async function upgradeFurnitureWithGlbs(
  ctx: FurnitureGlbUpgradeContext,
): Promise<FurnitureGlbUpgradeResult> {
  const {
    glbUpgradeRoot,
    proceduralSofaGroup,
    proceduralPlants,
    proceduralMeetingChairs,
    proceduralKeyboards,
    isDisposed,
  } = ctx;

  const totalCount = FURNITURE_GLB_ASSETS.length;
  const sofaAABB: Box2DAABB | undefined = FURNITURE_AABBS.find((b) => b.id === 'lounge-sofa');
  const tasks = await Promise.allSettled(
    FURNITURE_GLB_ASSETS.map((asset) => loadCachedGlb(asset.path)),
  );

  if (isDisposed()) {
    return {
      status: 'failed',
      loadedAssets: [],
      failedAssets: FURNITURE_GLB_ASSETS.map((a) => a.key),
      loadedCount: 0,
      totalCount,
      hasSeatingGlbs: false,
    };
  }

  const loadedAssets: FurnitureGlbAssetKey[] = [];
  const failedAssets: FurnitureGlbAssetKey[] = [];

  for (let i = 0; i < tasks.length; i += 1) {
    const task = tasks[i];
    const asset = FURNITURE_GLB_ASSETS[i];
    if (task.status === 'rejected') {
      const reason =
        task.reason instanceof Error ? task.reason.message : String(task.reason ?? 'unknown error');
      console.warn(`[furnitureUpgrades] Failed to load ${asset.path}: ${reason}`);
      failedAssets.push(asset.key);
    }
  }

  // 1. Lounge Velvet Sofa (GlamVelvetSofa) fitted strictly into lounge-sofa AABB
  //    Uses cached template bounds + analytic placement (1 Box3 traversal total) and marks
  //    cloned meshes as sharedTemplateResource so scene disposal never corrupts glbTemplateCache.
  if (tasks[0].status === 'fulfilled') {
    if (sofaAABB) {
      const sofaTemplate = tasks[0].value.scene;
      const sofaMeta = getGlbTemplateMetadata(sofaTemplate);
      const { matrix } = computeAnalyticGlbPlacement(sofaMeta.localBox, sofaAABB, {
        groundY: 0,
        rotationY: Math.PI / 2,
        maxHeight: 0.86,
        padding: 0.04,
      });
      const sofaClone = sofaTemplate.clone(true);
      stripEmbeddedLightsAndCameras(sofaClone);
      sofaClone.position.set(0, 0, 0);
      sofaClone.rotation.set(0, 0, 0);
      sofaClone.scale.set(1, 1, 1);
      sofaClone.applyMatrix4(matrix);
      sofaClone.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          child.userData.sharedTemplateResource = true;
        }
      });
      const wrapper = new THREE.Group();
      wrapper.name = 'glb-lounge-sofa';
      wrapper.add(sofaClone);
      glbUpgradeRoot.add(wrapper);
      proceduralSofaGroup.visible = false;
    }
    loadedAssets.push('glam-velvet-sofa.glb');
  }

  // 2. Accent / Meeting Chairs (SheenChair) batched via THREE.InstancedMesh (castShadow=false, receiveShadow=true)
  //    Target world height 0.86m raises SheenChair's seat cushion top to ~0.45m (matching ergonomic seated hip height)
  //    while keeping width <= 0.70m cleanly inside meeting-chair 0.80m spacing and lounge-chair AABB.
  if (tasks[1].status === 'fulfilled') {
    if (proceduralMeetingChairs.length > 0) {
      const chairTemplate = tasks[1].value.scene;
      const halfSpan = 0.36;
      const chairBatch = buildInstancedGlbBatch(
        chairTemplate,
        proceduralMeetingChairs.map((spot) => ({
          targetAABB: {
            minX: spot.x - halfSpan,
            maxX: spot.x + halfSpan,
            minZ: spot.z - halfSpan,
            maxZ: spot.z + halfSpan,
          },
          groundY: 0,
          rotationY: spot.facingY,
          maxHeight: 0.92,
          targetHeight: 0.86,
          padding: 0.01,
        })),
        { name: 'glb-meeting-chairs-instanced', castShadow: false, receiveShadow: true },
      );
      glbUpgradeRoot.add(chairBatch);
      for (const spot of proceduralMeetingChairs) {
        spot.group.visible = false;
      }
    }
    loadedAssets.push('sheen-chair.glb');
  }

  // 3. Potted Greenery / Plants batched via THREE.InstancedMesh (castShadow=false, receiveShadow=true)
  if (tasks[2].status === 'fulfilled') {
    if (proceduralPlants.length > 0) {
      const plantTemplate = tasks[2].value.scene;
      const plantBatch = buildInstancedGlbBatch(
        plantTemplate,
        proceduralPlants.map((spot) => ({
          targetAABB: {
            minX: spot.x - spot.maxRadius,
            maxX: spot.x + spot.maxRadius,
            minZ: spot.z - spot.maxRadius,
            maxZ: spot.z + spot.maxRadius,
          },
          groundY: spot.groundY ?? 0,
          rotationY: (spot.x * 1.7 + spot.z * 2.3) % (Math.PI * 2),
          maxHeight: spot.maxHeight,
          padding: 0.01,
        })),
        { name: 'glb-potted-plants-instanced', castShadow: false, receiveShadow: true },
      );
      glbUpgradeRoot.add(plantBatch);
      for (const spot of proceduralPlants) {
        spot.group.visible = false;
      }
    }
    loadedAssets.push('potted-plant.glb');
  }

  // 4. Coffee Mugs batched via THREE.InstancedMesh (small tabletop prop: castShadow=false, receiveShadow=true)
  if (tasks[3].status === 'fulfilled') {
    const mugTemplate = tasks[3].value.scene;
    const mugSpots: Array<{ x: number; y: number; z: number; rotY: number }> = [
      { x: -7.72, y: 0.446, z: 0.88, rotY: 0.5 }, // Lounge round coffee table
      { x: -4.42, y: 0.776, z: 3.74, rotY: 1.1 }, // Front-left dev workstation
      { x: -2.34, y: 0.776, z: 2.56, rotY: -0.8 }, // Back-right QA workstation
      { x: 2.48, y: 0.776, z: 3.92, rotY: 0.3 }, // A11y workstation
    ];
    const mugBatch = buildInstancedGlbBatch(
      mugTemplate,
      mugSpots.map((spot) => ({
        targetAABB: {
          minX: spot.x - 0.06,
          maxX: spot.x + 0.06,
          minZ: spot.z - 0.06,
          maxZ: spot.z + 0.06,
        },
        groundY: spot.y,
        rotationY: spot.rotY,
        maxHeight: 0.11,
        padding: 0,
      })),
      { name: 'glb-coffee-mugs-instanced', castShadow: false, receiveShadow: true },
    );
    glbUpgradeRoot.add(mugBatch);
    loadedAssets.push('coffee-mug.glb');
  }

  // 5. Mechanical Keyboards batched via THREE.InstancedMesh (small tabletop prop: castShadow=false, receiveShadow=true)
  if (tasks[4].status === 'fulfilled') {
    if (proceduralKeyboards.length > 0) {
      const kbTemplate = tasks[4].value.scene;
      const kbBatch = buildInstancedGlbBatch(
        kbTemplate,
        proceduralKeyboards.map((spot) => ({
          targetAABB: {
            minX: spot.x - 0.2,
            maxX: spot.x + 0.2,
            minZ: spot.z - 0.08,
            maxZ: spot.z + 0.08,
          },
          groundY: spot.y,
          rotationY: spot.facingY,
          maxHeight: 0.04,
          padding: 0,
        })),
        { name: 'glb-mech-keyboards-instanced', castShadow: false, receiveShadow: true },
      );
      glbUpgradeRoot.add(kbBatch);
      for (const spot of proceduralKeyboards) {
        spot.mesh.visible = false;
      }
    }
    loadedAssets.push('mech-keyboard.glb');
  }

  const loadedCount = loadedAssets.length;
  const status: FurnitureGlbUpgradeStatus =
    loadedCount === totalCount ? 'loaded' : loadedCount > 0 ? 'partial' : 'failed';
  const hasSeatingGlbs =
    loadedAssets.includes('glam-velvet-sofa.glb') &&
    loadedAssets.includes('sheen-chair.glb');

  return {
    status,
    loadedAssets,
    failedAssets,
    loadedCount,
    totalCount,
    hasSeatingGlbs,
  };
}
