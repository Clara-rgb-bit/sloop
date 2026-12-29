import * as THREE from 'three';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  buildArticulatedHuman,
  updateArticulatedHumanPose,
  type ArticulatedHumanRig,
} from './humanCharacterBuilder';
import type { CharacterPoseType } from './officeLayout';
import {
  createCharacterHitProxy,
  DEFAULT_PROCEDURAL_HEIGHT_M,
  syncHitProxyForSitWeight,
  type CharacterRigAdapter,
  type RigPoseUpdateOptions,
} from './rigAdapter';

/**
 * Articulated procedural character rig fallback.
 * Kept in its own module so Office3DCanvas dynamically imports it ONLY when
 * a flagship GLB fails to load or a non-flagship role is spawned.
 */
export class ProceduralRigAdapter implements CharacterRigAdapter {
  private readonly rig: ArticulatedHumanRig;
  readonly hitProxy: THREE.Mesh;
  private readonly hitProxyGeo: THREE.CylinderGeometry;
  private readonly hitProxyMat: THREE.MeshBasicMaterial;
  private readonly standingHeightM = DEFAULT_PROCEDURAL_HEIGHT_M;
  readonly isGlbRig = false;
  readonly isPlaceholderRig = false;
  private disposed = false;

  constructor(
    characterId: string,
    kind: 'permanent' | 'temp' | 'ambient',
    role: HumanRoleKey,
  ) {
    this.rig = buildArticulatedHuman(characterId, kind, role);
    const proxy = createCharacterHitProxy(characterId, kind, role, this.standingHeightM);
    this.hitProxy = proxy.mesh;
    this.hitProxyGeo = proxy.geometry;
    this.hitProxyMat = proxy.material;
    this.rig.root.add(this.hitProxy);
  }

  get root(): THREE.Group {
    return this.rig.root;
  }

  get headWorldAnchor(): THREE.Object3D {
    return this.rig.headWorldAnchor;
  }

  get sitWeight(): number {
    return this.rig.sitWeight;
  }

  get role(): HumanRoleKey {
    return this.rig.role;
  }

  updatePose(
    pose: CharacterPoseType,
    speedMps: number,
    elapsedSec: number,
    dt: number,
    isSelected: boolean,
    isSyncPulsing: boolean,
    opts?: RigPoseUpdateOptions,
  ): void {
    updateArticulatedHumanPose(
      this.rig,
      pose,
      speedMps,
      elapsedSec,
      dt,
      isSelected,
      isSyncPulsing,
      opts,
    );
    syncHitProxyForSitWeight(this.hitProxy, this.standingHeightM, this.rig.sitWeight);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hitProxyGeo.dispose();
    this.hitProxyMat.dispose();
    this.rig.dispose();
  }
}
