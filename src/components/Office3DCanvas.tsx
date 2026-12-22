import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Camera, RotateCcw } from 'lucide-react';
import type { HumanRoleKey } from './HumanCharacter3D';
import {
  buildArticulatedHuman,
  expDamp,
  updateArticulatedHumanPose,
  type ArticulatedHumanRig,
} from '../three/humanCharacterBuilder';
import {
  CAMERA_PRESETS,
  computeCharacterFocusCamera,
  computeCorridorPath,
  type CameraPreset,
  type CharacterPoseType,
  type CharacterStation3D,
  type Vec2XZ,
} from '../three/officeLayout';
import {
  classifyLifecycleTransition,
  computeTransitionStaggerSec,
  type LifecyclePhaseId,
} from '../three/lifecycleChoreography';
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
  /** True only when character is actively speaking or performing a live collaboration action */
  isSpeaking?: boolean;
  hasCoffeeCup?: boolean;
  /** True if this character's current station is a seated chair (used for seated celebration beat) */
  isSeatedStation?: boolean;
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
  isBreakMode?: boolean;
  lifecyclePhase?: LifecyclePhaseId;
  handoffFromId?: string | null;
  handoffToId?: string | null;
  handoffColorHex?: number;
  claraTetherTargetId?: string | null;
  focusedCharacterId?: string | null;
  hasRightDrawerOpen?: boolean;
  reducedMotion?: boolean;
  onSelectCharacter: (id: string, kind: 'permanent' | 'temp' | 'ambient', dispatchedByLoopId?: string) => void;
  onResetFocus?: () => void;
}

interface CharacterSimState {
  rig: ArticulatedHumanRig;
  x: number;
  z: number;
  facingY: number;
  facingQuat: THREE.Quaternion;
  currentSpeed: number;
  waypoints: Vec2XZ[];
  targetStation: CharacterStation3D;
  /** Queued target station waiting for staggered human reaction delay (错峰接力) */
  pendingStation: CharacterStation3D | null;
  reactionDelayRemaining: number;
  /** Brief stand-up beat before a seated character walks out into the corridor */
  standupDelayRemaining: number;
  input: Office3DCharacterInput;
}

export interface ProjectedOverlayItem {
  id: string;
  kind: 'permanent' | 'temp' | 'ambient';
  dispatchedByLoopId?: string;
  displayName: string;
  accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  bubble?: string;
  /** True when expanded into full nameplate (+ optional speech bubble) on hover, selection, or active speaking */
  isExpanded: boolean;
  showBubble: boolean;
  isSelected: boolean;
  isHovered?: boolean;
  isSpeaking?: boolean;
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
 * Clamps projected HUD badges/nameplates strictly inside the canvas safe area and runs an
 * exact bottom-anchored 2D bounding-box collision-avoidance pass so minimal dots, expanded
 * nameplates, and speech bubbles never overlap or clip off-screen on desktop or mobile.
 */
export function layoutProjectedOverlays(
  items: ProjectedOverlayItem[],
  width: number,
  height: number,
  hasRightDrawerOpen = false,
): ProjectedOverlayItem[] {
  const isCompact = width < 560;
  const topSafe = isCompact ? 76 : 56;
  const bottomSafe = isCompact ? (hasRightDrawerOpen ? 236 : 56) : 62;
  const leftSafe = isCompact ? 10 : 12;
  const rightSafe = !isCompact && hasRightDrawerOpen ? 316 : isCompact ? 10 : 12;

  // Priority order: hovered > selected > actively speaking > Clara > others
  const sorted = items
    .filter((it) => it.visible)
    .map((it) => ({
      ...it,
      // On narrow mobile viewports, keep speech bubbles strictly to selected, hovered, or actively speaking
      showBubble: isCompact
        ? Boolean(it.showBubble && it.isExpanded && (it.isSelected || it.isHovered || it.isSpeaking))
        : Boolean(it.showBubble && it.isExpanded),
    }))
    .sort((a, b) => {
      const pa =
        (a.isHovered ? 16 : 0) +
        (a.isSelected ? 12 : 0) +
        (a.isSpeaking ? 8 : 0) +
        (a.isClara ? 4 : 0) +
        ((a.taskCount ?? 0) > 0 ? 1 : 0);
      const pb =
        (b.isHovered ? 16 : 0) +
        (b.isSelected ? 12 : 0) +
        (b.isSpeaking ? 8 : 0) +
        (b.isClara ? 4 : 0) +
        ((b.taskCount ?? 0) > 0 ? 1 : 0);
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

  for (const it of sorted) {
    let boxW: number;
    let boxH: number;

    if (!it.isExpanded) {
      // Minimal compact role dot/badge at default overview zoom (zero text clutter)
      boxW = isCompact ? 20 : 22;
      boxH = isCompact ? 20 : 22;
    } else {
      const nameCharW = isCompact ? 9.5 : 11;
      const pillW = Math.min(
        isCompact ? 124 : 156,
        36 + it.displayName.length * nameCharW + (typeof it.taskCount === 'number' ? 22 : 0),
      );
      const bubbleW =
        it.showBubble && it.bubble
          ? Math.min(isCompact ? 164 : 212, 26 + it.bubble.length * (isCompact ? 9.5 : 10.5))
          : 0;
      boxW = Math.max(pillW, bubbleW) + 8;
      boxH = it.showBubble ? (isCompact ? 52 : 60) : (isCompact ? 26 : 30);
    }

    const minX = boxW * 0.5 + leftSafe;
    const maxX = Math.max(minX, width - boxW * 0.5 - rightSafe);
    const minY = topSafe + boxH;
    const maxY = Math.max(minY, height - bottomSafe);

    const baseX = Math.max(minX, Math.min(maxX, it.screenX));
    const baseY = Math.max(minY, Math.min(maxY, it.screenY));

    const offsets: [number, number][] = !it.isExpanded
      ? [
          [0, 0],
          [0, -22],
          [22, 0],
          [-22, 0],
          [0, 22],
          [22, -22],
          [-22, -22],
          [22, 22],
          [-22, 22],
        ]
      : isCompact
        ? [
            [0, 0],
            [0, -28],
            [0, 30],
            [-24, -28],
            [24, -28],
            [0, -54],
          ]
        : [
            [0, 0],
            [0, -28],
            [0, 32],
            [0, -56],
            [0, 60],
            [-32, -28],
            [32, -28],
            [-32, 32],
            [32, 32],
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

    // If an expanded secondary item still collides, gracefully downgrade to compact dot or skip
    if (!foundClean && !it.isSelected && !it.isHovered) {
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

const WALK_SPEED = 1.85; // meters/sec
const BREAK_WALK_SPEED = 1.38; // leisurely stroll speed in break mode
const UP_AXIS = new THREE.Vector3(0, 1, 0);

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
  isBreakMode = false,
  lifecyclePhase = 'working',
  handoffFromId = null,
  handoffToId = null,
  handoffColorHex = 0x22d3ee,
  claraTetherTargetId = null,
  focusedCharacterId = null,
  hasRightDrawerOpen = false,
  reducedMotion = false,
  onSelectCharacter,
  onResetFocus,
}: Office3DCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [activePreset, setActivePreset] = useState<CameraPreset['id'] | 'character'>('overview');
  const [hoveredCharId, setHoveredCharId] = useState<string | null>(null);

  // Direct DOM refs for 2D projected HUD tags so 60fps position updates bypass React re-renders completely
  const tagDomRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const tagScreenPosRef = useRef<Map<string, { x: number; y: number; initialized: boolean }>>(
    new Map(),
  );

  // Structural/text overlay metadata lives in React (changes only when characters/selection/hover/speech change)
  const overlayMeta = useMemo(() => {
    return characters.map((char) => {
      const isHovered = hoveredCharId === char.id;
      const isSpeaking = Boolean(char.isSpeaking);
      const isExpanded = Boolean(char.isSelected || isHovered || isSpeaking);
      return {
        id: char.id,
        kind: char.kind,
        dispatchedByLoopId: char.dispatchedByLoopId,
        displayName: char.displayName,
        accent: char.accent,
        bubble: char.bubble,
        isExpanded,
        showBubble: Boolean(char.bubble && isExpanded),
        isSelected: char.isSelected,
        isHovered,
        isSpeaking,
        isClara: char.isClara,
        taskCount: char.taskCount,
      };
    });
  }, [characters, hoveredCharId]);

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
    isBreakMode,
    lifecyclePhase,
    handoffFromId,
    handoffToId,
    handoffColorHex,
    claraTetherTargetId,
    focusedCharacterId,
    hasRightDrawerOpen,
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
    isBreakMode,
    lifecyclePhase,
    handoffFromId,
    handoffToId,
    handoffColorHex,
    claraTetherTargetId,
    focusedCharacterId,
    hasRightDrawerOpen,
    reducedMotion,
    onSelectCharacter,
    hoveredCharId,
  };

  // Smooth camera flight target ref + live sim lookup ref for character fly-to
  const simMapRef = useRef<Map<string, CharacterSimState>>(new Map());
  const prevFocusedIdRef = useRef<string | null>(null);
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

  const handleResetOverview = useCallback(() => {
    handleSelectPreset(CAMERA_PRESETS[0]);
    onResetFocus?.();
  }, [handleSelectPreset, onResetFocus]);

  // 3A: Smooth camera fly-to focus whenever focusedCharacterId changes (from 3D click OR side panel/HUD)
  useEffect(() => {
    const prevId = prevFocusedIdRef.current;
    prevFocusedIdRef.current = focusedCharacterId;

    const container = mountRef.current;
    const aspect =
      container && container.clientHeight > 0
        ? container.clientWidth / container.clientHeight
        : 16 / 9;

    if (focusedCharacterId) {
      const liveSim = simMapRef.current.get(focusedCharacterId);
      const charInput = characters.find((c) => c.id === focusedCharacterId);
      const focusPoint = liveSim
        ? { x: liveSim.x, z: liveSim.z, facingY: liveSim.facingY }
        : charInput?.station ?? null;

      if (focusPoint) {
        const { position, target } = computeCharacterFocusCamera(focusPoint, aspect);
        cameraGoalRef.current.pos.set(position.x, position.y, position.z);
        cameraGoalRef.current.target.set(target.x, target.y, target.z);
        cameraGoalRef.current.active = true;
        setActivePreset('character');
      }
    } else if (prevId !== null) {
      // Returned from focused character to overview
      const { pos, target } = getResponsivePresetCamera(CAMERA_PRESETS[0], aspect);
      cameraGoalRef.current.pos.copy(pos);
      cameraGoalRef.current.target.copy(target);
      cameraGoalRef.current.active = true;
      setActivePreset('overview');
    }
  }, [focusedCharacterId, characters]);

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
    renderer.toneMappingExposure = 1.04;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    // 2. Scene & PMREM Environment IBL (2A: Deep Cyber-Obsidian Night Studio Contrast)
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x04060c);
    scene.fog = new THREE.FogExp2(0x04060c, 0.011);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.26;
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
    controls.minPolarAngle = 0.26;
    controls.maxPolarAngle = Math.PI / 2 - 0.14;
    controls.minAzimuthAngle = -Math.PI * 0.45;
    controls.maxAzimuthAngle = Math.PI * 0.45;
    controls.minDistance = 4.2;
    controls.maxDistance = 30;
    controls.panSpeed = 0.65;
    controls.update();

    const cancelFlight = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', cancelFlight);

    // 4. Studio Lighting (2A: Deep Obsidian Darkness + Rich 2700K Warm Amber vs Crisp Cool Cyan Contrast)
    const hemiLight = new THREE.HemisphereLight(0x88c9e8, 0x050810, 0.24);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.95);
    keyLight.position.set(11.5, 16.5, 9.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 42;
    keyLight.shadow.camera.left = -13.5;
    keyLight.shadow.camera.right = 13.5;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.018;
    scene.add(keyLight);

    const rimFill = new THREE.DirectionalLight(0x38bdf8, 0.72);
    rimFill.position.set(-11, 7.5, -8);
    scene.add(rimFill);

    // Warm 2700K Amber accent pools (lounge lamp, wood-slat dais cove, meeting pendant, entrance sconce)
    const loungeWarmLight = new THREE.PointLight(0xffa042, 3.6, 10.5, 1.8);
    loungeWarmLight.position.set(-8.8, 2.5, 0.6);
    scene.add(loungeWarmLight);

    const daisWarmLight = new THREE.PointLight(0xffae52, 3.8, 11.5, 1.8);
    daisWarmLight.position.set(-6.6, 3.1, -4.6);
    scene.add(daisWarmLight);

    const meetingPendantLight = new THREE.PointLight(0xffc06e, 3.3, 9.5, 1.8);
    meetingPendantLight.position.set(1.5, 2.35, -3.0);
    scene.add(meetingPendantLight);

    const entranceWarmSconceLight = new THREE.PointLight(0xffa94d, 2.2, 6.2, 1.85);
    entranceWarmSconceLight.position.set(10.1, 2.0, 3.7);
    scene.add(entranceWarmSconceLight);

    // Crisp Cool Cyan accent pools (glass meeting frame, performance display, server racks & gate)
    const meetingCyanLight = new THREE.PointLight(0x22d3ee, 2.8, 8.2, 1.8);
    meetingCyanLight.position.set(-1.1, 1.05, -0.35);
    scene.add(meetingCyanLight);

    const perfCyanLight = new THREE.PointLight(0x06b6d4, 2.1, 7.0, 1.85);
    perfCyanLight.position.set(6.1, 1.85, -0.9);
    scene.add(perfCyanLight);

    const serverCyanLight = new THREE.PointLight(0x22d3ee, 3.0, 9.0, 1.75);
    serverCyanLight.position.set(9.0, 2.45, -4.4);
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
      isBreakMode: initP.isBreakMode,
      isReleaseBeat: initP.lifecyclePhase === 'release',
      reducedMotion: initP.reducedMotion,
    });
    const officeScene = buildOfficeScene(screenTextures);
    scene.add(officeScene.root);

    // 6. Articulated 3D Character Registry (persistent rigs + staggered reaction queue)
    const simMap = simMapRef.current;
    simMap.clear();
    let lastSyncedPhase: LifecyclePhaseId = initP.lifecyclePhase;

    const commitStationTarget = (sim: CharacterSimState, nextStation: CharacterStation3D) => {
      const moved =
        Math.hypot(sim.x - nextStation.x, sim.z - nextStation.z) > 0.15;
      sim.targetStation = nextStation;
      if (moved) {
        sim.waypoints = computeCorridorPath(
          { x: sim.x, z: sim.z },
          { x: nextStation.x, z: nextStation.z },
        );
        // If character is currently seated, give a brief 280ms stand-up beat before walking
        if (sim.rig.sitWeight > 0.35 && !propsRef.current.reducedMotion) {
          sim.standupDelayRemaining = Math.max(sim.standupDelayRemaining, 0.28);
        }
      } else {
        sim.waypoints = [];
      }
    };

    const syncCharacters = (list: Office3DCharacterInput[], currentPhase: LifecyclePhaseId) => {
      const transition = classifyLifecycleTransition(lastSyncedPhase, currentPhase);
      if (transition !== 'steady') {
        lastSyncedPhase = currentPhase;
      }

      const nextIds = new Set(list.map((c) => c.id));
      // Remove departed characters
      for (const [id, sim] of simMap.entries()) {
        if (!nextIds.has(id)) {
          scene.remove(sim.rig.root);
          sim.rig.dispose();
          simMap.delete(id);
          tagScreenPosRef.current.delete(id);
        }
      }
      // Add or update active characters
      for (const item of list) {
        const existing = simMap.get(item.id);
        if (!existing) {
          const rig = buildArticulatedHuman(item.id, item.kind, item.roleKey);
          const initQuat = new THREE.Quaternion().setFromAxisAngle(UP_AXIS, item.station.facingY);
          rig.root.position.set(item.station.x, 0, item.station.z);
          rig.root.quaternion.copy(initQuat);
          scene.add(rig.root);
          simMap.set(item.id, {
            rig,
            x: item.station.x,
            z: item.station.z,
            facingY: item.station.facingY,
            facingQuat: initQuat,
            currentSpeed: 0,
            waypoints: [],
            targetStation: item.station,
            pendingStation: null,
            reactionDelayRemaining: 0,
            standupDelayRemaining: 0,
            input: item,
          });
        } else {
          existing.input = item;
          const refStation = existing.pendingStation ?? existing.targetStation;
          const stationChanged =
            Math.hypot(refStation.x - item.station.x, refStation.z - item.station.z) > 0.15 ||
            refStation.pose !== item.station.pose ||
            Math.abs(refStation.facingY - item.station.facingY) > 0.08;

          if (stationChanged) {
            const staggerSec =
              transition !== 'steady' && !propsRef.current.reducedMotion
                ? computeTransitionStaggerSec(item.id, transition)
                : 0;

            if (staggerSec > 0.01) {
              existing.pendingStation = item.station;
              existing.reactionDelayRemaining = staggerSec;
            } else {
              existing.pendingStation = null;
              existing.reactionDelayRemaining = 0;
              commitStationTarget(existing, item.station);
            }
          }
        }
      }
    };
    syncCharacters(propsRef.current.characters, propsRef.current.lifecyclePhase);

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

    // 9. Animation Loop (Decoupled from React setState: zero per-frame React re-renders)
    let rafId = 0;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let lastScreenWaveUpdate = 0;
    let screenTick = 0;
    const projVec = new THREE.Vector3();
    const targetQuat = new THREE.Quaternion();
    const arcFromVec = new THREE.Vector3();
    const arcToVec = new THREE.Vector3();
    const tetherFromVec = new THREE.Vector3();
    const tetherToVec = new THREE.Vector3();
    let lastScreenDataSig = '';

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.08);
      lastTime = now;
      elapsedSec += dt;

      const curProps = propsRef.current;
      syncCharacters(curProps.characters, curProps.lifecyclePhase);

      // Smooth camera preset flight (or immediate snap when prefers-reduced-motion is active)
      if (cameraGoalRef.current.active) {
        if (curProps.reducedMotion) {
          camera.position.copy(cameraGoalRef.current.pos);
          controls.target.copy(cameraGoalRef.current.target);
          cameraGoalRef.current.active = false;
        } else {
          const alpha = 1 - Math.exp(-5.2 * dt);
          camera.position.lerp(cameraGoalRef.current.pos, alpha);
          controls.target.lerp(cameraGoalRef.current.target, alpha);
          if (
            camera.position.distanceTo(cameraGoalRef.current.pos) < 0.04 &&
            controls.target.distanceTo(cameraGoalRef.current.target) < 0.04
          ) {
            cameraGoalRef.current.active = false;
          }
        }
      }
      controls.update();

      // Update characters: corridor pathfinding + smooth velocity damping + quaternion slerp + velocity-synced stride
      const allSims = Array.from(simMap.values());
      const baseSpeed = curProps.isBreakMode ? BREAK_WALK_SPEED : WALK_SPEED;

      for (const sim of allSims) {
        // Tick staggered human reaction delay (错峰接力) before committing queued move/pose
        if (sim.pendingStation) {
          sim.reactionDelayRemaining -= dt;
          if (sim.reactionDelayRemaining <= 0) {
            const nextStation = sim.pendingStation;
            sim.pendingStation = null;
            sim.reactionDelayRemaining = 0;
            commitStationTarget(sim, nextStation);
          }
        }

        let desiredSpeed = 0;
        let desiredHeading = sim.targetStation.facingY;
        let pose: CharacterPoseType = sim.targetStation.pose;

        if (sim.standupDelayRemaining > 0) {
          // Smoothly rise from chair to standing before stepping out into the corridor
          sim.standupDelayRemaining = Math.max(0, sim.standupDelayRemaining - dt);
          sim.currentSpeed = expDamp(sim.currentSpeed, 0, 12.0, dt);
          pose = 'idle';
          if (sim.waypoints.length > 0) {
            const wp = sim.waypoints[0];
            desiredHeading = Math.atan2(wp.x - sim.x, wp.z - sim.z);
          }
        } else if (sim.waypoints.length > 0) {
          const wp = sim.waypoints[0];
          const dx = wp.x - sim.x;
          const dz = wp.z - sim.z;
          const dist = Math.hypot(dx, dz);

          if (dist < 0.08) {
            sim.x = wp.x;
            sim.z = wp.z;
            sim.waypoints.shift();
          } else {
            // Smooth braking when approaching final destination so stops never snap
            const isFinalWp = sim.waypoints.length === 1;
            const arriveScale = isFinalWp ? Math.min(1, Math.max(0.32, dist / 0.55)) : 1;
            desiredSpeed = baseSpeed * arriveScale;
            sim.currentSpeed = expDamp(sim.currentSpeed, desiredSpeed, 9.5, dt);

            let vx = (dx / dist) * sim.currentSpeed;
            let vz = (dz / dist) * sim.currentSpeed;

            // Soft character-to-character separation while walking so characters never clip through each other
            for (const other of allSims) {
              if (other === sim) continue;
              const ox = sim.x - other.x;
              const oz = sim.z - other.z;
              const od = Math.hypot(ox, oz);
              if (od > 0.01 && od < 1.25) {
                const push = ((1.25 - od) / 1.25) * 1.25;
                vx += (ox / od) * push;
                vz += (oz / od) * push;
              }
            }

            const vMag = Math.hypot(vx, vz) || 1;
            const step = Math.min(dist, vMag * dt);
            sim.x += (vx / vMag) * step;
            sim.z += (vz / vMag) * step;
            pose = 'walk';
            desiredHeading = Math.atan2(vx, vz);
          }
        } else {
          sim.currentSpeed = expDamp(sim.currentSpeed, 0, 11.0, dt);
        }

        // Frame-rate-independent quaternion slerp for silky-smooth yaw turns
        const turnLambda = sim.waypoints.length > 0 ? 9.0 : 6.8;
        targetQuat.setFromAxisAngle(UP_AXIS, desiredHeading);
        const turnAlpha = curProps.reducedMotion ? 1 : 1 - Math.exp(-turnLambda * dt);
        sim.facingQuat.slerp(targetQuat, turnAlpha);
        sim.facingY = desiredHeading;

        sim.rig.root.position.set(sim.x, 0, sim.z);
        sim.rig.root.quaternion.copy(sim.facingQuat);

        updateArticulatedHumanPose(
          sim.rig,
          pose,
          sim.currentSpeed,
          curProps.reducedMotion ? 0 : elapsedSec,
          dt,
          sim.input.isSelected || curProps.hoveredCharId === sim.input.id,
          Boolean(sim.input.isSyncPulsing),
          {
            hasCoffeeCup: Boolean(sim.input.hasCoffeeCup),
            reducedMotion: Boolean(curProps.reducedMotion),
            isSeated: Boolean(sim.input.isSeatedStation),
          },
        );
      }

      // Runtime character-to-character separation enforcement (>= 1.2m clearance for non-seated pairs)
      const MIN_CHAR_CLEARANCE = 1.22;
      for (let i = 0; i < allSims.length; i++) {
        for (let j = i + 1; j < allSims.length; j++) {
          const a = allSims[i];
          const b = allSims[j];
          const aSeated =
            (a.targetStation.pose === 'sit_type' || a.targetStation.pose === 'sip_coffee') &&
            a.waypoints.length === 0;
          const bSeated =
            (b.targetStation.pose === 'sit_type' || b.targetStation.pose === 'sip_coffee') &&
            b.waypoints.length === 0;
          if (aSeated && bSeated) continue;

          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const d = Math.hypot(dx, dz);
          if (d < MIN_CHAR_CLEARANCE) {
            const nx = d > 0.001 ? dx / d : 1;
            const nz = d > 0.001 ? dz / d : 0;
            const overlap = (MIN_CHAR_CLEARANCE - d) * (1 - Math.exp(-8 * dt));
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

      // Update dynamic 3D handoff arc & Clara tether (zero per-frame Vector3 allocation)
      const fromSim = curProps.handoffFromId ? simMap.get(curProps.handoffFromId) : null;
      const toSim = curProps.handoffToId ? simMap.get(curProps.handoffToId) : null;
      if (fromSim && toSim) {
        arcFromVec.set(fromSim.x, 1.45, fromSim.z);
        arcToVec.set(toSim.x, 1.45, toSim.z);
        officeScene.updateHandoffArc(arcFromVec, arcToVec, curProps.handoffColorHex);
      } else {
        officeScene.updateHandoffArc(null, null, curProps.handoffColorHex);
      }

      const claraSim = simMap.get('nOMWV1Hacco');
      const tetherTargetSim = curProps.claraTetherTargetId
        ? simMap.get(curProps.claraTetherTargetId)
        : null;
      if (claraSim && tetherTargetSim) {
        tetherFromVec.set(claraSim.x, 1.3, claraSim.z);
        tetherToVec.set(tetherTargetSim.x, 1.3, tetherTargetSim.z);
        officeScene.updateClaraTether(tetherFromVec, tetherToVec);
      } else {
        officeScene.updateClaraTether(null, null);
      }

      // Ambient server LEDs & entrance/holo animations (calmed under prefers-reduced-motion)
      officeScene.updateAmbient(
        curProps.reducedMotion ? 0 : elapsedSec,
        curProps.isEntranceActive,
        curProps.isHoloActive,
      );

      // Dirty-checked + low-frequency throttled CanvasTexture redraws (never every frame!)
      const isReleaseBeat = curProps.lifecyclePhase === 'release';
      const nextScreenDataSig = `${curProps.stage}|${curProps.stageLabel}|${curProps.requirementId}|${curProps.prNumber}|${curProps.ciLabel}|${curProps.ciTone}|${curProps.isBreakMode ? '1' : '0'}|${isReleaseBeat ? '1' : '0'}`;
      const screenDataDirty = nextScreenDataSig !== lastScreenDataSig;
      const waveReady = !curProps.reducedMotion && now - lastScreenWaveUpdate > 1250;
      if (screenDataDirty || waveReady) {
        lastScreenDataSig = nextScreenDataSig;
        if (waveReady) {
          lastScreenWaveUpdate = now;
          screenTick += 1;
        }
        screenTextures.updateDynamic({
          stage: curProps.stage,
          stageLabel: curProps.stageLabel,
          requirementId: curProps.requirementId,
          prNumber: curProps.prNumber,
          ciLabel: curProps.ciLabel,
          ciTone: curProps.ciTone,
          tick: screenTick,
          isBreakMode: curProps.isBreakMode,
          isReleaseBeat,
          reducedMotion: curProps.reducedMotion,
        });
      }

      renderer.render(scene, camera);

      // Direct GPU-composited DOM transform update at full 60fps — ZERO React setState calls!
      const w = renderer.domElement.clientWidth;
      const h = renderer.domElement.clientHeight;
      if (w > 0 && h > 0) {
        const rawProjected: ProjectedOverlayItem[] = [];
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
          const isSpeaking = Boolean(sim.input.isSpeaking);
          const isExpanded = Boolean(sim.input.isSelected || isHovered || isSpeaking);
          rawProjected.push({
            id: sim.input.id,
            kind: sim.input.kind,
            dispatchedByLoopId: sim.input.dispatchedByLoopId,
            displayName: sim.input.displayName,
            accent: sim.input.accent,
            bubble: sim.input.bubble,
            isExpanded,
            showBubble: Boolean(sim.input.bubble && isExpanded),
            isSelected: sim.input.isSelected,
            isHovered,
            isSpeaking,
            isClara: sim.input.isClara,
            taskCount: sim.input.taskCount,
            screenX: sx,
            screenY: sy,
            visible,
          });
        }

        const laidOut = layoutProjectedOverlays(
          rawProjected,
          w,
          h,
          Boolean(curProps.hasRightDrawerOpen),
        );
        const laidOutMap = new Map(laidOut.map((item) => [item.id, item]));

        for (const [id, el] of tagDomRefs.current.entries()) {
          const placed = laidOutMap.get(id);
          if (!placed || !placed.visible) {
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
            continue;
          }

          let posState = tagScreenPosRef.current.get(id);
          if (!posState || !posState.initialized || curProps.reducedMotion) {
            posState = { x: placed.screenX, y: placed.screenY, initialized: true };
            tagScreenPosRef.current.set(id, posState);
          } else {
            // Smoothly damp screen coordinates so badges track heads cleanly without jitter
            posState.x = expDamp(posState.x, placed.screenX, 24, dt);
            posState.y = expDamp(posState.y, placed.screenY, 24, dt);
          }

          el.style.transform = `translate3d(${posState.x.toFixed(1)}px, ${posState.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
          el.style.opacity = '1';
          el.style.pointerEvents = 'auto';
        }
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

      {/* 1A: Minimal Floating Role Dots at Overview; Expand Nameplate + Speech Bubble on Hover / Speaking / Selection (GPU-composited via refs) */}
      <div className="office-3d-overlay-layer">
        {overlayMeta.map((item) => (
          <button
            key={item.id}
            ref={(el) => {
              if (el) {
                tagDomRefs.current.set(item.id, el);
                const cached = tagScreenPosRef.current.get(item.id);
                if (cached?.initialized) {
                  el.style.transform = `translate3d(${cached.x.toFixed(1)}px, ${cached.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
                  el.style.opacity = '1';
                  el.style.pointerEvents = 'auto';
                }
              } else {
                tagDomRefs.current.delete(item.id);
              }
            }}
            type="button"
            data-testid={`office-3d-tag-${item.id}`}
            data-expanded={item.isExpanded ? 'true' : 'false'}
            className={`office-3d-tag accent-${item.accent}${
              item.isExpanded ? ' is-expanded' : ' is-compact'
            }${item.isSelected ? ' is-selected' : ''}${
              item.isHovered ? ' is-hovered' : ''
            }${item.isSpeaking ? ' is-speaking' : ''}${
              isBreakMode && item.showBubble ? ' is-break-bubble' : ''
            }`}
            aria-label={`${item.displayName}${item.bubble ? `，${item.bubble}` : ''}，点击聚焦并查看详情`}
            onMouseEnter={() => setHoveredCharId(item.id)}
            onMouseLeave={() =>
              setHoveredCharId((prev) => (prev === item.id ? null : prev))
            }
            onClick={() =>
              onSelectCharacter(item.id, item.kind, item.dispatchedByLoopId)
            }
          >
            {item.isExpanded ? (
              <>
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
              </>
            ) : (
              <span className="office-3d-dot-badge" title={item.displayName}>
                <span className={`node-status-dot accent-${item.accent}`} />
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Camera Preset Toolbar (Bottom-Left) + One-Click Reset Overview */}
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
            onClick={() => {
              if (preset.id === 'overview') {
                handleResetOverview();
              } else {
                handleSelectPreset(preset);
              }
            }}
            aria-pressed={activePreset === preset.id}
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          className={`office-camera-btn is-reset${
            activePreset === 'character' ? ' is-focus-active' : ''
          }`}
          data-testid="office-reset-camera-btn"
          onClick={handleResetOverview}
          title="复位全景 3D 视角"
          aria-label="复位全景 3D 视角"
        >
          <RotateCcw size={11} aria-hidden="true" />
          {activePreset === 'character' && <span>复位全景</span>}
        </button>
      </div>
    </div>
  );
}
