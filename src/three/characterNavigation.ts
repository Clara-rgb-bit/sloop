import {
  CHAIR_AABB_IDS,
  computeCorridorPath,
  CORRIDOR_NODES,
  pointIntersectsFurniture,
  segmentIntersectsAnyObstacle,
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
}

export interface NavStepResult {
  pose: CharacterPoseType;
  desiredHeading: number;
}

function clampToStudio(pt: Vec2XZ): Vec2XZ {
  return {
    x: Math.max(WALK_MIN_X, Math.min(WALK_MAX_X, pt.x)),
    z: Math.max(WALK_MIN_Z, Math.min(WALK_MAX_Z, pt.z)),
  };
}

function isSeatedPose(pose: CharacterPoseType): boolean {
  return pose === 'sit_type' || pose === 'sip_coffee';
}

/**
 * Deterministic numeric priority rank from character ID so passing preferences
 * are 100% consistent across frames (zero symmetric oscillation).
 */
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
    isSeated: isSeatedPose(station.pose),
    isStandingUp: false,
    progressTimer: 0,
    lastCheckX: station.x,
    lastCheckZ: station.z,
    stuckCount: 0,
    sidestepTimer: 0,
    sidestepDirX: 0,
    sidestepDirZ: 0,
  };
}

/**
 * Checks whether a position is free of furniture, ignoring chair AABBs when
 * the character is entering/exiting a seated chair station.
 */
function isWalkablePoint(
  pt: Vec2XZ,
  allowChairs: boolean,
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
  return !pointIntersectsFurniture(
    pt,
    margin,
    allowChairs ? CHAIR_AABB_IDS : undefined,
  );
}

/**
 * Checks whether moving along line segment `from -> to` stays strictly inside
 * walkable bounds and never clips or tunnels through any wall, glass partition,
 * or furniture AABB.
 */
function isSegmentWalkable(
  from: Vec2XZ,
  to: Vec2XZ,
  allowChairs: boolean,
  margin: number = NAV_CONSTANTS.furnitureMargin,
): boolean {
  if (
    to.x < WALK_MIN_X ||
    to.x > WALK_MAX_X ||
    to.z < WALK_MIN_Z ||
    to.z > WALK_MAX_Z
  ) {
    return false;
  }
  return !segmentIntersectsAnyObstacle(
    from,
    to,
    margin,
    allowChairs ? CHAIR_AABB_IDS : undefined,
  );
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

  // Seated stations reserve their exact chair coordinates first
  const ordered = [...entries].sort((a, b) => {
    const aSeat = isSeatedPose(a.station.pose) ? 0 : 1;
    const bSeat = isSeatedPose(b.station.pose) ? 0 : 1;
    if (aSeat !== bSeat) return aSeat - bSeat;
    return a.id.localeCompare(b.id);
  });

  for (const entry of ordered) {
    const st = entry.station;
    if (isSeatedPose(st.pose)) {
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
        if (!conflicts(cand.x, cand.z) && isWalkablePoint(cand, false, 0.16)) {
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
  const agentPos = { x: agent.x, z: agent.z };
  const allowChairs =
    pointIntersectsFurniture(agentPos, 0.16) &&
    !pointIntersectsFurniture(agentPos, 0.16, CHAIR_AABB_IDS);

  let bestNode: (typeof CORRIDOR_NODES)[number] | null = null;
  let bestScore = Infinity;

  for (const node of CORRIDOR_NODES) {
    const distToAgent = Math.hypot(node.x - agent.x, node.z - agent.z);
    const distToGoal = Math.hypot(node.x - goal.x, node.z - goal.z);
    if (distToAgent < 0.4) continue;
    // Never pick an alternate corridor node across a glass wall or furniture obstacle
    if (!isSegmentWalkable(agentPos, node, allowChairs, 0.22)) continue;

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
    if (score < bestScore) {
      bestScore = score;
      bestNode = node;
    }
  }

  if (!bestNode) {
    return computeCorridorPath(agentPos, goal);
  }

  const tail = computeCorridorPath({ x: bestNode.x, z: bestNode.z }, goal);
  return [{ x: bestNode.x, z: bestNode.z }, ...tail];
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
): Map<string, NavStepResult> {
  const clampedDt = Math.max(0.001, Math.min(dt, 0.08));
  const results = new Map<string, NavStepResult>();

  // Precompute normalized desired direction for each agent (used for head-on detection)
  const desiredDirs = new Map<string, Vec2XZ>();
  for (const agent of agents) {
    if (!agent.isStandingUp && agent.waypoints.length > 0) {
      const wp = agent.waypoints[0];
      const dx = wp.x - agent.x;
      const dz = wp.z - agent.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-4) {
        desiredDirs.set(agent.id, { x: dx / len, z: dz / len });
      }
    }
  }

  for (const agent of agents) {
    let pose: CharacterPoseType = agent.targetStation.pose;
    let desiredHeading = agent.targetStation.facingY;

    if (agent.isStandingUp) {
      agent.currentSpeed = expDampScalar(agent.currentSpeed, 0, 12.0, clampedDt);
      pose = 'idle';
      if (agent.waypoints.length > 0) {
        const wp = agent.waypoints[0];
        desiredHeading = Math.atan2(wp.x - agent.x, wp.z - agent.z);
      }
      results.set(agent.id, { pose, desiredHeading });
      continue;
    }

    if (agent.waypoints.length === 0) {
      agent.isSeated = isSeatedPose(agent.targetStation.pose);
      agent.stuckCount = 0;
      agent.progressTimer = 0;
      agent.sidestepTimer = 0;

      // If a standing arrived character was politely nudged aside to let a teammate pass,
      // smoothly return to their target slot once the slot is unobstructed.
      if (!agent.isSeated) {
        const homeDx = agent.targetStation.x - agent.x;
        const homeDz = agent.targetStation.z - agent.z;
        const homeDist = Math.hypot(homeDx, homeDz);
        if (homeDist > 0.14) {
          const slotBlocked = agents.some(
            (o) =>
              o !== agent &&
              Math.hypot(o.x - agent.targetStation.x, o.z - agent.targetStation.z) <
                NAV_CONSTANTS.minCharClearance * 0.92,
          );
          if (!slotBlocked) {
            const returnSpeed = Math.min(baseSpeed * 0.75, Math.max(0.45, homeDist * 1.6));
            agent.currentSpeed = expDampScalar(agent.currentSpeed, returnSpeed, 8.5, clampedDt);
            const step = Math.min(homeDist, agent.currentSpeed * clampedDt);
            const cand = clampToStudio({
              x: agent.x + (homeDx / homeDist) * step,
              z: agent.z + (homeDz / homeDist) * step,
            });
            if (isSegmentWalkable({ x: agent.x, z: agent.z }, cand, false, 0.2)) {
              agent.x = cand.x;
              agent.z = cand.z;
            }
            results.set(agent.id, {
              pose: 'walk',
              desiredHeading: Math.atan2(homeDx, homeDz),
            });
            continue;
          }
        }
      }

      agent.currentSpeed = expDampScalar(agent.currentSpeed, 0, 11.0, clampedDt);
      results.set(agent.id, { pose, desiredHeading });
      continue;
    }

    agent.isSeated = false;

    // Pop any intermediate waypoints already within pass-through radius, OR bypassed
    // because another character is standing on top of that corridor junction —
    // ONLY if the resulting shortcut to the next waypoint has unobstructed line-of-sight.
    const preAllowChairs =
      pointIntersectsFurniture({ x: agent.x, z: agent.z }, 0.16) &&
      !pointIntersectsFurniture({ x: agent.x, z: agent.z }, 0.16, CHAIR_AABB_IDS);
    while (agent.waypoints.length > 1) {
      const wp = agent.waypoints[0];
      const nextWp = agent.waypoints[1];
      const dWp = Math.hypot(wp.x - agent.x, wp.z - agent.z);
      if (dWp <= 0.12) {
        agent.waypoints.shift();
        continue;
      }
      const nextClear = isSegmentWalkable(
        { x: agent.x, z: agent.z },
        nextWp,
        preAllowChairs,
        0.22,
      );
      if (dWp <= NAV_CONSTANTS.intermediateWpRadius && nextClear) {
        agent.waypoints.shift();
        continue;
      }
      const wpOccupied =
        dWp < 1.5 &&
        nextClear &&
        agents.some(
          (o) =>
            o !== agent &&
            Math.hypot(o.x - wp.x, o.z - wp.z) < NAV_CONSTANTS.minCharClearance,
        );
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
        agent.isSeated = isSeatedPose(agent.targetStation.pose);
        agent.stuckCount = 0;
        agent.progressTimer = 0;
        agent.sidestepTimer = 0;
        results.set(agent.id, {
          pose: agent.targetStation.pose,
          desiredHeading: agent.targetStation.facingY,
        });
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

    // Allow chair AABBs when close to starting or ending seated chair
    const allowChairs =
      (isSeatedPose(agent.targetStation.pose) && distToGoal < 1.1) ||
      pointIntersectsFurniture({ x: agent.x, z: agent.z }, 0.16) &&
        !pointIntersectsFurniture({ x: agent.x, z: agent.z }, 0.16, CHAIR_AABB_IDS);

    // 1. Dynamic Inter-Character Avoidance (Right-hand passing + Yield priority + Stationary routing)
    let steerX = 0;
    let steerZ = 0;
    let speedFactor = 1.0;

    for (const other of agents) {
      if (other === agent) continue;
      const toOtherX = other.x - agent.x;
      const toOtherZ = other.z - agent.z;
      const od = Math.hypot(toOtherX, toOtherZ);
      if (od < 0.001 || od >= NAV_CONSTANTS.avoidanceRadius) continue;

      const ahead = toOtherX * dirX + toOtherZ * dirZ;
      const lateral = toOtherX * rightX + toOtherZ * rightZ;
      const proximity = (NAV_CONSTANTS.avoidanceRadius - od) / NAV_CONSTANTS.avoidanceRadius;
      const otherDir = desiredDirs.get(other.id);
      const otherIsStationary = !otherDir || other.isSeated;

      // Only apply directional sidestep if the other character is ahead or closely alongside
      if (ahead > -0.3) {
        // Check if right-hand sidestep is clear of furniture; otherwise deterministically pick left
        const rightProbe = {
          x: agent.x + rightX * 0.58,
          z: agent.z + rightZ * 0.58,
        };
        const leftProbe = {
          x: agent.x - rightX * 0.58,
          z: agent.z - rightZ * 0.58,
        };
        const rightClear = isWalkablePoint(rightProbe, allowChairs, 0.18);
        const leftClear = isWalkablePoint(leftProbe, allowChairs, 0.18);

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
            steerX += rightX * sideSign * proximity * 1.95 * yieldBoost;
            steerZ += rightZ * sideSign * proximity * 1.95 * yieldBoost;
            if (yields && od < 1.2) {
              speedFactor = Math.min(speedFactor, 0.72);
            }
            continue;
          }
        }

        const lateralStrength = otherIsStationary ? 1.85 : 1.35;
        steerX += rightX * sideSign * proximity * lateralStrength;
        steerZ += rightZ * sideSign * proximity * lateralStrength;
      }

      // Soft radial push when very close (< 1.12m) to prevent any mesh overlap
      if (od < 1.12) {
        const repel = ((1.12 - od) / 1.12) * 1.55;
        steerX -= (toOtherX / od) * repel;
        steerZ -= (toOtherZ / od) * repel;
      }
    }

    // 2. Apply active anti-stuck sidestep impulse if recovering from a stall
    if (agent.sidestepTimer > 0) {
      agent.sidestepTimer = Math.max(0, agent.sidestepTimer - clampedDt);
      steerX += agent.sidestepDirX * 1.45;
      steerZ += agent.sidestepDirZ * 1.45;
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

    // 3. Furniture-safe movement clamping with segment verification & axis-sliding fallback
    const prevPos = { x: agent.x, z: agent.z };
    const candFull = clampToStudio({ x: agent.x + moveX, z: agent.z + moveZ });
    if (isSegmentWalkable(prevPos, candFull, allowChairs)) {
      agent.x = candFull.x;
      agent.z = candFull.z;
    } else {
      const candX = clampToStudio({ x: agent.x + moveX, z: agent.z });
      const candZ = clampToStudio({ x: agent.x, z: agent.z + moveZ });
      const xOk = isSegmentWalkable(prevPos, candX, allowChairs);
      const zOk = isSegmentWalkable(prevPos, candZ, allowChairs);
      if (xOk && (!zOk || Math.abs(moveX) >= Math.abs(moveZ))) {
        agent.x = candX.x;
      } else if (zOk) {
        agent.z = candZ.z;
      } else {
        // Fallback: gently step directly toward active waypoint only if segment stays clear
        const directCand = clampToStudio({
          x: agent.x + dirX * stepDist * 0.6,
          z: agent.z + dirZ * stepDist * 0.6,
        });
        if (isSegmentWalkable(prevPos, directCand, allowChairs, 0.16)) {
          agent.x = directCand.x;
          agent.z = directCand.z;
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
        if (agent.stuckCount === 1) {
          // Level 1 recovery: clean lateral sidestep impulse on the clearest side
          const rightOpen = isWalkablePoint(
            { x: agent.x + rightX * 0.6, z: agent.z + rightZ * 0.6 },
            allowChairs,
            0.16,
          );
          const sign = rightOpen ? 1 : -1;
          agent.sidestepDirX = rightX * sign;
          agent.sidestepDirZ = rightZ * sign;
          agent.sidestepTimer = NAV_CONSTANTS.sidestepDurationSec;
        } else {
          // Level 2 recovery: reroute through an alternate uncongested corridor node
          agent.waypoints = findAlternateCorridorPath(agent, finalWp, agents);
          const sign = agent.stuckCount % 2 === 0 ? 1 : -1;
          agent.sidestepDirX = rightX * sign;
          agent.sidestepDirZ = rightZ * sign;
          agent.sidestepTimer = NAV_CONSTANTS.sidestepDurationSec * 0.85;
        }
      } else if (netProgress >= 0.24) {
        agent.stuckCount = 0;
      }
    }

    pose = 'walk';
    desiredHeading = Math.atan2(vx, vz);
    results.set(agent.id, { pose, desiredHeading });
  }

  // 5. Furniture-safe runtime pairwise separation enforcement
  const minClear = NAV_CONSTANTS.minCharClearance;
  for (let i = 0; i < agents.length; i++) {
    for (let j = i + 1; j < agents.length; j++) {
      const a = agents[i];
      const b = agents[j];
      const aArrived = a.waypoints.length === 0;
      const bArrived = b.waypoints.length === 0;
      const aSeatedLock = a.isSeated && aArrived;
      const bSeatedLock = b.isSeated && bArrived;
      if (aSeatedLock && bSeatedLock) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d >= minClear) continue;

      const nx = d > 0.001 ? dx / d : 1;
      const nz = d > 0.001 ? dz / d : 0;
      const overlap = (minClear - d) * (1 - Math.exp(-10 * clampedDt));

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
        const prevA = { x: a.x, z: a.z };
        const na = clampToStudio({
          x: a.x - nx * overlap * shareA,
          z: a.z - nz * overlap * shareA,
        });
        const allowChairsA =
          (isSeatedPose(a.targetStation.pose) &&
            Math.hypot(a.x - a.targetStation.x, a.z - a.targetStation.z) < 1.1) ||
          (pointIntersectsFurniture(prevA, 0.16) &&
            !pointIntersectsFurniture(prevA, 0.16, CHAIR_AABB_IDS));
        if (isSegmentWalkable(prevA, na, allowChairsA, 0.2)) {
          a.x = na.x;
          a.z = na.z;
        }
      }
      if (shareB > 0) {
        const prevB = { x: b.x, z: b.z };
        const nb = clampToStudio({
          x: b.x + nx * overlap * shareB,
          z: b.z + nz * overlap * shareB,
        });
        const allowChairsB =
          (isSeatedPose(b.targetStation.pose) &&
            Math.hypot(b.x - b.targetStation.x, b.z - b.targetStation.z) < 1.1) ||
          (pointIntersectsFurniture(prevB, 0.16) &&
            !pointIntersectsFurniture(prevB, 0.16, CHAIR_AABB_IDS));
        if (isSegmentWalkable(prevB, nb, allowChairsB, 0.2)) {
          b.x = nb.x;
          b.z = nb.z;
        }
      }
    }
  }

  return results;
}
