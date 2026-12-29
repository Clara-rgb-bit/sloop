import { describe, expect, it } from 'vitest';
import {
  CHAIR_AABB_IDS,
  COLLABORATOR_STATIONS_3D,
  computeCorridorPath,
  CORRIDOR_EDGES,
  CORRIDOR_NODES,
  FURNITURE_AABBS,
  getContainingChairIds,
  isStationSeated,
  minDistanceToObstacles,
  PERMANENT_STATIONS_3D,
  pointIntersectsFurniture,
  segmentIntersectsAABB,
  segmentIntersectsObstacles,
  type CharacterStation3D,
  type Vec2XZ,
} from '../three/officeLayout';
import {
  clampOutsideForAgent,
  createNavAgentState,
  deconflictTargetStations,
  isWithinSeatedStationProximity,
  NAV_CONSTANTS,
  shouldRenderSeatedPose,
  stepCharacterNavigation,
  type NavAgentState,
} from '../three/characterNavigation';
import { computeBreakCharacterState } from '../three/socialBreakMode';

const MEETING_CHAIR_IDS = [
  'meeting-chair-n1',
  'meeting-chair-n2',
  'meeting-chair-n3',
  'meeting-chair-s1',
  'meeting-chair-s2',
  'meeting-chair-s3',
] as const;

const ALL_11_ROLES = [
  ...Object.keys(PERMANENT_STATIONS_3D),
  ...Object.keys(COLLABORATOR_STATIONS_3D),
];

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

function getWorkStationForPrReview(roleId: string): CharacterStation3D {
  const perm = PERMANENT_STATIONS_3D[roleId];
  if (perm) return perm.pr_review;
  const collab = COLLABORATOR_STATIONS_3D[roleId];
  return collab.stages.pr_review ?? collab.ambient;
}

describe('3D Office Navigation Hardening (Margins, Proximity Seating, Local Chair Exclusions)', () => {
  it('registers all six meeting-room conference chair AABBs without overlapping meeting-table or corridor edges, and marks deploy_release chairs seated', () => {
    const meetingTable = FURNITURE_AABBS.find((b) => b.id === 'meeting-table');
    expect(meetingTable).toBeDefined();

    const expectedCenters: Array<{ id: string; cx: number; cz: number }> = [
      { id: 'meeting-chair-n1', cx: 0.7, cz: -4.05 },
      { id: 'meeting-chair-n2', cx: 1.5, cz: -4.05 },
      { id: 'meeting-chair-n3', cx: 2.3, cz: -4.05 },
      { id: 'meeting-chair-s1', cx: 0.7, cz: -1.95 },
      { id: 'meeting-chair-s2', cx: 1.5, cz: -1.95 },
      { id: 'meeting-chair-s3', cx: 2.3, cz: -1.95 },
    ];

    const nodeMap = new Map(CORRIDOR_NODES.map((n) => [n.id, n]));

    for (const expected of expectedCenters) {
      expect(CHAIR_AABB_IDS.has(expected.id)).toBe(true);
      const box = FURNITURE_AABBS.find((b) => b.id === expected.id);
      expect(box, `Missing conference chair AABB "${expected.id}"`).toBeDefined();
      if (!box || !meetingTable) continue;

      expect((box.minX + box.maxX) / 2).toBeCloseTo(expected.cx, 3);
      expect((box.minZ + box.maxZ) / 2).toBeCloseTo(expected.cz, 3);
      expect(aabbsOverlap(box, meetingTable)).toBe(false);

      for (const other of FURNITURE_AABBS) {
        if (other.id === box.id) continue;
        expect(
          aabbsOverlap(box, other),
          `Conference chair "${box.id}" overlaps "${other.id}"`,
        ).toBe(false);
      }

      for (const [fromId, toId] of CORRIDOR_EDGES) {
        const a = nodeMap.get(fromId)!;
        const b = nodeMap.get(toId)!;
        expect(
          segmentIntersectsAABB(a, b, box, NAV_CONSTANTS.furnitureMargin),
          `Corridor edge ${fromId} -> ${toId} intersects "${box.id}"`,
        ).toBe(false);
      }
    }

    expect(MEETING_CHAIR_IDS).toHaveLength(6);
    expect(
      isStationSeated(COLLABORATOR_STATIONS_3D['temp-dev-engineer'].stages.deploy_release!),
    ).toBe(true);
    expect(
      isStationSeated(COLLABORATOR_STATIONS_3D['temp-test-engineer'].stages.deploy_release!),
    ).toBe(true);
  });

  it('keeps clampOutsideForAgent and pairwise separation strictly outside NAV_CONSTANTS.furnitureMargin of all non-ignored obstacles', () => {
    const probes: Vec2XZ[] = [
      { x: -3.5, z: 4.15 }, // near desk-island-core south edge
      { x: -1.5, z: -2.5 }, // near meeting-wall-left
      { x: 1.5, z: -2.2 }, // near meeting-table south edge
      { x: 1.5, z: -4.05 }, // inside meeting-chair-n2
      { x: 5.9, z: -1.0 }, // near perf-credenza
    ];

    for (const pt of probes) {
      const clamped = clampOutsideForAgent(pt, undefined, NAV_CONSTANTS.furnitureMargin);
      expect(
        pointIntersectsFurniture(clamped, NAV_CONSTANTS.furnitureMargin),
        `Clamped point (${clamped.x}, ${clamped.z}) still inside furnitureMargin band`,
      ).toBe(false);
    }

    // Pairwise separation between two nearby agents next to desk-island-core must never push either inside furnitureMargin
    const stationA: CharacterStation3D = {
      x: -3.6,
      z: 5.05,
      facingY: 0,
      pose: 'idle',
    };
    const stationB: CharacterStation3D = {
      x: -3.6,
      z: 5.35,
      facingY: Math.PI,
      pose: 'idle',
    };
    const agentA = createNavAgentState('sep-a', stationA);
    const agentB = createNavAgentState('sep-b', stationB);
    agentA.waypoints = [];
    agentB.waypoints = [];

    for (let step = 0; step < 60; step++) {
      stepCharacterNavigation([agentA, agentB], 1 / 60, 1.85);
      expect(
        pointIntersectsFurniture(agentA, NAV_CONSTANTS.furnitureMargin),
      ).toBe(false);
      expect(
        pointIntersectsFurniture(agentB, NAV_CONSTANTS.furnitureMargin),
      ).toBe(false);
    }
  });

  it('allows an escape-only fallback step that strictly increases obstacle clearance when starting inside a margin band', () => {
    const target: CharacterStation3D = {
      x: -0.65,
      z: 0.35,
      facingY: 0,
      pose: 'idle',
    };
    // Place agent inside desk-island-core's [0, 0.20) margin band (minZ = 2.25, so z = 2.12 has clearance 0.13m < 0.20m)
    const trapped = createNavAgentState('escape-test', {
      x: -3.6,
      z: 2.12,
      facingY: 0,
      pose: 'idle',
    });
    trapped.targetStation = target;
    trapped.waypoints = [{ x: -3.6, z: 0.35 }, { x: target.x, z: target.z }];

    const initialClearance = minDistanceToObstacles(trapped);
    expect(initialClearance).toBeLessThan(NAV_CONSTANTS.furnitureMargin);

    for (let i = 0; i < 30; i++) {
      stepCharacterNavigation([trapped], 1 / 60, 1.85);
    }
    const finalClearance = minDistanceToObstacles(trapped);
    expect(finalClearance).toBeGreaterThanOrEqual(NAV_CONSTANTS.furnitureMargin);
  });

  it('gates isSeated and shouldRenderSeatedPose strictly on physical proximity to a seated targetStation', () => {
    const seatedDesk = PERMANENT_STATIONS_3D.bJ12_be9kYk.dev_dispatch; // (-2.7, 4.38)
    const farAgent = createNavAgentState('far-sitter', {
      x: 4.15,
      z: 0.35,
      facingY: 0,
      pose: 'idle',
    });
    farAgent.targetStation = seatedDesk;
    farAgent.waypoints = []; // even if waypoints are empty, agent is ~8m away!

    stepCharacterNavigation([farAgent], 1 / 60, 1.85);

    expect(isWithinSeatedStationProximity(farAgent, seatedDesk)).toBe(false);
    expect(farAgent.isSeated).toBe(false);
    expect(shouldRenderSeatedPose(true, farAgent)).toBe(false);

    // Move agent directly onto the seated station
    farAgent.x = seatedDesk.x;
    farAgent.z = seatedDesk.z;
    stepCharacterNavigation([farAgent], 1 / 60, 1.85);

    expect(isWithinSeatedStationProximity(farAgent, seatedDesk)).toBe(true);
    expect(farAgent.isSeated).toBe(true);
    expect(shouldRenderSeatedPose(true, farAgent)).toBe(true);
  });

  it('completes 20 deterministic 11-agent 60fps break-to-pr_review simulations with 0 stuck aborts, 0 stranded agents (>0.35m), 0 mid-air sits, and 0 unrelated chair clips', () => {
    const dt = 1 / 60;
    const totalFrames = 25 * 60; // 25-second transition window
    const baseSpeed = 1.85;

    let stuckAborts = 0;
    let strandedAgents = 0;
    let midAirSits = 0;
    let unrelatedChairClips = 0;
    const strandedDetails: string[] = [];

    for (let run = 0; run < 20; run++) {
      const breakTick = run * 3;
      const sessionSeed = run + 1;

      const workTargets = deconflictTargetStations(
        ALL_11_ROLES.map((id) => ({
          id,
          station: getWorkStationForPrReview(id),
        })),
      );

      const agents: NavAgentState[] = [];
      const startChairByAgent = new Map<string, Set<string>>();
      const targetChairByAgent = new Map<string, Set<string>>();

      for (const id of ALL_11_ROLES) {
        const breakState = computeBreakCharacterState(id, breakTick, sessionSeed);
        const startStation = breakState?.station ?? getWorkStationForPrReview(id);
        const targetStation = workTargets.get(id)!;

        const agent = createNavAgentState(id, startStation);
        agent.targetStation = targetStation;
        agent.waypoints = computeCorridorPath(
          { x: startStation.x, z: startStation.z },
          { x: targetStation.x, z: targetStation.z },
        );
        agent.isSeated = false;

        agents.push(agent);
        startChairByAgent.set(id, getContainingChairIds(startStation, 0.22));
        targetChairByAgent.set(
          id,
          isStationSeated(targetStation)
            ? getContainingChairIds(targetStation, 0.22)
            : new Set<string>(),
        );
      }

      const prevWaypointCounts = new Map<string, number>(
        agents.map((a) => [a.id, a.waypoints.length]),
      );

      for (let frame = 0; frame < totalFrames; frame++) {
        stepCharacterNavigation(agents, dt, baseSpeed);

        for (const agent of agents) {
          const distToTarget = Math.hypot(
            agent.targetStation.x - agent.x,
            agent.targetStation.z - agent.z,
          );
          const prevWpCount = prevWaypointCounts.get(agent.id) ?? 0;

          // Stuck abort check: waypoints dropped to 0 while still far from target
          if (prevWpCount > 0 && agent.waypoints.length === 0 && distToTarget > 0.35) {
            stuckAborts += 1;
          }
          prevWaypointCounts.set(agent.id, agent.waypoints.length);

          // Mid-air sit check
          const rendersSeated = shouldRenderSeatedPose(
            isStationSeated(agent.targetStation),
            agent,
          );
          if (
            (agent.isSeated || rendersSeated) &&
            distToTarget > NAV_CONSTANTS.seatedArrivalTolerance
          ) {
            midAirSits += 1;
          }

          // Unrelated chair AABB clip check (strict interior intersection with any chair other than own start/target chair)
          const ownStart = startChairByAgent.get(agent.id)!;
          const ownTarget = targetChairByAgent.get(agent.id)!;
          for (const box of FURNITURE_AABBS) {
            if (!CHAIR_AABB_IDS.has(box.id)) continue;
            if (ownStart.has(box.id) || ownTarget.has(box.id)) continue;
            if (
              agent.x >= box.minX &&
              agent.x <= box.maxX &&
              agent.z >= box.minZ &&
              agent.z <= box.maxZ
            ) {
              unrelatedChairClips += 1;
            }
          }
        }
      }

      for (const agent of agents) {
        const finalDist = Math.hypot(
          agent.targetStation.x - agent.x,
          agent.targetStation.z - agent.z,
        );
        if (finalDist > 0.35) {
          strandedAgents += 1;
          strandedDetails.push(
            `run=${run} id=${agent.id} pos=(${agent.x.toFixed(2)},${agent.z.toFixed(2)}) target=(${agent.targetStation.x.toFixed(2)},${agent.targetStation.z.toFixed(2)}) dist=${finalDist.toFixed(2)}`,
          );
        }
      }
    }

    expect(stuckAborts, 'Expected 0 stuck watchdog aborts across 20 runs').toBe(0);
    expect(
      strandedAgents,
      `Expected 0 stranded agents (>0.35m) across 20 runs: ${strandedDetails.join(' | ')}`,
    ).toBe(0);
    expect(midAirSits, 'Expected 0 mid-air sits across 20 runs').toBe(0);
    expect(unrelatedChairClips, 'Expected 0 unrelated chair clips across 20 runs').toBe(0);
  });

  it('does not shift a blocked intermediate waypoint at 0.15m <= dist <= 0.34m until dist <= 0.14m or canSeeNext is true', () => {
    const desk = FURNITURE_AABBS.find((b) => b.id === 'desk-island-core');
    expect(desk).toBeDefined();
    if (!desk) return;

    const cornerWp: Vec2XZ = { x: desk.minX - 0.35, z: desk.minZ - 0.35 };
    const blockedNextWp: Vec2XZ = { x: desk.minX + 0.5, z: desk.minZ - 0.35 };
    const clearNextWp: Vec2XZ = { x: cornerWp.x, z: cornerWp.z - 0.6 };

    // Start 0.25m from cornerWp (within intermediateWpRadius 0.34m, outside 0.14m) with desk blocking sight to blockedNextWp
    const startStation: CharacterStation3D = {
      x: cornerWp.x,
      z: cornerWp.z + 0.25,
      facingY: Math.PI,
      pose: 'idle',
    };
    const agent = createNavAgentState('corner-guard', startStation);
    agent.targetStation = { x: blockedNextWp.x, z: blockedNextWp.z, facingY: 0, pose: 'idle' };
    agent.waypoints = [{ ...cornerWp }, { ...blockedNextWp }];

    expect(
      segmentIntersectsObstacles(
        { x: agent.x, z: agent.z },
        blockedNextWp,
        NAV_CONSTANTS.furnitureMargin,
      ),
    ).toBe(true);

    // Stepping from 0.25m away must NOT shift the blocked corner waypoint early
    stepCharacterNavigation([agent], 1 / 60, 1.85);
    expect(agent.waypoints).toHaveLength(2);
    expect(agent.waypoints[0]).toEqual(cornerWp);

    // Once within 0.14m of the blocked corner waypoint, it SHOULD shift to blockedNextWp
    agent.x = cornerWp.x;
    agent.z = cornerWp.z + 0.12;
    stepCharacterNavigation([agent], 1 / 60, 1.85);
    expect(agent.waypoints).toHaveLength(1);
    expect(agent.waypoints[0]).toEqual(blockedNextWp);

    // Conversely, at 0.25m away with clear line of sight (canSeeNext = true), it SHOULD shift immediately
    const clearAgent = createNavAgentState('corner-clear', startStation);
    clearAgent.targetStation = { x: clearNextWp.x, z: clearNextWp.z, facingY: 0, pose: 'idle' };
    clearAgent.waypoints = [{ ...cornerWp }, { ...clearNextWp }];
    expect(
      segmentIntersectsObstacles(
        { x: clearAgent.x, z: clearAgent.z },
        clearNextWp,
        NAV_CONSTANTS.furnitureMargin,
      ),
    ).toBe(false);

    stepCharacterNavigation([clearAgent], 1 / 60, 1.85);
    expect(clearAgent.waypoints).toHaveLength(1);
    expect(clearAgent.waypoints[0]).toEqual(clearNextWp);
  });
});
