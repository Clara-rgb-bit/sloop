import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  buildArticulatedHuman,
  JOINT_LIMITS,
  updateArticulatedHumanPose,
} from '../three/humanCharacterBuilder';
import {
  CAMERA_PRESETS,
  CLARA_PATROL_3D,
  COLLABORATOR_STATIONS_3D,
  computeCorridorPath,
  CORRIDOR_NODES,
  FURNITURE_AABBS,
  PERMANENT_STATIONS_3D,
  pointIntersectsFurniture,
} from '../three/officeLayout';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { createOfficeScreenTextures } from '../three/screenTextures';
import { isWebGLAvailable } from '../three/webglSupport';
import type { WorkflowStageId } from '../types/workflow';

function aabbsOverlap(
  a: { minX: number; maxX: number; minZ: number; maxZ: number },
  b: { minX: number; maxX: number; minZ: number; maxZ: number },
): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minZ < b.maxZ &&
    a.maxZ > b.minZ
  );
}

describe('3D Virtual Office Spatial Layout & Articulated Rig Invariants', () => {
  it('enforces zero overlapping furniture AABBs across all 8 studio zones', () => {
    for (let i = 0; i < FURNITURE_AABBS.length; i++) {
      for (let j = i + 1; j < FURNITURE_AABBS.length; j++) {
        const a = FURNITURE_AABBS[i];
        const b = FURNITURE_AABBS[j];
        expect(
          aabbsOverlap(a, b),
          `Furniture overlap detected between "${a.id}" and "${b.id}"`,
        ).toBe(false);
      }
    }
  });

  it('keeps every walking corridor waypoint strictly outside furniture obstacles', () => {
    for (const node of CORRIDOR_NODES) {
      expect(
        pointIntersectsFurniture(node, 0.15),
        `Corridor node "${node.id}" (${node.x}, ${node.z}) clips furniture`,
      ).toBe(false);
    }
  });

  it('routes Clara patrol paths across all 6 departments along clear corridors', () => {
    const stations = Object.values(CLARA_PATROL_3D);
    expect(stations.length).toBe(6);

    for (let i = 0; i < stations.length; i++) {
      const from = stations[i];
      const to = stations[(i + 1) % stations.length];
      const path = computeCorridorPath(from, to);
      expect(path.length).toBeGreaterThanOrEqual(1);
      for (const wp of path) {
        expect(
          pointIntersectsFurniture(wp, 0.1),
          `Patrol waypoint (${wp.x}, ${wp.z}) clips furniture`,
        ).toBe(false);
      }
    }
  });

  it('places standing roles outside obstacles and seated roles aligned with chairs', () => {
    const chairIds = new Set([
      'chair-dev-eng',
      'chair-front-right',
      'chair-back-left',
      'chair-qa-eng',
      'a11y-chair',
    ]);

    for (const [loopId, stageMap] of Object.entries(PERMANENT_STATIONS_3D)) {
      for (const [stage, st] of Object.entries(stageMap)) {
        const ignore = st.pose === 'sit_type' ? chairIds : undefined;
        expect(
          pointIntersectsFurniture(st, 0.08, ignore),
          `Permanent role ${loopId} at stage ${stage} (${st.x}, ${st.z}) clips furniture`,
        ).toBe(false);
      }
    }

    for (const [collabId, cfg] of Object.entries(COLLABORATOR_STATIONS_3D)) {
      const ignore = cfg.ambient.pose === 'sit_type' ? chairIds : undefined;
      expect(
        pointIntersectsFurniture(cfg.ambient, 0.08, ignore),
        `Collaborator ${collabId} ambient station clips furniture`,
      ).toBe(false);
    }
  });

  it('builds all 10 articulated 3D human rigs with strict physiological joint limits across all poses', () => {
    const roles: HumanRoleKey[] = [
      'clara',
      'pm',
      'dev-lead',
      'qa-lead',
      'a11y',
      'perf',
      'sec',
      'dev-eng',
      'qa-eng',
      'ops',
    ];
    const poses = ['idle', 'walk', 'sit_type', 'present_discuss', 'patrol'] as const;

    for (const role of roles) {
      const rig = buildArticulatedHuman(`test-${role}`, 'permanent', role);
      for (const pose of poses) {
        const speed = pose === 'walk' ? 1.85 : 0;
        for (let step = 0; step < 12; step++) {
          updateArticulatedHumanPose(rig, pose, speed, step * 0.12, 0.05, false, role === 'clara');
        }
        // Strict physiological joint clamp assertions (zero inversion / distortion)
        expect(rig.leftKnee.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.kneePitchMin - 1e-6);
        expect(rig.leftKnee.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.kneePitchMax + 1e-6);
        expect(rig.rightKnee.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.kneePitchMin - 1e-6);
        expect(rig.rightKnee.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.kneePitchMax + 1e-6);
        expect(rig.leftElbow.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.elbowPitchMin - 1e-6);
        expect(rig.leftElbow.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.elbowPitchMax + 1e-6);
        expect(rig.rightElbow.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.elbowPitchMin - 1e-6);
        expect(rig.rightElbow.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.elbowPitchMax + 1e-6);
        expect(Number.isFinite(rig.pelvis.position.y)).toBe(true);
        expect(rig.pelvis.position.y).toBeGreaterThan(0.45);
      }
      rig.dispose();
    }
  });

  it('maintains >= 1.3m clearance between all simultaneous role stations and Clara patrol targets', () => {
    const stages: WorkflowStageId[] = [
      'intake_translate',
      'pm_analysis',
      'dev_dispatch',
      'pr_review',
      'qa_ci',
      'gate_audit',
      'deploy_release',
    ];
    const loopIds = Object.keys(PERMANENT_STATIONS_3D);

    // Check every pair of permanent roles in every workflow stage
    for (const stage of stages) {
      for (let i = 0; i < loopIds.length; i++) {
        for (let j = i + 1; j < loopIds.length; j++) {
          const a = PERMANENT_STATIONS_3D[loopIds[i]][stage];
          const b = PERMANENT_STATIONS_3D[loopIds[j]][stage];
          const dist = Math.hypot(a.x - b.x, a.z - b.z);
          expect(
            dist,
            `Stage "${stage}": "${loopIds[i]}" and "${loopIds[j]}" are only ${dist.toFixed(2)}m apart`,
          ).toBeGreaterThanOrEqual(1.3);
        }
      }
    }

    // Check every Clara patrol target against every non-Clara permanent station across all stages
    for (const [patrolTargetId, claraPt] of Object.entries(CLARA_PATROL_3D)) {
      for (const stage of stages) {
        for (const loopId of loopIds) {
          if (loopId === 'nOMWV1Hacco') continue;
          const other = PERMANENT_STATIONS_3D[loopId][stage];
          const dist = Math.hypot(claraPt.x - other.x, claraPt.z - other.z);
          expect(
            dist,
            `Clara patrol "${patrolTargetId}" vs "${loopId}" in "${stage}" is only ${dist.toFixed(2)}m`,
          ).toBeGreaterThanOrEqual(1.3);
        }
      }
    }
  });

  it('builds all 8 architectural studio zones with dynamic arcs, camera presets, and safe jsdom WebGL detection', () => {
    expect(CAMERA_PRESETS).toHaveLength(4);
    expect(isWebGLAvailable()).toBe(false);

    const textures = createOfficeScreenTextures({
      stage: 'dev_dispatch',
      stageLabel: '研发派发',
      requirementId: 'SL-408',
      prNumber: 14,
      ciLabel: 'CI PASS',
      ciTone: 'emerald',
      tick: 0,
    });
    const built = buildOfficeScene(textures);
    expect(built.root.children.length).toBeGreaterThanOrEqual(8);

    built.updateHandoffArc(
      new THREE.Vector3(-2, 1.4, -2),
      new THREE.Vector3(2, 1.4, 1),
      0x22d3ee,
    );
    built.updateClaraTether(
      new THREE.Vector3(0, 1.3, 0),
      new THREE.Vector3(3, 1.3, 2),
    );
    built.updateAmbient(1.5, true, true);

    built.dispose();
    textures.dispose();
  });
});
