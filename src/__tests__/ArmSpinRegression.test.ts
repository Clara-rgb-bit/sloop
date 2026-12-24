import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildClaraCustomClips } from '../three/claraAnimations';
import { buildDevLeadCustomClips } from '../three/devLeadAnimations';
import { buildArtistCustomClips } from '../three/artistAnimations';
import { buildPerfCustomClips } from '../three/perfAnimations';
import { buildPmCustomClips } from '../three/pmAnimations';
import { buildQaLeadCustomClips } from '../three/qaLeadAnimations';
import { buildA11yCustomClips } from '../three/a11yAnimations';
import { buildDevEngCustomClips } from '../three/devEngAnimations';
import { buildQaEngCustomClips } from '../three/qaEngAnimations';
import { buildOpsCustomClips } from '../three/opsAnimations';
import { buildReceptionistCustomClips } from '../three/receptionistAnimations';
import {
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
  ProceduralRigAdapter,
  retargetUalClipToMixamo,
  type OfficeAnimClipName,
} from '../three/rigAdapter';
import { JOINT_LIMITS } from '../three/character/poseSolver';
import type { CharacterPoseType } from '../three/officeLayout';
import type { HumanRoleKey } from '../components/HumanCharacter3D';

interface MinimalFs {
  readFileSync(path: string): Uint8Array;
}

interface MinimalPath {
  resolve(...paths: string[]): string;
}

async function loadNodeFsAndPath(): Promise<{
  fs: MinimalFs;
  path: MinimalPath;
  cwd: string;
}> {
  const fsSpecifier = 'node:fs';
  const pathSpecifier = 'node:path';
  const [fs, path] = (await Promise.all([
    import(/* @vite-ignore */ fsSpecifier),
    import(/* @vite-ignore */ pathSpecifier),
  ])) as [MinimalFs, MinimalPath];
  const proc = (globalThis as { process?: { cwd?: () => string } }).process;
  const cwd = proc?.cwd?.() ?? '.';
  return { fs, path, cwd };
}

interface GltfNodeJson {
  name?: string;
  children?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
}

interface GltfJson {
  scene?: number;
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: GltfNodeJson[];
}

/**
 * Reconstructs the real bind-pose bone hierarchy from a GLB 2.0 binary file's JSON chunk
 * so animation tests run against the exact production Mixamo skeleton transforms.
 */
async function loadRealGlbSkeleton(fileName: string): Promise<THREE.Group> {
  const { fs, path, cwd } = await loadNodeFsAndPath();
  const glbPath = path.resolve(cwd, 'public/models/characters', fileName);
  const raw = fs.readFileSync(glbPath);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const jsonLen = view.getUint32(12, true);
  const jsonText = new TextDecoder('utf-8').decode(
    raw.subarray(20, 20 + jsonLen),
  );
  const gltf = JSON.parse(jsonText) as GltfJson;

  const nodes = (gltf.nodes ?? []).map((n, idx) => {
    const obj = new THREE.Bone();
    obj.name = n.name ?? `node_${idx}`;
    if (n.translation) obj.position.fromArray(n.translation);
    if (n.rotation) obj.quaternion.fromArray(n.rotation);
    if (n.scale) obj.scale.fromArray(n.scale);
    return obj;
  });

  (gltf.nodes ?? []).forEach((n, idx) => {
    if (n.children) {
      for (const childIdx of n.children) {
        nodes[idx].add(nodes[childIdx]);
      }
    }
  });

  const root = new THREE.Group();
  const sceneIdx = gltf.scene ?? 0;
  const rootNodeIndices = gltf.scenes?.[sceneIdx]?.nodes ?? [];
  for (const r of rootNodeIndices) {
    root.add(nodes[r]);
  }
  // Attach a lightweight bounding mesh so GlbSkinnedRigAdapter Box3 normalization has finite bounds
  const boundsMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 1.68, 0.3),
    new THREE.MeshBasicMaterial(),
  );
  boundsMesh.position.set(0, 0.84, 0);
  root.add(boundsMesh);
  root.updateMatrixWorld(true);
  return root;
}

function expectQuatEqual(actual: THREE.Quaternion, expected: THREE.Quaternion): void {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
  expect(actual.z).toBeCloseTo(expected.z, 6);
  expect(actual.w).toBeCloseTo(expected.w, 6);
}

const FLAGSHIP_SUITES: ReadonlyArray<{
  role: HumanRoleKey;
  glbFile: string;
  buildClips: (root: THREE.Object3D) => Map<OfficeAnimClipName, THREE.AnimationClip>;
}> = [
  { role: 'clara', glbFile: 'clara.glb', buildClips: buildClaraCustomClips },
  { role: 'dev-lead', glbFile: 'dev-lead.glb', buildClips: buildDevLeadCustomClips },
  { role: 'dev-eng', glbFile: 'dev-eng.glb', buildClips: buildDevEngCustomClips },
  { role: 'pm', glbFile: 'pm.glb', buildClips: buildPmCustomClips },
  { role: 'qa-lead', glbFile: 'qa-lead.glb', buildClips: buildQaLeadCustomClips },
  { role: 'qa-eng', glbFile: 'qa-eng.glb', buildClips: buildQaEngCustomClips },
  { role: 'ops', glbFile: 'ops.glb', buildClips: buildOpsCustomClips },
  { role: 'a11y', glbFile: 'a11y.glb', buildClips: buildA11yCustomClips },
  { role: 'artist', glbFile: 'artist.glb', buildClips: buildArtistCustomClips },
  { role: 'perf', glbFile: 'perf.glb', buildClips: buildPerfCustomClips },
  { role: 'sec', glbFile: 'receptionist.glb', buildClips: buildReceptionistCustomClips },
];

const ARM_BONES = [
  'mixamorigLeftShoulder',
  'mixamorigLeftArm',
  'mixamorigLeftForeArm',
  'mixamorigLeftHand',
  'mixamorigRightShoulder',
  'mixamorigRightArm',
  'mixamorigRightForeArm',
  'mixamorigRightHand',
] as const;

describe('Character Arm Spin Regression Suite', () => {
  it('enforces continuous shortest-path quaternion hemisphere alignment within and across all clips for all 5 flagship GLBs', async () => {
    const qPrev = new THREE.Quaternion();
    const qCurr = new THREE.Quaternion();
    const qFirst = new THREE.Quaternion();
    const qLast = new THREE.Quaternion();

    for (const suite of FLAGSHIP_SUITES) {
      const skeleton = await loadRealGlbSkeleton(suite.glbFile);
      const clips = suite.buildClips(skeleton);
      expect(clips.size).toBeGreaterThanOrEqual(8);

      // Track first-keyframe quaternion per bone across all clips to verify cross-clip hemisphere consistency
      const firstQuatByBone = new Map<string, { clipName: string; quat: THREE.Quaternion }>();

      for (const [clipName, clip] of clips) {
        for (const track of clip.tracks) {
          if (!(track instanceof THREE.QuaternionKeyframeTrack)) continue;
          const values = track.values;
          const keyCount = values.length / 4;
          expect(keyCount).toBeGreaterThanOrEqual(2);

          for (let k = 0; k < keyCount; k++) {
            qCurr.set(
              values[k * 4],
              values[k * 4 + 1],
              values[k * 4 + 2],
              values[k * 4 + 3],
            );
            expect(qCurr.length()).toBeCloseTo(1, 4);

            if (k > 0) {
              qPrev.set(
                values[(k - 1) * 4],
                values[(k - 1) * 4 + 1],
                values[(k - 1) * 4 + 2],
                values[(k - 1) * 4 + 3],
              );
              const dot = qPrev.dot(qCurr);
              expect(
                dot,
                `${suite.role} ${clipName} ${track.name} keyframe ${k - 1}->${k} flipped hemisphere (dot=${dot})`,
              ).toBeGreaterThan(0);
            }
          }

          // Loop wrap-around check: last keyframe vs first keyframe must be in same hemisphere
          qFirst.set(values[0], values[1], values[2], values[3]);
          qLast.set(
            values[(keyCount - 1) * 4],
            values[(keyCount - 1) * 4 + 1],
            values[(keyCount - 1) * 4 + 2],
            values[(keyCount - 1) * 4 + 3],
          );
          const wrapDot = qFirst.dot(qLast);
          expect(
            wrapDot,
            `${suite.role} ${clipName} ${track.name} loop wrap flipped hemisphere (dot=${wrapDot})`,
          ).toBeGreaterThan(0.999);

          // Cross-clip hemisphere check: every clip for the same bone must start in the same hemisphere
          const existing = firstQuatByBone.get(track.name);
          if (existing) {
            const crossDot = existing.quat.dot(qFirst);
            expect(
              crossDot,
              `${suite.role} ${track.name} opposite hemisphere between ${existing.clipName} and ${clipName} (dot=${crossDot})`,
            ).toBeGreaterThan(0);
          } else {
            firstQuatByBone.set(track.name, { clipName, quat: qFirst.clone() });
          }
        }
      }

      // Ensure all arm/shoulder bones were actually verified
      for (const armBone of ARM_BONES) {
        expect(firstQuatByBone.has(`${armBone}.quaternion`)).toBe(true);
      }
    }
  });

  it('canonicalizes opposite-hemisphere keyframes during retargetUalClipToMixamo', async () => {
    const srcScene = new THREE.Group();
    const srcRoot = new THREE.Bone();
    srcRoot.name = 'DEF-hips';
    const srcShoulder = new THREE.Bone();
    srcShoulder.name = 'DEF-shoulder.R';
    const srcUpperArm = new THREE.Bone();
    srcUpperArm.name = 'DEF-upper_arm.R';
    srcUpperArm.position.set(-0.18, 0, 0);
    const srcForeArm = new THREE.Bone();
    srcForeArm.name = 'DEF-forearm.R';
    srcForeArm.position.set(-0.26, 0, 0);
    const srcHand = new THREE.Bone();
    srcHand.name = 'DEF-hand.R';
    srcHand.position.set(-0.24, 0, 0);
    srcRoot.add(srcShoulder);
    srcShoulder.add(srcUpperArm);
    srcUpperArm.add(srcForeArm);
    srcForeArm.add(srcHand);
    srcScene.add(srcRoot);

    const dstSkeleton = await loadRealGlbSkeleton('clara.glb');

    // Source track with intentional alternating hemisphere sign flips (q, -q, q, -q)
    const qA = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.05, -0.2)).normalize();
    const qB = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.05, -0.25)).normalize();
    const times = new Float32Array([0, 0.25, 0.5, 0.75, 1.0]);
    const values = new Float32Array([
      -qA.x, -qA.y, -qA.z, -qA.w,
      qB.x, qB.y, qB.z, qB.w,
      -qA.x, -qA.y, -qA.z, -qA.w,
      qB.x, qB.y, qB.z, qB.w,
      -qA.x, -qA.y, -qA.z, -qA.w,
    ]);
    const srcClip = new THREE.AnimationClip('SignFlipTest', 1.0, [
      new THREE.QuaternionKeyframeTrack('DEF-upper_arm.R.quaternion', times, values),
    ]);

    const retargeted = retargetUalClipToMixamo(srcClip, srcScene, dstSkeleton);
    const track = retargeted.tracks.find(
      (t): t is THREE.QuaternionKeyframeTrack =>
        t instanceof THREE.QuaternionKeyframeTrack && t.name.includes('mixamorigRightArm'),
    );
    expect(track).toBeDefined();

    const q0 = new THREE.Quaternion();
    const q1 = new THREE.Quaternion();
    for (let k = 1; k < track!.values.length / 4; k++) {
      q0.set(
        track!.values[(k - 1) * 4],
        track!.values[(k - 1) * 4 + 1],
        track!.values[(k - 1) * 4 + 2],
        track!.values[(k - 1) * 4 + 3],
      );
      q1.set(
        track!.values[k * 4],
        track!.values[k * 4 + 1],
        track!.values[k * 4 + 2],
        track!.values[k * 4 + 3],
      );
      expect(q0.dot(q1)).toBeGreaterThan(0);
    }
  });

  it('prevents cumulative 360-degree arm spin during constant clip segments and dt=0 frames with active micro-habits', async () => {
    const dt = 1 / 60;

    for (const suite of FLAGSHIP_SUITES) {
      const skeleton = await loadRealGlbSkeleton(suite.glbFile);
      const config = FLAGSHIP_CHARACTER_CONFIGS[suite.role]!;
      const adapter = new GlbSkinnedRigAdapter(
        `spin-test-${suite.role}`,
        'permanent',
        config,
        skeleton,
      );

      const rightArm = skeleton.getObjectByName('mixamorigRightArm')!;
      const rightForeArm = skeleton.getObjectByName('mixamorigRightForeArm')!;
      const rightShoulder = skeleton.getObjectByName('mixamorigRightShoulder')!;
      const leftShoulder = skeleton.getObjectByName('mixamorigLeftShoulder')!;
      const headBone = skeleton.getObjectByName('mixamorigHead')!;

      // Test poses whose clips contain constant/flat segments (where Three.js PropertyMixer skips setValue):
      // chat_talk (gRight=0 half the cycle), celebrate (clap=0 half the cycle), walk (forearm rest half), idle
      const testPoses: Array<{ pose: CharacterPoseType; speed: number }> = [
        { pose: 'chat_talk', speed: 0 },
        { pose: 'celebrate', speed: 0 },
        { pose: 'walk', speed: 1.12 },
        { pose: 'idle', speed: 0 },
      ];

      let elapsed = 0;
      for (const { pose, speed } of testPoses) {
        // Settle onto the target clip cleanly first
        for (let settle = 0; settle < 25; settle++) {
          elapsed += dt;
          adapter.updatePose(pose, speed, elapsed, dt, false, false, {});
        }

        const prevRightArmQ = rightArm.quaternion.clone();
        const prevRightForeArmQ = rightForeArm.quaternion.clone();

        // Run 90 consecutive frames (1.5s) with strong waveWeight + stretchBoost + head glance
        for (let frame = 0; frame < 90; frame++) {
          elapsed += dt;
          adapter.updatePose(pose, speed, elapsed, dt, false, false, {
            waveWeight: 0.9,
            stretchBoost: 0.85,
            glanceYawOffset: 0.35,
            nodPitchOffset: 0.12,
            headRollOffset: 0.08,
            hasCoffeeCup: false,
            isSeated: false,
          });

          // After initial wave onset frame (frame 0), frame-to-frame arm rotation must stay small & smooth
          if (frame > 0) {
            const armStep = rightArm.quaternion.angleTo(prevRightArmQ);
            const foreArmStep = rightForeArm.quaternion.angleTo(prevRightForeArmQ);
            expect(
              armStep,
              `${suite.role} ${pose} frame ${frame} rightArm jumped ${armStep.toFixed(3)} rad`,
            ).toBeLessThan(0.25);
            expect(
              foreArmStep,
              `${suite.role} ${pose} frame ${frame} rightForeArm jumped ${foreArmStep.toFixed(3)} rad`,
            ).toBeLessThan(0.25);
          }

          prevRightArmQ.copy(rightArm.quaternion);
          prevRightForeArmQ.copy(rightForeArm.quaternion);
        }

        // Capture exact base pose at dt=0 with micro-habits OFF
        adapter.updatePose(pose, speed, elapsed, 0, false, false, {});
        const baseRightArmQ = rightArm.quaternion.clone();
        const baseRightForeArmQ = rightForeArm.quaternion.clone();
        const baseRightShoulderQ = rightShoulder.quaternion.clone();
        const baseLeftShoulderQ = leftShoulder.quaternion.clone();
        const baseHeadQ = headBone.quaternion.clone();

        // Repeated dt=0 frames with waveWeight & stretchBoost must NOT accumulate rotation
        adapter.updatePose(pose, speed, elapsed, 0, false, false, {
          waveWeight: 0.9,
          stretchBoost: 0.85,
          glanceYawOffset: 0.35,
        });
        const firstOverlayArmQ = rightArm.quaternion.clone();
        const firstOverlayForeArmQ = rightForeArm.quaternion.clone();

        for (let repeat = 0; repeat < 20; repeat++) {
          adapter.updatePose(pose, speed, elapsed, 0, false, false, {
            waveWeight: 0.9,
            stretchBoost: 0.85,
            glanceYawOffset: 0.35,
          });
          expectQuatEqual(rightArm.quaternion, firstOverlayArmQ);
          expectQuatEqual(rightForeArm.quaternion, firstOverlayForeArmQ);
        }

        // Turning micro-habits OFF at dt=0 must restore exact un-overlaid quaternions
        adapter.updatePose(pose, speed, elapsed, 0, false, false, {});
        expectQuatEqual(rightArm.quaternion, baseRightArmQ);
        expectQuatEqual(rightForeArm.quaternion, baseRightForeArmQ);
        expectQuatEqual(rightShoulder.quaternion, baseRightShoulderQ);
        expectQuatEqual(leftShoulder.quaternion, baseLeftShoulderQ);
        expectQuatEqual(headBone.quaternion, baseHeadQ);
      }

      adapter.dispose();
    }
  });

  it('keeps arm and shoulder rotations smooth across all clip crossfade transitions', async () => {
    const dt = 1 / 60;
    const sequence: Array<{ pose: CharacterPoseType; speed: number; isSeated: boolean }> = [
      { pose: 'idle', speed: 0, isSeated: false },
      { pose: 'walk', speed: 1.4, isSeated: false },
      { pose: 'chat_talk', speed: 0, isSeated: false },
      { pose: 'sit_type', speed: 0, isSeated: true },
      { pose: 'stretch', speed: 0, isSeated: true },
      { pose: 'chat_talk', speed: 0, isSeated: true },
      { pose: 'celebrate', speed: 0, isSeated: false },
      { pose: 'stretch', speed: 0, isSeated: false },
      { pose: 'idle', speed: 0, isSeated: false },
    ];

    for (const suite of FLAGSHIP_SUITES) {
      const skeleton = await loadRealGlbSkeleton(suite.glbFile);
      const config = FLAGSHIP_CHARACTER_CONFIGS[suite.role]!;
      const adapter = new GlbSkinnedRigAdapter(
        `crossfade-test-${suite.role}`,
        'permanent',
        config,
        skeleton,
      );

      const trackedBones = ARM_BONES.map((name) => skeleton.getObjectByName(name)!);
      const prevQuats = trackedBones.map((b) => b.quaternion.clone());

      let elapsed = 0;
      for (const step of sequence) {
        for (let f = 0; f < 30; f++) {
          elapsed += dt;
          adapter.updatePose(step.pose, step.speed, elapsed, dt, false, false, {
            isSeated: step.isSeated,
            stretchBoost: !step.isSeated && step.speed === 0 ? 0.15 : 0,
          });
          for (let bIdx = 0; bIdx < trackedBones.length; bIdx++) {
            const jump = trackedBones[bIdx].quaternion.angleTo(prevQuats[bIdx]);
            expect(
              jump,
              `${suite.role} ${trackedBones[bIdx].name} jumped ${jump.toFixed(3)} rad during ${step.pose}`,
            ).toBeLessThan(0.45);
            prevQuats[bIdx].copy(trackedBones[bIdx].quaternion);
          }
        }
      }

      adapter.dispose();
    }
  });

  it('keeps ProceduralRigAdapter arm and shoulder rotations strictly bounded across all pose transitions and micro-habits', () => {
    const adapter = new ProceduralRigAdapter('proc-arm-bounds', 'permanent', 'pm');
    const poses: Array<{ pose: CharacterPoseType; speed: number; isSeated: boolean; hasCoffee: boolean }> = [
      { pose: 'idle', speed: 0, isSeated: false, hasCoffee: false },
      { pose: 'walk', speed: 1.3, isSeated: false, hasCoffee: false },
      { pose: 'sit_type', speed: 0, isSeated: true, hasCoffee: false },
      { pose: 'sip_coffee', speed: 0, isSeated: false, hasCoffee: true },
      { pose: 'chat_talk', speed: 0, isSeated: false, hasCoffee: false },
      { pose: 'chat_listen', speed: 0, isSeated: true, hasCoffee: true },
      { pose: 'stretch', speed: 0, isSeated: false, hasCoffee: false },
      { pose: 'present_discuss', speed: 0, isSeated: false, hasCoffee: false },
      { pose: 'patrol', speed: 0, isSeated: false, hasCoffee: false },
      { pose: 'celebrate', speed: 0, isSeated: false, hasCoffee: false },
    ];

    const dt = 1 / 60;
    let elapsed = 0;
    const allGroups: THREE.Object3D[] = [];
    adapter.root.traverse((obj) => {
      allGroups.push(obj);
    });

    for (const step of poses) {
      for (let f = 0; f < 40; f++) {
        elapsed += dt;
        adapter.updatePose(step.pose, step.speed, elapsed, dt, false, false, {
          isSeated: step.isSeated,
          hasCoffeeCup: step.hasCoffee,
          waveWeight: !step.isSeated && !step.hasCoffee ? 0.85 : 0,
          stretchBoost: step.speed === 0 ? 0.2 : 0,
          glanceYawOffset: 0.3,
        });

        // No object in the procedural rig may accumulate Euler angles outside [-PI, PI]
        for (const obj of allGroups) {
          expect(Math.abs(obj.rotation.x)).toBeLessThanOrEqual(Math.PI + 1e-4);
          expect(Math.abs(obj.rotation.y)).toBeLessThanOrEqual(Math.PI + 1e-4);
          expect(Math.abs(obj.rotation.z)).toBeLessThanOrEqual(Math.PI + 1e-4);
        }
      }
    }

    expect(JOINT_LIMITS.shoulderPitchMin).toBeLessThan(JOINT_LIMITS.shoulderPitchMax);
    expect(JOINT_LIMITS.elbowPitchMin).toBeLessThan(JOINT_LIMITS.elbowPitchMax);

    adapter.dispose();
  });
});
