import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { HumanPosture, HumanRoleKey } from '../HumanCharacter3D';
import type { WorkflowStageId } from '../../types/workflow';
import {
  buildHumanCharacter,
  updateCharacterAnimation,
  type ArticulatedHumanRig,
} from './buildHumanCharacter';
import { buildOfficeScene } from './buildOfficeScene';
import {
  buildCorridorWaypoints,
  CAMERA_CONSTRAINTS,
  DEFAULT_CAMERA_FOV,
  DEFAULT_CAMERA_POSITION,
  DEFAULT_CAMERA_TARGET,
  STAGE_HANDOFF_ARCS_3D,
  type CharacterPoseTarget,
  type Vec3,
} from './officeLayout';

export interface OfficeCharacter3DInput {
  id: string;
  role: HumanRoleKey;
  kind: 'loop' | 'temp' | 'ambient';
  targetPose: CharacterPoseTarget;
  defaultPosture: HumanPosture;
  isSelected: boolean;
  isSyncPulsing?: boolean;
}

export interface ProjectedBadgePosition {
  xPct: number;
  yPct: number;
  visible: boolean;
}

export interface ThreeOfficeCanvasProps {
  characters: OfficeCharacter3DInput[];
  stage: WorkflowStageId;
  claraTetherTargetId: string | null;
  resetCameraToken: number;
  onSelectCharacter: (id: string, kind: 'loop' | 'temp' | 'ambient') => void;
  onProjectBadges?: (positions: Map<string, ProjectedBadgePosition>) => void;
  onWebGLStatusChange?: (available: boolean) => void;
}

/** Fast, zero-warning check for WebGL availability (returns false in jsdom) */
export function isWebGLSupported(): boolean {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof window.WebGLRenderingContext === 'undefined'
  ) {
    return false;
  }
  try {
    const testCanvas = document.createElement('canvas');
    const ctx =
      testCanvas.getContext('webgl2') ||
      testCanvas.getContext('webgl') ||
      testCanvas.getContext('experimental-webgl');
    return Boolean(ctx);
  } catch {
    return false;
  }
}

interface CharacterRuntime {
  id: string;
  role: HumanRoleKey;
  kind: 'loop' | 'temp' | 'ambient';
  rig: ArticulatedHumanRig;
  currentPos: THREE.Vector3;
  currentYaw: number;
  waypoints: Vec3[];
  targetPose: CharacterPoseTarget;
  defaultPosture: HumanPosture;
  isSelected: boolean;
  isSyncPulsing: boolean;
  phaseOffset: number;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      obj.geometry?.dispose();
      const materials = Array.isArray(obj.material)
        ? obj.material
        : [obj.material];
      for (const mat of materials) {
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.emissiveMap?.dispose();
        std.roughnessMap?.dispose();
        std.normalMap?.dispose();
        mat.dispose();
      }
    }
  });
}

export function ThreeOfficeCanvas({
  characters,
  stage,
  claraTetherTargetId,
  resetCameraToken,
  onSelectCharacter,
  onProjectBadges,
  onWebGLStatusChange,
}: ThreeOfficeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const charactersRef = useRef(characters);
  const stageRef = useRef(stage);
  const tetherTargetRef = useRef(claraTetherTargetId);
  const onSelectRef = useRef(onSelectCharacter);
  const onProjectRef = useRef(onProjectBadges);
  const resetAnimRef = useRef(false);

  charactersRef.current = characters;
  stageRef.current = stage;
  tetherTargetRef.current = claraTetherTargetId;
  onSelectRef.current = onSelectCharacter;
  onProjectRef.current = onProjectBadges;

  // Trigger smooth camera reset when token increments
  useEffect(() => {
    if (resetCameraToken > 0) {
      resetAnimRef.current = true;
    }
  }, [resetCameraToken]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    if (!isWebGLSupported()) {
      onWebGLStatusChange?.(false);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      onWebGLStatusChange?.(false);
      return;
    }

    onWebGLStatusChange?.(true);

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0e16);
    scene.fog = new THREE.Fog(0x0a0e16, 30, 56);

    const initWidth = Math.max(container.clientWidth, 640);
    const initHeight = Math.max(container.clientHeight, 480);
    renderer.setSize(initWidth, initHeight, false);

    const camera = new THREE.PerspectiveCamera(
      DEFAULT_CAMERA_FOV,
      initWidth / initHeight,
      0.1,
      100,
    );
    camera.position.set(
      DEFAULT_CAMERA_POSITION.x,
      DEFAULT_CAMERA_POSITION.y,
      DEFAULT_CAMERA_POSITION.z,
    );

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(
      DEFAULT_CAMERA_TARGET.x,
      DEFAULT_CAMERA_TARGET.y,
      DEFAULT_CAMERA_TARGET.z,
    );
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = true;
    controls.screenSpacePanning = false;
    controls.minPolarAngle = CAMERA_CONSTRAINTS.minPolarAngle;
    controls.maxPolarAngle = CAMERA_CONSTRAINTS.maxPolarAngle;
    controls.minAzimuthAngle = CAMERA_CONSTRAINTS.minAzimuthAngle;
    controls.maxAzimuthAngle = CAMERA_CONSTRAINTS.maxAzimuthAngle;
    controls.minDistance = CAMERA_CONSTRAINTS.minDistance;
    controls.maxDistance = CAMERA_CONSTRAINTS.maxDistance;
    controls.update();

    const office = buildOfficeScene();
    scene.add(office.root);

    // Character runtimes indexed by character id
    const runtimes = new Map<string, CharacterRuntime>();
    const charactersGroup = new THREE.Group();
    charactersGroup.name = 'office-characters-3d';
    scene.add(charactersGroup);

    const syncCharacters = (inputs: OfficeCharacter3DInput[]) => {
      const seenIds = new Set<string>();
      inputs.forEach((input, idx) => {
        seenIds.add(input.id);
        const existing = runtimes.get(input.id);
        if (!existing) {
          const rig = buildHumanCharacter(input.role, input.id, input.kind);
          const pos = new THREE.Vector3(
            input.targetPose.position.x,
            input.targetPose.position.y,
            input.targetPose.position.z,
          );
          rig.root.position.copy(pos);
          rig.root.rotation.y = input.targetPose.yaw;
          charactersGroup.add(rig.root);
          runtimes.set(input.id, {
            id: input.id,
            role: input.role,
            kind: input.kind,
            rig,
            currentPos: pos,
            currentYaw: input.targetPose.yaw,
            waypoints: [],
            targetPose: input.targetPose,
            defaultPosture: input.defaultPosture,
            isSelected: input.isSelected,
            isSyncPulsing: Boolean(input.isSyncPulsing),
            phaseOffset: idx * 0.9,
          });
        } else {
          existing.kind = input.kind;
          existing.defaultPosture = input.defaultPosture;
          existing.isSelected = input.isSelected;
          existing.isSyncPulsing = Boolean(input.isSyncPulsing);
          const prevTarget = existing.targetPose.position;
          const nextTarget = input.targetPose.position;
          if (
            Math.hypot(nextTarget.x - prevTarget.x, nextTarget.z - prevTarget.z) >
            0.08
          ) {
            existing.waypoints = buildCorridorWaypoints(
              {
                x: existing.currentPos.x,
                y: 0,
                z: existing.currentPos.z,
              },
              nextTarget,
            );
          }
          existing.targetPose = input.targetPose;
        }
      });

      // Remove any stale runtimes (e.g., temp collaborator toggled to ambient id)
      for (const [id, rt] of runtimes.entries()) {
        if (!seenIds.has(id)) {
          charactersGroup.remove(rt.rig.root);
          disposeObject3D(rt.rig.root);
          runtimes.delete(id);
        }
      }
    };

    syncCharacters(charactersRef.current);

    // Raycaster for 3D character clicking & hover cursor
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const getHitCharacter = (
      clientX: number,
      clientY: number,
    ): { id: string; kind: 'loop' | 'temp' | 'ambient' } | null => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(charactersGroup.children, true);
      for (const hit of hits) {
        const data = hit.object.userData as {
          characterId?: string;
          kind?: 'loop' | 'temp' | 'ambient';
        };
        if (data?.characterId && data?.kind) {
          return { id: data.characterId, kind: data.kind };
        }
      }
      return null;
    };

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      resetAnimRef.current = false;
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const hit = getHitCharacter(e.clientX, e.clientY);
      if (hit) {
        onSelectRef.current(hit.id, hit.kind);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const hit = getHitCharacter(e.clientX, e.clientY);
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointermove', handlePointerMove);

    // ResizeObserver for crisp responsive viewport
    let resizeObserver: ResizeObserver | null = null;
    const handleResize = () => {
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);
    }

    const clock = new THREE.Clock();
    const defaultCamVec = new THREE.Vector3(
      DEFAULT_CAMERA_POSITION.x,
      DEFAULT_CAMERA_POSITION.y,
      DEFAULT_CAMERA_POSITION.z,
    );
    const defaultTargetVec = new THREE.Vector3(
      DEFAULT_CAMERA_TARGET.x,
      DEFAULT_CAMERA_TARGET.y,
      DEFAULT_CAMERA_TARGET.z,
    );
    const projVec = new THREE.Vector3();
    const projectedMap = new Map<string, ProjectedBadgePosition>();
    let lastStage: WorkflowStageId | null = null;
    let rafId = 0;

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      syncCharacters(charactersRef.current);

      // Smooth camera reset lerp
      if (resetAnimRef.current) {
        camera.position.lerp(defaultCamVec, Math.min(1, dt * 6.5));
        controls.target.lerp(defaultTargetVec, Math.min(1, dt * 6.5));
        if (
          camera.position.distanceTo(defaultCamVec) < 0.05 &&
          controls.target.distanceTo(defaultTargetVec) < 0.05
        ) {
          camera.position.copy(defaultCamVec);
          controls.target.copy(defaultTargetVec);
          resetAnimRef.current = false;
        }
      }

      controls.update();

      // Update stage-driven arcs & conference glow
      const currentStage = stageRef.current;
      if (currentStage !== lastStage) {
        lastStage = currentStage;
        const arc = STAGE_HANDOFF_ARCS_3D[currentStage];
        if (arc) {
          office.setHandoffArc(arc.from, arc.to, arc.color);
        } else {
          office.setHandoffArc(null, null);
        }
        office.setConferenceActive(
          currentStage === 'intake_translate' ||
            currentStage === 'pm_analysis' ||
            currentStage === 'deploy_release',
        );
      }

      // Move & animate all 10 articulated 3D human characters
      const walkSpeed = 2.65;
      for (const rt of runtimes.values()) {
        let isWalking = false;

        if (rt.waypoints.length > 0) {
          const next = rt.waypoints[0];
          const dx = next.x - rt.currentPos.x;
          const dz = next.z - rt.currentPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= walkSpeed * dt + 0.05) {
            rt.currentPos.set(next.x, next.y, next.z);
            rt.waypoints.shift();
          } else {
            isWalking = true;
            rt.currentPos.x += (dx / dist) * walkSpeed * dt;
            rt.currentPos.z += (dz / dist) * walkSpeed * dt;
            const moveYaw = Math.atan2(dx, dz);
            rt.currentYaw = lerpAngle(rt.currentYaw, moveYaw, Math.min(1, dt * 10));
          }
        } else {
          rt.currentYaw = lerpAngle(
            rt.currentYaw,
            rt.targetPose.yaw,
            Math.min(1, dt * 7),
          );
        }

        rt.rig.root.position.copy(rt.currentPos);
        rt.rig.root.rotation.y = rt.currentYaw;

        const activePosture: HumanPosture = isWalking
          ? 'walking'
          : rt.targetPose.seated
            ? 'seated'
            : rt.targetPose.gesturing
              ? 'gesturing'
              : rt.defaultPosture;

        updateCharacterAnimation(
          rt.rig,
          activePosture,
          elapsed,
          rt.phaseOffset,
          rt.isSelected,
          rt.isSyncPulsing,
        );

        // Project 3D head position to 2D viewport percentages for crisp HTML HUD badges
        projVec.set(
          rt.currentPos.x,
          rt.currentPos.y +
            (activePosture === 'seated' ? 1.56 : rt.rig.headHeight + 0.14),
          rt.currentPos.z,
        );
        projVec.project(camera);
        projectedMap.set(rt.id, {
          xPct: (projVec.x * 0.5 + 0.5) * 100,
          yPct: (-projVec.y * 0.5 + 0.5) * 100,
          visible: projVec.z >= -1 && projVec.z <= 1,
        });
      }

      // Clara 3D coordination tether arc
      const claraRt = runtimes.get('nOMWV1Hacco');
      const targetId = tetherTargetRef.current;
      const targetRt = targetId ? runtimes.get(targetId) : undefined;
      if (claraRt && targetRt) {
        office.setClaraTether(
          {
            x: claraRt.currentPos.x,
            y: 1.38,
            z: claraRt.currentPos.z,
          },
          {
            x: targetRt.currentPos.x,
            y: 1.38,
            z: targetRt.currentPos.z,
          },
        );
      } else {
        office.setClaraTether(null, null);
      }

      office.updateDynamicElements(elapsed, Math.floor(elapsed * 2.2));
      renderer.render(scene, camera);

      onProjectRef.current?.(projectedMap);
    };

    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointermove', handlePointerMove);
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
    };
  }, [onWebGLStatusChange]);

  return (
    <div
      ref={containerRef}
      className="office-three-container"
      data-testid="three-office-canvas-container"
    >
      <canvas
        ref={canvasRef}
        className="office-three-canvas"
        data-testid="three-office-canvas"
        aria-label="Three.js 3D 虚拟办公室交互式画布"
      />
    </div>
  );
}
