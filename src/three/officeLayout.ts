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
    position: { x: -6.8, y: 11.2, z: 15.6 },
    target: { x: 0.3, y: 0.85, z: -0.4 },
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
): { position: Vec3Tuple; target: Vec3Tuple } {
  const isCompact = aspect < 1.05;
  // Subtle right shift of OrbitControls target places the character slightly left-of-center
  // on desktop so the right-hand frosted detail drawer never obscures them.
  const drawerShiftX = isCompact ? 0 : 0.65;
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
  // Glass walls (with open entrance gap on front-left X ∈ [-1.2, 0.0], Z = -0.6)
  { id: 'meeting-wall-left', zone: 'meeting', minX: -1.65, maxX: -1.45, minZ: -5.8, maxZ: -0.6 },
  { id: 'meeting-wall-right', zone: 'meeting', minX: 4.25, maxX: 4.45, minZ: -5.8, maxZ: -0.6 },
  { id: 'meeting-wall-front-right', zone: 'meeting', minX: 0.2, maxX: 4.25, minZ: -0.7, maxZ: -0.5 },

  // Zone 5: Front-Center Web Accessibility Testing Workstation
  { id: 'a11y-desk', zone: 'a11y', minX: 1.05, maxX: 2.85, minZ: 3.35, maxZ: 4.25 },
  { id: 'a11y-chair', zone: 'a11y', minX: 1.65, maxX: 2.25, minZ: 4.3, maxZ: 4.86 },
  { id: 'a11y-plant', zone: 'a11y', minX: 3.1, maxX: 3.7, minZ: 3.6, maxZ: 4.2 },

  // Zone 5B: Dedicated Clara L-Shaped Dark Walnut Executive Desk (prominent center-front hub facing +Z into the studio, >= 0.45m corridor clearance)
  // Composite 2-AABB L-footprint so the inner leg-well & chair area remain completely unobstructed
  { id: 'clara-desk', zone: 'workstations', minX: 0.83, maxX: 3.17, minZ: 1.53, maxZ: 2.45 },
  { id: 'clara-desk-return', zone: 'workstations', minX: 2.52, maxX: 3.17, minZ: 0.92, maxZ: 1.53 },
  { id: 'clara-chair', zone: 'workstations', minX: 1.55, maxX: 2.15, minZ: 0.9, maxZ: 1.46 },

  // Zone 6: Mid-Right Performance Monitoring Wall & Credenza
  { id: 'perf-wall', zone: 'performance', minX: 4.9, maxX: 7.3, minZ: -2.15, maxZ: -1.75 },
  { id: 'perf-credenza', zone: 'performance', minX: 5.05, maxX: 7.15, minZ: -1.65, maxZ: -0.95 },

  // Zone 7: Right Server Room (3 Racks along back-right)
  { id: 'server-rack-1', zone: 'server-room', minX: 7.75, maxX: 8.55, minZ: -5.65, maxZ: -4.75 },
  { id: 'server-rack-2', zone: 'server-room', minX: 8.65, maxX: 9.45, minZ: -5.65, maxZ: -4.75 },
  { id: 'server-rack-3', zone: 'server-room', minX: 9.55, maxX: 10.35, minZ: -5.65, maxZ: -4.75 },

  // Zone 8: Entrance Reception & Security Checkpoint Counter + Chair (curved sintered-stone welcome counter south of doorway, never blocks entrance)
  { id: 'security-desk', zone: 'security', minX: 8.25, maxX: 9.85, minZ: 3.38, maxZ: 4.25 },
  { id: 'reception-chair', zone: 'security', minX: 8.75, maxX: 9.35, minZ: 4.3, maxZ: 4.86 },

  // Office Life Easter Egg Props (cleanly tucked along perimeter walls with zero corridor obstruction)
  { id: 'office-water-cooler', zone: 'pantry', minX: 10.25, maxX: 10.85, minZ: -0.85, maxZ: -0.25 },
  { id: 'office-snack-shelf', zone: 'pantry', minX: -3.05, maxX: -2.05, minZ: -6.25, maxZ: -5.55 },
  { id: 'office-plant-east-nook', zone: 'pantry', minX: 10.25, maxX: 10.85, minZ: -2.55, maxZ: -1.95 },
  { id: 'office-plant-sw-corner', zone: 'lounge', minX: -10.65, maxX: -10.05, minZ: 5.45, maxZ: 6.05 },
];

/**
 * Outer perimeter wall AABBs matching studio architectural bounds (X = ±11, Z = ±6.5)
 * with the right-side entrance doorway opening at Z ∈ [1.7, 3.3].
 */
export const PERIMETER_WALL_AABBS: Box2DAABB[] = [
  { id: 'perimeter-wall-back', zone: 'perimeter', minX: -11.26, maxX: 11.26, minZ: -6.76, maxZ: -6.5 },
  { id: 'perimeter-wall-front', zone: 'perimeter', minX: -11.26, maxX: 11.26, minZ: 6.5, maxZ: 6.76 },
  { id: 'perimeter-wall-left', zone: 'perimeter', minX: -11.26, maxX: -11.0, minZ: -6.5, maxZ: 6.5 },
  { id: 'perimeter-wall-right-back', zone: 'perimeter', minX: 11.0, maxX: 11.26, minZ: -6.5, maxZ: 1.7 },
  { id: 'perimeter-wall-right-front', zone: 'perimeter', minX: 11.0, maxX: 11.26, minZ: 3.3, maxZ: 6.5 },
];

export const ALL_OBSTACLE_AABBS: Box2DAABB[] = [
  ...FURNITURE_AABBS,
  ...PERIMETER_WALL_AABBS,
];

export const CHAIR_AABB_IDS: ReadonlySet<string> = new Set([
  'chair-dev-eng',
  'chair-front-right',
  'chair-back-left',
  'chair-qa-eng',
  'a11y-chair',
  'clara-chair',
  'reception-chair',
]);

/**
 * Open-corridor waypoint graph for collision-free walking across all 8 zones.
 * Every node and edge lies strictly outside all FURNITURE_AABBS and PERIMETER_WALL_AABBS
 * with >= 0.45m clearance.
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
  { id: 'n_center_south', x: -0.65, z: 2.8 },
  { id: 'n_qa_aisle', x: -0.65, z: 5.1 },
  { id: 'n_a11y_front', x: 0.45, z: 5.35 },
  { id: 'n_a11y_south_east', x: 4.35, z: 5.35 },
  { id: 'n_center_hub', x: 1.85, z: 0.35 },
  { id: 'n_center_east', x: 4.15, z: 0.35 },
  { id: 'n_a11y_east', x: 4.15, z: 2.8 },
  { id: 'n_perf_front', x: 6.1, z: 0.55 },
  { id: 'n_east_hub', x: 7.75, z: 0.55 },
  { id: 'n_server_aisle', x: 8.8, z: -2.6 },
  { id: 'n_server_entry', x: 8.0, z: -1.2 },
  { id: 'n_sec_front', x: 7.65, z: 2.35 },
  { id: 'n_sec_door', x: 9.4, z: 2.35 },
  { id: 'n_sec_south', x: 7.55, z: 4.85 },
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
  ['n_qa_aisle', 'n_a11y_front'],
  ['n_center_west', 'n_center_hub'],
  ['n_center_hub', 'n_center_east'],
  ['n_center_east', 'n_a11y_east'],
  ['n_a11y_east', 'n_a11y_south_east'],
  ['n_a11y_south_east', 'n_a11y_front'],
  ['n_a11y_south_east', 'n_sec_south'],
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
  if (na && nb) {
    const cost = Math.hypot(na.x - nb.x, na.z - nb.z);
    ADJACENCY.get(a)?.push({ id: b, cost });
    ADJACENCY.get(b)?.push({ id: a, cost });
  }
}

function distSq(a: Vec2XZ, b: Vec2XZ): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

/**
 * Exact minimum Euclidean distance from a 2D point to an axis-aligned bounding box.
 */
export function pointToAABBDistance(pt: Vec2XZ, box: Box2DAABB): number {
  const dx = Math.max(box.minX - pt.x, 0, pt.x - box.maxX);
  const dz = Math.max(box.minZ - pt.z, 0, pt.z - box.maxZ);
  return Math.hypot(dx, dz);
}

/**
 * Exact Liang-Barsky slab test checking whether line segment `a -> b` intersects
 * `box` expanded on all four sides by `margin`.
 */
export function segmentIntersectsAABB(
  a: Vec2XZ,
  b: Vec2XZ,
  box: Box2DAABB,
  margin = 0,
): boolean {
  const minX = box.minX - margin;
  const maxX = box.maxX + margin;
  const minZ = box.minZ - margin;
  const maxZ = box.maxZ + margin;

  let tmin = 0;
  let tmax = 1;
  const dx = b.x - a.x;
  const dz = b.z - a.z;

  if (Math.abs(dx) < 1e-9) {
    if (a.x < minX || a.x > maxX) return false;
  } else {
    let t1 = (minX - a.x) / dx;
    let t2 = (maxX - a.x) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-9) {
    if (a.z < minZ || a.z > maxZ) return false;
  } else {
    let t1 = (minZ - a.z) / dz;
    let t2 = (maxZ - a.z) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  return tmax >= 0 && tmin <= 1;
}

function pointToSegmentDistance(pt: Vec2XZ, a: Vec2XZ, b: Vec2XZ): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-12) {
    return Math.hypot(pt.x - a.x, pt.z - a.z);
  }
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.z - a.z) * dz) / lenSq));
  return Math.hypot(pt.x - (a.x + t * dx), pt.z - (a.z + t * dz));
}

/**
 * Exact minimum Euclidean distance between 2D line segment `a -> b` and AABB `box`.
 * Returns 0 if the segment intersects or touches the box.
 */
export function segmentToAABBDistance(a: Vec2XZ, b: Vec2XZ, box: Box2DAABB): number {
  if (segmentIntersectsAABB(a, b, box, 0)) {
    return 0;
  }
  let minD = Math.min(pointToAABBDistance(a, box), pointToAABBDistance(b, box));
  // Check all 4 box corners against the segment
  minD = Math.min(minD, pointToSegmentDistance({ x: box.minX, z: box.minZ }, a, b));
  minD = Math.min(minD, pointToSegmentDistance({ x: box.maxX, z: box.minZ }, a, b));
  minD = Math.min(minD, pointToSegmentDistance({ x: box.minX, z: box.maxZ }, a, b));
  minD = Math.min(minD, pointToSegmentDistance({ x: box.maxX, z: box.maxZ }, a, b));
  return minD;
}

/**
 * Checks whether line segment `a -> b` intersects or passes within `clearance` meters
 * of any furniture, glass partition, or perimeter wall AABB.
 */
export function segmentIntersectsAnyObstacle(
  a: Vec2XZ,
  b: Vec2XZ,
  clearance = 0,
  ignoreIds?: ReadonlySet<string>,
): boolean {
  for (const box of ALL_OBSTACLE_AABBS) {
    if (ignoreIds?.has(box.id)) continue;
    if (clearance <= 0) {
      if (segmentIntersectsAABB(a, b, box, 0)) return true;
    } else if (segmentToAABBDistance(a, b, box) < clearance - 1e-6) {
      return true;
    }
  }
  return false;
}

function isPointInsideChair(pt: Vec2XZ): boolean {
  for (const box of FURNITURE_AABBS) {
    if (!CHAIR_AABB_IDS.has(box.id)) continue;
    if (
      pt.x >= box.minX - 0.08 &&
      pt.x <= box.maxX + 0.08 &&
      pt.z >= box.minZ - 0.08 &&
      pt.z <= box.maxZ + 0.08
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the nearest corridor waypoint with unobstructed line-of-sight from `pt`
 * so paths never connect across glass partitions, walls, or furniture AABBs.
 */
export function findNearestCorridorNode(
  pt: Vec2XZ,
  ignoreIds?: ReadonlySet<string>,
): CorridorNode {
  const effectiveIgnore = ignoreIds ?? (isPointInsideChair(pt) ? CHAIR_AABB_IDS : undefined);

  // Try strict clearance tiers first (0.45m -> 0.28m for seated desk exits -> 0.05m tight LOS)
  for (const clearance of [0.45, 0.28, 0.05]) {
    let best: CorridorNode | null = null;
    let bestD = Infinity;
    for (const node of CORRIDOR_NODES) {
      if (segmentIntersectsAnyObstacle(pt, node, clearance, effectiveIgnore)) {
        continue;
      }
      const d = distSq(pt, node);
      if (d < bestD) {
        bestD = d;
        best = node;
      }
    }
    if (best) return best;
  }

  // Absolute fallback if point is somehow trapped inside an obstacle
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

/**
 * Computes a collision-free corridor path from `from` to `to` using weighted Dijkstra
 * on the open-aisle graph with line-of-sight entry/exit verification so characters
 * never clip through desks, chairs, glass partitions, or perimeter walls.
 */
export function computeCorridorPath(from: Vec2XZ, to: Vec2XZ): Vec2XZ[] {
  const fromSeated = isPointInsideChair(from);
  const toSeated = isPointInsideChair(to);
  const fromIgnore = fromSeated ? CHAIR_AABB_IDS : undefined;
  const toIgnore = toSeated ? CHAIR_AABB_IDS : undefined;
  const combinedIgnore = fromSeated || toSeated ? CHAIR_AABB_IDS : undefined;
  const directClearance = fromSeated || toSeated ? 0.28 : 0.45;

  if (
    distSq(from, to) < 0.04 &&
    !segmentIntersectsAnyObstacle(from, to, 0.05, combinedIgnore)
  ) {
    return [{ x: to.x, z: to.z }];
  }

  const startNode = findNearestCorridorNode(from, fromIgnore);
  const endNode = findNearestCorridorNode(to, toIgnore);

  if (startNode.id === endNode.id) {
    if (!segmentIntersectsAnyObstacle(from, to, directClearance, combinedIgnore)) {
      return [{ x: to.x, z: to.z }];
    }
    return [
      { x: startNode.x, z: startNode.z },
      { x: to.x, z: to.z },
    ];
  }

  // Dijkstra shortest path weighted by Euclidean edge length
  const dist = new Map<string, number>();
  const parent = new Map<string, string>();
  const unvisited = new Set<string>();
  for (const node of CORRIDOR_NODES) {
    dist.set(node.id, Infinity);
    unvisited.add(node.id);
  }
  dist.set(startNode.id, 0);

  while (unvisited.size > 0) {
    let cur: string | null = null;
    let curDist = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < curDist) {
        curDist = d;
        cur = id;
      }
    }
    if (!cur || curDist === Infinity || cur === endNode.id) break;
    unvisited.delete(cur);

    const neighbors = ADJACENCY.get(cur) ?? [];
    for (const edge of neighbors) {
      if (!unvisited.has(edge.id)) continue;
      const alt = curDist + edge.cost;
      if (alt < (dist.get(edge.id) ?? Infinity)) {
        dist.set(edge.id, alt);
        parent.set(edge.id, cur);
      }
    }
  }

  const nodePath: Vec2XZ[] = [];
  let cur: string | undefined = endNode.id;
  while (cur) {
    const node = NODE_MAP.get(cur);
    if (node) nodePath.push({ x: node.x, z: node.z });
    cur = parent.get(cur);
  }
  nodePath.reverse();

  // Only remove redundant first node if already close AND the shortcut to nodePath[1] is strictly obstacle-free
  if (
    nodePath.length > 1 &&
    distSq(from, nodePath[0]) < 0.35 &&
    !segmentIntersectsAnyObstacle(from, nodePath[1], fromSeated ? 0.28 : 0.45, fromIgnore)
  ) {
    nodePath.shift();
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
  ignoreIds?: ReadonlySet<string>,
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
 * Exact 3D station coordinates for all 7 permanent Loop roles across all 7 workflow stages.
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
  // Web Accessibility — Front-center WCAG Workstation (Seated at chair-a11y facing desk -Z)
  Up1trh_F8Hw: {
    intake_translate: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    pm_analysis: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    dev_dispatch: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    pr_review: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    qa_ci: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
    gate_audit: { x: 0.55, z: 4.4, facingY: 0.8, pose: 'present_discuss' },
    deploy_release: { x: 1.95, z: 4.58, facingY: Math.PI, pose: 'sit_type' },
  },
  // Performance — Mid-right Performance Monitoring Wall (standing facing wall -Z)
  '6q03Q_Kh-H4': {
    intake_translate: { x: 6.1, z: 0.35, facingY: Math.PI, pose: 'present_discuss' },
    pm_analysis: { x: 6.1, z: 0.35, facingY: Math.PI, pose: 'present_discuss' },
    dev_dispatch: { x: 6.1, z: 0.35, facingY: Math.PI, pose: 'present_discuss' },
    pr_review: { x: 6.1, z: 0.35, facingY: Math.PI, pose: 'present_discuss' },
    qa_ci: { x: 6.1, z: 0.35, facingY: Math.PI, pose: 'present_discuss' },
    gate_audit: { x: 5.9, z: 0.55, facingY: Math.PI * 0.95, pose: 'present_discuss' },
    deploy_release: { x: 6.1, z: 0.35, facingY: Math.PI, pose: 'present_discuss' },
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
 * Clara's 3D patrol loop waypoints matching the 6 departments in CLARA_PATROL_LOOP.
 * Every stand-off target maintains >= 1.35m clearance from every other role's station.
 */
export const CLARA_PATROL_3D: Record<string, CharacterStation3D> = {
  yEfP99g5IZw: { x: -4.2, z: -2.1, facingY: -2.2, pose: 'patrol' },
  bJ12_be9kYk: { x: -1.45, z: 0.35, facingY: -1.55, pose: 'patrol' },
  KLtMgzvhtP8: { x: 0.25, z: 2.45, facingY: -1.8, pose: 'patrol' },
  Up1trh_F8Hw: { x: 3.85, z: 4.85, facingY: -1.55, pose: 'patrol' },
  '6q03Q_Kh-H4': { x: 4.25, z: 0.85, facingY: 1.3, pose: 'patrol' },
  Z5RnqIOqgY4: { x: 7.45, z: 2.35, facingY: 1.55, pose: 'patrol' },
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
      deploy_release: { x: -4.8, z: 4.38, facingY: Math.PI, pose: 'celebrate' },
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
      deploy_release: { x: -2.7, z: 1.92, facingY: 0, pose: 'celebrate' },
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
