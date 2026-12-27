import type { WorkflowStageId } from '../types/workflow';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface Vec2XZ {
  x: number;
  z: number;
}

export interface Box2DAABB {
  id: string;
  zone: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type CharacterPoseType =
  | 'idle'
  | 'walk'
  | 'sit_type'
  | 'present_discuss'
  | 'patrol'
  | 'chat_talk'
  | 'chat_listen'
  | 'stretch'
  | 'sip_coffee'
  | 'celebrate';

export interface CharacterStation3D {
  x: number;
  z: number;
  /** Facing angle in radians around Y axis (0 = +Z toward viewer, Math.PI = -Z toward back wall, Math.PI/2 = +X right, -Math.PI/2 = -X left) */
  facingY: number;
  pose: CharacterPoseType;
  /** True when the character sits in a chair or sofa at this station (including seated lounge chatting) */
  isSeated?: boolean;
}

/**
 * Returns true when a station places the character in a seated chair/sofa posture.
 */
export function isStationSeated(
  station: Pick<CharacterStation3D, 'pose' | 'isSeated'>,
): boolean {
  return Boolean(station.isSeated) || station.pose === 'sit_type';
}

/** World-space top Y (meters) of ergonomic workstation desk chair cushions (`seat.position.y = 0.45`, height `0.06`). */
export const OFFICE_CHAIR_SEAT_Y = 0.48;
/** World-space top Y (meters) of the GLB lounge velvet sofa cushion (`maxHeight = 0.86`). */
export const LOUNGE_SOFA_SEAT_Y = 0.48;
/** World-space top Y (meters) of the procedural fallback lounge sofa cushion (`sofaBase` height `0.46`). */
export const PROCEDURAL_SOFA_SEAT_Y = 0.46;
/** World-space top Y (meters) of the GLB SheenChair lounge accent chair cushion (`targetHeight = 0.86`). */
export const LOUNGE_ACCENT_CHAIR_SEAT_Y = 0.45;
/** World-space top Y (meters) of the GLB SheenChair meeting room chair cushions (`targetHeight = 0.86`). */
export const MEETING_CHAIR_SEAT_Y = 0.45;

/**
 * Returns true when `(x, z)` lies on the left lounge velvet sofa or lounge accent chair
 * (non-workstation seats with no desk/keyboard, where seated idle/listening uses a relaxed
 * resting posture instead of desk-typing hand motion).
 */
export function isLoungeSeatPosition(pt: Vec2XZ): boolean {
  if (
    LOUNGE_CHAIR_AABB &&
    pt.x >= LOUNGE_CHAIR_AABB.minX - 0.15 &&
    pt.x <= LOUNGE_CHAIR_AABB.maxX + 0.15 &&
    pt.z >= LOUNGE_CHAIR_AABB.minZ - 0.15 &&
    pt.z <= LOUNGE_CHAIR_AABB.maxZ + 0.15
  ) {
    return true;
  }
  if (
    LOUNGE_SOFA_AABB &&
    pt.x >= LOUNGE_SOFA_AABB.minX &&
    pt.x <= LOUNGE_SOFA_AABB.maxX &&
    pt.z >= LOUNGE_SOFA_AABB.minZ &&
    pt.z <= LOUNGE_SOFA_AABB.maxZ
  ) {
    return true;
  }
  return false;
}

/**
 * Resolves the world-space seat cushion top Y (meters) for a seated character at `(x, z)`
 * so both GLB and procedural rigs rest cleanly on every desk chair, sofa, lounge accent chair,
 * and meeting room chair without floating or excessive sinking.
 */
export function resolveSeatSurfaceY(pt: Vec2XZ, glbFurnitureLoaded = true): number {
  if (
    LOUNGE_CHAIR_AABB &&
    pt.x >= LOUNGE_CHAIR_AABB.minX - 0.15 &&
    pt.x <= LOUNGE_CHAIR_AABB.maxX + 0.15 &&
    pt.z >= LOUNGE_CHAIR_AABB.minZ - 0.15 &&
    pt.z <= LOUNGE_CHAIR_AABB.maxZ + 0.15
  ) {
    return glbFurnitureLoaded ? LOUNGE_ACCENT_CHAIR_SEAT_Y : OFFICE_CHAIR_SEAT_Y;
  }
  if (
    LOUNGE_SOFA_AABB &&
    pt.x >= LOUNGE_SOFA_AABB.minX &&
    pt.x <= LOUNGE_SOFA_AABB.maxX &&
    pt.z >= LOUNGE_SOFA_AABB.minZ &&
    pt.z <= LOUNGE_SOFA_AABB.maxZ
  ) {
    return glbFurnitureLoaded ? LOUNGE_SOFA_SEAT_Y : PROCEDURAL_SOFA_SEAT_Y;
  }
  if (pt.x >= 0.3 && pt.x <= 2.7 && pt.z >= -4.45 && pt.z <= -1.55) {
    return glbFurnitureLoaded ? MEETING_CHAIR_SEAT_Y : OFFICE_CHAIR_SEAT_Y;
  }
  return OFFICE_CHAIR_SEAT_Y;
}

export interface CameraPreset {
  id: 'overview' | 'desks' | 'meeting' | 'gates';
  label: string;
  position: Vec3Tuple;
  target: Vec3Tuple;
}

/**
 * Office architectural dimensions (meters):
 * X ∈ [-11, 11] (22m wide), Z ∈ [-6.5, 6.5] (13m deep), Floor at y = 0.
 */
export const OFFICE_BOUNDS = {
  width: 22,
  depth: 13,
  halfW: 11,
  halfD: 6.5,
  wallHeight: 3.8,
} as const;

/**
 * Camera presets carefully framed for 1440x900 desktop & 390x844 mobile.
 * Default isometric overview matches the studio architectural diorama framing.
 */
export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'overview',
    label: '全景视角',
    position: { x: -6.4, y: 10.9, z: 15.2 },
    target: { x: 0.25, y: 0.85, z: -0.15 },
  },
  {
    id: 'desks',
    label: '研发工位岛',
    position: { x: -7.8, y: 5.8, z: 9.6 },
    target: { x: -3.6, y: 0.9, z: 3.1 },
  },
  {
    id: 'meeting',
    label: '玻璃会议室',
    position: { x: -2.6, y: 5.8, z: 6.2 },
    target: { x: 1.4, y: 1.1, z: -2.8 },
  },
  {
    id: 'gates',
    label: '门禁与机房',
    position: { x: 9.2, y: 6.8, z: 9.4 },
    target: { x: 6.8, y: 1.1, z: -0.6 },
  },
];

/**
 * Computes a clean, unobstructed 3/4 isometric close-up camera position and target
 * focused on a character's live world position `(x, z)`.
 * Keeps camera safely inside studio viewing bounds and shifts target gently on desktop
 * so the focused character sits comfortably clear of the right-hand detail drawer.
 */
export function computeCharacterFocusCamera(
  station: { x: number; z: number; facingY?: number },
  aspect = 16 / 9,
  wideDrawer = false,
): { position: Vec3Tuple; target: Vec3Tuple } {
  const isCompact = aspect < 1.05;
  // Subtle right shift of OrbitControls target places the character slightly left-of-center
  // on desktop so the right-hand frosted detail drawer never obscures them.
  const drawerShiftX = isCompact ? 0 : wideDrawer ? 1.35 : 0.65;
  const target: Vec3Tuple = {
    x: Math.max(-9.8, Math.min(9.8, station.x + drawerShiftX)),
    y: 1.15,
    z: Math.max(-5.5, Math.min(5.5, station.z)),
  };

  // Choose horizontal camera offset biased toward the open front-center of the studio
  // so perimeter walls never occlude the view.
  const offsetX = station.x > 4.5 ? -2.8 : station.x < -5.5 ? 2.6 : -2.2;
  const distScale = isCompact ? 1.22 : 1.0;
  const offsetY = (isCompact ? 4.3 : 3.55) * distScale;
  const offsetZ = (station.z > 3.2 ? 4.4 : 4.85) * distScale;

  const position: Vec3Tuple = {
    x: Math.max(-10.2, Math.min(10.8, target.x + offsetX * distScale)),
    y: offsetY,
    z: Math.max(0.5, Math.min(13.5, target.z + offsetZ)),
  };

  return { position, target };
}

/**
 * Strict non-overlapping furniture & architectural obstacle AABBs.
 * Used both for scene construction verification (unit tested for zero overlap)
 * and to guarantee walking corridors never intersect solid geometry.
 */
export const FURNITURE_AABBS: Box2DAABB[] = [
  // Zone 1: Left Lounge & Whiteboard
  { id: 'lounge-sofa', zone: 'lounge', minX: -10.4, maxX: -8.8, minZ: -0.5, maxZ: 2.5 },
  { id: 'lounge-coffee-table', zone: 'lounge', minX: -8.35, maxX: -7.35, minZ: 0.5, maxZ: 1.5 },
  { id: 'lounge-chair', zone: 'lounge', minX: -7.04, maxX: -6.46, minZ: 0.64, maxZ: 1.36 },
  { id: 'lounge-planter', zone: 'lounge', minX: -7.2, maxX: -6.45, minZ: 2.0, maxZ: 3.6 },
  { id: 'lounge-tree-pot', zone: 'lounge', minX: -10.2, maxX: -9.3, minZ: 3.4, maxZ: 4.3 },

  // Zone 2: Upper-Left Product Data Wall & Credenza
  { id: 'product-wall-credenza', zone: 'command-wall', minX: -9.8, maxX: -3.4, minZ: -6.15, maxZ: -5.35 },

  // Zone 3: Mid-Left 4-Seat Dual-Monitor R&D / QA Workstation Island
  // Back-to-back desk block: X ∈ [-5.75, -1.65], Z ∈ [2.25, 4.05]
  { id: 'desk-island-core', zone: 'workstations', minX: -5.75, maxX: -1.65, minZ: 2.25, maxZ: 4.05 },
  // 4 chairs tucked ergonomically near desks with zero AABB overlap
  { id: 'chair-dev-eng', zone: 'workstations', minX: -5.1, maxX: -4.5, minZ: 4.1, maxZ: 4.66 },
  { id: 'chair-front-right', zone: 'workstations', minX: -3.0, maxX: -2.4, minZ: 4.1, maxZ: 4.66 },
  { id: 'chair-back-left', zone: 'workstations', minX: -5.1, maxX: -4.5, minZ: 1.64, maxZ: 2.2 },
  { id: 'chair-qa-eng', zone: 'workstations', minX: -3.0, maxX: -2.4, minZ: 1.64, maxZ: 2.2 },

  // Zone 4: Center Glass-and-Wood-Slat Partitioned Meeting Room
  // Table inside room: X ∈ [0.1, 2.9], Z ∈ [-3.7, -2.3]
  { id: 'meeting-table', zone: 'meeting', minX: 0.1, maxX: 2.9, minZ: -3.7, maxZ: -2.3 },
  // 6 conference chairs at cx ∈ [0.7, 1.5, 2.3], z ∈ [-4.05, -1.95] (matching officeSceneBuilder.ts)
  { id: 'meeting-chair-n1', zone: 'meeting', minX: 0.42, maxX: 0.98, minZ: -4.33, maxZ: -3.77 },
  { id: 'meeting-chair-n2', zone: 'meeting', minX: 1.22, maxX: 1.78, minZ: -4.33, maxZ: -3.77 },
  { id: 'meeting-chair-n3', zone: 'meeting', minX: 2.02, maxX: 2.58, minZ: -4.33, maxZ: -3.77 },
  { id: 'meeting-chair-s1', zone: 'meeting', minX: 0.42, maxX: 0.98, minZ: -2.23, maxZ: -1.67 },
  { id: 'meeting-chair-s2', zone: 'meeting', minX: 1.22, maxX: 1.78, minZ: -2.23, maxZ: -1.67 },
  { id: 'meeting-chair-s3', zone: 'meeting', minX: 2.02, maxX: 2.58, minZ: -2.23, maxZ: -1.67 },
  // Glass walls (with open entrance gap on front-left X ∈ [-1.2, 0.0], Z = -0.6)
  { id: 'meeting-wall-left', zone: 'meeting', minX: -1.65, maxX: -1.45, minZ: -5.8, maxZ: -0.6 },
  { id: 'meeting-wall-right', zone: 'meeting', minX: 4.25, maxX: 4.45, minZ: -5.8, maxZ: -0.6 },
  { id: 'meeting-wall-front-right', zone: 'meeting', minX: 0.2, maxX: 4.25, minZ: -0.7, maxZ: -0.5 },

  // Zone 5: Front-Center Web Accessibility Testing Workstation
  { id: 'a11y-desk', zone: 'a11y', minX: 1.05, maxX: 2.85, minZ: 3.35, maxZ: 4.25 },
  { id: 'a11y-chair', zone: 'a11y', minX: 1.65, maxX: 2.25, minZ: 4.3, maxZ: 4.86 },
  { id: 'a11y-plant', zone: 'a11y', minX: 3.1, maxX: 3.7, minZ: 3.6, maxZ: 4.2 },

  // Zone 5B: Dedicated Clara Executive Secretary Hub (L-shaped dark walnut executive desk + east return wing, >= 0.45m corridor clearance)
  { id: 'clara-desk', zone: 'workstations', minX: 0.85, maxX: 2.85, minZ: 1.53, maxZ: 2.37 },
  { id: 'clara-desk-wing', zone: 'workstations', minX: 2.86, maxX: 3.46, minZ: 0.95, maxZ: 2.37 },
  { id: 'clara-chair', zone: 'workstations', minX: 1.55, maxX: 2.15, minZ: 0.9, maxZ: 1.46 },

  // Zone 5C: Dedicated Artist Creative Studio Workstation (front-row aligned with a11y & reception, facing -Z, >= 0.45m corridor clearance)
  { id: 'artist-desk', zone: 'workstations', minX: 4.98, maxX: 6.72, minZ: 3.35, maxZ: 4.25 },
  { id: 'artist-chair', zone: 'workstations', minX: 5.55, maxX: 6.15, minZ: 4.3, maxZ: 4.86 },

  // Zone 6: Mid-Right Performance Monitoring Wall, Workstation Desk & Chair
  { id: 'perf-wall', zone: 'performance', minX: 4.9, maxX: 7.3, minZ: -2.15, maxZ: -1.75 },
  { id: 'perf-credenza', zone: 'performance', minX: 5.05, maxX: 7.15, minZ: -1.65, maxZ: -0.95 },
  { id: 'perf-chair', zone: 'performance', minX: 5.8, maxX: 6.4, minZ: -0.9, maxZ: -0.34 },

  // Zone 7: Right Server Room (3 Racks along back-right)
  { id: 'server-rack-1', zone: 'server-room', minX: 7.75, maxX: 8.55, minZ: -5.65, maxZ: -4.75 },
  { id: 'server-rack-2', zone: 'server-room', minX: 8.65, maxX: 9.45, minZ: -5.65, maxZ: -4.75 },
  { id: 'server-rack-3', zone: 'server-room', minX: 9.55, maxX: 10.35, minZ: -5.65, maxZ: -4.75 },

  // Zone 8: Entrance Reception & Security Checkpoint Counter + Chair (modern curved welcome counter south of doorway, never blocks entrance)
  { id: 'security-desk', zone: 'security', minX: 8.22, maxX: 9.88, minZ: 3.38, maxZ: 4.25 },
  { id: 'reception-chair', zone: 'security', minX: 8.75, maxX: 9.35, minZ: 4.3, maxZ: 4.86 },

  // Office Life Easter Egg Props (cleanly tucked along perimeter walls with zero corridor obstruction)
  { id: 'office-water-cooler', zone: 'pantry', minX: 10.25, maxX: 10.85, minZ: -0.85, maxZ: -0.25 },
  { id: 'office-snack-shelf', zone: 'pantry', minX: -3.05, maxX: -2.05, minZ: -6.25, maxZ: -5.55 },
  { id: 'office-plant-east-nook', zone: 'pantry', minX: 10.25, maxX: 10.85, minZ: -2.55, maxZ: -1.95 },
  { id: 'office-plant-sw-corner', zone: 'lounge', minX: -10.65, maxX: -10.05, minZ: 5.45, maxZ: 6.05 },
];

const LOUNGE_CHAIR_AABB = FURNITURE_AABBS.find((b) => b.id === 'lounge-chair');
const LOUNGE_SOFA_AABB = FURNITURE_AABBS.find((b) => b.id === 'lounge-sofa');

/**
 * Outer perimeter wall AABBs at X = ±11, Z = ±6.5 so pathfinding and steering
 * treat architectural perimeter walls uniformly alongside interior partitions and furniture.
 */
export const PERIMETER_WALL_AABBS: Box2DAABB[] = [
  { id: 'perimeter-wall-west', zone: 'perimeter', minX: -11.5, maxX: -11.0, minZ: -6.8, maxZ: 6.8 },
  { id: 'perimeter-wall-east', zone: 'perimeter', minX: 11.0, maxX: 11.5, minZ: -6.8, maxZ: 6.8 },
  { id: 'perimeter-wall-north', zone: 'perimeter', minX: -11.5, maxX: 11.5, minZ: -7.0, maxZ: -6.5 },
  { id: 'perimeter-wall-south', zone: 'perimeter', minX: -11.5, maxX: 11.5, minZ: 6.5, maxZ: 7.0 },
];

/**
 * Chair AABB IDs that may be ignored ONLY when a character is seated in or immediately
 * entering/exiting their own chair. Desks, walls, glass partitions, and perimeter walls
 * are NEVER ignored.
 */
export const CHAIR_AABB_IDS = new Set<string>([
  'lounge-sofa',
  'lounge-chair',
  'chair-dev-eng',
  'chair-front-right',
  'chair-back-left',
  'chair-qa-eng',
  'meeting-chair-n1',
  'meeting-chair-n2',
  'meeting-chair-n3',
  'meeting-chair-s1',
  'meeting-chair-s2',
  'meeting-chair-s3',
  'a11y-chair',
  'clara-chair',
  'artist-chair',
  'perf-chair',
  'reception-chair',
]);

/**
 * Unified list of all solid navigation obstacles:
 * - Meeting room glass partition walls (`meeting-wall-left`, `meeting-wall-right`, `meeting-wall-front-right`)
 * - Performance wall & credenza (`perf-wall`, `perf-credenza`)
 * - Every furniture / desk / counter AABB in `FURNITURE_AABBS`
 * - Outer perimeter walls (`PERIMETER_WALL_AABBS`)
 */
export const NAVIGATION_OBSTACLES: Box2DAABB[] = [
  ...FURNITURE_AABBS,
  ...PERIMETER_WALL_AABBS,
];

/**
 * Open-corridor waypoint graph for collision-free walking across all 8 zones.
 * Every node and every edge lies strictly outside all walls, glass partitions,
 * and FURNITURE_AABBS with safe corridor clearance.
 */
export interface CorridorNode {
  id: string;
  x: number;
  z: number;
}

export const CORRIDOR_NODES: CorridorNode[] = [
  { id: 'n_pm', x: -6.2, z: -2.6 },
  { id: 'n_lounge_north', x: -7.8, z: -0.4 },
  { id: 'n_lounge_south', x: -8.15, z: 2.35 },
  { id: 'n_south_west', x: -8.15, z: 5.55 },
  { id: 'n_south_mid', x: -3.6, z: 5.55 },
  { id: 'n_nw_aisle', x: -6.2, z: 0.35 },
  { id: 'n_dev_aisle', x: -3.6, z: 0.35 },
  { id: 'n_center_west', x: -0.65, z: 0.35 },
  { id: 'n_meeting_door', x: -0.65, z: -1.45 },
  { id: 'n_meeting_inner', x: -0.55, z: -3.0 },
  { id: 'n_meeting_north', x: -0.55, z: -4.0 },
  { id: 'n_meeting_south', x: 1.5, z: -1.4 },
  { id: 'n_center_south', x: -0.65, z: 2.86 },
  { id: 'n_qa_aisle', x: -0.65, z: 5.35 },
  { id: 'n_a11y_front', x: 0.45, z: 5.35 },
  { id: 'n_a11y_south', x: 1.95, z: 5.35 },
  { id: 'n_a11y_se', x: 4.15, z: 5.35 },
  { id: 'n_center_hub', x: 1.85, z: 0.35 },
  { id: 'n_center_east', x: 4.15, z: 0.35 },
  { id: 'n_a11y_east', x: 4.15, z: 2.86 },
  { id: 'n_perf_front', x: 6.1, z: 0.55 },
  { id: 'n_east_hub', x: 7.45, z: 0.55 },
  { id: 'n_server_aisle', x: 8.8, z: -2.6 },
  { id: 'n_server_entry', x: 7.75, z: -1.2 },
  { id: 'n_sec_front', x: 7.75, z: 2.35 },
  { id: 'n_sec_door', x: 9.4, z: 2.35 },
  { id: 'n_sec_south', x: 7.55, z: 5.15 },
];

export const CORRIDOR_EDGES: [string, string][] = [
  ['n_pm', 'n_nw_aisle'],
  ['n_pm', 'n_lounge_north'],
  ['n_lounge_north', 'n_nw_aisle'],
  ['n_lounge_south', 'n_south_west'],
  ['n_south_west', 'n_south_mid'],
  ['n_south_mid', 'n_qa_aisle'],
  ['n_nw_aisle', 'n_dev_aisle'],
  ['n_dev_aisle', 'n_center_west'],
  ['n_center_west', 'n_meeting_door'],
  ['n_meeting_door', 'n_meeting_inner'],
  ['n_meeting_inner', 'n_meeting_north'],
  ['n_meeting_door', 'n_meeting_south'],
  ['n_center_west', 'n_center_south'],
  ['n_center_south', 'n_qa_aisle'],
  ['n_center_south', 'n_a11y_east'],
  ['n_qa_aisle', 'n_a11y_front'],
  ['n_a11y_front', 'n_a11y_south'],
  ['n_a11y_south', 'n_a11y_se'],
  ['n_a11y_east', 'n_a11y_se'],
  ['n_a11y_se', 'n_sec_south'],
  ['n_center_west', 'n_center_hub'],
  ['n_center_hub', 'n_center_east'],
  ['n_center_east', 'n_a11y_east'],
  ['n_center_east', 'n_perf_front'],
  ['n_perf_front', 'n_east_hub'],
  ['n_east_hub', 'n_server_entry'],
  ['n_server_entry', 'n_server_aisle'],
  ['n_east_hub', 'n_sec_front'],
  ['n_sec_front', 'n_sec_door'],
  ['n_sec_front', 'n_sec_south'],
];

const NODE_MAP = new Map<string, CorridorNode>(
  CORRIDOR_NODES.map((node) => [node.id, node]),
);

const ADJACENCY = new Map<string, Array<{ id: string; cost: number }>>();
for (const node of CORRIDOR_NODES) {
  ADJACENCY.set(node.id, []);
}
for (const [a, b] of CORRIDOR_EDGES) {
  const na = NODE_MAP.get(a);
  const nb = NODE_MAP.get(b);
  if (!na || !nb) continue;
  const cost = Math.hypot(na.x - nb.x, na.z - nb.z);
  ADJACENCY.get(a)?.push({ id: b, cost });
  ADJACENCY.get(b)?.push({ id: a, cost });
}

function distSq(a: Vec2XZ, b: Vec2XZ): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

/**
 * Exact 2D slab intersection test between line segment `a -> b` and an AABB expanded by `margin`.
 */
export function segmentIntersectsAABB(
  a: Vec2XZ,
  b: Vec2XZ,
  box: Pick<Box2DAABB, 'minX' | 'maxX' | 'minZ' | 'maxZ'>,
  margin = 0,
): boolean {
  const minX = box.minX - margin;
  const maxX = box.maxX + margin;
  const minZ = box.minZ - margin;
  const maxZ = box.maxZ + margin;

  const dx = b.x - a.x;
  const dz = b.z - a.z;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-9) {
    if (a.x < minX || a.x > maxX) return false;
  } else {
    const invDx = 1 / dx;
    let t1 = (minX - a.x) * invDx;
    let t2 = (maxX - a.x) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-9) {
    if (a.z < minZ || a.z > maxZ) return false;
  } else {
    const invDz = 1 / dz;
    let t1 = (minZ - a.z) * invDz;
    let t2 = (maxZ - a.z) * invDz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMax >= 0 && tMin <= 1;
}

/**
 * Interior wall & glass partition AABBs that block visual/conversational line-of-sight
 * between characters in adjacent rooms or corridors (meeting room glass walls & perf wall).
 */
export const PARTITION_WALL_AABBS: readonly Box2DAABB[] = FURNITURE_AABBS.filter(
  (b) =>
    b.id === 'meeting-wall-left' ||
    b.id === 'meeting-wall-right' ||
    b.id === 'meeting-wall-front-right' ||
    b.id === 'perf-wall',
);

/**
 * Zero-allocation 2D slab intersection test between segment `(ax, az) -> (bx, bz)` and
 * any interior wall or glass partition in `PARTITION_WALL_AABBS`.
 */
export function isLineOfSightBlockedByPartition(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  margin = 0,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;

  for (let i = 0; i < PARTITION_WALL_AABBS.length; i++) {
    const box = PARTITION_WALL_AABBS[i];
    const minX = box.minX - margin;
    const maxX = box.maxX + margin;
    const minZ = box.minZ - margin;
    const maxZ = box.maxZ + margin;

    let tMin = 0;
    let tMax = 1;

    if (Math.abs(dx) < 1e-9) {
      if (ax < minX || ax > maxX) continue;
    } else {
      const invDx = 1 / dx;
      let t1 = (minX - ax) * invDx;
      let t2 = (maxX - ax) * invDx;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (Math.abs(dz) < 1e-9) {
      if (az < minZ || az > maxZ) continue;
    } else {
      const invDz = 1 / dz;
      let t1 = (minZ - az) * invDz;
      let t2 = (maxZ - az) * invDz;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (tMax >= 0 && tMin <= 1) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether segment `a -> b` intersects any wall, glass partition, perimeter wall,
 * or furniture AABB (expanded by `margin`).
 */
export function segmentIntersectsObstacles(
  a: Vec2XZ,
  b: Vec2XZ,
  margin = 0.16,
  ignoreIds?: Set<string>,
): boolean {
  for (const box of NAVIGATION_OBSTACLES) {
    if (ignoreIds?.has(box.id)) continue;
    if (segmentIntersectsAABB(a, b, box, margin)) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves any point that overlaps a wall, perimeter boundary, or furniture AABB
 * by pushing it to the nearest safe boundary outside all non-ignored obstacles.
 */
export function clampPointOutsideObstacles(
  pt: Vec2XZ,
  margin = 0.18,
  ignoreIds?: Set<string>,
): Vec2XZ {
  let x = Math.max(-OFFICE_BOUNDS.halfW + Math.max(0.35, margin), Math.min(OFFICE_BOUNDS.halfW - Math.max(0.35, margin), pt.x));
  let z = Math.max(-OFFICE_BOUNDS.halfD + Math.max(0.35, margin), Math.min(OFFICE_BOUNDS.halfD - Math.max(0.35, margin), pt.z));

  for (let pass = 0; pass < 3; pass++) {
    let pushed = false;
    for (const box of FURNITURE_AABBS) {
      if (ignoreIds?.has(box.id)) continue;
      const minX = box.minX - margin;
      const maxX = box.maxX + margin;
      const minZ = box.minZ - margin;
      const maxZ = box.maxZ + margin;
      if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
        const dLeft = x - minX;
        const dRight = maxX - x;
        const dNorth = z - minZ;
        const dSouth = maxZ - z;
        const minD = Math.min(dLeft, dRight, dNorth, dSouth);
        if (minD === dLeft) x = minX - 1e-3;
        else if (minD === dRight) x = maxX + 1e-3;
        else if (minD === dNorth) z = minZ - 1e-3;
        else z = maxZ + 1e-3;
        pushed = true;
      }
    }
    if (!pushed) break;
  }

  const minXBound = -OFFICE_BOUNDS.halfW + Math.max(0.35, margin);
  const maxXBound = OFFICE_BOUNDS.halfW - Math.max(0.35, margin);
  const minZBound = -OFFICE_BOUNDS.halfD + Math.max(0.35, margin);
  const maxZBound = OFFICE_BOUNDS.halfD - Math.max(0.35, margin);

  const clampedPt = {
    x: Math.max(minXBound, Math.min(maxXBound, x)),
    z: Math.max(minZBound, Math.min(maxZBound, z)),
  };

  if (!pointIntersectsFurniture(clampedPt, margin, ignoreIds)) {
    return clampedPt;
  }

  // When two adjacent obstacles have overlapping margin bands, search concentric rings
  // around the input point for the closest strictly obstacle-free position.
  const searchRadii = [0.2, 0.4, 0.65, 0.95, 1.3];
  const angleSteps = 16;
  for (let rIdx = 0; rIdx < searchRadii.length; rIdx++) {
    const r = searchRadii[rIdx];
    for (let k = 0; k < angleSteps; k++) {
      const angle = (k / angleSteps) * Math.PI * 2;
      const cand = {
        x: Math.max(minXBound, Math.min(maxXBound, pt.x + Math.cos(angle) * r)),
        z: Math.max(minZBound, Math.min(maxZBound, pt.z + Math.sin(angle) * r)),
      };
      if (!pointIntersectsFurniture(cand, margin, ignoreIds)) {
        return cand;
      }
    }
  }

  return clampedPt;
}

/**
 * Computes the signed Chebyshev (L-infinity) clearance from `pt` to the nearest non-ignored obstacle AABB,
 * matching the exact expanded-AABB contract of `pointIntersectsFurniture` and `segmentIntersectsAABB`.
 * Positive outside obstacles, zero on the boundary, negative inside an obstacle AABB.
 */
export function minDistanceToObstacles(
  pt: Vec2XZ,
  ignoreIds?: Set<string>,
): number {
  let minClearance = Infinity;
  for (let i = 0; i < NAVIGATION_OBSTACLES.length; i++) {
    const box = NAVIGATION_OBSTACLES[i];
    if (ignoreIds?.has(box.id)) continue;
    const dx = pt.x < box.minX ? box.minX - pt.x : pt.x > box.maxX ? pt.x - box.maxX : 0;
    const dz = pt.z < box.minZ ? box.minZ - pt.z : pt.z > box.maxZ ? pt.z - box.maxZ : 0;
    let dist: number;
    if (dx > 0 || dz > 0) {
      dist = Math.max(dx, dz);
    } else {
      // Inside box: negative distance to nearest face
      dist = -Math.min(pt.x - box.minX, box.maxX - pt.x, pt.z - box.minZ, box.maxZ - pt.z);
    }
    if (dist < minClearance) {
      minClearance = dist;
    }
  }
  return minClearance;
}

/**
 * Populates `out` with chair AABB IDs that directly contain `pt` (zero-allocation helper for hot loops).
 */
export function collectContainingChairIdsInto(
  pt: Vec2XZ,
  out: Set<string>,
  pad = 0.22,
): Set<string> {
  for (let i = 0; i < FURNITURE_AABBS.length; i++) {
    const box = FURNITURE_AABBS[i];
    if (!CHAIR_AABB_IDS.has(box.id)) continue;
    if (
      pt.x >= box.minX - pad &&
      pt.x <= box.maxX + pad &&
      pt.z >= box.minZ - pad &&
      pt.z <= box.maxZ + pad
    ) {
      out.add(box.id);
    }
  }
  return out;
}

/**
 * Returns the set of chair AABB IDs that directly contain `pt` (so a seated character
 * can leave/enter their own chair without ignoring any desks, walls, or other chairs).
 */
export function getContainingChairIds(pt: Vec2XZ, pad = 0.22): Set<string> {
  return collectContainingChairIdsInto(pt, new Set<string>(), pad);
}

/**
 * Finds the nearest corridor node with unobstructed line-of-sight from `pt`.
 * Never picks a node on the other side of a glass wall, partition, or desk when a
 * line-of-sight clear node exists.
 */
export function findNearestCorridorNode(
  pt: Vec2XZ,
  ignoreIds?: Set<string>,
  margin = 0.16,
): CorridorNode {
  const effectiveIgnore = ignoreIds ?? getContainingChairIds(pt);

  // Prefer nodes with strict line-of-sight clearance (progressive margin fallback)
  for (const testMargin of [margin, Math.min(margin, 0.1), 0.04]) {
    let bestClear: CorridorNode | null = null;
    let bestClearD = Infinity;
    for (const node of CORRIDOR_NODES) {
      if (segmentIntersectsObstacles(pt, node, testMargin, effectiveIgnore)) continue;
      const d = distSq(pt, node);
      if (d < bestClearD) {
        bestClearD = d;
        bestClear = node;
      }
    }
    if (bestClear) return bestClear;
  }

  // Last-resort Euclidean fallback (unreachable for valid studio positions)
  let best = CORRIDOR_NODES[0];
  let bestD = Infinity;
  for (const node of CORRIDOR_NODES) {
    const d = distSq(pt, node);
    if (d < bestD) {
      bestD = d;
      best = node;
    }
  }
  return best;
}

function collectVisibleCorridorNodes(
  pt: Vec2XZ,
  ignoreIds: Set<string>,
  margin = 0.16,
): CorridorNode[] {
  for (const testMargin of [margin, Math.min(margin, 0.1), 0.04]) {
    const visible = CORRIDOR_NODES.filter(
      (node) => !segmentIntersectsObstacles(pt, node, testMargin, ignoreIds),
    ).map((node) => ({
      node,
      dist: Math.hypot(node.x - pt.x, node.z - pt.z),
    }));
    if (visible.length > 0) {
      visible.sort((a, b) => a.dist - b.dist);
      const minDist = visible[0].dist;
      // Keep local unobstructed entry/exit nodes so characters stay on open office aisles
      return visible
        .filter((item, idx) => idx === 0 || (idx < 3 && item.dist <= minDist + 1.8))
        .map((item) => item.node);
    }
  }
  return [findNearestCorridorNode(pt, ignoreIds, margin)];
}

/**
 * Computes a collision-free corridor path from `from` to `to` using line-of-sight
 * obstacle checks and weighted Dijkstra on the open-aisle graph so characters NEVER
 * clip through desks, chairs, perimeter walls, or glass partitions.
 */
export function computeCorridorPath(from: Vec2XZ, to: Vec2XZ): Vec2XZ[] {
  const startIgnore = getContainingChairIds(from);
  const endIgnore = getContainingChairIds(to);
  const combinedIgnore = new Set<string>([...startIgnore, ...endIgnore]);
  const safetyMargin = 0.16;

  if (distSq(from, to) < 0.04) {
    return [{ x: to.x, z: to.z }];
  }

  // Direct walk shortcut ONLY when the direct segment is strictly clear of all walls/furniture
  if (
    distSq(from, to) <= 9.0 &&
    !segmentIntersectsObstacles(from, to, safetyMargin, combinedIgnore)
  ) {
    return [{ x: to.x, z: to.z }];
  }

  const startCandidates = collectVisibleCorridorNodes(from, startIgnore, safetyMargin);
  const endCandidates = collectVisibleCorridorNodes(to, endIgnore, safetyMargin);
  const endCandidateMap = new Map<string, number>(
    endCandidates.map((n) => [n.id, Math.hypot(n.x - to.x, n.z - to.z)]),
  );

  // Multi-source Dijkstra over corridor graph minimizing:
  // dist(from, entry) + graphDist(entry, exit) + dist(exit, to)
  const dist = new Map<string, number>();
  const parent = new Map<string, string>();
  const visited = new Set<string>();

  for (const node of startCandidates) {
    dist.set(node.id, Math.hypot(node.x - from.x, node.z - from.z));
  }

  while (true) {
    let curId: string | null = null;
    let curCost = Infinity;
    for (const [id, d] of dist.entries()) {
      if (!visited.has(id) && d < curCost) {
        curCost = d;
        curId = id;
      }
    }
    if (!curId) break;
    visited.add(curId);

    const neighbors = ADJACENCY.get(curId) ?? [];
    for (const edge of neighbors) {
      if (visited.has(edge.id)) continue;
      const alt = curCost + edge.cost;
      if (alt < (dist.get(edge.id) ?? Infinity)) {
        dist.set(edge.id, alt);
        parent.set(edge.id, curId);
      }
    }
  }

  // Pick optimal exit node minimizing total path cost
  let bestEndId: string | null = null;
  let bestTotal = Infinity;
  for (const [endId, tailDist] of endCandidateMap.entries()) {
    const gCost = dist.get(endId);
    if (gCost !== undefined && gCost + tailDist < bestTotal) {
      bestTotal = gCost + tailDist;
      bestEndId = endId;
    }
  }

  const nodePath: Vec2XZ[] = [];
  let cur: string | undefined = bestEndId ?? endCandidates[0]?.id;
  while (cur) {
    const node = NODE_MAP.get(cur);
    if (node) nodePath.push({ x: node.x, z: node.z });
    cur = parent.get(cur);
  }
  nodePath.reverse();

  // Only drop redundant first node if skipping it maintains strict obstacle clearance
  if (
    nodePath.length > 1 &&
    distSq(from, nodePath[0]) < 0.35 &&
    !segmentIntersectsObstacles(from, nodePath[1], safetyMargin, startIgnore)
  ) {
    nodePath.shift();
  }

  // Only drop redundant last node if skipping it maintains strict obstacle clearance
  if (
    nodePath.length > 1 &&
    distSq(nodePath[nodePath.length - 1], to) < 0.35 &&
    !segmentIntersectsObstacles(
      nodePath[nodePath.length - 2],
      to,
      safetyMargin,
      endIgnore,
    )
  ) {
    nodePath.pop();
  }

  // Append exact final destination
  const last = nodePath[nodePath.length - 1];
  if (!last || distSq(last, to) > 0.04) {
    nodePath.push({ x: to.x, z: to.z });
  }
  return nodePath;
}

/**
 * Checks whether a 2D point (with optional radius margin) intersects any furniture AABB.
 */
export function pointIntersectsFurniture(
  pt: Vec2XZ,
  margin = 0.2,
  ignoreIds?: Set<string>,
): boolean {
  for (const box of FURNITURE_AABBS) {
    if (ignoreIds?.has(box.id)) continue;
    if (
      pt.x >= box.minX - margin &&
      pt.x <= box.maxX + margin &&
      pt.z >= box.minZ - margin &&
      pt.z <= box.maxZ + margin
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Exact 3D station coordinates for all 8 permanent Loop roles across all 7 workflow stages.
 * Seated roles align precisely with their chairs facing their desks/monitors.
 */
export const PERMANENT_STATIONS_3D: Record<
  string,
  Record<WorkflowStageId, CharacterStation3D>
> = {
  // Clara (Personal Secretary / Master Coordinator)
  // - Whiteboard face-to-face intake with PM (>= 1.55m clearance)
  // - Meeting room alignment in pm_analysis, pr_review, deploy_release
  // - Central executive secretary hub (clara-desk / clara-chair facing +Z) during dev_dispatch, qa_ci, gate_audit
  nOMWV1Hacco: {
    intake_translate: { x: -5.65, z: -2.95, facingY: -1.99, pose: 'present_discuss' },
    pm_analysis: { x: 0.05, z: -1.85, facingY: 2.65, pose: 'present_discuss' },
    dev_dispatch: { x: 1.85, z: 1.18, facingY: 0, pose: 'sit_type' },
    pr_review: { x: 0.05, z: -1.85, facingY: 2.65, pose: 'present_discuss' },
    qa_ci: { x: 1.85, z: 1.18, facingY: 0, pose: 'sit_type' },
    gate_audit: { x: 1.85, z: 1.18, facingY: 0, pose: 'sit_type' },
    deploy_release: { x: 0.05, z: -1.85, facingY: 2.65, pose: 'celebrate' },
  },
  // Product Manager — Upper-left Product Data Wall & Meeting Room (gathers inside meeting room during pm_analysis)
  yEfP99g5IZw: {
    intake_translate: { x: -7.1, z: -3.6, facingY: 1.15, pose: 'present_discuss' },
    pm_analysis: { x: -0.55, z: -3.75, facingY: 2.25, pose: 'present_discuss' },
    dev_dispatch: { x: -7.1, z: -3.6, facingY: Math.PI * 0.88, pose: 'present_discuss' },
    pr_review: { x: -7.1, z: -3.6, facingY: Math.PI * 0.88, pose: 'present_discuss' },
    qa_ci: { x: -7.1, z: -3.6, facingY: Math.PI * 0.88, pose: 'present_discuss' },
    gate_audit: { x: -7.0, z: -3.5, facingY: Math.PI * 0.8, pose: 'idle' },
    deploy_release: { x: -7.1, z: -3.6, facingY: Math.PI * 0.88, pose: 'celebrate' },
  },
  // Dev Lead — Seated cleanly at chair-front-right (-2.7, 4.38) on 4-seat island; gathers in meeting room for pm_analysis, pr_review & deploy_release
  bJ12_be9kYk: {
    intake_translate: { x: -2.7, z: 4.38, facingY: Math.PI, pose: 'sit_type' },
    pm_analysis: { x: 1.5, z: -1.35, facingY: Math.PI, pose: 'present_discuss' },
    dev_dispatch: { x: -2.7, z: 4.38, facingY: Math.PI, pose: 'sit_type' },
    pr_review: { x: 1.5, z: -1.35, facingY: Math.PI, pose: 'present_discuss' },
    qa_ci: { x: -2.7, z: 4.38, facingY: Math.PI, pose: 'sit_type' },
    gate_audit: { x: -2.7, z: 4.38, facingY: Math.PI, pose: 'sit_type' },
    deploy_release: { x: 1.5, z: -1.35, facingY: Math.PI, pose: 'celebrate' },
  },
  // Test Lead — Seated cleanly at chair-back-left (-4.8, 1.92) on 4-seat island; gathers in meeting room for pr_review & deploy_release
  KLtMgzvhtP8: {
    intake_translate: { x: -4.8, z: 1.92, facingY: 0, pose: 'sit_type' },
    pm_analysis: { x: -4.8, z: 1.92, facingY: 0, pose: 'sit_type' },
    dev_dispatch: { x: -4.8, z: 1.92, facingY: 0, pose: 'sit_type' },
    pr_review: { x: -0.55, z: -3.75, facingY: 2.25, pose: 'present_discuss' },
    qa_ci: { x: -4.8, z: 1.92, facingY: 0, pose: 'sit_type' },
    gate_audit: { x: -4.8, z: 1.92, facingY: 0, pose: 'sit_type' },
    deploy_release: { x: -0.55, z: -3.75, facingY: 2.25, pose: 'celebrate' },
  },
  // Artist (美工妹子) — Front-row Creative Studio Workstation (Seated at artist-chair facing -Z over pen tablet & dual monitors)
  '5lVbOYZ1IK4': {
    intake_translate: { x: 5.85, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    pm_analysis: { x: 5.85, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    dev_dispatch: { x: 5.85, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    pr_review: { x: 5.85, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    qa_ci: { x: 5.85, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    gate_audit: { x: 5.85, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    deploy_release: { x: 5.85, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
  },
  // Web Accessibility — Front-center WCAG Workstation (Seated at chair-a11y facing desk -Z)
  Up1trh_F8Hw: {
    intake_translate: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    pm_analysis: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    dev_dispatch: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    pr_review: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    qa_ci: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    gate_audit: { x: 0.65, z: 4.4, facingY: 2.78, pose: 'present_discuss' },
    deploy_release: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
  },
  // Performance (疯狂性能专家) — Mid-right Performance Monitoring Workstation (seated at perf-chair facing desk/wall -Z; stands to present during gate_audit)
  '6q03Q_Kh-H4': {
    intake_translate: { x: 6.1, z: -0.62, facingY: Math.PI, pose: 'sit_type' },
    pm_analysis: { x: 6.1, z: -0.62, facingY: Math.PI, pose: 'sit_type' },
    dev_dispatch: { x: 6.1, z: -0.62, facingY: Math.PI, pose: 'sit_type' },
    pr_review: { x: 6.1, z: -0.62, facingY: Math.PI, pose: 'sit_type' },
    qa_ci: { x: 6.1, z: -0.62, facingY: Math.PI, pose: 'sit_type' },
    gate_audit: { x: 6.1, z: 0.35, facingY: Math.PI, pose: 'present_discuss' },
    deploy_release: { x: 6.1, z: -0.62, facingY: Math.PI, pose: 'sit_type' },
  },
  // Female Receptionist / Security Gatekeeper — Seated cleanly behind non-blocking entrance reception counter
  Z5RnqIOqgY4: {
    intake_translate: { x: 9.05, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    pm_analysis: { x: 9.05, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    dev_dispatch: { x: 9.05, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    pr_review: { x: 9.05, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    qa_ci: { x: 9.05, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    gate_audit: { x: 9.05, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    deploy_release: { x: 9.05, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
  },
};

/**
 * Clara's 3D patrol loop waypoints matching all 7 non-Clara departments in CLARA_PATROL_LOOP.
 * Every stand-off target maintains >= 1.35m clearance from every other role's station.
 */
export const CLARA_PATROL_3D: Record<string, CharacterStation3D> = {
  yEfP99g5IZw: { x: -4.2, z: -2.1, facingY: -2.2, pose: 'patrol' },
  bJ12_be9kYk: { x: -1.45, z: 0.35, facingY: -0.3, pose: 'patrol' },
  KLtMgzvhtP8: { x: 0.25, z: 2.45, facingY: -1.8, pose: 'patrol' },
  Up1trh_F8Hw: { x: 3.85, z: 4.85, facingY: -1.55, pose: 'patrol' },
  '5lVbOYZ1IK4': { x: 4.35, z: 3.15, facingY: 0.81, pose: 'patrol' },
  '6q03Q_Kh-H4': { x: 4.25, z: 0.85, facingY: 2.24, pose: 'patrol' },
  Z5RnqIOqgY4: { x: 7.45, z: 2.35, facingY: 0.62, pose: 'patrol' },
};

/**
 * Ambient strolling waypoints in 3D (Dev Lead & Test Lead now sit cleanly at their assigned 4-seat island desks).
 */
export const AMBIENT_STROLL_3D: Record<string, CharacterStation3D[]> = {};

/**
 * 3D stations for the 3 execution collaborators (Dev Engineer, Test Engineer, Ops Engineer).
 */
export const COLLABORATOR_STATIONS_3D: Record<
  string,
  {
    ambient: CharacterStation3D;
    entrance: CharacterStation3D;
    stages: Partial<Record<WorkflowStageId, CharacterStation3D>>;
  }
> = {
  'temp-dev-engineer': {
    // Seated cleanly at Front-Left Desk A facing -Z
    ambient: { x: -4.8, z: 4.38, facingY: Math.PI, pose: 'sit_type' },
    entrance: { x: 8.1, z: 2.4, facingY: -Math.PI / 2, pose: 'walk' },
    stages: {
      dev_dispatch: { x: -4.8, z: 4.38, facingY: Math.PI, pose: 'sit_type' },
      pr_review: { x: -4.8, z: 4.38, facingY: Math.PI, pose: 'sit_type' },
      deploy_release: { x: -4.8, z: 4.38, facingY: Math.PI, pose: 'celebrate', isSeated: true },
    },
  },
  'temp-test-engineer': {
    // Seated cleanly at Back-Right Desk D facing +Z
    ambient: { x: -2.7, z: 1.92, facingY: 0, pose: 'sit_type' },
    entrance: { x: 8.1, z: 2.4, facingY: -Math.PI / 2, pose: 'walk' },
    stages: {
      dev_dispatch: { x: -2.7, z: 1.92, facingY: 0, pose: 'sit_type' },
      pr_review: { x: -2.7, z: 1.92, facingY: 0, pose: 'sit_type' },
      qa_ci: { x: -2.7, z: 1.92, facingY: 0, pose: 'sit_type' },
      deploy_release: { x: -2.7, z: 1.92, facingY: 0, pose: 'celebrate', isSeated: true },
    },
  },
  'temp-ops-engineer': {
    // Standing cleanly in Server Room facing server racks (-Z)
    ambient: { x: 9.0, z: -3.55, facingY: Math.PI, pose: 'present_discuss' },
    entrance: { x: 8.1, z: 2.4, facingY: -Math.PI / 2, pose: 'walk' },
    stages: {
      dev_dispatch: { x: 9.0, z: -3.55, facingY: Math.PI, pose: 'present_discuss' },
      deploy_release: { x: 9.0, z: -3.55, facingY: Math.PI, pose: 'celebrate' },
    },
  },
};
