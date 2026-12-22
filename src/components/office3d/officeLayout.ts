import type { HumanRoleKey } from '../HumanCharacter3D';
import type { WorkflowStageId } from '../../types/workflow';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CharacterPoseTarget {
  position: Vec3;
  yaw: number;
  seated?: boolean;
  gesturing?: boolean;
}

/** Studio floor dimensions in world units (meters-like scale) */
export const STUDIO_WIDTH = 22;
export const STUDIO_DEPTH = 14;
export const STUDIO_WALL_HEIGHT = 4.9;

/** Default isometric/2.5D studio camera pose matching reference composition */
export const DEFAULT_CAMERA_POSITION: Vec3 = { x: -13.6, y: 12.2, z: 15.6 };
export const DEFAULT_CAMERA_TARGET: Vec3 = { x: 0.4, y: 1.0, z: 0.1 };
export const DEFAULT_CAMERA_FOV = 34;

/** OrbitControls safety constraints so camera never clips under floor or behind L-shaped back walls */
export const CAMERA_CONSTRAINTS = {
  minPolarAngle: 0.32,
  maxPolarAngle: Math.PI / 2 - 0.14,
  minAzimuthAngle: -Math.PI * 0.46,
  maxAzimuthAngle: Math.PI * 0.14,
  minDistance: 10.5,
  maxDistance: 34,
};

/**
 * 3D world positions for each permanent Loop across the 7 workflow stages.
 * Coordinates keep characters cleanly on open corridors, seated on chairs,
 * or standing in front of their stations without clipping furniture or glass walls.
 */
export const PERMANENT_STAGE_POSES_3D: Record<
  string,
  Record<WorkflowStageId, CharacterPoseTarget>
> = {
  // Clara — Personal Secretary & Master Coordinator
  nOMWV1Hacco: {
    intake_translate: { position: { x: -1.4, y: 0, z: -2.0 }, yaw: -1.2 },
    pm_analysis: { position: { x: 1.9, y: 0, z: -1.6 }, yaw: 0.8 },
    dev_dispatch: { position: { x: -1.5, y: 0, z: 0.9 }, yaw: -1.5 },
    pr_review: { position: { x: 0.2, y: 0, z: 1.5 }, yaw: -0.9 },
    qa_ci: { position: { x: -0.6, y: 0, z: 2.5 }, yaw: -1.3 },
    gate_audit: { position: { x: 3.4, y: 0, z: 3.5 }, yaw: 0.7 },
    deploy_release: { position: { x: 2.4, y: 0, z: 1.5 }, yaw: 0.4 },
  },
  // Product Manager — Top-Left Product Command Screen & Conference Room
  yEfP99g5IZw: {
    intake_translate: {
      position: { x: -5.4, y: 0, z: -4.5 },
      yaw: 0.35,
      gesturing: true,
    },
    pm_analysis: {
      position: { x: 3.4, y: 0, z: -4.0 },
      yaw: 0.1,
      gesturing: true,
    },
    dev_dispatch: {
      position: { x: -5.4, y: 0, z: -4.5 },
      yaw: 0.35,
      gesturing: true,
    },
    pr_review: {
      position: { x: -5.4, y: 0, z: -4.5 },
      yaw: 0.35,
      gesturing: true,
    },
    qa_ci: {
      position: { x: -5.4, y: 0, z: -4.5 },
      yaw: 0.35,
      gesturing: true,
    },
    gate_audit: {
      position: { x: -5.2, y: 0, z: -4.3 },
      yaw: 0.45,
      gesturing: true,
    },
    deploy_release: {
      position: { x: 3.1, y: 0, z: -4.0 },
      yaw: 0.2,
      gesturing: true,
    },
  },
  // Dev Lead — Aisle between Command Screen & Dev/QA Island
  bJ12_be9kYk: {
    intake_translate: { position: { x: -2.4, y: 0, z: -2.3 }, yaw: 0.3 },
    pm_analysis: { position: { x: 1.5, y: 0, z: -2.6 }, yaw: 1.3 },
    dev_dispatch: { position: { x: -2.0, y: 0, z: -0.9 }, yaw: -1.1 },
    pr_review: { position: { x: -2.1, y: 0, z: -1.3 }, yaw: -0.7 },
    qa_ci: { position: { x: -1.8, y: 0, z: 0.2 }, yaw: -1.2 },
    gate_audit: { position: { x: -2.4, y: 0, z: -2.2 }, yaw: 0.4 },
    deploy_release: { position: { x: 7.4, y: 0, z: -1.4 }, yaw: 1.1 },
  },
  // QA Lead — Front-Center / Dev-QA Island Inspection Aisle (yellow hard-hat & clipboard)
  KLtMgzvhtP8: {
    intake_translate: { position: { x: -1.1, y: 0, z: 3.3 }, yaw: -0.7 },
    pm_analysis: { position: { x: -0.8, y: 0, z: 2.2 }, yaw: -0.4 },
    dev_dispatch: { position: { x: -1.2, y: 0, z: 2.6 }, yaw: -1.1 },
    pr_review: { position: { x: -1.1, y: 0, z: 3.1 }, yaw: -0.9 },
    qa_ci: { position: { x: -1.3, y: 0, z: 2.3 }, yaw: -1.2 },
    gate_audit: { position: { x: -0.4, y: 0, z: 3.5 }, yaw: 0.5 },
    deploy_release: { position: { x: -1.0, y: 0, z: 3.2 }, yaw: -0.6 },
  },
  // Web Accessibility Specialist — Front-Center Accessibility Audit Station (seated)
  Up1trh_F8Hw: {
    intake_translate: {
      position: { x: 1.28, y: 0, z: 5.51 },
      yaw: Math.PI - 0.35,
      seated: true,
    },
    pm_analysis: {
      position: { x: 1.28, y: 0, z: 5.51 },
      yaw: Math.PI - 0.35,
      seated: true,
    },
    dev_dispatch: {
      position: { x: 1.28, y: 0, z: 5.51 },
      yaw: Math.PI - 0.35,
      seated: true,
    },
    pr_review: {
      position: { x: 1.28, y: 0, z: 5.51 },
      yaw: Math.PI - 0.35,
      seated: true,
    },
    qa_ci: {
      position: { x: 1.28, y: 0, z: 5.51 },
      yaw: Math.PI - 0.35,
      seated: true,
    },
    gate_audit: {
      position: { x: 1.28, y: 0, z: 5.51 },
      yaw: Math.PI - 0.35,
      seated: true,
    },
    deploy_release: {
      position: { x: 1.28, y: 0, z: 5.51 },
      yaw: Math.PI - 0.35,
      seated: true,
    },
  },
  // Performance Engineer — Mid-Right Performance Telemetry Wall
  '6q03Q_Kh-H4': {
    intake_translate: {
      position: { x: 6.1, y: 0, z: 2.35 },
      yaw: Math.PI,
      gesturing: true,
    },
    pm_analysis: {
      position: { x: 6.1, y: 0, z: 2.35 },
      yaw: Math.PI,
      gesturing: true,
    },
    dev_dispatch: {
      position: { x: 6.1, y: 0, z: 2.35 },
      yaw: Math.PI,
      gesturing: true,
    },
    pr_review: {
      position: { x: 6.1, y: 0, z: 2.35 },
      yaw: Math.PI,
      gesturing: true,
    },
    qa_ci: {
      position: { x: 6.1, y: 0, z: 2.35 },
      yaw: Math.PI,
      gesturing: true,
    },
    gate_audit: {
      position: { x: 5.8, y: 0, z: 2.55 },
      yaw: Math.PI - 0.25,
      gesturing: true,
    },
    deploy_release: {
      position: { x: 6.1, y: 0, z: 2.35 },
      yaw: Math.PI,
      gesturing: true,
    },
  },
  // Security Engineer — Right Glass Entry Security Station
  Z5RnqIOqgY4: {
    intake_translate: { position: { x: 9.5, y: 0, z: 3.4 }, yaw: -0.45 },
    pm_analysis: { position: { x: 9.5, y: 0, z: 3.4 }, yaw: -0.45 },
    dev_dispatch: { position: { x: 9.5, y: 0, z: 3.4 }, yaw: -0.45 },
    pr_review: { position: { x: 9.5, y: 0, z: 3.4 }, yaw: -0.45 },
    qa_ci: { position: { x: 9.5, y: 0, z: 3.4 }, yaw: -0.45 },
    gate_audit: { position: { x: 8.6, y: 0, z: 3.8 }, yaw: -0.8 },
    deploy_release: { position: { x: 9.5, y: 0, z: 3.4 }, yaw: -0.45 },
  },
};

/** 3D patrol waypoints for Clara along open studio corridors */
export const CLARA_PATROL_3D: Record<string, CharacterPoseTarget> = {
  yEfP99g5IZw: { position: { x: -3.2, y: 0, z: -3.1 }, yaw: -0.8 },
  bJ12_be9kYk: { position: { x: -0.6, y: 0, z: -1.1 }, yaw: -1.3 },
  KLtMgzvhtP8: { position: { x: 0.4, y: 0, z: 2.2 }, yaw: -1.1 },
  Up1trh_F8Hw: { position: { x: 2.6, y: 0, z: 4.1 }, yaw: -2.1 },
  '6q03Q_Kh-H4': { position: { x: 4.6, y: 0, z: 3.1 }, yaw: 1.1 },
  Z5RnqIOqgY4: { position: { x: 7.7, y: 0, z: 3.4 }, yaw: 1.4 },
};

/** Ambient stroll waypoints for Dev Lead & QA Lead in 3D open aisles */
export const AMBIENT_STROLL_3D: Partial<
  Record<string, CharacterPoseTarget[]>
> = {
  bJ12_be9kYk: [
    { position: { x: -2.4, y: 0, z: -2.3 }, yaw: 0.25 },
    { position: { x: -1.5, y: 0, z: -0.7 }, yaw: -0.9 },
    { position: { x: -2.1, y: 0, z: -1.6 }, yaw: -0.35 },
  ],
  KLtMgzvhtP8: [
    { position: { x: -1.1, y: 0, z: 3.3 }, yaw: -0.7 },
    { position: { x: -1.5, y: 0, z: 2.2 }, yaw: -1.3 },
    { position: { x: -0.7, y: 0, z: 2.9 }, yaw: -0.5 },
  ],
};

/** 3D station poses for the 3 execution specialists (Dev Eng, QA Eng, Ops Eng) */
export const TEMP_COLLABORATOR_POSES_3D: Record<
  string,
  {
    roleKey: HumanRoleKey;
    station: CharacterPoseTarget;
    entrance: CharacterPoseTarget;
  }
> = {
  'temp-dev-engineer': {
    roleKey: 'dev-eng',
    station: {
      position: { x: -6.8, y: 0, z: 2.72 },
      yaw: Math.PI,
      seated: true,
    },
    entrance: { position: { x: 8.4, y: 0, z: 2.5 }, yaw: -1.5 },
  },
  'temp-test-engineer': {
    roleKey: 'qa-eng',
    station: {
      position: { x: -3.8, y: 0, z: -0.32 },
      yaw: 0,
      seated: true,
    },
    entrance: { position: { x: 8.4, y: 0, z: 2.8 }, yaw: -1.5 },
  },
  'temp-ops-engineer': {
    roleKey: 'ops',
    station: {
      position: { x: 8.75, y: 0, z: -3.1 },
      yaw: Math.PI / 2,
      gesturing: true,
    },
    entrance: { position: { x: 8.6, y: 0, z: 2.3 }, yaw: -0.2 },
  },
};

/** 3D coordinates for workflow handoff arcs */
export const STAGE_HANDOFF_ARCS_3D: Partial<
  Record<
    WorkflowStageId,
    {
      from: Vec3;
      to: Vec3;
      color: number;
    }
  >
> = {
  intake_translate: {
    from: { x: -1.4, y: 1.35, z: -2.0 },
    to: { x: -4.8, y: 1.5, z: -4.5 },
    color: 0x22d3ee,
  },
  pm_analysis: {
    from: { x: 3.4, y: 1.4, z: -4.0 },
    to: { x: 1.5, y: 1.4, z: -2.6 },
    color: 0xa78bfa,
  },
  pr_review: {
    from: { x: -2.1, y: 1.4, z: -1.3 },
    to: { x: -1.1, y: 1.4, z: 3.1 },
    color: 0x22d3ee,
  },
  qa_ci: {
    from: { x: -3.8, y: 1.3, z: -0.3 },
    to: { x: -1.3, y: 1.4, z: 2.3 },
    color: 0x34d399,
  },
  deploy_release: {
    from: { x: 8.75, y: 1.5, z: -3.1 },
    to: { x: 2.4, y: 1.4, z: 1.5 },
    color: 0x34d399,
  },
};

/**
 * Computes a clean intermediate corridor waypoint when a character moves between
 * opposite sides of the studio so they route around desks and glass walls.
 */
export function buildCorridorWaypoints(from: Vec3, to: Vec3): Vec3[] {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 2.2) {
    return [to];
  }

  // If crossing through the conference room footprint (x in [0.4, 6.6], z in [-5.8, 0.5])
  const crossesConference =
    ((from.x < 0.6 && to.x > 6.2) || (from.x > 6.2 && to.x < 0.6)) &&
    (from.z < 1.0 || to.z < 1.0);

  if (crossesConference) {
    return [
      { x: 0.2, y: 0, z: 2.2 },
      { x: 5.0, y: 0, z: 2.6 },
      to,
    ];
  }

  // If crossing through the dev/qa workstation island (x in [-8.4, -2.0], z in [-0.8, 3.4])
  const crossesIsland =
    ((from.z < -1.0 && to.z > 2.5) || (from.z > 2.5 && to.z < -1.0)) &&
    from.x < -1.5 &&
    to.x < -1.5;

  if (crossesIsland) {
    return [{ x: -1.1, y: 0, z: (from.z + to.z) * 0.5 }, to];
  }

  return [to];
}
