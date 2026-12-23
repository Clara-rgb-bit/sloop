import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Camera, RotateCcw } from 'lucide-react';
import type { HumanRoleKey } from './HumanCharacter3D';
import { formatLabelInName } from '../utils/accessibleName';
import { expDamp } from '../three/humanCharacterBuilder';
import {
  FLAGSHIP_CHARACTER_CONFIGS,
  loadFlagshipCharacterRigAdapter,
  ProceduralRigAdapter,
  type CharacterRigAdapter,
  type RigPoseUpdateOptions,
} from '../three/rigAdapter';
import {
  CAMERA_PRESETS,
  computeCharacterFocusCamera,
  computeCorridorPath,
  type CameraPreset,
  type CharacterStation3D,
} from '../three/officeLayout';
import {
  createNavAgentState,
  deconflictTargetStations,
  stepCharacterNavigation,
  type NavAgentState,
  type NavStepResult,
} from '../three/characterNavigation';
import type { SpeechBeatRole } from '../three/handoffDialogue';
import {
  classifyLifecycleTransition,
  computeTransitionStaggerSec,
  type LifecyclePhaseId,
} from '../three/lifecycleChoreography';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { computeTimeOfDayMood } from '../three/officeMood';
import {
  createOfficeScreenTextures,
  DEFAULT_WALL_SCREENS_SNAPSHOT,
  type WallScreensSnapshot,
} from '../three/screenTextures';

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
  /** True when character has an active synced per-role task with live stage + progress % */
  isWorkingRole?: boolean;
  /** Sequential Q&A beat role when displaying a transient handoff speech bubble */
  speechBeatRole?: SpeechBeatRole;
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
  wallScreensSnapshot?: WallScreensSnapshot;
  isEntranceActive: boolean;
  isHoloActive: boolean;
  isBreakMode?: boolean;
  lifecyclePhase?: LifecyclePhaseId;
  focusedCharacterId?: string | null;
  cameraResetNonce?: number;
  hasRightDrawerOpen?: boolean;
  reducedMotion?: boolean;
  isPaused?: boolean;
  onSelectCharacter: (id: string, kind: 'permanent' | 'temp' | 'ambient', dispatchedByLoopId?: string) => void;
  onResetFocus?: () => void;
  onFatalError?: (error: Error) => void;
}

const COMPACT_ROLE_GLYPH: Record<HumanRoleKey, string> = {
  clara: 'C',
  pm: 'P',
  'dev-lead': 'D',
  'qa-lead': 'Q',
  artist: 'M',
  a11y: 'A',
  perf: 'T',
  sec: 'S',
  'dev-eng': 'E',
  'qa-eng': 'R',
  ops: 'O',
};

interface CharacterSimState {
  rig: CharacterRigAdapter;
  nav: NavAgentState;
  facingQuat: THREE.Quaternion;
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
  isWorkingRole?: boolean;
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

interface OverlayRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface LayoutOverlayScratch {
  sorted: ProjectedOverlayItem[];
  placed: OverlayRect[];
  out: ProjectedOverlayItem[];
}

export interface TagDomStyleCache {
  x: number;
  y: number;
  initialized: boolean;
  lastTransform: string;
  lastVisible: boolean | null;
  lastEl: HTMLButtonElement | null;
}

const COMPACT_OVERLAY_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, -28],
  [28, 0],
  [-28, 0],
  [0, 28],
  [28, -28],
  [-28, -28],
  [28, 28],
  [-28, 28],
  [0, -56],
  [56, 0],
  [-56, 0],
  [0, 56],
  [28, -56],
  [-28, -56],
  [56, -28],
  [-56, -28],
  [56, 28],
  [-56, 28],
  [28, 56],
  [-28, 56],
];

const EXPANDED_COMPACT_OVERLAY_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, -28],
  [0, 30],
  [-24, -28],
  [24, -28],
  [0, -54],
];

const EXPANDED_DESKTOP_OVERLAY_OFFSETS: ReadonlyArray<readonly [number, number]> = [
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

function overlayPriority(it: ProjectedOverlayItem): number {
  return (
    (it.isHovered ? 16 : 0) +
    (it.isSelected ? 12 : 0) +
    (it.isSpeaking ? 8 : 0) +
    (it.isWorkingRole ? 6 : 0) +
    (it.isClara ? 4 : 0) +
    ((it.taskCount ?? 0) > 0 ? 1 : 0)
  );
}

function compareOverlayItems(a: ProjectedOverlayItem, b: ProjectedOverlayItem): number {
  const diff = overlayPriority(b) - overlayPriority(a);
  if (diff !== 0) return diff;
  return a.screenY - b.screenY;
}

function hasOverlapWithPlaced(
  left: number,
  right: number,
  top: number,
  bottom: number,
  placed: OverlayRect[],
  placedCount: number,
): boolean {
  for (let i = 0; i < placedCount; i++) {
    const other = placed[i];
    if (left < other.right && right > other.left && top < other.bottom && bottom > other.top) {
      return true;
    }
  }
  return false;
}

/**
 * Dirty-checked DOM style writer for projected 3D overlay tags.
 * Skips redundant style & attribute assignments when coordinates and visibility are unchanged,
 * while preserving WCAG 2.2 culled-tag `visibility: hidden` and `tabIndex = -1`.
 */
export function applyOverlayTagStyle(
  el: HTMLButtonElement,
  state: TagDomStyleCache,
  x: number,
  y: number,
  visible: boolean,
): boolean {
  const elChanged = state.lastEl !== el;
  let wroteAny = false;

  if (!visible) {
    if (elChanged || state.lastVisible !== false) {
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      el.style.pointerEvents = 'none';
      el.tabIndex = -1;
      state.lastVisible = false;
      state.lastEl = el;
      wroteAny = true;
    }
    return wroteAny;
  }

  const nextTransform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
  if (elChanged || state.lastTransform !== nextTransform) {
    el.style.transform = nextTransform;
    state.lastTransform = nextTransform;
    wroteAny = true;
  }
  if (elChanged || state.lastVisible !== true) {
    el.style.opacity = '1';
    el.style.visibility = 'visible';
    el.style.pointerEvents = 'auto';
    el.tabIndex = 0;
    state.lastVisible = true;
    wroteAny = true;
  }
  state.lastEl = el;
  return wroteAny;
}

/**
 * Builds a deterministic structural signature for character station sync so `syncCharacters`
 * skips `deconflictTargetStations` and per-rig target checks when stations & lifecyclePhase
 * have not changed.
 */
export function buildCharactersStationSignature(
  list: Office3DCharacterInput[],
  lifecyclePhase: LifecyclePhaseId,
): string {
  let sig = `${lifecyclePhase}|${list.length}`;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const st = c.station;
    sig += `|${c.id}:${c.kind}:${c.roleKey}:${st.x.toFixed(3)},${st.z.toFixed(3)},${st.pose},${st.facingY.toFixed(3)}`;
  }
  return sig;
}

/**
 * Clamps projected HUD badges/nameplates strictly inside the canvas safe area and runs an
 * exact bottom-anchored 2D bounding-box collision-avoidance pass so minimal dots, expanded
 * nameplates, and speech bubbles never overlap or clip off-screen on desktop or mobile.
 *
 * When `scratch` is provided (from the 60fps RAF loop), reuses scratch arrays & rect objects
 * to avoid per-frame allocations. When omitted, stays pure and never mutates input items.
 */
export function layoutProjectedOverlays(
  items: ProjectedOverlayItem[],
  width: number,
  height: number,
  hasRightDrawerOpen = false,
  scratch?: LayoutOverlayScratch,
): ProjectedOverlayItem[] {
  const isCompact = width < 560;
  const topSafe = isCompact ? 76 : 56;
  const bottomSafe = isCompact ? (hasRightDrawerOpen ? 236 : 56) : 62;
  const leftSafe = isCompact ? 10 : 12;
  const rightSafe = !isCompact && hasRightDrawerOpen ? 316 : isCompact ? 10 : 12;

  const sorted = scratch ? scratch.sorted : [];
  sorted.length = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.visible) continue;
    const nextShowBubble = isCompact
      ? Boolean(
          it.showBubble &&
            it.isExpanded &&
            (it.isSelected || it.isHovered || it.isSpeaking || it.isWorkingRole),
        )
      : Boolean(it.showBubble && it.isExpanded);
    if (scratch) {
      it.showBubble = nextShowBubble;
      sorted.push(it);
    } else {
      sorted.push({ ...it, showBubble: nextShowBubble });
    }
  }
  sorted.sort(compareOverlayItems);

  const placed = scratch ? scratch.placed : [];
  let placedCount = 0;
  const result = scratch ? scratch.out : [];
  result.length = 0;

  for (let i = 0; i < sorted.length; i++) {
    const it = sorted[i];
    let boxW: number;
    let boxH: number;

    if (!it.isExpanded) {
      // Minimal compact role dot/badge at default overview zoom (26x26px clearance for 24x24px SC 2.5.8 target)
      boxW = 26;
      boxH = 26;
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

    const halfW = boxW * 0.5;
    const minX = halfW + leftSafe;
    const maxX = Math.max(minX, width - halfW - rightSafe);
    const minY = topSafe + boxH;
    const maxY = Math.max(minY, height - bottomSafe);

    const baseX = Math.max(minX, Math.min(maxX, it.screenX));
    const baseY = Math.max(minY, Math.min(maxY, it.screenY));

    const offsets = !it.isExpanded
      ? COMPACT_OVERLAY_OFFSETS
      : isCompact
        ? EXPANDED_COMPACT_OVERLAY_OFFSETS
        : EXPANDED_DESKTOP_OVERLAY_OFFSETS;

    let chosenX = baseX;
    let chosenY = baseY;
    let foundClean = false;

    for (let j = 0; j < offsets.length; j++) {
      const off = offsets[j];
      const cx = Math.max(minX, Math.min(maxX, baseX + off[0]));
      const cy = Math.max(minY, Math.min(maxY, baseY + off[1]));
      if (!hasOverlapWithPlaced(cx - halfW, cx + halfW, cy - boxH, cy, placed, placedCount)) {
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

    let rect = placed[placedCount];
    if (!rect) {
      rect = { left: 0, right: 0, top: 0, bottom: 0 };
      placed[placedCount] = rect;
    }
    rect.left = chosenX - halfW;
    rect.right = chosenX + halfW;
    rect.top = chosenY - boxH;
    rect.bottom = chosenY;
    placedCount++;

    const roundedX = Math.round(chosenX);
    const roundedY = Math.round(chosenY);
    if (scratch) {
      it.screenX = roundedX;
      it.screenY = roundedY;
      result.push(it);
    } else {
      result.push({
        ...it,
        screenX: roundedX,
        screenY: roundedY,
      });
    }
  }

  return result;
}

const WALK_SPEED = 1.48; // meters/sec (calibrated to office-anims.glb stride speed to avoid foot-sliding)
const BREAK_WALK_SPEED = 1.12; // leisurely stroll speed in break mode
const UP_AXIS = new THREE.Vector3(0, 1, 0);
export const WEBGL_CONTEXT_RESTORE_TIMEOUT_MS = 5000;

/**
 * Rock-steady camera, shadow, and lighting constants tuned to eliminate Z-fighting,
 * shadow shimmering, and specular strobing while dragging/orbiting the 3D studio.
 */
export const OFFICE_RENDER_STABILITY = {
  cameraNear: 0.5,
  cameraFar: 120,
  toneMappingExposure: 1.04,
  environmentIntensity: 0.3,
  shadowMapSize: 2048,
  shadowNear: 5,
  shadowFar: 38,
  shadowExtentX: 12.5,
  shadowExtentY: 9.5,
  shadowBias: -0.00025,
  shadowNormalBias: 0.025,
  pointLightCount: 4,
} as const;

export const Office3DCanvas = memo(function Office3DCanvas({
  characters,
  wallScreensSnapshot,
  isEntranceActive,
  isHoloActive,
  isBreakMode = false,
  lifecyclePhase = 'working',
  focusedCharacterId = null,
  cameraResetNonce = 0,
  hasRightDrawerOpen = false,
  reducedMotion = false,
  isPaused = false,
  onSelectCharacter,
  onResetFocus,
  onFatalError,
}: Office3DCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const canvasSizeRef = useRef<{ width: number; height: number }>({
    width: 960,
    height: 540,
  });
  const syncCharactersRef = useRef<
    ((list: Office3DCharacterInput[], currentPhase: LifecyclePhaseId) => void) | null
  >(null);
  const syncWallScreensRef = useRef<((snapshot: WallScreensSnapshot) => void) | null>(null);
  const updateRafPlaybackRef = useRef<(() => void) | null>(null);
  const schedulePausedRenderRef = useRef<(() => void) | null>(null);
  const [activePreset, setActivePreset] = useState<CameraPreset['id'] | 'character'>('overview');
  const [hoveredCharId, setHoveredCharId] = useState<string | null>(null);
  const [loadedGlbRigs, setLoadedGlbRigs] = useState<string[]>([]);
  const [glbFurnitureLoaded, setGlbFurnitureLoaded] = useState(false);

  // Direct DOM refs for 2D projected HUD tags so 60fps position updates bypass React re-renders completely
  const tagDomRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const tagScreenPosRef = useRef<Map<string, TagDomStyleCache>>(new Map());

  // Structural/text overlay metadata lives in React (changes only when characters/selection/hover/speech change)
  const overlayMeta = useMemo(() => {
    return characters.map((char) => {
      const isHovered = hoveredCharId === char.id;
      const isSpeaking = Boolean(char.isSpeaking);
      const isWorkingRole = Boolean(char.isWorkingRole);
      const isExpanded = Boolean(
        char.isSelected || isHovered || isSpeaking || isWorkingRole,
      );
      return {
        id: char.id,
        kind: char.kind,
        roleKey: char.roleKey,
        dispatchedByLoopId: char.dispatchedByLoopId,
        displayName: char.displayName,
        accent: char.accent,
        bubble: char.bubble,
        isExpanded,
        showBubble: Boolean(char.bubble && isExpanded),
        isSelected: char.isSelected,
        isHovered,
        isSpeaking,
        isWorkingRole,
        speechBeatRole: char.speechBeatRole,
        isClara: char.isClara,
        taskCount: char.taskCount,
      };
    });
  }, [characters, hoveredCharId]);

  // Latest props ref so the 60fps animation loop always reads fresh React state without recreating WebGL context
  const propsRef = useRef({
    characters,
    wallScreensSnapshot,
    isEntranceActive,
    isHoloActive,
    isBreakMode,
    lifecyclePhase,
    focusedCharacterId,
    hasRightDrawerOpen,
    reducedMotion,
    isPaused,
    onSelectCharacter,
    onFatalError,
    hoveredCharId,
  });

  propsRef.current = {
    characters,
    wallScreensSnapshot,
    isEntranceActive,
    isHoloActive,
    isBreakMode,
    lifecyclePhase,
    focusedCharacterId,
    hasRightDrawerOpen,
    reducedMotion,
    isPaused,
    onSelectCharacter,
    onFatalError,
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
    const { width, height } = canvasSizeRef.current;
    const aspect = height > 0 ? width / height : 16 / 9;
    const { pos, target } = getResponsivePresetCamera(preset, aspect);
    cameraGoalRef.current.pos.copy(pos);
    cameraGoalRef.current.target.copy(target);
    cameraGoalRef.current.active = true;
    schedulePausedRenderRef.current?.();
  }, []);

  const handleResetOverview = useCallback(() => {
    handleSelectPreset(CAMERA_PRESETS[0]);
    onResetFocus?.();
  }, [handleSelectPreset, onResetFocus]);

  // Trigger camera reset when keyboard shortcut 'R' increments cameraResetNonce
  const prevResetNonceRef = useRef(cameraResetNonce);
  useEffect(() => {
    if (cameraResetNonce !== prevResetNonceRef.current) {
      prevResetNonceRef.current = cameraResetNonce;
      handleSelectPreset(CAMERA_PRESETS[0]);
    }
  }, [cameraResetNonce, handleSelectPreset]);

  // Sync character stations & lifecycle transitions only when props change (not every 60fps frame)
  useEffect(() => {
    syncCharactersRef.current?.(characters, lifecyclePhase);
    schedulePausedRenderRef.current?.();
  }, [characters, lifecyclePhase]);

  // Event-driven wall screen redraw ONLY when wallScreensSnapshot changes (zero RAF overhead)
  useEffect(() => {
    if (wallScreensSnapshot) {
      syncWallScreensRef.current?.(wallScreensSnapshot);
      schedulePausedRenderRef.current?.();
    }
  }, [wallScreensSnapshot]);

  // Toggle RAF playback when pause state changes; render one settled frame when paused
  useEffect(() => {
    updateRafPlaybackRef.current?.();
  }, [isPaused]);

  // Refresh projected overlays on hover or drawer layout changes while paused
  useEffect(() => {
    if (isPaused) {
      schedulePausedRenderRef.current?.();
    }
  }, [hoveredCharId, hasRightDrawerOpen, isPaused]);

  // 3A: Smooth camera fly-to focus whenever focusedCharacterId changes (from 3D click OR side panel/HUD)
  useEffect(() => {
    const prevId = prevFocusedIdRef.current;
    prevFocusedIdRef.current = focusedCharacterId;

    const { width, height } = canvasSizeRef.current;
    const aspect = height > 0 ? width / height : 16 / 9;

    if (focusedCharacterId) {
      const liveSim = simMapRef.current.get(focusedCharacterId);
      const charInput = propsRef.current.characters.find(
        (c) => c.id === focusedCharacterId,
      );
      const focusPoint = liveSim
        ? { x: liveSim.nav.x, z: liveSim.nav.z, facingY: liveSim.nav.facingY }
        : charInput?.station ?? null;

      if (focusPoint) {
        const { position, target } = computeCharacterFocusCamera(focusPoint, aspect);
        cameraGoalRef.current.pos.set(position.x, position.y, position.z);
        cameraGoalRef.current.target.set(target.x, target.y, target.z);
        cameraGoalRef.current.active = true;
        setActivePreset('character');
        schedulePausedRenderRef.current?.();
      }
    } else if (prevId !== null) {
      // Returned from focused character to overview
      const { pos, target } = getResponsivePresetCamera(CAMERA_PRESETS[0], aspect);
      cameraGoalRef.current.pos.copy(pos);
      cameraGoalRef.current.target.copy(target);
      cameraGoalRef.current.active = true;
      setActivePreset('overview');
      schedulePausedRenderRef.current?.();
    }
  }, [focusedCharacterId]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);
    canvasSizeRef.current = { width, height };

    // 1. Renderer (guarded so WebGL initialization failures degrade cleanly to 2D fallback)
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch (error) {
      propsRef.current.onFatalError?.(
        error instanceof Error ? error : new Error(String(error)),
      );
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = OFFICE_RENDER_STABILITY.toneMappingExposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.setAttribute(
      'aria-label',
      'Three.js 3D 虚拟办公室交互画布，支持拖拽旋转、滚轮缩放与点击角色查看详情',
    );

    // 2. Scene & PMREM Environment IBL + Subtle Local Time-of-Day Ambient Mood
    const initialMood = computeTimeOfDayMood(new Date().getHours());
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initialMood.backgroundHex);
    scene.fog = new THREE.FogExp2(initialMood.fogHex, 0.011);

    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    const disposeEnvResources = () => {
      envTarget?.dispose();
      envTarget = null;
      pmremGenerator?.dispose();
      pmremGenerator = null;
    };
    const rebuildEnvironmentMap = () => {
      disposeEnvResources();
      pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = OFFICE_RENDER_STABILITY.environmentIntensity;
      roomEnv.dispose();
    };
    try {
      rebuildEnvironmentMap();
    } catch (error) {
      disposeEnvResources();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      propsRef.current.onFatalError?.(
        error instanceof Error ? error : new Error(String(error)),
      );
      return;
    }

    // 3. Camera & Bounded Damped OrbitControls (tight near/far for high depth-buffer precision)
    const defaultPreset = CAMERA_PRESETS[0];
    const initialAspect = width / height;
    const initialFov = getResponsiveFov(initialAspect);
    const initialFramed = getResponsivePresetCamera(defaultPreset, initialAspect);
    const camera = new THREE.PerspectiveCamera(
      initialFov,
      initialAspect,
      OFFICE_RENDER_STABILITY.cameraNear,
      OFFICE_RENDER_STABILITY.cameraFar,
    );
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

    // 4. Studio Lighting (Deep Obsidian Contrast + Subtle Time-of-Day Tint, rock-steady during orbit)
    const hemiLight = new THREE.HemisphereLight(
      initialMood.hemiSkyHex,
      initialMood.hemiGroundHex,
      initialMood.hemiIntensity,
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(
      initialMood.keyColorHex,
      initialMood.keyIntensity,
    );
    keyLight.position.set(11.5, 16.5, 9.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(
      OFFICE_RENDER_STABILITY.shadowMapSize,
      OFFICE_RENDER_STABILITY.shadowMapSize,
    );
    keyLight.shadow.camera.near = OFFICE_RENDER_STABILITY.shadowNear;
    keyLight.shadow.camera.far = OFFICE_RENDER_STABILITY.shadowFar;
    keyLight.shadow.camera.left = -OFFICE_RENDER_STABILITY.shadowExtentX;
    keyLight.shadow.camera.right = OFFICE_RENDER_STABILITY.shadowExtentX;
    keyLight.shadow.camera.top = OFFICE_RENDER_STABILITY.shadowExtentY;
    keyLight.shadow.camera.bottom = -OFFICE_RENDER_STABILITY.shadowExtentY;
    keyLight.shadow.bias = OFFICE_RENDER_STABILITY.shadowBias;
    keyLight.shadow.normalBias = OFFICE_RENDER_STABILITY.shadowNormalBias;
    scene.add(keyLight);

    const rimFill = new THREE.DirectionalLight(
      initialMood.rimColorHex,
      initialMood.rimIntensity,
    );
    rimFill.position.set(-11, 7.5, -8);
    scene.add(rimFill);

    // 4 balanced non-shadow-casting accent PointLights (smooth falloff, zero specular strobing)
    const loungeDaisWarmLight = new THREE.PointLight(
      0xffa84c,
      2.6 * initialMood.warmLampScale,
      13.0,
      1.6,
    );
    loungeDaisWarmLight.position.set(-7.6, 3.0, -2.0);
    scene.add(loungeDaisWarmLight);

    const meetingWarmLight = new THREE.PointLight(
      0xffbe6b,
      2.4 * initialMood.warmLampScale,
      11.0,
      1.6,
    );
    meetingWarmLight.position.set(1.5, 2.55, -3.0);
    scene.add(meetingWarmLight);

    const centerCyanLight = new THREE.PointLight(
      0x22d3ee,
      1.8 * initialMood.cyanLampScale,
      11.0,
      1.6,
    );
    centerCyanLight.position.set(2.4, 2.2, -0.6);
    scene.add(centerCyanLight);

    const serverEntranceCyanLight = new THREE.PointLight(
      0x22d3ee,
      2.2 * initialMood.cyanLampScale,
      11.5,
      1.6,
    );
    serverEntranceCyanLight.position.set(9.2, 2.5, -1.6);
    scene.add(serverEntranceCyanLight);

    const applyTimeOfDayMood = () => {
      const mood = computeTimeOfDayMood(new Date().getHours());
      (scene.background as THREE.Color).setHex(mood.backgroundHex);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(mood.fogHex);
      }
      hemiLight.color.setHex(mood.hemiSkyHex);
      hemiLight.groundColor.setHex(mood.hemiGroundHex);
      hemiLight.intensity = mood.hemiIntensity;
      keyLight.color.setHex(mood.keyColorHex);
      keyLight.intensity = mood.keyIntensity;
      rimFill.color.setHex(mood.rimColorHex);
      rimFill.intensity = mood.rimIntensity;
      loungeDaisWarmLight.intensity = 2.6 * mood.warmLampScale;
      meetingWarmLight.intensity = 2.4 * mood.warmLampScale;
      centerCyanLight.intensity = 1.8 * mood.cyanLampScale;
      serverEntranceCyanLight.intensity = 2.2 * mood.cyanLampScale;
    };
    const moodIntervalId = window.setInterval(applyTimeOfDayMood, 60_000);

    // 5. Event-Driven 3 Wall Screens + Static Desk Monitors/Whiteboard + 8-Zone 3D Office Diorama
    const initP = propsRef.current;
    const screenTextures = createOfficeScreenTextures(
      initP.wallScreensSnapshot ?? DEFAULT_WALL_SCREENS_SNAPSHOT,
    );
    syncWallScreensRef.current = (snap) => {
      screenTextures.syncWallScreens(snap);
    };
    const officeScene = buildOfficeScene(screenTextures);
    scene.add(officeScene.root);

    // Progressively upgrade core furniture & desk props with Draco/WebP .glb models
    let isEffectDisposed = false;
    void officeScene
      .upgradeFurnitureWithGlbs()
      .then((upgraded) => {
        if (!isEffectDisposed && upgraded) {
          setGlbFurnitureLoaded(true);
          schedulePausedRenderRef.current?.();
        }
      })
      .catch(() => {
        // Keep instant procedural fallback active on load failure
      });

    // 6. Articulated 3D Character Registry (instant frame-0 ProceduralRigAdapter + async GLB hot-swap)
    const simMap = simMapRef.current;
    simMap.clear();
    const vrmUpgradeRequested = new Set<string>();
    const hitProxies: THREE.Mesh[] = [];
    const rebuildHitProxies = () => {
      hitProxies.length = 0;
      for (const sim of simMap.values()) {
        hitProxies.push(sim.rig.hitProxy);
      }
    };
    let lastSyncedPhase: LifecyclePhaseId = initP.lifecyclePhase;
    let lastStationSyncSignature = '';

    const commitStationTarget = (sim: CharacterSimState, nextStation: CharacterStation3D) => {
      const moved =
        Math.hypot(sim.nav.x - nextStation.x, sim.nav.z - nextStation.z) > 0.15;
      sim.nav.targetStation = nextStation;
      sim.nav.stuckCount = 0;
      sim.nav.progressTimer = 0;
      sim.nav.lastCheckX = sim.nav.x;
      sim.nav.lastCheckZ = sim.nav.z;
      sim.nav.sidestepTimer = 0;
      if (moved) {
        sim.nav.waypoints = computeCorridorPath(
          { x: sim.nav.x, z: sim.nav.z },
          { x: nextStation.x, z: nextStation.z },
        );
        // If character is currently seated, give a brief 280ms stand-up beat before walking
        if (sim.rig.sitWeight > 0.35 && !propsRef.current.reducedMotion) {
          sim.standupDelayRemaining = Math.max(sim.standupDelayRemaining, 0.28);
        }
      } else {
        sim.nav.waypoints = [];
      }
    };

    const syncCharacters = (list: Office3DCharacterInput[], currentPhase: LifecyclePhaseId) => {
      // Structural guard: if IDs, stations, poses, and lifecyclePhase are unchanged,
      // only refresh per-character UI metadata (`sim.input`) and skip deconflictTargetStations.
      const nextStationSignature = buildCharactersStationSignature(list, currentPhase);
      if (nextStationSignature === lastStationSyncSignature) {
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          const existing = simMap.get(item.id);
          if (existing) {
            existing.input = item;
          }
        }
        return;
      }
      lastStationSyncSignature = nextStationSignature;

      const transition = classifyLifecycleTransition(lastSyncedPhase, currentPhase);
      if (transition !== 'steady') {
        lastSyncedPhase = currentPhase;
      }

      // De-conflict target slots across all characters so no two share an exact stand/chat coordinate
      const safeStations = deconflictTargetStations(
        list.map((c) => ({ id: c.id, station: c.station })),
      );

      let proxiesDirty = false;
      const nextIds = new Set(list.map((c) => c.id));
      // Remove departed characters
      for (const [id, sim] of simMap.entries()) {
        if (!nextIds.has(id)) {
          scene.remove(sim.rig.root);
          sim.rig.dispose();
          simMap.delete(id);
          tagScreenPosRef.current.delete(id);
          proxiesDirty = true;
        }
      }
      // Add or update active characters
      for (const item of list) {
        const resolvedStation = safeStations.get(item.id) ?? item.station;
        const existing = simMap.get(item.id);
        if (!existing) {
          const rig: CharacterRigAdapter = new ProceduralRigAdapter(
            item.id,
            item.kind,
            item.roleKey,
          );
          const initQuat = new THREE.Quaternion().setFromAxisAngle(UP_AXIS, resolvedStation.facingY);
          rig.root.position.set(resolvedStation.x, 0, resolvedStation.z);
          rig.root.quaternion.copy(initQuat);
          scene.add(rig.root);
          simMap.set(item.id, {
            rig,
            nav: createNavAgentState(item.id, resolvedStation),
            facingQuat: initQuat,
            pendingStation: null,
            reactionDelayRemaining: 0,
            standupDelayRemaining: 0,
            input: item,
          });
          proxiesDirty = true;

          // Asynchronously hot-swap flagship pilot characters (Clara & Dev Lead) to custom Mixamo GLB rigs
          if (FLAGSHIP_CHARACTER_CONFIGS[item.roleKey] && !vrmUpgradeRequested.has(item.id)) {
            vrmUpgradeRequested.add(item.id);
            const charId = item.id;
            const charKind = item.kind;
            const roleKey = item.roleKey;
            void loadFlagshipCharacterRigAdapter(charId, charKind, roleKey)
              .then((glbRig) => {
                if (!glbRig) return;
                const liveSim = simMap.get(charId);
                if (isEffectDisposed || !liveSim) {
                  glbRig.dispose();
                  return;
                }
                const oldRig = liveSim.rig;
                glbRig.root.position.copy(oldRig.root.position);
                glbRig.root.quaternion.copy(oldRig.root.quaternion);
                scene.remove(oldRig.root);
                scene.add(glbRig.root);
                liveSim.rig = glbRig;
                oldRig.dispose();
                rebuildHitProxies();
                setLoadedGlbRigs((prev) =>
                  prev.includes(roleKey) ? prev : [...prev, roleKey],
                );
                schedulePausedRenderRef.current?.();
              })
              .catch(() => {
                // Keep ProceduralRigAdapter active seamlessly on load failure
              });
          }
        } else {
          existing.input = item;
          const refStation = existing.pendingStation ?? existing.nav.targetStation;
          const stationChanged =
            Math.hypot(refStation.x - resolvedStation.x, refStation.z - resolvedStation.z) > 0.15 ||
            refStation.pose !== resolvedStation.pose ||
            Math.abs(refStation.facingY - resolvedStation.facingY) > 0.08;

          if (stationChanged) {
            const staggerSec =
              transition !== 'steady' && !propsRef.current.reducedMotion
                ? computeTransitionStaggerSec(item.id, transition)
                : 0;

            if (staggerSec > 0.01) {
              existing.pendingStation = resolvedStation;
              existing.reactionDelayRemaining = staggerSec;
            } else {
              existing.pendingStation = null;
              existing.reactionDelayRemaining = 0;
              commitStationTarget(existing, resolvedStation);
            }
          }
        }
      }
      if (proxiesDirty) {
        rebuildHitProxies();
      }
    };
    syncCharactersRef.current = syncCharacters;
    syncCharacters(propsRef.current.characters, propsRef.current.lifecyclePhase);

    // 7. Non-Recursive Proxy Hitbox Raycasting + Cached Canvas Rect + RAF-Coalesced Hover
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let cachedCanvasRect: DOMRect | null = null;
    let canvasRectDirty = true;
    let hoverRafId = 0;
    let pendingHoverX = 0;
    let pendingHoverY = 0;

    const markCanvasRectDirty = () => {
      canvasRectDirty = true;
    };

    const getCanvasRect = (): DOMRect => {
      if (!cachedCanvasRect || canvasRectDirty) {
        cachedCanvasRect = renderer.domElement.getBoundingClientRect();
        canvasRectDirty = false;
      }
      return cachedCanvasRect;
    };

    const findHitCharacter = (clientX: number, clientY: number) => {
      if (hitProxies.length === 0) return null;
      const rect = getCanvasRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitProxies, false);
      if (hits.length === 0) return null;
      const ud = hits[0].object.userData;
      if (ud?.characterId) {
        return {
          id: ud.characterId as string,
          kind: ud.kind as 'permanent' | 'temp' | 'ambient',
        };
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
      if (e.buttons !== 0) {
        if (hoverRafId !== 0) {
          window.cancelAnimationFrame(hoverRafId);
          hoverRafId = 0;
        }
        renderer.domElement.style.cursor = 'grabbing';
        return;
      }
      if (propsRef.current.isPaused) {
        return;
      }
      pendingHoverX = e.clientX;
      pendingHoverY = e.clientY;
      if (hoverRafId === 0) {
        hoverRafId = window.requestAnimationFrame(() => {
          hoverRafId = 0;
          if (isDisposed || propsRef.current.isPaused) return;
          const hit = findHitCharacter(pendingHoverX, pendingHoverY);
          renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
          setHoveredCharId((prev) => (prev === (hit?.id ?? null) ? prev : (hit?.id ?? null)));
        });
      }
    };
    const onPointerLeave = () => {
      if (hoverRafId !== 0) {
        window.cancelAnimationFrame(hoverRafId);
        hoverRafId = 0;
      }
      renderer.domElement.style.cursor = 'grab';
      setHoveredCharId((prev) => (prev === null ? prev : null));
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('resize', markCanvasRectDirty, { passive: true });
    window.addEventListener('scroll', markCanvasRectDirty, { passive: true, capture: true });

    // 8. Responsive ResizeObserver (caches dimensions to avoid per-frame layout reflows)
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 280);
        const h = Math.max(Math.floor(entry.contentRect.height), 280);
        canvasSizeRef.current = { width: w, height: h };
        markCanvasRectDirty();
        const nextAspect = w / h;
        camera.aspect = nextAspect;
        camera.fov = getResponsiveFov(nextAspect);
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        schedulePausedRenderRef.current?.();
      }
    });
    resizeObserver.observe(container);

    // 9. Animation Loop (Decoupled from React setState; pauses when tab hidden, off-screen, context lost, or user-paused)
    let rafId = 0;
    let pausedRenderRafId = 0;
    let contextLostTimerId = 0;
    let isDisposed = false;
    let isContextLost = false;
    let isRenderingFrame = false;
    let isTabVisible = typeof document === 'undefined' ? true : !document.hidden;
    let isInViewport = true;
    let lastTime = performance.now();
    let elapsedSec = 0;
    const projVec = new THREE.Vector3();
    const targetQuat = new THREE.Quaternion();

    const stopAllScheduledFrames = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (pausedRenderRafId !== 0) {
        window.cancelAnimationFrame(pausedRenderRafId);
        pausedRenderRafId = 0;
      }
      if (hoverRafId !== 0) {
        window.cancelAnimationFrame(hoverRafId);
        hoverRafId = 0;
      }
    };

    const reportFatalError = (error: unknown) => {
      if (isDisposed) return;
      isDisposed = true;
      isEffectDisposed = true;
      stopAllScheduledFrames();
      if (contextLostTimerId !== 0) {
        window.clearTimeout(contextLostTimerId);
        contextLostTimerId = 0;
      }
      propsRef.current.onFatalError?.(
        error instanceof Error ? error : new Error(String(error)),
      );
    };

    // Preallocated scratch buffers reused across every 60fps frame (zero steady-state allocations)
    const allSimsBuf: CharacterSimState[] = [];
    const navAgentsBuf: NavAgentState[] = [];
    const navResultsBuf = new Map<string, NavStepResult>();
    const rawProjectedPool: ProjectedOverlayItem[] = [];
    const rawProjectedBuf: ProjectedOverlayItem[] = [];
    const layoutScratch: LayoutOverlayScratch = { sorted: [], placed: [], out: [] };
    const laidOutMapBuf = new Map<string, ProjectedOverlayItem>();
    const poseOptsScratch: RigPoseUpdateOptions = {
      hasCoffeeCup: false,
      reducedMotion: false,
      isSeated: false,
    };

    const renderFrame = (now: number, advanceSimulation: boolean) => {
      if (isDisposed || isContextLost) return;
      isRenderingFrame = true;
      try {
        const curProps = propsRef.current;
        const dt = advanceSimulation
          ? Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.08)
          : 0;
        if (advanceSimulation) {
          lastTime = now;
          elapsedSec += dt;
        }

        // Smooth camera preset flight (or immediate snap when paused or prefers-reduced-motion)
        if (cameraGoalRef.current.active) {
          if (!advanceSimulation || curProps.reducedMotion) {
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

        allSimsBuf.length = 0;
        navAgentsBuf.length = 0;
        for (const sim of simMap.values()) {
          allSimsBuf.push(sim);
          navAgentsBuf.push(sim.nav);
        }

        if (advanceSimulation) {
          // Update characters: staggered reaction queue + dynamic avoidance navigation + quaternion slerp + velocity-synced stride
          const baseSpeed = curProps.isBreakMode ? BREAK_WALK_SPEED : WALK_SPEED;

          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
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

            if (sim.standupDelayRemaining > 0) {
              sim.standupDelayRemaining = Math.max(0, sim.standupDelayRemaining - dt);
              sim.nav.isStandingUp = true;
            } else {
              sim.nav.isStandingUp = false;
            }
          }

          const navResults = stepCharacterNavigation(
            navAgentsBuf,
            dt,
            baseSpeed,
            navResultsBuf,
          );

          const isReduced = Boolean(curProps.reducedMotion);
          const animTime = isReduced ? 0 : elapsedSec;

          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            const stepOut = navResults.get(sim.nav.id);
            const pose = stepOut?.pose ?? sim.nav.targetStation.pose;
            const desiredHeading = stepOut?.desiredHeading ?? sim.nav.targetStation.facingY;

            // Frame-rate-independent quaternion slerp for silky-smooth yaw turns
            const turnLambda = sim.nav.waypoints.length > 0 ? 9.0 : 6.8;
            targetQuat.setFromAxisAngle(UP_AXIS, desiredHeading);
            const turnAlpha = isReduced ? 1 : 1 - Math.exp(-turnLambda * dt);
            sim.facingQuat.slerp(targetQuat, turnAlpha);
            sim.nav.facingY = desiredHeading;

            sim.rig.root.position.set(sim.nav.x, 0, sim.nav.z);
            sim.rig.root.quaternion.copy(sim.facingQuat);

            poseOptsScratch.hasCoffeeCup = Boolean(sim.input.hasCoffeeCup);
            poseOptsScratch.reducedMotion = isReduced;
            poseOptsScratch.isSeated = Boolean(sim.input.isSeatedStation);

            sim.rig.updatePose(
              pose,
              sim.nav.currentSpeed,
              animTime,
              dt,
              sim.input.isSelected || curProps.hoveredCharId === sim.input.id,
              Boolean(sim.input.isSyncPulsing),
              poseOptsScratch,
            );
          }

          // Ambient server LEDs & entrance/holo animations (calmed under prefers-reduced-motion)
          officeScene.updateAmbient(
            animTime,
            curProps.isEntranceActive,
            curProps.isHoloActive,
          );
        } else {
          // Static frame while paused: keep rig transforms synced without advancing timers or idle cycles
          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            sim.rig.root.position.set(sim.nav.x, 0, sim.nav.z);
            sim.rig.root.quaternion.copy(sim.facingQuat);
          }
        }

        renderer.render(scene, camera);

        // Direct GPU-composited DOM transform update at full 60fps — ZERO React setState, ZERO per-frame allocations & dirty-checked DOM writes!
        const { width: w, height: h } = canvasSizeRef.current;
        if (w > 0 && h > 0) {
          rawProjectedBuf.length = 0;
          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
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
            const isWorkingRole = Boolean(sim.input.isWorkingRole);
            const isExpanded = Boolean(
              sim.input.isSelected || isHovered || isSpeaking || isWorkingRole,
            );

            let slot = rawProjectedPool[i];
            if (!slot) {
              slot = {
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
                isWorkingRole,
                isClara: sim.input.isClara,
                taskCount: sim.input.taskCount,
                screenX: sx,
                screenY: sy,
                visible,
              };
              rawProjectedPool[i] = slot;
            } else {
              slot.id = sim.input.id;
              slot.kind = sim.input.kind;
              slot.dispatchedByLoopId = sim.input.dispatchedByLoopId;
              slot.displayName = sim.input.displayName;
              slot.accent = sim.input.accent;
              slot.bubble = sim.input.bubble;
              slot.isExpanded = isExpanded;
              slot.showBubble = Boolean(sim.input.bubble && isExpanded);
              slot.isSelected = sim.input.isSelected;
              slot.isHovered = isHovered;
              slot.isSpeaking = isSpeaking;
              slot.isWorkingRole = isWorkingRole;
              slot.isClara = sim.input.isClara;
              slot.taskCount = sim.input.taskCount;
              slot.screenX = sx;
              slot.screenY = sy;
              slot.visible = visible;
            }
            rawProjectedBuf.push(slot);
          }

          const laidOut = layoutProjectedOverlays(
            rawProjectedBuf,
            w,
            h,
            Boolean(curProps.hasRightDrawerOpen),
            layoutScratch,
          );
          laidOutMapBuf.clear();
          for (let i = 0; i < laidOut.length; i++) {
            laidOutMapBuf.set(laidOut[i].id, laidOut[i]);
          }

          for (const [id, el] of tagDomRefs.current.entries()) {
            const placed = laidOutMapBuf.get(id);
            let posState = tagScreenPosRef.current.get(id);
            if (!posState) {
              posState = {
                x: 0,
                y: 0,
                initialized: false,
                lastTransform: '',
                lastVisible: null,
                lastEl: null,
              };
              tagScreenPosRef.current.set(id, posState);
            }

            if (!placed || !placed.visible) {
              applyOverlayTagStyle(el, posState, posState.x, posState.y, false);
              continue;
            }

            if (!posState.initialized || !advanceSimulation || curProps.reducedMotion) {
              posState.x = placed.screenX;
              posState.y = placed.screenY;
              posState.initialized = true;
            } else {
              // Smoothly damp screen coordinates so badges track heads cleanly without jitter
              posState.x = expDamp(posState.x, placed.screenX, 24, dt);
              posState.y = expDamp(posState.y, placed.screenY, 24, dt);
            }

            applyOverlayTagStyle(el, posState, posState.x, posState.y, true);
          }
        }
      } catch (error) {
        reportFatalError(error);
      } finally {
        isRenderingFrame = false;
      }
    };

    const schedulePausedRender = () => {
      if (isDisposed || isContextLost || !propsRef.current.isPaused || pausedRenderRafId !== 0) {
        return;
      }
      pausedRenderRafId = window.requestAnimationFrame((now) => {
        pausedRenderRafId = 0;
        if (!isDisposed && !isContextLost && propsRef.current.isPaused) {
          renderFrame(now, false);
        }
      });
    };
    schedulePausedRenderRef.current = schedulePausedRender;

    const onControlsChange = () => {
      if (!isRenderingFrame && !isContextLost && propsRef.current.isPaused) {
        schedulePausedRender();
      }
    };
    controls.addEventListener('change', onControlsChange);

    const animate = (now: number) => {
      rafId = 0;
      if (
        isDisposed ||
        isContextLost ||
        !isTabVisible ||
        !isInViewport ||
        propsRef.current.isPaused
      ) {
        return;
      }
      try {
        renderFrame(now, true);
      } catch (error) {
        reportFatalError(error);
        return;
      }
      if (
        !isDisposed &&
        !isContextLost &&
        isTabVisible &&
        isInViewport &&
        !propsRef.current.isPaused
      ) {
        rafId = window.requestAnimationFrame(animate);
      }
    };

    const updateRafPlayback = () => {
      if (isDisposed) return;
      const shouldRun =
        !isContextLost && isTabVisible && isInViewport && !propsRef.current.isPaused;
      if (shouldRun && rafId === 0) {
        if (pausedRenderRafId !== 0) {
          window.cancelAnimationFrame(pausedRenderRafId);
          pausedRenderRafId = 0;
        }
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(animate);
      } else if (!shouldRun) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (!isContextLost && propsRef.current.isPaused && isTabVisible && isInViewport) {
          schedulePausedRender();
        }
      }
    };
    updateRafPlaybackRef.current = updateRafPlayback;

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      if (isDisposed) return;
      isContextLost = true;
      stopAllScheduledFrames();
      if (contextLostTimerId !== 0) {
        window.clearTimeout(contextLostTimerId);
      }
      contextLostTimerId = window.setTimeout(() => {
        contextLostTimerId = 0;
        if (!isDisposed && isContextLost) {
          reportFatalError(new Error('WebGL context lost and restoration timed out.'));
        }
      }, WEBGL_CONTEXT_RESTORE_TIMEOUT_MS);
    };

    const handleContextRestored = () => {
      if (isDisposed) return;
      if (contextLostTimerId !== 0) {
        window.clearTimeout(contextLostTimerId);
        contextLostTimerId = 0;
      }
      isContextLost = false;
      try {
        rebuildEnvironmentMap();
        lastTime = performance.now();
        updateRafPlayback();
        if (propsRef.current.isPaused) {
          schedulePausedRender();
        }
      } catch (error) {
        reportFatalError(error);
      }
    };

    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored, false);

    const handleVisibilityChange = () => {
      isTabVisible = !document.hidden;
      updateRafPlayback();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (entry) {
            isInViewport = entry.isIntersecting;
            updateRafPlayback();
          }
        },
        { threshold: 0.01 },
      );
      intersectionObserver.observe(container);
    }

    updateRafPlayback();

    return () => {
      isDisposed = true;
      isEffectDisposed = true;
      syncCharactersRef.current = null;
      syncWallScreensRef.current = null;
      updateRafPlaybackRef.current = null;
      schedulePausedRenderRef.current = null;
      window.clearInterval(moodIntervalId);
      if (contextLostTimerId !== 0) {
        window.clearTimeout(contextLostTimerId);
        contextLostTimerId = 0;
      }
      stopAllScheduledFrames();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      intersectionObserver?.disconnect();
      resizeObserver.disconnect();
      controls.removeEventListener('start', cancelFlight);
      controls.removeEventListener('change', onControlsChange);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost, false);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored, false);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('resize', markCanvasRectDirty);
      window.removeEventListener('scroll', markCanvasRectDirty, true);
      hitProxies.length = 0;
      for (const sim of simMap.values()) {
        sim.rig.dispose();
      }
      simMap.clear();
      officeScene.dispose();
      screenTextures.dispose();
      controls.dispose();
      envTarget?.dispose();
      pmremGenerator?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      className="office-3d-canvas-shell"
      data-testid="office-3d-canvas"
      data-glb-rigs={loadedGlbRigs.join(',')}
      data-glb-furniture={glbFurnitureLoaded ? 'loaded' : 'procedural'}
    >
      <div
        ref={mountRef}
        className="office-3d-mount"
      />

      {/* 1A: Minimal Floating Role Dots at Overview; Expand Nameplate + Speech Bubble on Hover / Speaking / Selection (GPU-composited via refs) */}
      <span id="office-3d-tag-action-hint" className="sr-only">
        点击聚焦角色并查看详情
      </span>
      <div className="office-3d-overlay-layer">
        {overlayMeta.map((item) => (
          <button
            key={item.id}
            ref={(el) => {
              if (el) {
                tagDomRefs.current.set(item.id, el);
                let cached = tagScreenPosRef.current.get(item.id);
                if (!cached) {
                  cached = {
                    x: 0,
                    y: 0,
                    initialized: false,
                    lastTransform: '',
                    lastVisible: null,
                    lastEl: null,
                  };
                  tagScreenPosRef.current.set(item.id, cached);
                }
                if (cached.lastEl !== el) {
                  // Reset dirty cache when React mounts a fresh button element
                  cached.lastEl = null;
                  cached.lastTransform = '';
                  cached.lastVisible = null;
                  if (cached.initialized) {
                    applyOverlayTagStyle(el, cached, cached.x, cached.y, true);
                  } else {
                    applyOverlayTagStyle(el, cached, 0, 0, false);
                  }
                }
              } else {
                tagDomRefs.current.delete(item.id);
              }
            }}
            type="button"
            data-testid={`office-3d-tag-${item.id}`}
            data-expanded={item.isExpanded ? 'true' : 'false'}
            data-working={item.isWorkingRole ? 'true' : 'false'}
            className={`office-3d-tag accent-${item.accent}${
              item.isExpanded ? ' is-expanded' : ' is-compact'
            }${item.isSelected ? ' is-selected' : ''}${
              item.isHovered ? ' is-hovered' : ''
            }${item.isSpeaking ? ' is-speaking' : ''}${
              item.isWorkingRole ? ' is-working-role' : ''
            }${
              item.speechBeatRole === 'sender'
                ? ' is-beat-sender'
                : item.speechBeatRole === 'receiver'
                  ? ' is-beat-receiver'
                  : ''
            }${
              isBreakMode && item.showBubble ? ' is-break-bubble' : ''
            }`}
            aria-pressed={item.isSelected}
            aria-label={
              item.isExpanded
                ? undefined
                : formatLabelInName(
                    item.displayName,
                    item.bubble ? `${item.bubble}，点击聚焦并查看详情` : '点击聚焦并查看详情',
                  )
            }
            aria-describedby={
              item.isExpanded ? 'office-3d-tag-action-hint' : undefined
            }
            onMouseEnter={() => setHoveredCharId(item.id)}
            onMouseLeave={() =>
              setHoveredCharId((prev) => (prev === item.id ? null : prev))
            }
            onFocus={() => setHoveredCharId(item.id)}
            onBlur={() =>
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
              <span
                className={`office-3d-dot-badge accent-${item.accent}`}
                title={item.displayName}
              >
                <span className="office-3d-dot-glyph mono-value" aria-hidden="true">
                  {COMPACT_ROLE_GLYPH[item.roleKey] ?? item.displayName.slice(0, 1)}
                </span>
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
});
