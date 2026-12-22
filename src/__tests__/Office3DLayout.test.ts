import { describe, expect, it } from 'vitest';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  buildArticulatedHuman,
  JOINT_LIMITS,
  updateArticulatedHumanPose,
} from '../three/humanCharacterBuilder';
import {
  CLARA_PATROL_3D,
  COLLABORATOR_STATIONS_3D,
  computeCorridorPath,
  CORRIDOR_NODES,
  FURNITURE_AABBS,
  PERMANENT_STATIONS_3D,
  pointIntersectsFurniture,
} from '../three/officeLayout';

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
});
