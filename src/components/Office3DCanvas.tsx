import '../styles/office3DCanvas.css';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Camera, RotateCcw } from 'lucide-react';
import type { HumanRoleKey } from './HumanCharacter3D';
import { expDamp } from '../three/mathUtils';
import {
  createInstancedCharacterContactShadows,
  FLAGSHIP_CHARACTER_CONFIGS,
  loadFlagshipCharacterRigAdapter,
  PlaceholderRigAdapter,
  resolveNonSoloPose,
  shouldPreferCrossedLegs,
  type CharacterRigAdapter,
  type RigPoseUpdateOptions,
} from '../three/rigAdapter';
import {
  evictUnusedCharacterGlbTemplates,
  GLB_LOAD_PRIORITY_CHARACTER,
  GLB_LOAD_PRIORITY_PRIMARY_CHARACTER,
} from '../three/glbAssetLoader';
import {
  CAMERA_PRESETS,
  computeCharacterFocusCamera,
  computeCorridorPath,
  isLoungeSeatPosition,
  isStationSeated,
  OFFICE_CHAIR_SEAT_Y,
  resolveSeatSurfaceY,
  type CameraPreset,
  type CharacterStation3D,
} from '../three/officeLayout';
import {
  createNavAgentState,
  deconflictTargetStations,
  shouldRenderSeatedPose,
  stepCharacterNavigation,
  type NavAgentState,
  type NavStepResult,
} from '../three/characterNavigation';
import {
  classifyLifecycleTransition,
  computeTransitionStaggerSec,
  type LifecyclePhaseId,
} from '../three/lifecycleChoreography';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { computeTimeOfDayMood } from '../three/officeMood';
import {
  CaughtSlackingTracker,
  getCaughtSlackingBubble,
  isClickableOfficePropId,
  resolveCaughtSlackingPose,
  type CaughtSlackingAgentSnapshot,
  type ClickableOfficePropId,
} from '../three/officeEasterEggs';
import {
  computeIndividualMicroHabitInto,
  createMicroHabitScratch,
  hasNearbyConversationPartner,
  PasserbyReactivityTracker,
  shortestAngleDelta,
  type ConversationPartnerSnapshot,
} from '../three/socialMicroHabits';
import {
  createOfficeScreenTextures,
  DEFAULT_WALL_SCREENS_SNAPSHOT,
  type WallScreensSnapshot,
} from '../three/screenTextures';
import {
  OFFICE_RENDER_STABILITY,
  WEBGL_CONTEXT_RESTORE_TIMEOUT_MS,
  applyOverlayTagStyle,
  buildCharactersStationSignature,
  getCachedTagRefCallback,
  getResponsiveFov,
  getResponsivePresetCamera,
  layoutProjectedOverlays,
  syncOverlaySpeakingDom,
  type LayoutOverlayScratch,
  type Office3DCharacterInput,
  type OverlayRect,
  type ProjectedOverlayItem,
  type TagDomStyleCache,
} from './office3d/overlayLayout';

export {
  OFFICE_RENDER_STABILITY,
  WEBGL_CONTEXT_RESTORE_TIMEOUT_MS,
  applyOverlayTagStyle,
  buildCharactersStationSignature,
  getResponsiveFov,
  getResponsivePresetCamera,
  layoutProjectedOverlays,
  resolveEffectiveSpeakingOverlay,
  syncOverlaySpeakingDom,
} from './office3d/overlayLayout';
export type {
  LayoutOverlayScratch,
  Office3DCharacterInput,
  OverlayRect,
  ProjectedOverlayItem,
  TagDomStyleCache,
} from './office3d/overlayLayout';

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
  wideRightDrawer?: boolean;
  hasHandoffPill?: boolean;
  reducedMotion?: boolean;
  isPaused?: boolean;
  onSelectCharacter: (id: string, kind: 'permanent' | 'temp' | 'ambient', dispatchedByLoopId?: string) => void;
  onSelectOfficeProp?: (propId: ClickableOfficePropId) => void;
  onResetFocus?: () => void;
  onFatalError?: (error: Error) => void;
}

interface CharacterSimState {
  rig: CharacterRigAdapter;
  nav: NavAgentState;
  facingQuat: THREE.Quaternion;
  /** Queued target station waiting for staggered human reaction delay (错峰接力) */
  pendingStation: CharacterStation3D | null;
  reactionDelayRemaining: number;
  /** Brief stand-up beat before a seated character walks out into the corridor */
  standupDelayRemaining: number;
  /** Cached nearby-partner flag computed once per frame before pose update */
  hasConversationPartner: boolean;
  /** Effective speaking flag after suppressing solo-downgraded conversation poses */
  effectiveIsSpeaking: boolean;
  /** Effective bubble visibility after suppressing solo-downgraded conversation bubbles */
  effectiveShowBubble: boolean;
  input: Office3DCharacterInput;
}

const WALK_SPEED = 1.48; // meters/sec (calibrated to office-anims.glb stride speed to avoid foot-sliding)
const BREAK_WALK_SPEED = 1.12; // leisurely stroll speed in break mode
const UP_AXIS = new THREE.Vector3(0, 1, 0);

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
  wideRightDrawer = false,
  hasHandoffPill = false,
  reducedMotion = false,
  isPaused = false,
  onSelectCharacter,
  onSelectOfficeProp,
  onResetFocus,
  onFatalError,
}: Office3DCanvasProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const glbFurnitureStatusRef = useRef<'procedural' | 'loaded' | 'partial' | 'failed'>(
    'procedural',
  );
  const glbFurnitureFailedRef = useRef<string>('');
  const loadedGlbRigsRef = useRef<string[]>([]);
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
  const [caughtSlackingState, setCaughtSlackingState] = useState<{
    id: string;
    roll: number;
  } | null>(null);

  // Direct DOM refs for 2D projected HUD tags so 60fps position updates bypass React re-renders completely
  const tagDomRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const tagScreenPosRef = useRef<Map<string, TagDomStyleCache>>(new Map());
  const tagRefCallbacksRef = useRef<Map<string, (el: HTMLButtonElement | null) => void>>(
    new Map(),
  );

  const getTagRefCallback = useCallback(
    (id: string) =>
      getCachedTagRefCallback(
        id,
        tagRefCallbacksRef.current,
        tagDomRefs.current,
        tagScreenPosRef.current,
      ),
    [],
  );

  // Structural/text overlay metadata lives in React (only expanded overlays are rendered)
  const overlayMeta = useMemo(() => {
    const items: Array<{
      id: string;
      kind: Office3DCharacterInput['kind'];
      roleKey: HumanRoleKey;
      dispatchedByLoopId?: string;
      displayName: string;
      accent: Office3DCharacterInput['accent'];
      bubble?: string;
      isExpanded: true;
      showBubble: boolean;
      isSelected: boolean;
      isHovered: boolean;
      isSpeaking: boolean;
      isWorkingRole: boolean;
      isCaughtSlacking: boolean;
      speechBeatRole?: Office3DCharacterInput['speechBeatRole'];
      isClara?: boolean;
      taskCount?: number;
    }> = [];
    for (const char of characters) {
      const isHovered = hoveredCharId === char.id;
      const isCaughtSlacking = Boolean(
        isBreakMode && caughtSlackingState && caughtSlackingState.id === char.id,
      );
      const isSpeaking = Boolean(char.isSpeaking);
      const isWorkingRole = Boolean(char.isWorkingRole);
      const isExpanded = Boolean(
        char.isSelected || isHovered || isSpeaking || isWorkingRole || isCaughtSlacking,
      );
      if (!isExpanded) continue;
      const resolvedBubble = isCaughtSlacking
        ? getCaughtSlackingBubble(char.id, caughtSlackingState?.roll ?? 0)
        : char.bubble;
      items.push({
        id: char.id,
        kind: char.kind,
        roleKey: char.roleKey,
        dispatchedByLoopId: char.dispatchedByLoopId,
        displayName: char.displayName,
        accent: char.accent,
        bubble: resolvedBubble,
        isExpanded: true,
        showBubble: Boolean(resolvedBubble),
        isSelected: char.isSelected,
        isHovered,
        isSpeaking,
        isWorkingRole,
        isCaughtSlacking,
        speechBeatRole: char.speechBeatRole,
        isClara: char.isClara,
        taskCount: char.taskCount,
      });
    }
    return items;
  }, [characters, hoveredCharId, isBreakMode, caughtSlackingState]);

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
    wideRightDrawer,
    hasHandoffPill,
    reducedMotion,
    isPaused,
    onSelectCharacter,
    onSelectOfficeProp,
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
    wideRightDrawer,
    hasHandoffPill,
    reducedMotion,
    isPaused,
    onSelectCharacter,
    onSelectOfficeProp,
    onFatalError,
    hoveredCharId,
  };

  // Smooth camera flight target ref + live sim lookup ref for character fly-to
  const simMapRef = useRef<Map<string, CharacterSimState>>(new Map());
  const prevFocusedIdRef = useRef<string | null>(null);
  const presetResetFocusRef = useRef(false);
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

  const handleSelectPreset = useCallback(
    (preset: CameraPreset) => {
      setActivePreset(preset.id);
      const { width, height } = canvasSizeRef.current;
      const aspect = height > 0 ? width / height : 16 / 9;
      const { pos, target } = getResponsivePresetCamera(preset, aspect);
      cameraGoalRef.current.pos.copy(pos);
      cameraGoalRef.current.target.copy(target);
      cameraGoalRef.current.active = true;
      if (propsRef.current.focusedCharacterId !== null && onResetFocus) {
        presetResetFocusRef.current = true;
        onResetFocus();
      }
      schedulePausedRenderRef.current?.();
    },
    [onResetFocus],
  );

  const handleResetOverview = useCallback(() => {
    const hadFocus = propsRef.current.focusedCharacterId !== null;
    handleSelectPreset(CAMERA_PRESETS[0]);
    if (!hadFocus) {
      onResetFocus?.();
    }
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
      presetResetFocusRef.current = false;
      const liveSim = simMapRef.current.get(focusedCharacterId);
      const charInput = propsRef.current.characters.find(
        (c) => c.id === focusedCharacterId,
      );
      const focusPoint = liveSim
        ? { x: liveSim.nav.x, z: liveSim.nav.z, facingY: liveSim.nav.facingY }
        : charInput?.station ?? null;

      if (focusPoint) {
        const { position, target } = computeCharacterFocusCamera(
          focusPoint,
          aspect,
          wideRightDrawer,
        );
        cameraGoalRef.current.pos.set(position.x, position.y, position.z);
        cameraGoalRef.current.target.set(target.x, target.y, target.z);
        cameraGoalRef.current.active = true;
        setActivePreset('character');
        schedulePausedRenderRef.current?.();
      }
    } else if (prevId !== null) {
      if (presetResetFocusRef.current) {
        presetResetFocusRef.current = false;
        return;
      }
      // Returned from focused character to overview
      const { pos, target } = getResponsivePresetCamera(CAMERA_PRESETS[0], aspect);
      cameraGoalRef.current.pos.copy(pos);
      cameraGoalRef.current.target.copy(target);
      cameraGoalRef.current.active = true;
      setActivePreset('overview');
      schedulePausedRenderRef.current?.();
    }
  }, [focusedCharacterId, wideRightDrawer]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);
    canvasSizeRef.current = { width, height };

    // 1. Renderer (guarded so WebGL initialization failures degrade cleanly to 2D fallback)
    const preserveDrawingBuffer =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('webglPreserveBuffer') === '1';
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer,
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
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = OFFICE_RENDER_STABILITY.toneMappingExposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    if (typeof renderer.setOpaqueSort === 'function') {
      const getOpaqueShaderBucket = (item: THREE.RenderItem): number => {
        const obj = item.object as THREE.Object3D & {
          isInstancedMesh?: boolean;
          isSkinnedMesh?: boolean;
          instanceColor?: unknown;
        };
        const mat = item.material as THREE.Material & {
          map?: unknown;
          normalMap?: unknown;
          roughnessMap?: unknown;
          metalnessMap?: unknown;
          aoMap?: unknown;
          emissiveMap?: unknown;
          vertexColors?: boolean;
        };
        let bits = 0;
        if (mat.type === 'MeshBasicMaterial') bits |= 1;
        else if (mat.type === 'MeshStandardMaterial') bits |= 2;
        else bits |= 3;
        if (obj.isSkinnedMesh) bits |= 1 << 2;
        if (obj.isInstancedMesh) bits |= 1 << 3;
        if (obj.instanceColor) bits |= 1 << 4;
        if (obj.receiveShadow) bits |= 1 << 5;
        if (mat.vertexColors) bits |= 1 << 6;
        if (mat.map) bits |= 1 << 7;
        if (mat.normalMap) bits |= 1 << 8;
        if (mat.roughnessMap || mat.metalnessMap) bits |= 1 << 9;
        if (mat.aoMap) bits |= 1 << 10;
        if (mat.emissiveMap) bits |= 1 << 11;
        return bits;
      };
      renderer.setOpaqueSort((a, b) => {
        if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
        if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
        const bucketDiff = getOpaqueShaderBucket(a) - getOpaqueShaderBucket(b);
        if (bucketDiff !== 0) return bucketDiff;
        if (a.material.id !== b.material.id) return a.material.id - b.material.id;
        if (a.z !== b.z) return a.z - b.z;
        return a.id - b.id;
      });
    }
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

    let envTarget: THREE.WebGLRenderTarget | null = null;
    let hasCompletedInitialPmrem = false;
    const disposeEnvResources = () => {
      scene.environment = null;
      envTarget?.dispose();
      envTarget = null;
    };
    const rebuildEnvironmentMap = () => {
      disposeEnvResources();
      const generator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      try {
        envTarget = generator.fromScene(roomEnv, 0.04);
        scene.environment = envTarget.texture;
        scene.environmentIntensity = OFFICE_RENDER_STABILITY.environmentIntensity;
        hasCompletedInitialPmrem = true;
      } finally {
        roomEnv.dispose();
        generator.dispose();
      }
    };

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

    // Subtle non-shadow-casting bilateral front-left fill so all 11 flagship characters' faces & eyes
    // read symmetrically and crisply in close-up without washing out obsidian studio contrast
    const frontFill = new THREE.DirectionalLight(
      0xf4f8ff,
      initialMood.period === 'daylight' ? 0.42 : initialMood.period === 'evening' ? 0.36 : 0.38,
    );
    frontFill.position.set(-8.5, 5.2, 11.0);
    scene.add(frontFill);

    // 4 balanced non-shadow-casting accent PointLights (smooth falloff, zero specular strobing)
    const loungeDaisWarmLight = new THREE.PointLight(
      0xffaa52,
      2.8 * initialMood.warmLampScale,
      14.5,
      1.55,
    );
    loungeDaisWarmLight.position.set(-8.1, 2.9, -0.3);
    scene.add(loungeDaisWarmLight);

    const meetingWarmLight = new THREE.PointLight(
      0xffbe6b,
      2.5 * initialMood.warmLampScale,
      11.5,
      1.6,
    );
    meetingWarmLight.position.set(1.5, 2.55, -3.0);
    scene.add(meetingWarmLight);

    const centerCyanLight = new THREE.PointLight(
      0x22d3ee,
      2.0 * initialMood.cyanLampScale,
      13.0,
      1.55,
    );
    centerCyanLight.position.set(3.4, 2.4, 1.8);
    scene.add(centerCyanLight);

    const serverEntranceCyanLight = new THREE.PointLight(
      0x22d3ee,
      2.3 * initialMood.cyanLampScale,
      13.5,
      1.55,
    );
    serverEntranceCyanLight.position.set(9.1, 2.6, 1.2);
    scene.add(serverEntranceCyanLight);

    let lastAppliedMoodPeriod = initialMood.period;
    const applyTimeOfDayMood = () => {
      const mood = computeTimeOfDayMood(new Date().getHours());
      if (mood.period === lastAppliedMoodPeriod) return;
      lastAppliedMoodPeriod = mood.period;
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
      frontFill.intensity =
        mood.period === 'daylight' ? 0.42 : mood.period === 'evening' ? 0.36 : 0.38;
      loungeDaisWarmLight.intensity = 2.8 * mood.warmLampScale;
      meetingWarmLight.intensity = 2.5 * mood.warmLampScale;
      centerCyanLight.intensity = 2.0 * mood.cyanLampScale;
      serverEntranceCyanLight.intensity = 2.3 * mood.cyanLampScale;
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

    // Single InstancedMesh for all character ground contact shadows (1 draw call for all 11+ characters)
    const contactShadows = createInstancedCharacterContactShadows(24);
    scene.add(contactShadows.mesh);

    // Progressively upgrade core furniture & desk props with Draco/WebP .glb models
    let isEffectDisposed = false;
    const rigLoadAbortController = new AbortController();
    let hasSeatingGlbsLoaded = false;
    void officeScene
      .upgradeFurnitureWithGlbs(rigLoadAbortController.signal)
      .then((result) => {
        if (isEffectDisposed) return;
        hasSeatingGlbsLoaded = Boolean(result.hasSeatingGlbs);
        glbFurnitureStatusRef.current = result.status;
        glbFurnitureFailedRef.current = result.failedAssets.join(',');
        shellRef.current?.setAttribute('data-glb-furniture', result.status);
        shellRef.current?.setAttribute(
          'data-glb-furniture-failed',
          glbFurnitureFailedRef.current,
        );
        if (result.loadedCount > 0) {
          renderer.shadowMap.needsUpdate = true;
          schedulePausedRenderRef.current?.();
        }
      })
      .catch(() => {
        if (isEffectDisposed) return;
        hasSeatingGlbsLoaded = false;
        glbFurnitureStatusRef.current = 'failed';
        shellRef.current?.setAttribute('data-glb-furniture', 'failed');
        // Keep instant procedural fallback active on load failure
      });

    // 6. Articulated 3D Character Registry (lightweight frame-0 PlaceholderRigAdapter + async GLB hot-swap + lazy ProceduralRigAdapter fallback)
    loadedGlbRigsRef.current = [];
    shellRef.current?.setAttribute('data-glb-rigs', '');
    const simMap = simMapRef.current;
    simMap.clear();
    const vrmUpgradeRequested = new Set<string>();
    const proceduralFallbackRequested = new Set<string>();
    const glbUpgradeAttempts = new Map<string, number>();
    const MAX_GLB_UPGRADE_ATTEMPTS = 3;
    const rigLoadControllers = new Map<string, AbortController>();
    let pendingRigSwapChain: Promise<void> = Promise.resolve();
    let pendingRigSwapCount = 0;
    let hasSwappedRigInBurst = false;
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
      sim.nav.yieldBackoffTimer = 0;
      sim.nav.backoffRetryCount = 0;
      if (moved) {
        sim.nav.waypoints = computeCorridorPath(
          { x: sim.nav.x, z: sim.nav.z },
          { x: nextStation.x, z: nextStation.z },
        );
        // If character is currently seated, give a brief 280ms stand-up beat before walking
        if ((sim.nav.isSeated || sim.rig.sitWeight > 0.35) && !propsRef.current.reducedMotion) {
          sim.standupDelayRemaining = Math.max(sim.standupDelayRemaining, 0.28);
        }
      } else {
        sim.nav.waypoints = [];
      }
    };

    const applyImmediateRigSwapPose = (liveSim: CharacterSimState, nextRig: CharacterRigAdapter) => {
      const isSeated = shouldRenderSeatedPose(
        isStationSeated(liveSim.nav.targetStation),
        liveSim.nav,
      );
      const seatSurfaceY = isSeated
        ? resolveSeatSurfaceY(liveSim.nav, hasSeatingGlbsLoaded)
        : OFFICE_CHAIR_SEAT_Y;
      const liveSnapshots: ConversationPartnerSnapshot[] = [];
      let selfIdx = -1;
      for (const s of simMap.values()) {
        if (s.nav.id === liveSim.nav.id) {
          selfIdx = liveSnapshots.length;
        }
        liveSnapshots.push({
          id: s.nav.id,
          x: s.nav.x,
          z: s.nav.z,
          currentSpeed: s.nav.currentSpeed,
          pose: s.nav.targetStation.pose,
        });
      }
      const hasPartner =
        selfIdx >= 0 && hasNearbyConversationPartner(liveSnapshots, selfIdx);
      const effectiveSwapPose = resolveNonSoloPose(
        liveSim.nav.targetStation.pose,
        hasPartner,
      );
      nextRig.updatePose(
        effectiveSwapPose,
        liveSim.nav.currentSpeed,
        elapsedSec,
        0,
        liveSim.input.isSelected || propsRef.current.hoveredCharId === liveSim.input.id,
        Boolean(liveSim.input.isSyncPulsing),
        {
          hasCoffeeCup: false,
          reducedMotion: Boolean(propsRef.current.reducedMotion),
          isSeated,
          seatSurfaceY,
          hasConversationPartner: hasPartner,
          isLoungeSeat: isSeated && isLoungeSeatPosition(liveSim.nav),
          preferCrossedLegs:
            isSeated &&
            isLoungeSeatPosition(liveSim.nav) &&
            !propsRef.current.reducedMotion &&
            shouldPreferCrossedLegs(liveSim.input.id, elapsedSec),
        },
      );
    };

    const requestProceduralFallback = (
      charId: string,
      charKind: Office3DCharacterInput['kind'],
      roleKey: HumanRoleKey,
    ) => {
      if (isEffectDisposed || proceduralFallbackRequested.has(charId)) return;
      proceduralFallbackRequested.add(charId);
      void import('../three/proceduralRigAdapter')
        .then(({ ProceduralRigAdapter }) => {
          const liveSim = simMap.get(charId);
          if (isEffectDisposed || !liveSim || liveSim.rig.isGlbRig) {
            return;
          }
          const oldRig = liveSim.rig;
          const fallbackRig: CharacterRigAdapter = new ProceduralRigAdapter(
            charId,
            charKind,
            roleKey,
          );
          fallbackRig.root.position.copy(oldRig.root.position);
          fallbackRig.root.quaternion.copy(oldRig.root.quaternion);
          fallbackRig.hitProxy.userData.kind = liveSim.input.kind;
          scene.remove(oldRig.root);
          scene.add(fallbackRig.root);
          liveSim.rig = fallbackRig;
          applyImmediateRigSwapPose(liveSim, fallbackRig);
          oldRig.dispose();
          rebuildHitProxies();
          schedulePausedRenderRef.current?.();
        })
        .catch(() => {
          proceduralFallbackRequested.delete(charId);
        });
    };

    const requestFlagshipGlbUpgrade = (item: Office3DCharacterInput) => {
      if (!FLAGSHIP_CHARACTER_CONFIGS[item.roleKey]) {
        requestProceduralFallback(item.id, item.kind, item.roleKey);
        return;
      }
      if (vrmUpgradeRequested.has(item.id)) return;
      const attempts = glbUpgradeAttempts.get(item.id) ?? 0;
      if (attempts >= MAX_GLB_UPGRADE_ATTEMPTS) return;

      vrmUpgradeRequested.add(item.id);
      glbUpgradeAttempts.set(item.id, attempts + 1);
      const charId = item.id;
      const charKind = item.kind;
      const roleKey = item.roleKey;
      const charController = new AbortController();
      rigLoadControllers.set(charId, charController);
      const isPrimaryForeground =
        item.isSelected ||
        item.id === propsRef.current.focusedCharacterId ||
        roleKey === 'clara' ||
        roleKey === 'dev-lead' ||
        roleKey === 'pm' ||
        roleKey === 'qa-lead';
      const loadPriority = isPrimaryForeground
        ? GLB_LOAD_PRIORITY_PRIMARY_CHARACTER
        : GLB_LOAD_PRIORITY_CHARACTER;
      void loadFlagshipCharacterRigAdapter(
        charId,
        charKind,
        roleKey,
        charController.signal,
        loadPriority,
      )
        .then((glbRig) => {
          if (rigLoadControllers.get(charId) === charController) {
            rigLoadControllers.delete(charId);
          }
          if (isEffectDisposed || charController.signal.aborted) {
            glbRig?.dispose();
            return;
          }
          if (!glbRig) {
            vrmUpgradeRequested.delete(charId);
            requestProceduralFallback(charId, charKind, roleKey);
            return;
          }
          const applySwap = () => {
            const liveSim = simMap.get(charId);
            if (isEffectDisposed || charController.signal.aborted || !liveSim) {
              glbRig.dispose();
              return;
            }
            const oldRig = liveSim.rig;
            glbRig.root.position.copy(oldRig.root.position);
            glbRig.root.quaternion.copy(oldRig.root.quaternion);
            glbRig.hitProxy.userData.kind = liveSim.input.kind;
            scene.remove(oldRig.root);
            scene.add(glbRig.root);
            liveSim.rig = glbRig;
            applyImmediateRigSwapPose(liveSim, glbRig);
            oldRig.dispose();
            rebuildHitProxies();
            if (!loadedGlbRigsRef.current.includes(roleKey)) {
              loadedGlbRigsRef.current.push(roleKey);
              shellRef.current?.setAttribute(
                'data-glb-rigs',
                loadedGlbRigsRef.current.join(','),
              );
            }
            schedulePausedRenderRef.current?.();
          };

          // Yield between consecutive rig swaps so pointer input & frames stay responsive
          pendingRigSwapCount += 1;
          pendingRigSwapChain = pendingRigSwapChain.then(async () => {
            try {
              if (hasSwappedRigInBurst) {
                await new Promise<void>((resolve) => {
                  window.setTimeout(resolve, 0);
                });
              }
              hasSwappedRigInBurst = true;
              applySwap();
            } finally {
              pendingRigSwapCount = Math.max(0, pendingRigSwapCount - 1);
              if (pendingRigSwapCount === 0) {
                hasSwappedRigInBurst = false;
              }
            }
          });
        })
        .catch(() => {
          if (rigLoadControllers.get(charId) === charController) {
            rigLoadControllers.delete(charId);
          }
          vrmUpgradeRequested.delete(charId);
          if (isEffectDisposed || charController.signal.aborted) {
            return;
          }
          // Dynamically load ProceduralRigAdapter fallback only when GLB fails to load
          requestProceduralFallback(charId, charKind, roleKey);
        });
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
            existing.rig.hitProxy.userData.kind = item.kind;
            requestFlagshipGlbUpgrade(item);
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
          const charController = rigLoadControllers.get(id);
          if (charController) {
            charController.abort();
            rigLoadControllers.delete(id);
          }
          scene.remove(sim.rig.root);
          sim.rig.dispose();
          simMap.delete(id);
          vrmUpgradeRequested.delete(id);
          proceduralFallbackRequested.delete(id);
          glbUpgradeAttempts.delete(id);
          tagScreenPosRef.current.delete(id);
          setHoveredCharId((prev) => (prev === id ? null : prev));
          proxiesDirty = true;
        }
      }
      // Add or update active characters
      for (const item of list) {
        const resolvedStation = safeStations.get(item.id) ?? item.station;
        const existing = simMap.get(item.id);
        if (!existing) {
          const rig: CharacterRigAdapter = new PlaceholderRigAdapter(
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
            hasConversationPartner: false,
            effectiveIsSpeaking: Boolean(item.isSpeaking),
            effectiveShowBubble: Boolean(item.bubble),
            input: item,
          });
          proxiesDirty = true;

          // Asynchronously hot-swap all 11 flagship characters to custom Mixamo GLB rigs
          requestFlagshipGlbUpgrade(item);
        } else {
          existing.input = item;
          existing.rig.hitProxy.userData.kind = item.kind;
          requestFlagshipGlbUpgrade(item);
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

    const findHitOfficeProp = (clientX: number, clientY: number): ClickableOfficePropId | null => {
      const propMeshes = officeScene.interactivePropMeshes;
      if (propMeshes.length === 0) return null;
      const rect = getCanvasRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(propMeshes as THREE.Object3D[], false);
      if (hits.length === 0) return null;
      const propId = hits[0].object.userData?.officePropId;
      return isClickableOfficePropId(propId) ? propId : null;
    };

    const testHooksWindow = window as Window & {
      __sloopWebglTestHooks?: {
        getActiveCharacterCount: () => number;
        getInteractivePropScreenPoint: () => { propId: string; x: number; y: number } | null;
      };
    };
    if (preserveDrawingBuffer) {
      testHooksWindow.__sloopWebglTestHooks = {
        getActiveCharacterCount: () => {
          let visibleCount = 0;
          for (const sim of simMap.values()) {
            if (sim.rig.root.visible) visibleCount += 1;
          }
          return visibleCount;
        },
        getInteractivePropScreenPoint: () => {
          const rect = getCanvasRect();
          if (rect.width <= 0 || rect.height <= 0) return null;
          camera.updateMatrixWorld(true);
          const worldCenter = new THREE.Vector3();
          const box3 = new THREE.Box3();
          for (const mesh of officeScene.interactivePropMeshes) {
            const propId = mesh.userData?.officePropId;
            if (!isClickableOfficePropId(propId)) continue;
            mesh.updateWorldMatrix(true, false);
            box3.setFromObject(mesh);
            if (box3.isEmpty()) continue;
            box3.getCenter(worldCenter);
            const projected = worldCenter.clone().project(camera);
            if (
              projected.z < -1 ||
              projected.z > 1 ||
              projected.x < -0.95 ||
              projected.x > 0.95 ||
              projected.y < -0.95 ||
              projected.y > 0.95
            ) {
              continue;
            }
            const clientX = rect.left + ((projected.x + 1) * 0.5) * rect.width;
            const clientY = rect.top + ((1 - projected.y) * 0.5) * rect.height;
            if (!findHitCharacter(clientX, clientY) && findHitOfficeProp(clientX, clientY) === propId) {
              return { propId, x: clientX, y: clientY };
            }
          }
          return null;
        },
      };
    }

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
          sim?.input.kind ?? hit.kind,
          sim?.input.dispatchedByLoopId,
        );
        return;
      }
      const propId = findHitOfficeProp(e.clientX, e.clientY);
      if (propId) {
        propsRef.current.onSelectOfficeProp?.(propId);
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
          if (hit) {
            renderer.domElement.style.cursor = 'pointer';
            setHoveredCharId((prev) => (prev === hit.id ? prev : hit.id));
          } else {
            const propHit = findHitOfficeProp(pendingHoverX, pendingHoverY);
            renderer.domElement.style.cursor = propHit ? 'pointer' : 'grab';
            setHoveredCharId((prev) => (prev === null ? prev : null));
          }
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
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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
    const partnerSnapshotsPool: ConversationPartnerSnapshot[] = [];
    const partnerSnapshotsBuf: ConversationPartnerSnapshot[] = [];
    const rawProjectedPool: ProjectedOverlayItem[] = [];
    const rawProjectedBuf: ProjectedOverlayItem[] = [];
    const layoutScratch: LayoutOverlayScratch = { sorted: [], placed: [], out: [] };
    const handoffKeepOutRect: OverlayRect = { left: 0, right: 0, top: 0, bottom: 0 };
    const keepOutRectsBuf: OverlayRect[] = [];
    const laidOutMapBuf = new Map<string, ProjectedOverlayItem>();
    const poseOptsScratch: RigPoseUpdateOptions = {
      hasCoffeeCup: false,
      reducedMotion: false,
      isSeated: false,
      glanceYawOffset: 0,
      nodPitchOffset: 0,
      headRollOffset: 0,
      waveWeight: 0,
      stretchBoost: 0,
      hasConversationPartner: true,
      isLoungeSeat: false,
      preferCrossedLegs: false,
    };
    const passerbyTracker = new PasserbyReactivityTracker();
    const caughtSlackingTracker = new CaughtSlackingTracker();
    const caughtSnapshotsPool: CaughtSlackingAgentSnapshot[] = [];
    const caughtSnapshotsBuf: CaughtSlackingAgentSnapshot[] = [];
    const caughtSlackingStepScratch = {
      agents: caughtSnapshotsBuf,
      hoveredCharId: null as string | null,
      cameraX: 0,
      cameraY: 0,
      cameraZ: 0,
      dt: 0,
      isBreakMode: false,
      reducedMotion: false,
    };
    let lastNotifiedCaughtId: string | null = null;
    const microHabitScratch = createMicroHabitScratch();
    const prevCamPos = new THREE.Vector3();
    const prevControlsTarget = new THREE.Vector3();
    const tagScreenPosMap = tagScreenPosRef.current;
    const PAUSED_DAMPING_EPSILON_SQ = 1e-8;

    const renderFrame = (now: number, advanceSimulation: boolean) => {
      if (isDisposed || isContextLost) return;
      isRenderingFrame = true;
      let needsPausedDampingFrame = false;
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
        prevCamPos.copy(camera.position);
        prevControlsTarget.copy(controls.target);
        controls.update();
        if (
          !advanceSimulation &&
          curProps.isPaused &&
          (prevCamPos.distanceToSquared(camera.position) > PAUSED_DAMPING_EPSILON_SQ ||
            prevControlsTarget.distanceToSquared(controls.target) > PAUSED_DAMPING_EPSILON_SQ)
        ) {
          needsPausedDampingFrame = true;
        }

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

          // Zero-alloc passerby proximity awareness (navAgentsBuf satisfies PasserbyAgentSnapshot[])
          passerbyTracker.step(
            navAgentsBuf,
            animTime,
            dt,
            isReduced,
            Boolean(curProps.isBreakMode),
          );

          // Zero-alloc "Caught Slacking -> Pretend to Work" dwell & zoom detection
          caughtSnapshotsBuf.length = 0;
          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            let snap = caughtSnapshotsPool[i];
            if (!snap) {
              snap = {
                id: sim.nav.id,
                x: sim.nav.x,
                z: sim.nav.z,
                currentSpeed: sim.nav.currentSpeed,
                isSelected: sim.input.isSelected,
              };
              caughtSnapshotsPool[i] = snap;
            } else {
              snap.id = sim.nav.id;
              snap.x = sim.nav.x;
              snap.z = sim.nav.z;
              snap.currentSpeed = sim.nav.currentSpeed;
              snap.isSelected = sim.input.isSelected;
            }
            caughtSnapshotsBuf.push(snap);
          }
          caughtSlackingStepScratch.hoveredCharId = curProps.hoveredCharId;
          caughtSlackingStepScratch.cameraX = camera.position.x;
          caughtSlackingStepScratch.cameraY = camera.position.y;
          caughtSlackingStepScratch.cameraZ = camera.position.z;
          caughtSlackingStepScratch.dt = dt;
          caughtSlackingStepScratch.isBreakMode = Boolean(curProps.isBreakMode);
          caughtSlackingStepScratch.reducedMotion = isReduced;
          const nextCaughtId = caughtSlackingTracker.step(caughtSlackingStepScratch);
          if (nextCaughtId !== lastNotifiedCaughtId) {
            lastNotifiedCaughtId = nextCaughtId;
            if (nextCaughtId) {
              const roll = caughtSlackingTracker.getTriggerCount();
              setCaughtSlackingState({ id: nextCaughtId, roll });
            } else {
              setCaughtSlackingState(null);
            }
          }

          // Populate zero-alloc conversation-partner snapshots before updating poses
          partnerSnapshotsBuf.length = 0;
          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            const stepOut = navResults.get(sim.nav.id);
            const rawPose = stepOut?.pose ?? sim.nav.targetStation.pose;
            let snap = partnerSnapshotsPool[i];
            if (!snap) {
              snap = {
                id: sim.nav.id,
                x: sim.nav.x,
                z: sim.nav.z,
                currentSpeed: sim.nav.currentSpeed,
                pose: rawPose,
              };
              partnerSnapshotsPool[i] = snap;
            } else {
              snap.id = sim.nav.id;
              snap.x = sim.nav.x;
              snap.z = sim.nav.z;
              snap.currentSpeed = sim.nav.currentSpeed;
              snap.pose = rawPose;
            }
            partnerSnapshotsBuf.push(snap);
          }

          // Precompute partner presence & effective speaking state so listener tracking
          // and overlay projection consistently suppress solo-downgraded conversation bubbles
          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            const rawPose = partnerSnapshotsBuf[i].pose;
            const hasPartner = hasNearbyConversationPartner(partnerSnapshotsBuf, i);
            sim.hasConversationPartner = hasPartner;
            const isDowngradedTalk =
              !hasPartner && (rawPose === 'chat_talk' || rawPose === 'present_discuss');
            const inputSpeaking = Boolean(sim.input.isSpeaking);
            sim.effectiveIsSpeaking = inputSpeaking && !isDowngradedTalk;
            sim.effectiveShowBubble =
              Boolean(sim.input.bubble) && !(isDowngradedTalk && inputSpeaking);
          }

          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            const stepOut = navResults.get(sim.nav.id);
            const rawPose = partnerSnapshotsBuf[i].pose;
            const hasPartner = sim.hasConversationPartner;
            const isSeatedNow = shouldRenderSeatedPose(
              isStationSeated(sim.nav.targetStation),
              sim.nav,
            );
            const isLoungeNow = Boolean(isSeatedNow) && isLoungeSeatPosition(sim.nav);
            const isCaughtSlacking =
              Boolean(curProps.isBreakMode) && caughtSlackingTracker.isCaught(sim.input.id);
            const pose = isCaughtSlacking
              ? resolveCaughtSlackingPose(isSeatedNow, isLoungeNow)
              : resolveNonSoloPose(rawPose, hasPartner);
            const desiredHeading = stepOut?.desiredHeading ?? sim.nav.targetStation.facingY;

            // Frame-rate-independent quaternion slerp for silky-smooth yaw turns
            const turnLambda = sim.nav.waypoints.length > 0 ? 8.5 : 6.2;
            targetQuat.setFromAxisAngle(UP_AXIS, desiredHeading);
            const turnAlpha = isReduced ? 1 : 1 - Math.exp(-turnLambda * dt);
            sim.facingQuat.slerp(targetQuat, turnAlpha);
            sim.nav.facingY = desiredHeading;

            sim.rig.root.position.set(sim.nav.x, 0, sim.nav.z);
            sim.rig.root.quaternion.copy(sim.facingQuat);

            // Subtle speaker-tracking glance for listeners in nearby chat clusters (zero-alloc)
            let speakerLookYaw = 0;
            if (
              !isReduced &&
              !sim.effectiveIsSpeaking &&
              (pose === 'chat_listen' || pose === 'idle')
            ) {
              let bestDistSq = 3.6 * 3.6;
              let bestSpeakerX = 0;
              let bestSpeakerZ = 0;
              let foundSpeaker = false;
              for (let j = 0; j < allSimsBuf.length; j++) {
                if (j === i) continue;
                const other = allSimsBuf[j];
                if (!other.effectiveIsSpeaking) continue;
                const dx = other.nav.x - sim.nav.x;
                const dz = other.nav.z - sim.nav.z;
                const dSq = dx * dx + dz * dz;
                if (dSq > 0.04 && dSq < bestDistSq) {
                  bestDistSq = dSq;
                  bestSpeakerX = dx;
                  bestSpeakerZ = dz;
                  foundSpeaker = true;
                }
              }
              if (foundSpeaker) {
                const angleToSpeaker = Math.atan2(bestSpeakerX, bestSpeakerZ);
                speakerLookYaw = shortestAngleDelta(sim.nav.facingY, angleToSpeaker);
              }
            }

            computeIndividualMicroHabitInto(
              sim.input.id,
              sim.input.roleKey,
              animTime,
              pose,
              sim.effectiveIsSpeaking,
              speakerLookYaw,
              isReduced,
              microHabitScratch,
              hasPartner,
            );
            if (!isReduced) {
              passerbyTracker.readReactionInto(sim.input.id, microHabitScratch);
              if (isCaughtSlacking) {
                const startle = caughtSlackingTracker.getStartleImpulse(sim.input.id);
                if (startle > 0) {
                  // Brief flustered snap upright when caught slacking (zero-alloc)
                  microHabitScratch.nodPitchOffset -= startle * 0.12;
                  microHabitScratch.glanceYawOffset *= 1 - startle * 0.6;
                }
              }
            }

            // Strict preference: never attach handheld coffee mugs to any character's hand
            poseOptsScratch.hasCoffeeCup = false;
            poseOptsScratch.reducedMotion = isReduced;
            poseOptsScratch.isSeated = isSeatedNow;
            poseOptsScratch.seatSurfaceY = poseOptsScratch.isSeated
              ? resolveSeatSurfaceY(sim.nav, hasSeatingGlbsLoaded)
              : OFFICE_CHAIR_SEAT_Y;
            poseOptsScratch.glanceYawOffset = microHabitScratch.glanceYawOffset;
            poseOptsScratch.nodPitchOffset = microHabitScratch.nodPitchOffset;
            poseOptsScratch.headRollOffset = microHabitScratch.headRollOffset;
            poseOptsScratch.waveWeight = microHabitScratch.waveWeight;
            poseOptsScratch.stretchBoost = microHabitScratch.stretchBoost;
            poseOptsScratch.hasConversationPartner = isCaughtSlacking ? false : hasPartner;
            poseOptsScratch.isLoungeSeat = isLoungeNow;
            poseOptsScratch.preferCrossedLegs =
              isLoungeNow && !isReduced && shouldPreferCrossedLegs(sim.input.id, animTime);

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

          // Ambient server LEDs, entrance/holo & zero-alloc environmental life (calmed under prefers-reduced-motion)
          officeScene.updateAmbient(
            animTime,
            curProps.isEntranceActive,
            curProps.isHoloActive,
            isReduced,
          );
        } else {
          // Static frame while paused: keep rig transforms, selection highlights, and bubble state
          // synced without advancing simulation timers, walking positions, or idle animation clocks.
          const isReduced = Boolean(curProps.reducedMotion);
          const animTime = isReduced ? 0 : elapsedSec;

          partnerSnapshotsBuf.length = 0;
          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            const rawPose = sim.nav.targetStation.pose;
            let snap = partnerSnapshotsPool[i];
            if (!snap) {
              snap = {
                id: sim.nav.id,
                x: sim.nav.x,
                z: sim.nav.z,
                currentSpeed: sim.nav.currentSpeed,
                pose: rawPose,
              };
              partnerSnapshotsPool[i] = snap;
            } else {
              snap.id = sim.nav.id;
              snap.x = sim.nav.x;
              snap.z = sim.nav.z;
              snap.currentSpeed = sim.nav.currentSpeed;
              snap.pose = rawPose;
            }
            partnerSnapshotsBuf.push(snap);
          }

          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            const rawPose = partnerSnapshotsBuf[i].pose;
            const hasPartner = hasNearbyConversationPartner(partnerSnapshotsBuf, i);
            sim.hasConversationPartner = hasPartner;
            const isDowngradedTalk =
              !hasPartner && (rawPose === 'chat_talk' || rawPose === 'present_discuss');
            const inputSpeaking = Boolean(sim.input.isSpeaking);
            sim.effectiveIsSpeaking = inputSpeaking && !isDowngradedTalk;
            sim.effectiveShowBubble =
              Boolean(sim.input.bubble) && !(isDowngradedTalk && inputSpeaking);
          }

          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            const rawPose = partnerSnapshotsBuf[i].pose;
            const hasPartner = sim.hasConversationPartner;
            const isSeatedNow = shouldRenderSeatedPose(
              isStationSeated(sim.nav.targetStation),
              sim.nav,
            );
            const isLoungeNow = Boolean(isSeatedNow) && isLoungeSeatPosition(sim.nav);
            const isCaughtSlacking =
              Boolean(curProps.isBreakMode) && caughtSlackingTracker.isCaught(sim.input.id);
            const pose = isCaughtSlacking
              ? resolveCaughtSlackingPose(isSeatedNow, isLoungeNow)
              : resolveNonSoloPose(rawPose, hasPartner);

            sim.rig.root.position.set(sim.nav.x, 0, sim.nav.z);
            sim.rig.root.quaternion.copy(sim.facingQuat);

            poseOptsScratch.hasCoffeeCup = false;
            poseOptsScratch.reducedMotion = isReduced;
            poseOptsScratch.isSeated = isSeatedNow;
            poseOptsScratch.seatSurfaceY = poseOptsScratch.isSeated
              ? resolveSeatSurfaceY(sim.nav, hasSeatingGlbsLoaded)
              : OFFICE_CHAIR_SEAT_Y;
            poseOptsScratch.glanceYawOffset = 0;
            poseOptsScratch.nodPitchOffset = 0;
            poseOptsScratch.headRollOffset = 0;
            poseOptsScratch.waveWeight = 0;
            poseOptsScratch.stretchBoost = 0;
            poseOptsScratch.hasConversationPartner = isCaughtSlacking ? false : hasPartner;
            poseOptsScratch.isLoungeSeat = isLoungeNow;
            poseOptsScratch.preferCrossedLegs =
              isLoungeNow && !isReduced && shouldPreferCrossedLegs(sim.input.id, animTime);

            sim.rig.updatePose(
              pose,
              sim.nav.currentSpeed,
              animTime,
              0,
              sim.input.isSelected || curProps.hoveredCharId === sim.input.id,
              Boolean(sim.input.isSyncPulsing),
              poseOptsScratch,
            );
          }
        }

        // Zero-allocation per-frame update of the single instanced character contact-shadow batch
        let shadowCount = 0;
        for (let i = 0; i < allSimsBuf.length; i++) {
          const sim = allSimsBuf[i];
          if (sim.rig.isPlaceholderRig || !sim.rig.root.visible) continue;
          if (shadowCount >= contactShadows.maxInstances) break;
          contactShadows.setInstance(
            shadowCount,
            sim.rig.root.position.x,
            sim.rig.root.position.z,
            sim.rig.sitWeight,
          );
          shadowCount += 1;
        }
        contactShadows.commit(shadowCount);

        if (!hasCompletedInitialPmrem) {
          try {
            rebuildEnvironmentMap();
          } catch (error) {
            disposeEnvResources();
            reportFatalError(error);
            return;
          }
        }

        renderer.render(scene, camera);

        // Direct GPU-composited DOM transform update at full 60fps — ZERO React setState, ZERO per-frame allocations & dirty-checked DOM writes!
        const { width: w, height: h } = canvasSizeRef.current;
        if (w > 0 && h > 0) {
          rawProjectedBuf.length = 0;
          for (let i = 0; i < allSimsBuf.length; i++) {
            const sim = allSimsBuf[i];
            if (sim.rig.isPlaceholderRig) continue;
            const isHovered = curProps.hoveredCharId === sim.input.id;
            const isCaught =
              Boolean(curProps.isBreakMode) && caughtSlackingTracker.isCaught(sim.input.id);
            const isSpeaking = sim.effectiveIsSpeaking;
            const showBubble = isCaught || sim.effectiveShowBubble;
            const isWorkingRole = Boolean(sim.input.isWorkingRole);
            const isExpanded = Boolean(
              sim.input.isSelected || isHovered || isSpeaking || isWorkingRole || isCaught,
            );
            if (!isExpanded) continue;

            projVec.setFromMatrixPosition(sim.rig.headWorldAnchor.matrixWorld);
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

            let slot = rawProjectedPool[i];
            if (!slot) {
              slot = {
                id: sim.input.id,
                kind: sim.input.kind,
                dispatchedByLoopId: sim.input.dispatchedByLoopId,
                displayName: sim.input.displayName,
                accent: sim.input.accent,
                bubble: sim.input.bubble,
                isExpanded: true,
                showBubble,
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
              slot.isExpanded = true;
              slot.showBubble = showBubble;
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

          keepOutRectsBuf.length = 0;
          if (curProps.hasHandoffPill && w >= 560) {
            const pillCenterX = w * 0.5;
            const pillCenterY = h * 0.12;
            const pillHalfW = Math.min(116, w * 0.16);
            const pillHalfH = 24;
            handoffKeepOutRect.left = pillCenterX - pillHalfW;
            handoffKeepOutRect.right = pillCenterX + pillHalfW;
            handoffKeepOutRect.top = pillCenterY - pillHalfH;
            handoffKeepOutRect.bottom = pillCenterY + pillHalfH;
            keepOutRectsBuf.push(handoffKeepOutRect);
          }

          const laidOut = layoutProjectedOverlays(
            rawProjectedBuf,
            w,
            h,
            Boolean(curProps.hasRightDrawerOpen),
            layoutScratch,
            keepOutRectsBuf.length > 0 ? keepOutRectsBuf : undefined,
            Boolean(curProps.wideRightDrawer),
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
            syncOverlaySpeakingDom(
              el,
              posState,
              Boolean(placed.isSpeaking),
              Boolean(placed.showBubble),
            );
          }
        }
      } catch (error) {
        reportFatalError(error);
      } finally {
        isRenderingFrame = false;
      }
      if (needsPausedDampingFrame) {
        schedulePausedRender();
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
      void evictUnusedCharacterGlbTemplates();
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
        renderer.shadowMap.needsUpdate = true;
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
      rigLoadAbortController.abort();
      for (const controller of rigLoadControllers.values()) {
        controller.abort();
      }
      rigLoadControllers.clear();
      pendingRigSwapCount = 0;
      hasSwappedRigInBurst = false;
      vrmUpgradeRequested.clear();
      glbUpgradeAttempts.clear();
      tagScreenPosMap.clear();
      allSimsBuf.length = 0;
      navAgentsBuf.length = 0;
      navResultsBuf.clear();
      rawProjectedBuf.length = 0;
      rawProjectedPool.length = 0;
      laidOutMapBuf.clear();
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
      if (preserveDrawingBuffer && testHooksWindow.__sloopWebglTestHooks) {
        delete testHooksWindow.__sloopWebglTestHooks;
      }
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
      void evictUnusedCharacterGlbTemplates();
      scene.remove(contactShadows.mesh);
      contactShadows.dispose();
      officeScene.dispose();
      screenTextures.dispose();
      controls.dispose();
      disposeEnvResources();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={shellRef}
      className="office-3d-canvas-shell"
      data-testid="office-3d-canvas"
      data-glb-rigs={loadedGlbRigsRef.current.join(',')}
      data-glb-furniture={glbFurnitureStatusRef.current}
      data-glb-furniture-failed={glbFurnitureFailedRef.current}
    >
      <div
        ref={mountRef}
        className="office-3d-mount"
      />

      {/* Expanded Nameplates + Speech Bubbles on Hover / Working / Speaking / Selection (GPU-composited via refs) */}
      <span id="office-3d-tag-action-hint" className="sr-only">
        点击聚焦角色并查看详情
      </span>
      <div className="office-3d-overlay-layer">
        {overlayMeta.map((item) => (
          <button
            key={item.id}
            ref={getTagRefCallback(item.id)}
            type="button"
            data-testid={`office-3d-tag-${item.id}`}
            data-expanded="true"
            data-working={item.isWorkingRole ? 'true' : 'false'}
            className={`office-3d-tag accent-${item.accent} is-expanded${
              item.isSelected ? ' is-selected' : ''
            }${item.isHovered ? ' is-hovered' : ''}${
              item.isSpeaking ? ' is-speaking' : ''
            }${item.isWorkingRole ? ' is-working-role' : ''}${
              item.speechBeatRole === 'sender'
                ? ' is-beat-sender'
                : item.speechBeatRole === 'receiver'
                  ? ' is-beat-receiver'
                  : ''
            }${
              isBreakMode && item.showBubble ? ' is-break-bubble' : ''
            }${item.isCaughtSlacking ? ' is-caught-slacking' : ''}`}
            aria-pressed={item.isSelected}
            aria-describedby="office-3d-tag-action-hint"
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
