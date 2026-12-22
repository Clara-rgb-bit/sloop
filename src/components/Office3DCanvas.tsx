import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Camera, RotateCcw } from 'lucide-react';
import type { HumanRoleKey } from './HumanCharacter3D';
import {
  buildArticulatedHuman,
  updateArticulatedHumanPose,
  type ArticulatedHumanRig,
} from '../three/humanCharacterBuilder';
import {
  CAMERA_PRESETS,
  computeCorridorPath,
  type CameraPreset,
  type CharacterPoseType,
  type CharacterStation3D,
  type Vec2XZ,
} from '../three/officeLayout';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { createOfficeScreenTextures } from '../three/screenTextures';
import type { WorkflowStageId } from '../types/workflow';

export interface Office3DCharacterInput {
  id: string;
  kind: 'permanent' | 'temp' | 'ambient';
  roleKey: HumanRoleKey;
  displayName: string;
  accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  station: CharacterStation3D;
  bubble?: string;
  isSelected: boolean;
  isClara?: boolean;
  isSyncPulsing?: boolean;
  taskCount?: number;
  dispatchedByLoopId?: string;
}

export interface Office3DCanvasProps {
  characters: Office3DCharacterInput[];
  stage: WorkflowStageId;
  stageLabel: string;
  requirementId: string;
  prNumber: number;
  ciLabel: string;
  ciTone: 'emerald' | 'cyan' | 'amber' | 'red';
  isEntranceActive: boolean;
  isHoloActive: boolean;
  handoffFromId?: string | null;
  handoffToId?: string | null;
  handoffColorHex?: number;
  claraTetherTargetId?: string | null;
  reducedMotion?: boolean;
  onSelectCharacter: (id: string, kind: 'permanent' | 'temp' | 'ambient', dispatchedByLoopId?: string) => void;
}

interface CharacterSimState {
  rig: ArticulatedHumanRig;
  x: number;
  z: number;
  facingY: number;
  waypoints: Vec2XZ[];
  targetStation: CharacterStation3D;
  input: Office3DCharacterInput;
}

interface ProjectedOverlayItem {
  id: string;
  displayName: string;
  accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  bubble?: string;
  showBubble: boolean;
  isSelected: boolean;
  isClara?: boolean;
  taskCount?: number;
  screenX: number;
  screenY: number;
  visible: boolean;
}

function getResponsiveFov(aspect: number): number {
  if (aspect < 0.85) return 52;
  if (aspect < 1.15) return 44;
  return 36;
}

function getResponsivePresetCamera(
  preset: CameraPreset,
  aspect: number,
): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const pos = new THREE.Vector3(
    preset.position.x,
    preset.position.y,
    preset.position.z,
  );
  const target = new THREE.Vector3(
    preset.target.x,
    preset.target.y,
    preset.target.z,
  );

  // Pull overview camera back gracefully on portrait / mobile viewports so the full 22m studio fits cleanly
  if (preset.id === 'overview' && aspect < 1.1) {
    const scale = aspect < 0.85 ? 1.38 : 1.18;
    const offset = pos.clone().sub(target).multiplyScalar(scale);
    pos.copy(target).add(offset);
  }
  return { pos, target };
}

/**
 * Clamps projected HUD tags strictly inside the canvas safe area and runs an
 * exact bottom-anchored 2D bounding-box collision-avoidance pass so nameplates
 * & speech bubbles never overlap or clip off-screen on desktop or mobile.
 */
function layoutProjectedOverlays(
  items: ProjectedOverlayItem[],
  width: number,
  height: number,
): ProjectedOverlayItem[] {
  const isCompact = width < 560;
  const topSafe = isCompact ? 80 : 58;
  const bottomSafe = isCompact ? 54 : 60;
  const edgePad = isCompact ? 8 : 10;

  // Priority order: selected > Clara > roles with active tasks > others
  const sorted = items
    .filter((it) => it.visible)
    .map((it) => ({
      ...it,
      // On narrow mobile viewports, keep speech bubbles only for selected or Clara
      showBubble: isCompact
        ? Boolean(it.showBubble && (it.isSelected || it.isClara))
        : it.showBubble,
    }))
    .sort((a, b) => {
      const pa =
        (a.isSelected ? 8 : 0) +
        (a.isClara ? 4 : 0) +
        ((a.taskCount ?? 0) > 0 ? 2 : 0);
      const pb =
        (b.isSelected ? 8 : 0) +
        (b.isClara ? 4 : 0) +
        ((b.taskCount ?? 0) > 0 ? 2 : 0);
      if (pb !== pa) return pb - pa;
      return a.screenY - b.screenY;
    });

  interface Rect {
    left: number;
    right: number;
    top: number;
    bottom: number;
  }

  const overlaps = (a: Rect, b: Rect): boolean =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  const placed: Rect[] = [];
  const result: ProjectedOverlayItem[] = [];
  const maxMobileLabels = 5;

  for (const it of sorted) {
    if (isCompact && result.length >= maxMobileLabels && !it.isSelected && !it.isClara) {
      continue;
    }

    const nameCharW = isCompact ? 9.5 : 11;
    const pillW = Math.min(
      isCompact ? 118 : 148,
      36 + it.displayName.length * nameCharW + (typeof it.taskCount === 'number' ? 20 : 0),
    );
    const bubbleW =
      it.showBubble && it.bubble
        ? Math.min(isCompact ? 162 : 206, 26 + it.bubble.length * (isCompact ? 9.5 : 10.5))
        : 0;
    const boxW = Math.max(pillW, bubbleW) + 8;
    const boxH = it.showBubble ? (isCompact ? 50 : 58) : (isCompact ? 24 : 28);

    const minX = boxW * 0.5 + edgePad;
    const maxX = Math.max(minX, width - boxW * 0.5 - edgePad);
    const minY = topSafe + boxH;
    const maxY = Math.max(minY, height - bottomSafe);

    const baseX = Math.max(minX, Math.min(maxX, it.screenX));
    const baseY = Math.max(minY, Math.min(maxY, it.screenY));

    const offsets: [number, number][] = isCompact
      ? [
          [0, 0],
          [0, -24],
          [0, 26],
          [-18, -24],
          [18, -24],
          [0, -42],
        ]
      : [
          [0, 0],
          [0, -24],
          [0, 28],
          [0, -48],
          [0, 52],
          [-26, -24],
          [26, -24],
          [-26, 28],
          [26, 28],
        ];

    let chosenX = baseX;
    let chosenY = baseY;
    let foundClean = false;

    for (const [dx, dy] of offsets) {
      const cx = Math.max(minX, Math.min(maxX, baseX + dx));
      const cy = Math.max(minY, Math.min(maxY, baseY + dy));
      const rect: Rect = {
        left: cx - boxW * 0.5,
        right: cx + boxW * 0.5,
        top: cy - boxH,
        bottom: cy,
      };
      if (!placed.some((other) => overlaps(rect, other))) {
        chosenX = cx;
        chosenY = cy;
        foundClean = true;
        break;
      }
    }

    // On mobile, gracefully hide colliding secondary labels instead of overlapping or drifting far away
    if (!foundClean && isCompact && !it.isSelected && !it.isClara) {
      continue;
    }

    const finalRect: Rect = {
      left: chosenX - boxW * 0.5,
      right: chosenX + boxW * 0.5,
      top: chosenY - boxH,
      bottom: chosenY,
    };
    placed.push(finalRect);
    result.push({
      ...it,
      screenX: Math.round(chosenX),
      screenY: Math.round(chosenY),
    });
  }

  return result;
}

function normalizeAngle(a: number): number {
  let res = a;
  while (res > Math.PI) res -= Math.PI * 2;
  while (res < -Math.PI) res += Math.PI * 2;
  return res;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = normalizeAngle(target - current);
  const alpha = 1 - Math.exp(-lambda * Math.min(dt, 0.1));
  return normalizeAngle(current + diff * alpha);
}

const WALK_SPEED = 1.85; // meters/sec

export function Office3DCanvas({
  characters,
  stage,
  stageLabel,
  requirementId,
  prNumber,
  ciLabel,
  ciTone,
  isEntranceActive,
  isHoloActive,
  handoffFromId = null,
  handoffToId = null,
  handoffColorHex = 0x22d3ee,
  claraTetherTargetId = null,
  reducedMotion = false,
  onSelectCharacter,
}: Office3DCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [activePreset, setActivePreset] = useState<CameraPreset['id']>('overview');
  const [hoveredCharId, setHoveredCharId] = useState<string | null>(null);
  const [overlays, setOverlays] = useState<ProjectedOverlayItem[]>([]);

  // Latest props ref so the 60fps animation loop always reads fresh React state without recreating WebGL context
  const propsRef = useRef({
    characters,
    stage,
    stageLabel,
    requirementId,
    prNumber,
    ciLabel,
    ciTone,
    isEntranceActive,
    isHoloActive,
    handoffFromId,
    handoffToId,
    handoffColorHex,
    claraTetherTargetId,
    reducedMotion,
    onSelectCharacter,
    hoveredCharId,
  });

  propsRef.current = {
    characters,
    stage,
    stageLabel,
    requirementId,
    prNumber,
    ciLabel,
    ciTone,
    isEntranceActive,
    isHoloActive,
    handoffFromId,
    handoffToId,
    handoffColorHex,
    claraTetherTargetId,
    reducedMotion,
    onSelectCharacter,
    hoveredCharId,
  };

  // Smooth camera flight target ref
  const cameraGoalRef = useRef<{
    pos: THREE.Vector3;
    target: THREE.Vector3;
    active: boolean;
  }>({
    pos: new THREE.Vector3(
      CAMERA_PRESETS[0].position.x,
      CAMERA_PRESETS[0].position.y,
      CAMERA_PRESETS[0].position.z,
    ),
    target: new THREE.Vector3(
      CAMERA_PRESETS[0].target.x,
      CAMERA_PRESETS[0].target.y,
      CAMERA_PRESETS[0].target.z,
    ),
    active: false,
  });

  const handleSelectPreset = useCallback((preset: CameraPreset) => {
    setActivePreset(preset.id);
    const container = mountRef.current;
    const aspect =
      container && container.clientHeight > 0
        ? container.clientWidth / container.clientHeight
        : 16 / 9;
    const { pos, target } = getResponsivePresetCamera(preset, aspect);
    cameraGoalRef.current.pos.copy(pos);
    cameraGoalRef.current.target.copy(target);
    cameraGoalRef.current.active = true;
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    // 1. Renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    // 2. Scene & PMREM Environment IBL (tuned for deep obsidian contrast)
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070b12);
    scene.fog = new THREE.FogExp2(0x070b12, 0.013);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.42;
    roomEnv.dispose();

    // 3. Camera & Bounded Damped OrbitControls
    const defaultPreset = CAMERA_PRESETS[0];
    const initialAspect = width / height;
    const initialFov = getResponsiveFov(initialAspect);
    const initialFramed = getResponsivePresetCamera(defaultPreset, initialAspect);
    const camera = new THREE.PerspectiveCamera(initialFov, initialAspect, 0.2, 120);
    camera.position.copy(initialFramed.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(initialFramed.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minPolarAngle = 0.28;
    controls.maxPolarAngle = Math.PI / 2 - 0.14;
    controls.minAzimuthAngle = -Math.PI * 0.42;
    controls.maxAzimuthAngle = Math.PI * 0.42;
    controls.minDistance = 6.5;
    controls.maxDistance = 30;
    controls.panSpeed = 0.65;
    controls.update();

    const cancelFlight = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', cancelFlight);

    // 4. Studio Lighting (Deep Obsidian Contrast + Crisp Directional Key + Warm Amber & Cyan Accents)
    const hemiLight = new THREE.HemisphereLight(0xbfdfff, 0x0a0e16, 0.38);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff2e0, 2.15);
    keyLight.position.set(11.5, 16.5, 9.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 42;
    keyLight.shadow.camera.left = -13.5;
    keyLight.shadow.camera.right = 13.5;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimFill = new THREE.DirectionalLight(0x56ccf2, 0.55);
    rimFill.position.set(-11, 7.5, -8);
    scene.add(rimFill);

    const loungeWarmLight = new THREE.PointLight(0xf5a855, 2.8, 10.0, 1.7);
    loungeWarmLight.position.set(-8.2, 2.9, 1.0);
    scene.add(loungeWarmLight);

    const daisWarmLight = new THREE.PointLight(0xffb86b, 2.9, 10.5, 1.7);
    daisWarmLight.position.set(-6.6, 2.9, -4.5);
    scene.add(daisWarmLight);

    const meetingPendantLight = new THREE.PointLight(0xffcf8b, 2.6, 9.5, 1.7);
    meetingPendantLight.position.set(1.5, 2.4, -3.0);
    scene.add(meetingPendantLight);

    const meetingCyanLight = new THREE.PointLight(0x22d3ee, 2.0, 7.5, 1.8);
    meetingCyanLight.position.set(-1.1, 1.0, -0.4);
    scene.add(meetingCyanLight);

    const serverCyanLight = new THREE.PointLight(0x22d3ee, 2.4, 8.5, 1.7);
    serverCyanLight.position.set(9.0, 2.5, -4.4);
    scene.add(serverCyanLight);

    // 5. Dynamic CanvasTexture Screens + 8-Zone 3D Office Diorama
    const initP = propsRef.current;
    const screenTextures = createOfficeScreenTextures({
      stage: initP.stage,
      stageLabel: initP.stageLabel,
      requirementId: initP.requirementId,
      prNumber: initP.prNumber,
      ciLabel: initP.ciLabel,
      ciTone: initP.ciTone,
      tick: 0,
    });
    const officeScene = buildOfficeScene(screenTextures);
    scene.add(officeScene.root);

    // 6. Articulated 3D Character Registry
    const simMap = new Map<string, CharacterSimState>();
    const syncCharacters = (list: Office3DCharacterInput[]) => {
      const nextIds = new Set(list.map((c) => c.id));
      // Remove departed characters
      for (const [id, sim] of simMap.entries()) {
        if (!nextIds.has(id)) {
          scene.remove(sim.rig.root);
          sim.rig.dispose();
          simMap.delete(id);
        }
      }
      // Add or update active characters
      for (const item of list) {
        const existing = simMap.get(item.id);
        if (!existing) {
          const rig = buildArticulatedHuman(item.id, item.kind, item.roleKey);
          rig.root.position.set(item.station.x, 0, item.station.z);
          rig.root.rotation.y = item.station.facingY;
          scene.add(rig.root);
          simMap.set(item.id, {
            rig,
            x: item.station.x,
            z: item.station.z,
            facingY: item.station.facingY,
            waypoints: [],
            targetStation: item.station,
            input: item,
          });
        } else {
          const moved =
            Math.hypot(
              existing.targetStation.x - item.station.x,
              existing.targetStation.z - item.station.z,
            ) > 0.15;
          existing.input = item;
          existing.targetStation = item.station;
          if (moved) {
            existing.waypoints = computeCorridorPath(
              { x: existing.x, z: existing.z },
              { x: item.station.x, z: item.station.z },
            );
          }
        }
      }
    };
    syncCharacters(propsRef.current.characters);

    // 7. Raycasting for Click-to-Inspect & Hover
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const findHitCharacter = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const targets = Array.from(simMap.values()).map((s) => s.rig.root);
      const hits = raycaster.intersectObjects(targets, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData?.characterId) {
            return {
              id: obj.userData.characterId as string,
              kind: obj.userData.kind as 'permanent' | 'temp' | 'ambient',
            };
          }
          obj = obj.parent;
        }
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      const travel = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (travel > 6) return; // User was orbiting camera
      const hit = findHitCharacter(e.clientX, e.clientY);
      if (hit) {
        const sim = simMap.get(hit.id);
        propsRef.current.onSelectCharacter(
          hit.id,
          hit.kind,
          sim?.input.dispatchedByLoopId,
        );
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      const hit = findHitCharacter(e.clientX, e.clientY);
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
      setHoveredCharId((prev) => (prev === (hit?.id ?? null) ? prev : (hit?.id ?? null)));
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    // 8. Responsive ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 280);
        const h = Math.max(Math.floor(entry.contentRect.height), 280);
        const nextAspect = w / h;
        camera.aspect = nextAspect;
        camera.fov = getResponsiveFov(nextAspect);
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    // 9. Animation Loop
    let rafId = 0;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let lastScreenUpdate = 0;
    let lastOverlayUpdate = 0;
    let screenTick = 0;
    const projVec = new THREE.Vector3();

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.08);
      lastTime = now;
      elapsedSec += dt;

      const curProps = propsRef.current;
      syncCharacters(curProps.characters);

      // Smooth camera preset flight (or immediate snap when prefers-reduced-motion is active)
      if (cameraGoalRef.current.active) {
        if (curProps.reducedMotion) {
          camera.position.copy(cameraGoalRef.current.pos);
          controls.target.copy(cameraGoalRef.current.target);
          cameraGoalRef.current.active = false;
        } else {
          const alpha = 1 - Math.exp(-5.5 * dt);
          camera.position.lerp(cameraGoalRef.current.pos, alpha);
          controls.target.lerp(cameraGoalRef.current.target, alpha);
          if (
            camera.position.distanceTo(cameraGoalRef.current.pos) < 0.05 &&
            controls.target.distanceTo(cameraGoalRef.current.target) < 0.05
          ) {
            cameraGoalRef.current.active = false;
          }
        }
      }
      controls.update();

      // Update characters: corridor pathfinding + soft separation + velocity-synced stride
      const allSims = Array.from(simMap.values());
      for (const sim of allSims) {
        let moveSpeed = 0;
        let pose: CharacterPoseType = sim.targetStation.pose;

        if (sim.waypoints.length > 0) {
          const wp = sim.waypoints[0];
          const dx = wp.x - sim.x;
          const dz = wp.z - sim.z;
          const dist = Math.hypot(dx, dz);

          if (dist < 0.09) {
            sim.x = wp.x;
            sim.z = wp.z;
            sim.waypoints.shift();
          } else {
            let vx = (dx / dist) * WALK_SPEED;
            let vz = (dz / dist) * WALK_SPEED;

            // Soft character-to-character separation while walking so characters never clip through each other
            for (const other of allSims) {
              if (other === sim) continue;
              const ox = sim.x - other.x;
              const oz = sim.z - other.z;
              const od = Math.hypot(ox, oz);
              if (od > 0.01 && od < 1.3) {
                const push = ((1.3 - od) / 1.3) * 1.45;
                vx += (ox / od) * push;
                vz += (oz / od) * push;
              }
            }

            const step = Math.min(dist, Math.hypot(vx, vz) * dt);
            const vMag = Math.hypot(vx, vz) || 1;
            sim.x += (vx / vMag) * step;
            sim.z += (vz / vMag) * step;
            moveSpeed = step / Math.max(dt, 0.001);
            pose = 'walk';

            const desiredHeading = Math.atan2(vx, vz);
            sim.facingY = dampAngle(sim.facingY, desiredHeading, 10, dt);
          }
        } else {
          // Smoothly face target desk/partner orientation
          sim.facingY = dampAngle(sim.facingY, sim.targetStation.facingY, 7.5, dt);
        }

        sim.rig.root.position.set(sim.x, 0, sim.z);
        sim.rig.root.rotation.y = sim.facingY;

        updateArticulatedHumanPose(
          sim.rig,
          pose,
          moveSpeed,
          curProps.reducedMotion ? 0 : elapsedSec,
          dt,
          sim.input.isSelected || curProps.hoveredCharId === sim.input.id,
          Boolean(sim.input.isSyncPulsing),
        );
      }

      // Runtime character-to-character separation enforcement (>= 1.3m clearance for non-seated pairs)
      const MIN_CHAR_CLEARANCE = 1.3;
      for (let i = 0; i < allSims.length; i++) {
        for (let j = i + 1; j < allSims.length; j++) {
          const a = allSims[i];
          const b = allSims[j];
          const aSeated = a.targetStation.pose === 'sit_type' && a.waypoints.length === 0;
          const bSeated = b.targetStation.pose === 'sit_type' && b.waypoints.length === 0;
          if (aSeated && bSeated) continue;

          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const d = Math.hypot(dx, dz);
          if (d < MIN_CHAR_CLEARANCE) {
            const nx = d > 0.001 ? dx / d : 1;
            const nz = d > 0.001 ? dz / d : 0;
            const overlap = (MIN_CHAR_CLEARANCE - d) * Math.min(1, dt * 8);
            if (aSeated) {
              b.x = Math.max(-10.2, Math.min(10.2, b.x + nx * overlap));
              b.z = Math.max(-5.6, Math.min(5.8, b.z + nz * overlap));
              b.rig.root.position.set(b.x, 0, b.z);
            } else if (bSeated) {
              a.x = Math.max(-10.2, Math.min(10.2, a.x - nx * overlap));
              a.z = Math.max(-5.6, Math.min(5.8, a.z - nz * overlap));
              a.rig.root.position.set(a.x, 0, a.z);
            } else {
              a.x = Math.max(-10.2, Math.min(10.2, a.x - nx * overlap * 0.5));
              a.z = Math.max(-5.6, Math.min(5.8, a.z - nz * overlap * 0.5));
              b.x = Math.max(-10.2, Math.min(10.2, b.x + nx * overlap * 0.5));
              b.z = Math.max(-5.6, Math.min(5.8, b.z + nz * overlap * 0.5));
              a.rig.root.position.set(a.x, 0, a.z);
              b.rig.root.position.set(b.x, 0, b.z);
            }
          }
        }
      }

      // Update dynamic 3D handoff arc & Clara tether
      const fromSim = curProps.handoffFromId ? simMap.get(curProps.handoffFromId) : null;
      const toSim = curProps.handoffToId ? simMap.get(curProps.handoffToId) : null;
      officeScene.updateHandoffArc(
        fromSim ? new THREE.Vector3(fromSim.x, 1.45, fromSim.z) : null,
        toSim ? new THREE.Vector3(toSim.x, 1.45, toSim.z) : null,
        curProps.handoffColorHex,
      );

      const claraSim = simMap.get('nOMWV1Hacco');
      const tetherTargetSim = curProps.claraTetherTargetId
        ? simMap.get(curProps.claraTetherTargetId)
        : null;
      officeScene.updateClaraTether(
        claraSim && tetherTargetSim ? new THREE.Vector3(claraSim.x, 1.3, claraSim.z) : null,
        claraSim && tetherTargetSim
          ? new THREE.Vector3(tetherTargetSim.x, 1.3, tetherTargetSim.z)
          : null,
      );

      // Ambient server LEDs & entrance/holo animations (calmed under prefers-reduced-motion)
      officeScene.updateAmbient(
        curProps.reducedMotion ? 0 : elapsedSec,
        curProps.isEntranceActive,
        curProps.isHoloActive,
      );

      // Refresh CanvasTexture telemetry at ~3 Hz (efficient, zero frame drops)
      if (now - lastScreenUpdate > 360) {
        lastScreenUpdate = now;
        screenTick += 1;
        screenTextures.updateDynamic({
          stage: curProps.stage,
          stageLabel: curProps.stageLabel,
          requirementId: curProps.requirementId,
          prNumber: curProps.prNumber,
          ciLabel: curProps.ciLabel,
          ciTone: curProps.ciTone,
          tick: screenTick,
        });
      }

      renderer.render(scene, camera);

      // Update projected 2D HUD nameplates/bubbles at ~15 Hz to minimize React re-renders
      if (now - lastOverlayUpdate > 66) {
        lastOverlayUpdate = now;
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const nextOverlays: ProjectedOverlayItem[] = [];
        for (const sim of allSims) {
          sim.rig.headWorldAnchor.getWorldPosition(projVec);
          projVec.project(camera);
          const visible =
            projVec.z >= -1 &&
            projVec.z <= 1 &&
            projVec.x >= -1.02 &&
            projVec.x <= 1.02 &&
            projVec.y >= -1.02 &&
            projVec.y <= 1.02;
          const sx = (projVec.x * 0.5 + 0.5) * w;
          const sy = (-projVec.y * 0.5 + 0.5) * h;
          const isHovered = curProps.hoveredCharId === sim.input.id;
          nextOverlays.push({
            id: sim.input.id,
            displayName: sim.input.displayName,
            accent: sim.input.accent,
            bubble: sim.input.bubble,
            showBubble: Boolean(
              sim.input.bubble &&
                (sim.input.isClara || sim.input.isSelected || isHovered),
            ),
            isSelected: sim.input.isSelected || isHovered,
            isClara: sim.input.isClara,
            taskCount: sim.input.taskCount,
            screenX: sx,
            screenY: sy,
            visible,
          });
        }
        setOverlays(layoutProjectedOverlays(nextOverlays, w, h));
      }
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', cancelFlight);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      for (const sim of simMap.values()) {
        sim.rig.dispose();
      }
      simMap.clear();
      officeScene.dispose();
      screenTextures.dispose();
      controls.dispose();
      envTarget.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="office-3d-canvas-shell" data-testid="office-3d-canvas">
      <div
        ref={mountRef}
        className="office-3d-mount"
        aria-label="Three.js 3D 虚拟办公室交互画布，支持拖拽旋转、滚轮缩放与点击角色查看详情"
      />

      {/* Projected crisp 3D HUD Nameplates & Active Speech Bubbles */}
      <div className="office-3d-overlay-layer" aria-hidden="true">
        {overlays.map((item) =>
          item.visible ? (
            <div
              key={item.id}
              className={`office-3d-tag accent-${item.accent}${
                item.isSelected ? ' is-selected' : ''
              }`}
              style={{
                transform: `translate3d(${item.screenX}px, ${item.screenY}px, 0) translate(-50%, -100%)`,
              }}
            >
              {item.showBubble && item.bubble && (
                <span className="office-3d-bubble">{item.bubble}</span>
              )}
              <span className="office-3d-pill">
                <span className={`node-status-dot accent-${item.accent}`} />
                <span>{item.displayName}</span>
                {typeof item.taskCount === 'number' && (
                  <span className="mono-value office-3d-pill-count">
                    {item.taskCount}
                  </span>
                )}
              </span>
            </div>
          ) : null,
        )}
      </div>

      {/* Camera Preset Toolbar (Bottom-Left) */}
      <div
        className="office-camera-presets"
        role="toolbar"
        aria-label="3D 视角预设切换"
      >
        <span className="office-camera-label">
          <Camera size={11} aria-hidden="true" />
          <span>3D 视角</span>
        </span>
        {CAMERA_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`office-camera-btn${
              activePreset === preset.id ? ' is-active' : ''
            }`}
            onClick={() => handleSelectPreset(preset)}
            aria-pressed={activePreset === preset.id}
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          className="office-camera-btn is-reset"
          data-testid="office-reset-camera-btn"
          onClick={() => handleSelectPreset(CAMERA_PRESETS[0])}
          title="复位 3D 相机视角"
          aria-label="复位 3D 相机视角"
        >
          <RotateCcw size={11} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
