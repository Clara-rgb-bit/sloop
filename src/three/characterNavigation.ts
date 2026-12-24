import {
  clampPointOutsideObstacles,
  collectContainingChairIdsInto,
  computeCorridorPath,
  CORRIDOR_NODES,
  findNearestCorridorNode,
  getContainingChairIds,
  isStationSeated,
  minDistanceToObstacles,
  pointIntersectsFurniture,
  segmentIntersectsObstacles,
  type CharacterPoseType,
  type CharacterStation3D,
  type Vec2XZ,
} from './officeLayout';

/**
 * Studio walkable bounds (meters), safely inside perimeter walls.
 */
const WALK_MIN_X = -10.1;
const WALK_MAX_X = 10.1;
const WALK_MIN_Z = -5.6;
const WALK_MAX_Z = 5.75;

/**
 * Navigation tuning constants designed for 10 simultaneous characters in a 22m × 13m studio.
 */
export const NAV_CONSTANTS = {
  /** Minimum safe clearance enforced between non-seated characters */
  minCharClearance: 1.16,
  /** Minimum clearance enforced when de-conflicting destination slots */
  minTargetClearance: 1.24,
  /** Distance at which local steering / lateral sidestep activates */
  avoidanceRadius: 1.55,
  /** Arrival radius for intermediate corridor waypoints (prevents junction bottlenecks) */
  intermediateWpRadius: 0.34,
  /** Arrival radius for the final destination station */
  finalWpRadius: 0.08,
  /** Stuck watchdog check interval (seconds) */
  stuckCheckWindowSec: 0.65,
  /** Minimum net progress expected per check window while moving */
  stuckMinProgressM: 0.14,
  /** Duration of a lateral sidestep recovery impulse (seconds) */
  sidestepDurationSec: 0.52,
  /** Furniture collision radius for walking characters */
  furnitureMargin: 0.2,
  /** Maximum physical distance from a seated targetStation to enter seated state */
  seatedArrivalTolerance: 0.25,
  /** Maximum Level-2 stuck reroutes before bounded yield + backoff A* replanning */
  maxStuckReroutes: 5,
  /** Base yield pause duration (seconds) before retrying A* corridor replanning */
  yieldBackoffBaseSec: 0.25,
  /** Incremental backoff per consecutive recovery retry (seconds) */
  yieldBackoffStepSec: 0.12,
  /** Upper bound for yield/backoff pause duration (seconds) */
  yieldBackoffMaxSec: 0.65,
} as const;

export interface NavAgentState {
  id: string;
  x: number;
  z: number;
  facingY: number;
  currentSpeed: number;
  waypoints: Vec2XZ[];
  targetStation: CharacterStation3D;
  /** Deterministic priority rank (higher rank yields less in head-on crossings) */
  priorityRank: number;
  /** True when currently sitting in a chair (stationary obstacle for others) */
  isSeated: boolean;
  /** True when standing up before stepping out of a chair */
  isStandingUp: boolean;
  /** Anti-stuck watchdog state */
  progressTimer: number;
  lastCheckX: number;
  lastCheckZ: number;
  stuckCount: number;
  sidestepTimer: number;
  sidestepDirX: number;
  sidestepDirZ: number;
  /** Bounded yield/backoff pause timer before retrying A* corridor replanning */
  yieldBackoffTimer: number;
  /** Consecutive backoff retry count (reset once net progress resumes or destination is reached) */
  backoffRetryCount: number;
}

export interface NavStepResult {
  pose: CharacterPoseType;
  desiredHeading: number;
}

function clampToStudioInto(x: number, z: number, out: Vec2XZ): Vec2XZ {
  out.x = Math.max(WALK_MIN_X, Math.min(WALK_MAX_X, x));
  out.z = Math.max(WALK_MIN_Z, Math.min(WALK_MAX_Z, z));
  return out;
}

function clampToStudio(pt: Vec2XZ): Vec2XZ {
  return {
    x: Math.max(WALK_MIN_X, Math.min(WALK_MAX_X, pt.x)),
    z: Math.max(WALK_MIN_Z, Math.min(WALK_MAX_Z, pt.z)),
  };
}

// Module-level reusable scratch buffers for the 60fps stepCharacterNavigation hot loop
const _navDesiredDirs = new Map<string, Vec2XZ>();
const _navDirPool: Vec2XZ[] = [];
const _navCurPos: Vec2XZ = { x: 0, z: 0 };
const _navCandFull: Vec2XZ = { x: 0, z: 0 };
const _navCandX: Vec2XZ = { x: 0, z: 0 };
const _navCandZ: Vec2XZ = { x: 0, z: 0 };
const _navDirectCand: Vec2XZ = { x: 0, z: 0 };
const _navRightProbe: Vec2XZ = { x: 0, z: 0 };
const _navLeftProbe: Vec2XZ = { x: 0, z: 0 };
const _navSepCand: Vec2XZ = { x: 0, z: 0 };
const _navEscapeCand: Vec2XZ = { x: 0, z: 0 };
const _navEscapeCandidates: Vec2XZ[] = [
  _navCandFull,
  _navCandX,
  _navCandZ,
  _navDirectCand,
];
const _navPosScratch: Vec2XZ = { x: 0, z: 0 };
const _navIgnoreChairsA = new Set<string>();
const _navIgnoreChairsB = new Set<string>();

function setStepResult(
  results: Map<string, NavStepResult>,
  id: string,
  pose: CharacterPoseType,
  desiredHeading: number,
): void {
  const existing = results.get(id);
  if (existing) {
    existing.pose = pose;
    existing.desiredHeading = desiredHeading;
  } else {
    results.set(id, { pose, desiredHeading });
  }
}

export function computeDeterministicPriority(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createNavAgentState(
  id: string,
  station: CharacterStation3D,
): NavAgentState {
  return {
    id,
    x: station.x,
    z: station.z,
    facingY: station.facingY,
    currentSpeed: 0,
    waypoints: [],
    targetStation: station,
    priorityRank: computeDeterministicPriority(id),
    isSeated: isStationSeated(station),
    isStandingUp: false,
    progressTimer: 0,
    lastCheckX: station.x,
    lastCheckZ: station.z,
    stuckCount: 0,
    sidestepTimer: 0,
    sidestepDirX: 0,
    sidestepDirZ: 0,
    yieldBackoffTimer: 0,
    backoffRetryCount: 0,
  };
}

/**
 * Returns true only when `pos` is physically within arrival proximity of a seated `targetStation`.
 */
export function isWithinSeatedStationProximity(
  pos: Vec2XZ,
  targetStation: CharacterStation3D,
  tolerance: number = NAV_CONSTANTS.seatedArrivalTolerance,
): boolean {
  if (!isStationSeated(targetStation)) return false;
  return Math.hypot(targetStation.x - pos.x, targetStation.z - pos.z) <= tolerance;
}

/**
 * Gates seated pose rendering strictly on physical proximity to a seated target station.
 */
export function shouldRenderSeatedPose(
  isSeatedStation: boolean,
  nav: Pick<
    NavAgentState,
    'x' | 'z' | 'waypoints' | 'isStandingUp' | 'isSeated' | 'targetStation'
  >,
): boolean {
  return (
    isSeatedStation &&
    nav.isSeated &&
    nav.waypoints.length === 0 &&
    !nav.isStandingUp &&
    isWithinSeatedStationProximity(nav, nav.targetStation)
  );
}

/**
 * Populates a reusable Set with only the chair AABB IDs local to `agent`:
 * - chairs currently containing `(agent.x, agent.z)` (for exiting a chair)
 * - chairs containing a seated `agent.targetStation` when within approach distance
 */
function populateAgentChairExclusions(
  agent: NavAgentState,
  out: Set<string>,
  distToGoal?: number,
): Set<string> | undefined {
  out.clear();
  // Use a containment pad strictly smaller than furnitureMargin (0.20) for current position
  // so a walking agent outside 0.20m of an unrelated chair never adds it to its ignore set.
  const currentPad = Math.max(0.05, NAV_CONSTANTS.furnitureMargin - 0.05);
  const targetPad = NAV_CONSTANTS.furnitureMargin + 0.02;
  _navPosScratch.x = agent.x;
  _navPosScratch.z = agent.z;
  collectContainingChairIdsInto(_navPosScratch, out, currentPad);
  if (isStationSeated(agent.targetStation)) {
    const dGoal =
      distToGoal ??
      Math.hypot(agent.targetStation.x - agent.x, agent.targetStation.z - agent.z);
    if (dGoal <= 1.15) {
      collectContainingChairIdsInto(agent.targetStation, out, targetPad);
    }
  }
  return out.size > 0 ? out : undefined;
}

/**
 * Checks whether a position is free of furniture, ignoring only per-agent local chair AABBs.
 */
function isWalkablePoint(
  pt: Vec2XZ,
  ignoreChairIds?: Set<string>,
  margin: number = NAV_CONSTANTS.furnitureMargin,
): boolean {
  if (
    pt.x < WALK_MIN_X ||
    pt.x > WALK_MAX_X ||
    pt.z < WALK_MIN_Z ||
    pt.z > WALK_MAX_Z
  ) {
    return false;
  }
  return !pointIntersectsFurniture(pt, margin, ignoreChairIds);
}

/**
 * Checks whether a single step segment `from -> to` stays strictly walkable and
 * never crosses or tunnels through any wall, glass partition, or furniture AABB.
 */
function isWalkableStep(
  from: Vec2XZ,
  to: Vec2XZ,
  ignoreChairIds?: Set<string>,
  margin: number = NAV_CONSTANTS.furnitureMargin,
): boolean {
  if (!isWalkablePoint(to, ignoreChairIds, margin)) return false;
  return !segmentIntersectsObstacles(from, to, margin, ignoreChairIds);
}

/**
 * Clamps a candidate position strictly outside all non-ignored obstacles using the
 * unified `NAV_CONSTANTS.furnitureMargin` contract.
 */
export function clampOutsideForAgent(
  pt: Vec2XZ,
  ignoreChairIds?: Set<string>,
  margin: number = NAV_CONSTANTS.furnitureMargin,
): Vec2XZ {
  return clampToStudio(
    clampPointOutsideObstacles(pt, margin, ignoreChairIds),
  );
}

/**
 * Escape-only fallback when an agent starts inside an obstacle's margin band:
 * accepts a move only if it stays inside studio bounds, never crosses solid obstacle interiors,
 * and strictly increases obstacle clearance.
 */
function tryEscapeObstacleMargin(
  agent: NavAgentState,
  from: Vec2XZ,
  candidates: Vec2XZ[],
  stepDist: number,
  ignoreChairIds?: Set<string>,
): boolean {
  const curClearance = minDistanceToObstacles(from, ignoreChairIds);
  if (curClearance >= NAV_CONSTANTS.furnitureMargin) {
    return false;
  }

  let bestX = from.x;
  let bestZ = from.z;
  let bestClearance = curClearance + 1e-4;
  let found = false;

  const evaluateCandidate = (cand: Vec2XZ) => {
    if (
      cand.x < WALK_MIN_X ||
      cand.x > WALK_MAX_X ||
      cand.z < WALK_MIN_Z ||
      cand.z > WALK_MAX_Z
    ) {
      return;
    }
    if (segmentIntersectsObstacles(from, cand, 0, ignoreChairIds)) {
      return;
    }
    const clearance = minDistanceToObstacles(cand, ignoreChairIds);
    if (clearance > 0 && clearance > bestClearance) {
      bestClearance = clearance;
      bestX = cand.x;
      bestZ = cand.z;
      found = true;
    }
  };

  for (let i = 0; i < candidates.length; i++) {
    evaluateCandidate(candidates[i]);
  }

  // Also test stepping directly toward the nearest strictly-outside clamped position
  const clamped = clampOutsideForAgent(from, ignoreChairIds, NAV_CONSTANTS.furnitureMargin);
  const escDx = clamped.x - from.x;
  const escDz = clamped.z - from.z;
  const escLen = Math.hypot(escDx, escDz);
  if (escLen > 1e-4) {
    const moveLen = Math.min(escLen, Math.max(stepDist, 0.04));
    clampToStudioInto(
      from.x + (escDx / escLen) * moveLen,
      from.z + (escDz / escLen) * moveLen,
      _navEscapeCand,
    );
    evaluateCandidate(_navEscapeCand);
  }

  if (found) {
    agent.x = bestX;
    agent.z = bestZ;
    return true;
  }
  return false;
}

/**
 * De-conflicts target stations across all characters so no two characters ever
 * target the exact same stand/chat coordinate or clip into each other or furniture.
 * Seated chair stations retain their exact coordinates; standing/patrol targets
 * apply deterministic spiral micro-offsets when within `minTargetClearance`.
 */
export function deconflictTargetStations(
  entries: Array<{ id: string; station: CharacterStation3D }>,
  minClearance: number = NAV_CONSTANTS.minTargetClearance,
): Map<string, CharacterStation3D> {
  const result = new Map<string, CharacterStation3D>();
  const reserved: Array<{ id: string; x: number; z: number }> = [];

  // Seated stations reserve their exact chair/sofa coordinates first
  const ordered = [...entries].sort((a, b) => {
    const aSeat = isStationSeated(a.station) ? 0 : 1;
    const bSeat = isStationSeated(b.station) ? 0 : 1;
    if (aSeat !== bSeat) return aSeat - bSeat;
    return a.id.localeCompare(b.id);
  });

  for (const entry of ordered) {
    const st = entry.station;
    if (isStationSeated(st)) {
      result.set(entry.id, st);
      reserved.push({ id: entry.id, x: st.x, z: st.z });
      continue;
    }

    const conflicts = (x: number, z: number) =>
      reserved.some((r) => Math.hypot(r.x - x, r.z - z) < minClearance);

    if (!conflicts(st.x, st.z)) {
      result.set(entry.id, st);
      reserved.push({ id: entry.id, x: st.x, z: st.z });
      continue;
    }

    // Search deterministic concentric rings for the closest obstacle-free slot
    let chosen: CharacterStation3D = st;
    let found = false;
    const radii = [0.45, 0.85, 1.25, 1.65];
    const angleSteps = 12;
    for (const r of radii) {
      if (found) break;
      for (let k = 0; k < angleSteps; k++) {
        const angle = (k / angleSteps) * Math.PI * 2;
        const cand = clampToStudio({
          x: st.x + Math.cos(angle) * r,
          z: st.z + Math.sin(angle) * r,
        });
        if (!conflicts(cand.x, cand.z) && isWalkablePoint(cand, undefined, NAV_CONSTANTS.furnitureMargin)) {
          chosen = { ...st, x: cand.x, z: cand.z };
          found = true;
          break;
        }
      }
    }

    result.set(entry.id, chosen);
    reserved.push({ id: entry.id, x: chosen.x, z: chosen.z });
  }

  return result;
}

/**
 * Finds an alternate unobstructed corridor waypoint when a character's primary
 * corridor junction is congested or blocked.
 */
function findAlternateCorridorPath(
  agent: NavAgentState,
  goal: Vec2XZ,
  others: NavAgentState[],
): Vec2XZ[] {
  const localChairs = getContainingChairIds(
    { x: agent.x, z: agent.z },
    NAV_CONSTANTS.furnitureMargin + 0.02,
  );
  const ignoreChairs = localChairs.size > 0 ? localChairs : undefined;
  let bestNode: (typeof CORRIDOR_NODES)[number] | null = null;
  let bestScore = Infinity;
  let bestFallbackNode: (typeof CORRIDOR_NODES)[number] | null = null;
  let bestFallbackScore = Infinity;

  for (const node of CORRIDOR_NODES) {
    const distToAgent = Math.hypot(node.x - agent.x, node.z - agent.z);
    const distToGoal = Math.hypot(node.x - goal.x, node.z - goal.z);
    if (distToAgent < 0.4) continue;

    // Penalize nodes that have other characters nearby
    let crowdPenalty = 0;
    for (const o of others) {
      if (o === agent) continue;
      const d = Math.hypot(node.x - o.x, node.z - o.z);
      if (d < 1.6) {
        crowdPenalty += (1.6 - d) * 3.5;
      }
    }

    const score = distToAgent * 0.75 + distToGoal + crowdPenalty;
    // Never pick an alternate corridor node across a glass wall or desk unless all nodes are obstructed
    if (
      segmentIntersectsObstacles(
        { x: agent.x, z: agent.z },
        node,
        NAV_CONSTANTS.furnitureMargin,
        ignoreChairs,
      )
    ) {
      const penalizedScore = score + 25;
      if (penalizedScore < bestFallbackScore) {
        bestFallbackScore = penalizedScore;
        bestFallbackNode = node;
      }
      continue;
    }

    if (score < bestScore) {
      bestScore = score;
      bestNode = node;
    }
  }

  const chosenNode = bestNode ?? bestFallbackNode;
  if (!chosenNode) {
    return computeCorridorPath({ x: agent.x, z: agent.z }, goal);
  }

  const tail = computeCorridorPath({ x: chosenNode.x, z: chosenNode.z }, goal);
  return [{ x: chosenNode.x, z: chosenNode.z }, ...tail];
}

function expDampScalar(current: number, target: number, lambda: number, dt: number): number {
  const cdt = Math.max(0, Math.min(dt, 0.1));
  if (cdt === 0 || lambda <= 0) return current;
  return current + (target - current) * (1 - Math.exp(-lambda * cdt));
}

/**
 * Advances all characters one simulation frame with:
 * 1. Continuous local steering & deterministic right-hand passing preference
 * 2. Yield priority rules (seated/stationary as soft obstacles; lower priority yields)
 * 3. Furniture-safe movement clamping (axis-sliding so characters never clip desks/walls)
 * 4. Anti-stuck / deadlock recovery watchdog (lateral sidestep + alternate corridor reroute)
 * 5. Furniture-safe pairwise separation enforcement
 */
export function stepCharacterNavigation(
  agents: NavAgentState[],
  dt: number,
  baseSpeed: number,
  outResults?: Map<string, NavStepResult>,
): Map<string, NavStepResult> {
  const clampedDt = Math.max(0.001, Math.min(dt, 0.08));
  const results = outResults ?? new Map<string, NavStepResult>();

  // Precompute normalized desired direction for each agent (reusing pooled Vec2XZ entries)
  _navDesiredDirs.clear();
  let dirPoolIdx = 0;
  for (let i = 0; i < agents.length; i++) {
    const agent = agents[i];
    if (!agent.isStandingUp && agent.waypoints.length > 0) {
      const wp = agent.waypoints[0];
      const dx = wp.x - agent.x;
      const dz = wp.z - agent.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-4) {
        let vec = _navDirPool[dirPoolIdx];
        if (!vec) {
          vec = { x: 0, z: 0 };
          _navDirPool[dirPoolIdx] = vec;
        }
        dirPoolIdx++;
        vec.x = dx / len;
        vec.z = dz / len;
        _navDesiredDirs.set(agent.id, vec);
      }
    }
  }

  for (let aIdx = 0; aIdx < agents.length; aIdx++) {
    const agent = agents[aIdx];
    let pose: CharacterPoseType = agent.targetStation.pose;
    let desiredHeading = agent.targetStation.facingY;

    if (agent.isStandingUp) {
      agent.isSeated = false;
      agent.currentSpeed = expDampScalar(agent.currentSpeed, 0, 12.0, clampedDt);
      pose = 'idle';
      if (agent.waypoints.length > 0) {
        const wp = agent.waypoints[0];
        desiredHeading = Math.atan2(wp.x - agent.x, wp.z - agent.z);
      }
      setStepResult(results, agent.id, pose, desiredHeading);
      continue;
    }

    if (agent.waypoints.length === 0) {
      agent.isSeated = isWithinSeatedStationProximity(agent, agent.targetStation);
      agent.stuckCount = 0;
      agent.progressTimer = 0;
      agent.sidestepTimer = 0;
      agent.yieldBackoffTimer = 0;
      agent.backoffRetryCount = 0;

      // If a standing arrived character was politely nudged aside to let a teammate pass,
      // smoothly return to their target slot once the slot is unobstructed.
      if (!agent.isSeated) {
        const homeDx = agent.targetStation.x - agent.x;
        const homeDz = agent.targetStation.z - agent.z;
        const homeDist = Math.hypot(homeDx, homeDz);
        if (homeDist > 0.14) {
          let slotBlocked = false;
          const minClearSlot = NAV_CONSTANTS.minCharClearance * 0.92;
          for (let j = 0; j < agents.length; j++) {
            const o = agents[j];
            if (
              o !== agent &&
              Math.hypot(o.x - agent.targetStation.x, o.z - agent.targetStation.z) < minClearSlot
            ) {
              slotBlocked = true;
              break;
            }
          }
          if (!slotBlocked) {
            const returnSpeed = Math.min(baseSpeed * 0.75, Math.max(0.45, homeDist * 1.6));
            agent.currentSpeed = expDampScalar(agent.currentSpeed, returnSpeed, 8.5, clampedDt);
            const step = Math.min(homeDist, agent.currentSpeed * clampedDt);
            _navCurPos.x = agent.x;
            _navCurPos.z = agent.z;
            const cand = clampToStudioInto(
              agent.x + (homeDx / homeDist) * step,
              agent.z + (homeDz / homeDist) * step,
              _navCandFull,
            );
            const homeIgnore = populateAgentChairExclusions(agent, _navIgnoreChairsA, homeDist);
            if (isWalkableStep(_navCurPos, cand, homeIgnore, NAV_CONSTANTS.furnitureMargin)) {
              agent.x = cand.x;
              agent.z = cand.z;
              setStepResult(results, agent.id, 'walk', Math.atan2(homeDx, homeDz));
              continue;
            }
          }
        }
      }

      agent.currentSpeed = expDampScalar(agent.currentSpeed, 0, 11.0, clampedDt);
      setStepResult(results, agent.id, pose, desiredHeading);
      continue;
    }

    agent.isSeated = false;

    // Bounded yield & backoff pause: let nearby corridor blockers clear, then retry A* pathfinding
    if (agent.yieldBackoffTimer > 0) {
      agent.yieldBackoffTimer = Math.max(0, agent.yieldBackoffTimer - clampedDt);
      agent.currentSpeed = expDampScalar(agent.currentSpeed, 0, 10.0, clampedDt);
      if (agent.yieldBackoffTimer === 0) {
        _navCurPos.x = agent.x;
        _navCurPos.z = agent.z;
        const backoffIgnore = populateAgentChairExclusions(agent, _navIgnoreChairsA);
        const recoveryNode = findNearestCorridorNode(
          _navCurPos,
          backoffIgnore,
          NAV_CONSTANTS.furnitureMargin,
        );
        const distToRecovery = Math.hypot(
          recoveryNode.x - agent.x,
          recoveryNode.z - agent.z,
        );
        if (distToRecovery > 0.35 && agent.backoffRetryCount % 2 === 1) {
          const recoveryTail = computeCorridorPath(
            { x: recoveryNode.x, z: recoveryNode.z },
            agent.targetStation,
          );
          agent.waypoints = [
            { x: recoveryNode.x, z: recoveryNode.z },
            ...recoveryTail,
          ];
        } else {
          agent.waypoints = findAlternateCorridorPath(agent, agent.targetStation, agents);
        }
        agent.progressTimer = 0;
        agent.lastCheckX = agent.x;
        agent.lastCheckZ = agent.z;
      }
      setStepResult(results, agent.id, 'idle', agent.facingY);
      continue;
    }

    // Pop any intermediate waypoints already within pass-through radius, OR bypassed
    // because another character is standing on top of that corridor junction —
    // ONLY when the line segment to the next waypoint is strictly clear of all walls/furniture
    // (ignoring only the agent's own local chair IDs).
    while (agent.waypoints.length > 1) {
      const wp = agent.waypoints[0];
      const nextWp = agent.waypoints[1];
      const lastWp = agent.waypoints[agent.waypoints.length - 1];
      const dWp = Math.hypot(wp.x - agent.x, wp.z - agent.z);
      const dGoal = Math.hypot(lastWp.x - agent.x, lastWp.z - agent.z);
      _navCurPos.x = agent.x;
      _navCurPos.z = agent.z;
      const skipIgnoreChairs = populateAgentChairExclusions(
        agent,
        _navIgnoreChairsA,
        dGoal,
      );
      const canSeeNext = !segmentIntersectsObstacles(
        _navCurPos,
        nextWp,
        NAV_CONSTANTS.furnitureMargin,
        skipIgnoreChairs,
      );
      if (dWp <= NAV_CONSTANTS.intermediateWpRadius && canSeeNext) {
        agent.waypoints.shift();
        continue;
      }
      if (dWp <= 0.14) {
        agent.waypoints.shift();
        continue;
      }
      let wpOccupied = false;
      if (dWp < 2.6 && canSeeNext) {
        for (let j = 0; j < agents.length; j++) {
          const o = agents[j];
          if (
            o !== agent &&
            Math.hypot(o.x - wp.x, o.z - wp.z) < NAV_CONSTANTS.minCharClearance
          ) {
            wpOccupied = true;
            break;
          }
        }
      }
      if (wpOccupied) {
        agent.waypoints.shift();
        continue;
      }
      break;
    }

    const wp = agent.waypoints[0];
    const isFinalWp = agent.waypoints.length === 1;
    const dx = wp.x - agent.x;
    const dz = wp.z - agent.z;
    const dist = Math.hypot(dx, dz);
    const arriveThreshold = isFinalWp
      ? NAV_CONSTANTS.finalWpRadius
      : NAV_CONSTANTS.intermediateWpRadius;

    if (dist <= arriveThreshold) {
      if (isFinalWp) {
        agent.x = wp.x;
        agent.z = wp.z;
      }
      agent.waypoints.shift();
      if (agent.waypoints.length === 0) {
        agent.currentSpeed = expDampScalar(agent.currentSpeed, 0, 11.0, clampedDt);
        agent.isSeated = isWithinSeatedStationProximity(agent, agent.targetStation);
        agent.stuckCount = 0;
        agent.progressTimer = 0;
        agent.sidestepTimer = 0;
        agent.yieldBackoffTimer = 0;
        agent.backoffRetryCount = 0;
        setStepResult(
          results,
          agent.id,
          agent.targetStation.pose,
          agent.targetStation.facingY,
        );
        continue;
      }
    }

    // Re-read current active waypoint
    const activeWp = agent.waypoints[0];
    const adx = activeWp.x - agent.x;
    const adz = activeWp.z - agent.z;
    const adist = Math.hypot(adx, adz) || 1e-4;
    const dirX = adx / adist;
    const dirZ = adz / adist;

    // Right-hand perpendicular vector in Three.js XZ plane (+Y up):
    // For forward (fx, fz), character's right side is (-fz, fx).
    const rightX = -dirZ;
    const rightZ = dirX;

    // Smooth braking when approaching final destination
    const finalWp = agent.waypoints[agent.waypoints.length - 1];
    const distToGoal = Math.hypot(finalWp.x - agent.x, finalWp.z - agent.z);
    const arriveScale =
      agent.waypoints.length === 1
        ? Math.min(1, Math.max(0.32, distToGoal / 0.55))
        : 1;

    // Ignore ONLY local chair AABBs (current chair being exited, or target chair within approach distance)
    _navCurPos.x = agent.x;
    _navCurPos.z = agent.z;
    const ignoreChairs = populateAgentChairExclusions(
      agent,
      _navIgnoreChairsA,
      distToGoal,
    );

    // 1. Dynamic Inter-Character Avoidance (Right-hand passing + Yield priority + Stationary routing)
    let steerX = 0;
    let steerZ = 0;
    let speedFactor = 1.0;
    const speedScale = Math.max(0.65, Math.min(1.25, baseSpeed / 1.48));

    for (let j = 0; j < agents.length; j++) {
      const other = agents[j];
      if (other === agent) continue;
      const toOtherX = other.x - agent.x;
      const toOtherZ = other.z - agent.z;
      const od = Math.hypot(toOtherX, toOtherZ);
      if (od < 0.001 || od >= NAV_CONSTANTS.avoidanceRadius) continue;

      const ahead = toOtherX * dirX + toOtherZ * dirZ;
      const lateral = toOtherX * rightX + toOtherZ * rightZ;
      const proximity = (NAV_CONSTANTS.avoidanceRadius - od) / NAV_CONSTANTS.avoidanceRadius;
      const otherDir = _navDesiredDirs.get(other.id);
      const otherIsStationary = !otherDir || other.isSeated;

      // Only apply directional sidestep if the other character is ahead (stationary obstacles behind us should not steer us sideways)
      if (ahead > (otherIsStationary ? 0.05 : -0.3)) {
        // Check if right-hand sidestep is clear of walls/furniture (using 0.42m probe so
        // head-on passing works cleanly inside 1.15m-wide aisles without flipping both agents to the same side)
        _navRightProbe.x = agent.x + rightX * 0.42;
        _navRightProbe.z = agent.z + rightZ * 0.42;
        _navLeftProbe.x = agent.x - rightX * 0.42;
        _navLeftProbe.z = agent.z - rightZ * 0.42;
        const rightClear = isWalkableStep(
          _navCurPos,
          _navRightProbe,
          ignoreChairs,
          NAV_CONSTANTS.furnitureMargin,
        );
        const leftClear = isWalkableStep(
          _navCurPos,
          _navLeftProbe,
          ignoreChairs,
          NAV_CONSTANTS.furnitureMargin,
        );

        let sideSign = 1; // Default right-hand passing rule
        if (otherIsStationary) {
          // Route cleanly around stationary/seated obstacle on the side we are already biased toward
          if (Math.abs(lateral) > 0.12) {
            sideSign = lateral > 0 ? -1 : 1; // If obstacle is to our right, go left
          } else {
            sideSign = rightClear ? 1 : -1;
          }
          if (sideSign === 1 && !rightClear && leftClear) sideSign = -1;
          if (sideSign === -1 && !leftClear && rightClear) sideSign = 1;
        } else {
          // Both moving: check head-on crossing
          const headingDot = dirX * otherDir.x + dirZ * otherDir.z;
          const isHeadOn = headingDot < -0.25;
          if (!rightClear && leftClear) {
            sideSign = -1;
          } else {
            sideSign = 1;
          }

          if (isHeadOn) {
            // Yield priority: lower-priority character steps wider & moderates speed
            const yields = agent.priorityRank < other.priorityRank;
            const yieldBoost = yields ? 1.45 : 0.78;
            steerX += rightX * sideSign * proximity * 1.95 * yieldBoost * speedScale;
            steerZ += rightZ * sideSign * proximity * 1.95 * yieldBoost * speedScale;
            if (yields && od < 1.2) {
              speedFactor = Math.min(speedFactor, 0.72);
            }
            continue;
          }
        }

        const lateralStrength = (otherIsStationary ? 1.75 : 1.3) * speedScale;
        steerX += rightX * sideSign * proximity * lateralStrength;
        steerZ += rightZ * sideSign * proximity * lateralStrength;
      }

      // Soft radial push when very close (< 1.12m) to prevent any mesh overlap without overpowering forward motion
      if (od < 1.12) {
        const repelGain = otherIsStationary ? 0.95 : 1.35;
        const repel = ((1.12 - od) / 1.12) * repelGain * speedScale;
        steerX -= (toOtherX / od) * repel;
        steerZ -= (toOtherZ / od) * repel;
      }
    }

    // 2. Apply active anti-stuck sidestep impulse if recovering from a stall
    if (agent.sidestepTimer > 0) {
      agent.sidestepTimer = Math.max(0, agent.sidestepTimer - clampedDt);
      steerX = steerX * 0.35 + agent.sidestepDirX * 1.65 * speedScale;
      steerZ = steerZ * 0.35 + agent.sidestepDirZ * 1.65 * speedScale;
    }

    // Combine forward goal velocity with steering
    const desiredSpeed = baseSpeed * arriveScale * speedFactor;
    agent.currentSpeed = expDampScalar(agent.currentSpeed, desiredSpeed, 9.5, clampedDt);

    let vx = dirX * agent.currentSpeed + steerX;
    let vz = dirZ * agent.currentSpeed + steerZ;
    const vMag = Math.hypot(vx, vz);
    const maxMoveSpeed = baseSpeed * 1.18;
    if (vMag > maxMoveSpeed) {
      vx = (vx / vMag) * maxMoveSpeed;
      vz = (vz / vMag) * maxMoveSpeed;
    }

    const stepDist = Math.min(
      agent.waypoints.length === 1 ? adist : maxMoveSpeed * clampedDt,
      Math.hypot(vx, vz) * clampedDt,
    );
    const normV = Math.hypot(vx, vz) || 1;
    const moveX = (vx / normV) * stepDist;
    const moveZ = (vz / normV) * stepDist;

    // 3. Furniture- & wall-safe movement clamping with axis-sliding & escape-only fallback
    _navCurPos.x = agent.x;
    _navCurPos.z = agent.z;
    const candFull = clampToStudioInto(agent.x + moveX, agent.z + moveZ, _navCandFull);
    if (isWalkableStep(_navCurPos, candFull, ignoreChairs, NAV_CONSTANTS.furnitureMargin)) {
      agent.x = candFull.x;
      agent.z = candFull.z;
    } else {
      const candX = clampToStudioInto(agent.x + moveX, agent.z, _navCandX);
      const candZ = clampToStudioInto(agent.x, agent.z + moveZ, _navCandZ);
      const xOk = isWalkableStep(_navCurPos, candX, ignoreChairs, NAV_CONSTANTS.furnitureMargin);
      const zOk = isWalkableStep(_navCurPos, candZ, ignoreChairs, NAV_CONSTANTS.furnitureMargin);
      if (xOk && (!zOk || Math.abs(moveX) >= Math.abs(moveZ))) {
        agent.x = candX.x;
      } else if (zOk) {
        agent.z = candZ.z;
      } else {
        const directCand = clampToStudioInto(
          agent.x + dirX * stepDist * 0.6,
          agent.z + dirZ * stepDist * 0.6,
          _navDirectCand,
        );
        if (isWalkableStep(_navCurPos, directCand, ignoreChairs, NAV_CONSTANTS.furnitureMargin)) {
          agent.x = directCand.x;
          agent.z = directCand.z;
        } else {
          // Escape-only fallback: if starting inside an obstacle margin, only accept a move
          // that strictly increases obstacle clearance without entering solid AABBs
          tryEscapeObstacleMargin(
            agent,
            _navCurPos,
            _navEscapeCandidates,
            stepDist,
            ignoreChairs,
          );
        }
      }
    }

    // 4. Anti-Stuck / Deadlock Recovery Watchdog
    agent.progressTimer += clampedDt;
    if (agent.progressTimer >= NAV_CONSTANTS.stuckCheckWindowSec) {
      const netProgress = Math.hypot(
        agent.x - agent.lastCheckX,
        agent.z - agent.lastCheckZ,
      );
      agent.lastCheckX = agent.x;
      agent.lastCheckZ = agent.z;
      agent.progressTimer = 0;

      if (distToGoal > 0.32 && netProgress < NAV_CONSTANTS.stuckMinProgressM) {
        agent.stuckCount += 1;
        if (agent.stuckCount === 1 || agent.stuckCount === 2) {
          // Level 1 recovery: clean lateral sidestep impulse away from nearby blockers on the clearest side
          _navCurPos.x = agent.x;
          _navCurPos.z = agent.z;
          _navRightProbe.x = agent.x + rightX * 0.42;
          _navRightProbe.z = agent.z + rightZ * 0.42;
          _navLeftProbe.x = agent.x - rightX * 0.42;
          _navLeftProbe.z = agent.z - rightZ * 0.42;
          const rightOpen = isWalkableStep(
            _navCurPos,
            _navRightProbe,
            ignoreChairs,
            NAV_CONSTANTS.furnitureMargin,
          );
          const leftOpen = isWalkableStep(
            _navCurPos,
            _navLeftProbe,
            ignoreChairs,
            NAV_CONSTANTS.furnitureMargin,
          );
          let sign = rightOpen ? 1 : -1;
          if (rightOpen && leftOpen) {
            // Prefer the side farther from the nearest ahead character; flip on stuckCount === 2
            let rightCrowd = 0;
            let leftCrowd = 0;
            for (let j = 0; j < agents.length; j++) {
              const o = agents[j];
              if (o === agent) continue;
              const dr = Math.hypot(o.x - _navRightProbe.x, o.z - _navRightProbe.z);
              const dl = Math.hypot(o.x - _navLeftProbe.x, o.z - _navLeftProbe.z);
              if (dr < 1.5) rightCrowd += 1.5 - dr;
              if (dl < 1.5) leftCrowd += 1.5 - dl;
            }
            sign = rightCrowd <= leftCrowd ? 1 : -1;
            if (agent.stuckCount === 2) sign = -sign;
          }
          agent.sidestepDirX = rightX * sign;
          agent.sidestepDirZ = rightZ * sign;
          agent.sidestepTimer =
            agent.stuckCount === 2
              ? NAV_CONSTANTS.sidestepDurationSec * 1.4
              : NAV_CONSTANTS.sidestepDurationSec;
        } else if (agent.stuckCount > NAV_CONSTANTS.maxStuckReroutes) {
          // Bounded yield + backoff A* replanning (never clear waypoints while still far from targetStation)
          _navCurPos.x = agent.x;
          _navCurPos.z = agent.z;
          const recoveryNode = findNearestCorridorNode(
            _navCurPos,
            ignoreChairs,
            NAV_CONSTANTS.furnitureMargin,
          );
          const distToRecovery = Math.hypot(
            recoveryNode.x - agent.x,
            recoveryNode.z - agent.z,
          );
          if (distToRecovery > 0.35) {
            const recoveryTail = computeCorridorPath(
              { x: recoveryNode.x, z: recoveryNode.z },
              finalWp,
            );
            agent.waypoints = [
              { x: recoveryNode.x, z: recoveryNode.z },
              ...recoveryTail,
            ];
          } else {
            agent.waypoints = findAlternateCorridorPath(agent, finalWp, agents);
          }
          agent.backoffRetryCount = Math.min(agent.backoffRetryCount + 1, 6);
          const priorityJitter = (agent.priorityRank % 5) * 0.03;
          agent.yieldBackoffTimer = Math.min(
            NAV_CONSTANTS.yieldBackoffMaxSec,
            NAV_CONSTANTS.yieldBackoffBaseSec +
              (agent.backoffRetryCount - 1) * NAV_CONSTANTS.yieldBackoffStepSec +
              priorityJitter,
          );
          agent.stuckCount = 0;
          agent.sidestepTimer = 0;
          agent.sidestepDirX = 0;
          agent.sidestepDirZ = 0;
        } else {
          // Level 2 recovery: reroute through an alternate uncongested corridor node
          agent.waypoints = findAlternateCorridorPath(agent, finalWp, agents);
          agent.sidestepTimer = 0;
          agent.sidestepDirX = 0;
          agent.sidestepDirZ = 0;
        }
      } else if (netProgress >= 0.24) {
        agent.stuckCount = 0;
        agent.backoffRetryCount = 0;
      }
    }

    pose = 'walk';
    desiredHeading = Math.hypot(vx, vz) > 1e-3 ? Math.atan2(vx, vz) : agent.facingY;
    setStepResult(results, agent.id, pose, desiredHeading);
  }

  // 5. Furniture-safe runtime pairwise separation enforcement
  const minClear = NAV_CONSTANTS.minCharClearance;
  for (let i = 0; i < agents.length; i++) {
    for (let j = i + 1; j < agents.length; j++) {
      const a = agents[i];
      const b = agents[j];
      const aArrived = a.waypoints.length === 0;
      const bArrived = b.waypoints.length === 0;
      const aSeatedLock =
        a.isSeated &&
        aArrived &&
        isWithinSeatedStationProximity(a, a.targetStation);
      const bSeatedLock =
        b.isSeated &&
        bArrived &&
        isWithinSeatedStationProximity(b, b.targetStation);
      if (aSeatedLock && bSeatedLock) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      // Allow two actively walking agents to pass side-by-side in 1.15m narrow aisles
      // while preserving full minCharClearance around arrived/seated characters.
      const pairMinClear =
        !aArrived && !bArrived ? Math.min(minClear, 0.96) : minClear;
      if (d >= pairMinClear) continue;

      const nx = d > 0.001 ? dx / d : 1;
      const nz = d > 0.001 ? dz / d : 0;
      const overlap = (pairMinClear - d) * (1 - Math.exp(-10 * clampedDt));

      let shareA = 0.5;
      let shareB = 0.5;
      if (aSeatedLock) {
        shareA = 0;
        shareB = 1;
      } else if (bSeatedLock) {
        shareA = 1;
        shareB = 0;
      } else if (aArrived && !bArrived) {
        // Walker routes around arrived standing character; arrived character only yields slightly
        shareA = 0.15;
        shareB = 0.85;
      } else if (bArrived && !aArrived) {
        shareA = 0.85;
        shareB = 0.15;
      }

      if (shareA > 0) {
        const ignoreChairA = populateAgentChairExclusions(a, _navIgnoreChairsA);
        _navCurPos.x = a.x;
        _navCurPos.z = a.z;
        clampToStudioInto(a.x - nx * overlap * shareA, a.z - nz * overlap * shareA, _navSepCand);
        const na = clampOutsideForAgent(_navSepCand, ignoreChairA, NAV_CONSTANTS.furnitureMargin);
        if (isWalkableStep(_navCurPos, na, ignoreChairA, NAV_CONSTANTS.furnitureMargin)) {
          a.x = na.x;
          a.z = na.z;
        }
      }
      if (shareB > 0) {
        const ignoreChairB = populateAgentChairExclusions(b, _navIgnoreChairsB);
        _navCurPos.x = b.x;
        _navCurPos.z = b.z;
        clampToStudioInto(b.x + nx * overlap * shareB, b.z + nz * overlap * shareB, _navSepCand);
        const nb = clampOutsideForAgent(_navSepCand, ignoreChairB, NAV_CONSTANTS.furnitureMargin);
        if (isWalkableStep(_navCurPos, nb, ignoreChairB, NAV_CONSTANTS.furnitureMargin)) {
          b.x = nb.x;
          b.z = nb.z;
        }
      }
    }
  }

  return results;
}
