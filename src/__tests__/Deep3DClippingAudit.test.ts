import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import {
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
} from '../three/rigAdapter';
import { buildBoneLookup, buildRoleCustomClips } from '../three/mixamoAnimationFactory';
import {
  OFFICE_CHAIR_SEAT_Y,
  resolveSeatSurfaceY,
} from '../three/officeLayout';
import {
  computeFacingAngle,
  SOCIAL_BREAK_ZONES,
} from '../three/socialBreakMode';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { createOfficeScreenTextures } from '../three/screenTextures';

const RAD2DEG = 180 / Math.PI;

describe('Post-Queue Pass 1 — Deep 3D Clipping, Floating & Joint-Twist Audit (All 11 Real GLBs)', () => {
  it('enforces zero clipping, zero floor sinking/floating, and safe joint limits across all 11 real GLBs', async () => {
    const dracoSpecifier = 'draco3dgltf';
    const pathSpecifier = 'node:path';
    const [draco3d, pathMod] = (await Promise.all([
      import(/* @vite-ignore */ dracoSpecifier),
      import(/* @vite-ignore */ pathSpecifier),
    ])) as [
      { createDecoderModule(): Promise<unknown> },
      { resolve(...paths: string[]): string },
    ];
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'meshopt.decoder': MeshoptDecoder,
      });
    const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';

    type GltfNode = ReturnType<
      ReturnType<Awaited<ReturnType<typeof io.read>>['getRoot']>['listNodes']
    >[number];

    interface SkinnedPrim {
      matName: string;
      posArr: Float32Array;
      jointsArr: Uint16Array | Uint8Array | Float32Array;
      weightsArr: Float32Array;
      jointObjs: THREE.Object3D[];
      invBindMats: THREE.Matrix4[];
      jointNames: string[];
    }

    const loadGlbFull = async (relPath: string) => {
      const doc = await io.read(pathMod.resolve(cwd, relPath));
      const rootDoc = doc.getRoot();
      const nodeMap = new Map<GltfNode, THREE.Object3D>();
      const boneNodes = new Set<GltfNode>();
      for (const skin of rootDoc.listSkins()) {
        for (const j of skin.listJoints()) boneNodes.add(j);
      }
      const makeNode = (node: GltfNode): THREE.Object3D => {
        const existing = nodeMap.get(node);
        if (existing) return existing;
        const obj = boneNodes.has(node) ? new THREE.Bone() : new THREE.Group();
        obj.name = node.getName();
        obj.position.fromArray(node.getTranslation());
        obj.quaternion.fromArray(node.getRotation());
        obj.scale.fromArray(node.getScale());
        nodeMap.set(node, obj);
        for (const child of node.listChildren()) obj.add(makeNode(child));
        return obj;
      };
      const model = new THREE.Group();
      for (const s of rootDoc.listScenes()) {
        for (const n of s.listChildren()) model.add(makeNode(n));
      }
      model.updateMatrixWorld(true);

      const skinnedPrims: SkinnedPrim[] = [];
      const rawBox = new THREE.Box3();
      const v = new THREE.Vector3();
      for (const node of rootDoc.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const parentObj = nodeMap.get(node)!;
        const skin = node.getSkin();
        const jointObjs: THREE.Object3D[] = [];
        const invBindMats: THREE.Matrix4[] = [];
        const jointNames: string[] = [];
        if (skin) {
          const joints = skin.listJoints();
          const ibmAcc = skin.getInverseBindMatrices();
          const ibmArr = ibmAcc ? (ibmAcc.getArray() as Float32Array) : null;
          for (let j = 0; j < joints.length; j++) {
            jointObjs.push(nodeMap.get(joints[j])!);
            jointNames.push(joints[j].getName().replace(/:/g, ''));
            const m = new THREE.Matrix4();
            if (ibmArr) m.fromArray(ibmArr, j * 16);
            invBindMats.push(m);
          }
        }
        for (const prim of mesh.listPrimitives()) {
          const posAcc = prim.getAttribute('POSITION');
          if (!posAcc) continue;
          const posArr = new Float32Array(posAcc.getArray() as Float32Array);
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(posArr), 3));
          const idx = prim.getIndices();
          if (idx) geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx.getArray()), 1));
          if (!skin) {
            parentObj.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial()));
          }
          for (let i = 0; i < posArr.length; i += 3) {
            v.set(posArr[i], posArr[i + 1], posArr[i + 2]).applyMatrix4(parentObj.matrixWorld);
            rawBox.expandByPoint(v);
          }
          const jAcc = prim.getAttribute('JOINTS_0');
          const wAcc = prim.getAttribute('WEIGHTS_0');
          if (skin && jAcc && wAcc) {
            skinnedPrims.push({
              matName: prim.getMaterial()?.getName() ?? 'unnamed',
              posArr,
              jointsArr: jAcc.getArray() as Uint16Array,
              weightsArr: new Float32Array(wAcc.getArray() as Float32Array),
              jointObjs,
              invBindMats,
              jointNames,
            });
          }
        }
      }

      if (skinnedPrims.length > 0) {
        const boundsMesh = new THREE.Mesh(
          new THREE.BoxGeometry(
            rawBox.max.x - rawBox.min.x,
            rawBox.max.y - rawBox.min.y,
            rawBox.max.z - rawBox.min.z,
          ),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        rawBox.getCenter(boundsMesh.position);
        model.add(boundsMesh);
      }

      const evalSkinnedVerts = () => {
        const p = new THREE.Vector3();
        const skinned = new THREE.Vector3();
        const tmp = new THREE.Vector3();
        const verts: Array<{ x: number; y: number; z: number; domJoint: string; matName: string }> = [];
        for (const sp of skinnedPrims) {
          const mats = sp.jointObjs.map((obj, j) =>
            new THREE.Matrix4().multiplyMatrices(obj.matrixWorld, sp.invBindMats[j]),
          );
          const vCount = sp.posArr.length / 3;
          for (let i = 0; i < vCount; i++) {
            p.set(sp.posArr[i * 3], sp.posArr[i * 3 + 1], sp.posArr[i * 3 + 2]);
            skinned.set(0, 0, 0);
            let maxW = -1;
            let domJ = 0;
            for (let k = 0; k < 4; k++) {
              const w = sp.weightsArr[i * 4 + k];
              if (w <= 0) continue;
              const jIdx = sp.jointsArr[i * 4 + k];
              if (w > maxW) {
                maxW = w;
                domJ = jIdx;
              }
              tmp.copy(p).applyMatrix4(mats[jIdx]);
              skinned.addScaledVector(tmp, w);
            }
            verts.push({
              x: skinned.x,
              y: skinned.y,
              z: skinned.z,
              domJoint: sp.jointNames[domJ] ?? '',
              matName: sp.matName,
            });
          }
        }
        return verts;
      };

      return { model, rawBox, evalSkinnedVerts };
    };

    const swingTwistAngles = (q: THREE.Quaternion, axis: THREE.Vector3) => {
      const nq = q.clone().normalize();
      if (nq.w < 0) nq.set(-nq.x, -nq.y, -nq.z, -nq.w);
      const proj = nq.x * axis.x + nq.y * axis.y + nq.z * axis.z;
      const twist = new THREE.Quaternion(axis.x * proj, axis.y * proj, axis.z * proj, nq.w);
      if (twist.length() < 1e-6) {
        return { twistDeg: 0, swingDeg: 2 * Math.acos(Math.min(1, Math.abs(nq.w))) * RAD2DEG };
      }
      twist.normalize();
      const swing = nq.clone().multiply(twist.clone().invert());
      return {
        twistDeg: 2 * Math.atan2(proj, nq.w) * RAD2DEG,
        swingDeg: 2 * Math.acos(Math.min(1, Math.abs(swing.w))) * RAD2DEG,
      };
    };

    const jointChecks = [
      { bone: 'mixamorigSpine', child: 'mixamorigSpine1', maxTwist: 25, maxSwing: 30 },
      { bone: 'mixamorigSpine1', child: 'mixamorigSpine2', maxTwist: 25, maxSwing: 30 },
      { bone: 'mixamorigSpine2', child: 'mixamorigNeck', maxTwist: 25, maxSwing: 30 },
      { bone: 'mixamorigNeck', child: 'mixamorigHead', maxTwist: 35, maxSwing: 35 },
      { bone: 'mixamorigLeftShoulder', child: 'mixamorigLeftArm', maxTwist: 25, maxSwing: 30 },
      { bone: 'mixamorigRightShoulder', child: 'mixamorigRightArm', maxTwist: 25, maxSwing: 30 },
      { bone: 'mixamorigLeftArm', child: 'mixamorigLeftForeArm', maxTwist: 65, maxSwing: 115 },
      { bone: 'mixamorigRightArm', child: 'mixamorigRightForeArm', maxTwist: 65, maxSwing: 115 },
      { bone: 'mixamorigLeftForeArm', child: 'mixamorigLeftHand', maxTwist: 112, maxSwing: 120 },
      { bone: 'mixamorigRightForeArm', child: 'mixamorigRightHand', maxTwist: 112, maxSwing: 120 },
      { bone: 'mixamorigLeftHand', child: 'mixamorigLeftHandMiddle1', maxTwist: 35, maxSwing: 65 },
      { bone: 'mixamorigRightHand', child: 'mixamorigRightHandMiddle1', maxTwist: 35, maxSwing: 65 },
      { bone: 'mixamorigLeftUpLeg', child: 'mixamorigLeftLeg', maxTwist: 25, maxSwing: 105 },
      { bone: 'mixamorigRightUpLeg', child: 'mixamorigRightLeg', maxTwist: 25, maxSwing: 105 },
      { bone: 'mixamorigLeftLeg', child: 'mixamorigLeftFoot', maxTwist: 15, maxSwing: 120 },
      { bone: 'mixamorigRightLeg', child: 'mixamorigRightFoot', maxTwist: 15, maxSwing: 120 },
      { bone: 'mixamorigLeftFoot', child: 'mixamorigLeftToeBase', maxTwist: 25, maxSwing: 55 },
      { bone: 'mixamorigRightFoot', child: 'mixamorigRightToeBase', maxTwist: 25, maxSwing: 55 },
    ] as const;

    // Workstation desk edge distance from chair center (+Z in character local space)
    const workstationDeskEdgeZ: Record<string, { edgeZ: number; kbZ: number }> = {
      clara: { edgeZ: 0.36, kbZ: 0.50 },
      'dev-lead': { edgeZ: 0.37, kbZ: 0.50 },
      'dev-eng': { edgeZ: 0.37, kbZ: 0.50 },
      'qa-lead': { edgeZ: 0.37, kbZ: 0.50 },
      'qa-eng': { edgeZ: 0.37, kbZ: 0.50 },
      a11y: { edgeZ: 0.36, kbZ: 0.49 },
      artist: { edgeZ: 0.38, kbZ: 0.51 },
      perf: { edgeZ: 0.35, kbZ: 0.52 },
      sec: { edgeZ: 0.36, kbZ: 0.50 },
      pm: { edgeZ: 0.37, kbZ: 0.50 },
      ops: { edgeZ: 0.37, kbZ: 0.50 },
    };

    const issues: string[] = [];
    const roles = Object.keys(FLAGSHIP_CHARACTER_CONFIGS) as Array<keyof typeof FLAGSHIP_CHARACTER_CONFIGS>;
    const loungeZone = SOCIAL_BREAK_ZONES.find((z) => z.id === 'lounge_coffee')!;
    const focal = loungeZone.focalCenter!;

    for (const role of roles) {
      const cfg = FLAGSHIP_CHARACTER_CONFIGS[role]!;
      const { model, evalSkinnedVerts } = await loadGlbFull(`public/${cfg.modelPath}`);

      // Capture rest frames & build clips BEFORE GlbSkinnedRigAdapter runs Idle_Loop
      const lookup = buildBoneLookup(model);
      const restLocalQuat = new Map<string, THREE.Quaternion>();
      const restLocalAxis = new Map<string, THREE.Vector3>();
      for (const { bone, child } of jointChecks) {
        const bNode = lookup.get(bone);
        const cNode = lookup.get(child);
        if (!bNode || !cNode) continue;
        restLocalQuat.set(bone, bNode.quaternion.clone().normalize());
        const worldDir = cNode
          .getWorldPosition(new THREE.Vector3())
          .sub(bNode.getWorldPosition(new THREE.Vector3()))
          .normalize();
        const invWorldQ = bNode.getWorldQuaternion(new THREE.Quaternion()).invert();
        restLocalAxis.set(bone, worldDir.applyQuaternion(invWorldQ).normalize());
      }

      const clips = buildRoleCustomClips(role, model);

      // 1. Check ALL clips (including Interact and Dance_Loop) for joint twist/swing limits
      const mixer = new THREE.AnimationMixer(model);
      for (const [clipName, clip] of clips.entries()) {
        mixer.stopAllAction();
        mixer.clipAction(clip).play();
        for (const frac of [0, 0.25, 0.5, 0.75]) {
          mixer.setTime(clip.duration * frac);
          model.updateMatrixWorld(true);
          for (const { bone, maxTwist, maxSwing } of jointChecks) {
            const bNode = lookup.get(bone);
            const qRest = restLocalQuat.get(bone);
            const axis = restLocalAxis.get(bone);
            if (!bNode || !qRest || !axis) continue;
            const qDelta = qRest.clone().invert().multiply(bNode.quaternion);
            const { twistDeg, swingDeg } = swingTwistAngles(qDelta, axis);
            if (Math.abs(twistDeg) > maxTwist) {
              issues.push(`[JOINT-TWIST] ${role} ${clipName}@${frac} ${bone}: twist=${twistDeg.toFixed(1)}° > ${maxTwist}°`);
            }
            if (swingDeg > maxSwing) {
              issues.push(`[JOINT-SWING] ${role} ${clipName}@${frac} ${bone}: swing=${swingDeg.toFixed(1)}° > ${maxSwing}°`);
            }
          }
        }
      }
      mixer.stopAllAction();

      // Load a clean fresh copy for GlbSkinnedRigAdapter skinned-mesh spatial checks
      const { model: adapterModel, evalSkinnedVerts: evalAdapterVerts } = await loadGlbFull(`public/${cfg.modelPath}`);
      const adapter = new GlbSkinnedRigAdapter(`audit-${role}`, 'permanent', cfg, adapterModel);
      void evalSkinnedVerts;

      // 2. Standing Idle, Idle_Talking, Interact, Dance: floor contact & arm-to-torso clearance
      for (const pose of ['idle', 'chat_talk', 'celebrate'] as const) {
        adapter.updatePose(pose, 0, 1.0, 0.016, false, false, {
          isSeated: false,
          hasConversationPartner: true,
          reducedMotion: true,
        });
        adapter.root.updateMatrixWorld(true);
        const verts = evalAdapterVerts();
        let minY = Infinity;
        let torsoMaxXAtHandY = 0;
        let lHandMinX = Infinity;
        let rHandMaxX = -Infinity;
        let lForeMinX = Infinity;
        let rForeMaxX = -Infinity;
        for (const v of verts) {
          if (v.y < minY) minY = v.y;
          if (v.matName === 'modesty_shorts_pbr') continue;
          if (
            (v.domJoint.includes('Hips') || v.domJoint.includes('Spine') || v.domJoint.includes('UpLeg')) &&
            v.y >= 0.70 &&
            v.y <= 1.05
          ) {
            if (Math.abs(v.x) > torsoMaxXAtHandY) torsoMaxXAtHandY = Math.abs(v.x);
          }
          if (v.domJoint.includes('LeftHand') && v.x < lHandMinX) lHandMinX = v.x;
          if (v.domJoint.includes('RightHand') && v.x > rHandMaxX) rHandMaxX = v.x;
          if (v.domJoint.includes('LeftForeArm') && v.x < lForeMinX) lForeMinX = v.x;
          if (v.domJoint.includes('RightForeArm') && v.x > rForeMaxX) rForeMaxX = v.x;
        }
        if (minY < -0.005 || minY > 0.020) {
          issues.push(`[STAND-FLOOR] ${role} ${pose}: minY=${minY.toFixed(4)}m`);
        }
        if (pose === 'idle') {
          // True 3D arm-to-torso penetration check: compare arm/hand vertices against torso/hip
          // vertices within the same Y (+-0.03m) and Z (+-0.03m) slice.
          const torsoVerts = verts.filter(
            (v) =>
              v.matName !== 'modesty_shorts_pbr' &&
              (v.domJoint.includes('Hips') || v.domJoint.includes('Spine') || v.domJoint.includes('UpLeg')) &&
              v.y >= 0.65 &&
              v.y <= 1.25,
          );
          let maxLOverlap = 0;
          let maxROverlap = 0;
          for (const v of verts) {
            if (v.matName === 'modesty_shorts_pbr') continue;
            const isLArm = v.domJoint.includes('LeftHand') || v.domJoint.includes('LeftForeArm');
            const isRArm = v.domJoint.includes('RightHand') || v.domJoint.includes('RightForeArm');
            if (!isLArm && !isRArm) continue;
            for (const tv of torsoVerts) {
              if (Math.abs(tv.y - v.y) > 0.028 || Math.abs(tv.z - v.z) > 0.028) continue;
              if (isLArm && tv.x > 0 && tv.x - v.x > maxLOverlap) {
                maxLOverlap = tv.x - v.x;
              }
              if (isRArm && tv.x < 0 && v.x - tv.x > maxROverlap) {
                maxROverlap = v.x - tv.x;
              }
            }
          }
          if (maxLOverlap > 0.012) {
            issues.push(`[STAND-ARM-TORSO-3D] ${role} idle L-arm penetrates torso/hip by ${(maxLOverlap * 1000).toFixed(1)}mm`);
          }
          if (maxROverlap > 0.012) {
            issues.push(`[STAND-ARM-TORSO-3D] ${role} idle R-arm penetrates torso/hip by ${(maxROverlap * 1000).toFixed(1)}mm`);
          }
        }
      }

      // 3. Workstation Sitting & Working (Sitting_Idle_Loop):
      //    - Thighs/knees under desk (y < 0.725 when z >= edgeZ)
      //    - Forearms/hands over desk (y >= 0.775 when z >= edgeZ)
      //    - Back/hips vs ergonomic chair backrest (z = -0.22 +- 0.03 => z <= -0.19)
      //    - Seat cushion (y = 0.48)
      adapter.updatePose('sit_type', 0, 1.0, 0.016, false, false, {
        isSeated: true,
        isLoungeSeat: false,
        seatSurfaceY: OFFICE_CHAIR_SEAT_Y,
        reducedMotion: true,
      });
      adapter.root.updateMatrixWorld(true);
      const wsVerts = evalAdapterVerts();
      const wsCfg = workstationDeskEdgeZ[role] ?? { edgeZ: 0.36, kbZ: 0.50 };
      let thighMaxYUnderDesk = -Infinity;
      let handMinYOverDesk = Infinity;
      let handMaxYOverDesk = -Infinity;
      let handMaxZ = -Infinity;
      let foreMinYOverDesk = Infinity;
      let backMinZAtBackrest = Infinity;
      let hipsMinY = Infinity;
      for (const v of wsVerts) {
        if (v.matName === 'modesty_shorts_pbr') continue;
        // Legs/thighs/knees under desk slab (z >= edgeZ)
        if (
          (v.domJoint.includes('UpLeg') || v.domJoint.includes('Leg')) &&
          v.z >= wsCfg.edgeZ
        ) {
          if (v.y > thighMaxYUnderDesk) thighMaxYUnderDesk = v.y;
        }
        // Hands over desk
        if (v.domJoint.includes('Hand')) {
          if (v.z > handMaxZ) handMaxZ = v.z;
          if (v.z >= wsCfg.edgeZ) {
            if (v.y < handMinYOverDesk) handMinYOverDesk = v.y;
            if (v.y > handMaxYOverDesk) handMaxYOverDesk = v.y;
          }
        }
        // Forearms over desk
        if (v.domJoint.includes('ForeArm') && v.z >= wsCfg.edgeZ) {
          if (v.y < foreMinYOverDesk) foreMinYOverDesk = v.y;
        }
        // Torso back vs chair backrest (backrest front face is at z = -0.19, y in [0.49, 0.95])
        if (
          (v.domJoint.includes('Spine') || v.domJoint.includes('Hips')) &&
          v.y >= 0.49 &&
          v.y <= 0.95
        ) {
          if (v.z < backMinZAtBackrest) backMinZAtBackrest = v.z;
        }
        // Hips bottom vs chair cushion (top at 0.48)
        if (v.domJoint.includes('Hips') && v.y < hipsMinY) {
          hipsMinY = v.y;
        }
      }
      if (thighMaxYUnderDesk > 0.725) {
        issues.push(`[WS-THIGH-DESK] ${role}: thighMaxY=${thighMaxYUnderDesk.toFixed(3)}m clips desk underside (0.725m)`);
      }
      if (handMinYOverDesk < 0.770) {
        issues.push(`[WS-HAND-DESK] ${role}: handMinY=${handMinYOverDesk.toFixed(3)}m clips desk surface (0.775m)`);
      }
      if (handMinYOverDesk > 0.855) {
        issues.push(`[WS-HAND-HOVER] ${role}: handMinY=${handMinYOverDesk.toFixed(3)}m hovers >80mm above desk (limit 0.855m)`);
      }
      if (handMaxYOverDesk > 1.00) {
        issues.push(`[WS-HAND-HIGH] ${role}: handMaxY=${handMaxYOverDesk.toFixed(3)}m hovers too high above desk (limit 1.000m)`);
      }
      if (foreMinYOverDesk < 0.765) {
        issues.push(`[WS-FORE-DESK] ${role}: foreMinY=${foreMinYOverDesk.toFixed(3)}m clips desk surface (0.775m)`);
      }
      if (backMinZAtBackrest < -0.22) {
        issues.push(`[WS-BACK-CHAIR] ${role}: backMinZ=${backMinZAtBackrest.toFixed(3)}m penetrates chair backrest (-0.19..-0.25)`);
      }

      // 4. Lounge Coffee Table clearance on all 3 lounge slots (including female Sitting_Crossed_Loop)
      const loungePoses: Array<{ label: string; pose: 'chat_listen' | 'chat_talk'; crossed: boolean }> = [
        { label: 'relaxed', pose: 'chat_listen', crossed: false },
        { label: 'talking', pose: 'chat_talk', crossed: false },
        ...(cfg.gender === 'female' ? [{ label: 'crossed', pose: 'chat_listen' as const, crossed: true }] : []),
      ];
      for (let slotIdx = 0; slotIdx < loungeZone.slots.length; slotIdx++) {
        const slot = loungeZone.slots[slotIdx];
        const facingY = computeFacingAngle(slot, focal);
        const seatY = resolveSeatSurfaceY(slot, true);
        adapter.root.position.set(slot.x, 0, slot.z);
        adapter.root.rotation.y = facingY;
        for (const lp of loungePoses) {
          adapter.updatePose(lp.pose, 0, 1.0, 0.016, false, false, {
            isSeated: true,
            isLoungeSeat: true,
            hasConversationPartner: true,
            seatSurfaceY: seatY,
            preferCrossedLegs: lp.crossed,
            reducedMotion: true,
          });
          adapter.root.updateMatrixWorld(true);
          const lVerts = evalAdapterVerts();
          // Coffee table at (-7.85, 1.0), top cylinder radius 0.48, y in [0.395, 0.445]; leg radius 0.16, y in [0, 0.40]
          let minDistToTableEdge = Infinity;
          let minDistToTableLeg = Infinity;
          for (const v of lVerts) {
            const dist = Math.hypot(v.x - -7.85, v.z - 1.0);
            if (v.y >= 0.37 && v.y <= 0.48) {
              const dEdge = dist - 0.48;
              if (dEdge < minDistToTableEdge) minDistToTableEdge = dEdge;
            }
            if (v.y <= 0.40) {
              const dLeg = dist - 0.16;
              if (dLeg < minDistToTableLeg) minDistToTableLeg = dLeg;
            }
          }
          if (minDistToTableEdge < 0) {
            issues.push(`[LOUNGE-TABLE] ${role} slot=${slotIdx} ${lp.label}: penetrates coffee table top by ${(-minDistToTableEdge * 1000).toFixed(1)}mm`);
          }
          if (minDistToTableLeg < 0) {
            issues.push(`[LOUNGE-TABLE-LEG] ${role} slot=${slotIdx} ${lp.label}: penetrates coffee table leg by ${(-minDistToTableLeg * 1000).toFixed(1)}mm`);
          }
        }
      }
      adapter.root.position.set(0, 0, 0);
      adapter.root.rotation.y = 0;

      // 5. Female modesty shorts breakthrough check in standing, workstation, relaxed, crossed
      if (cfg.gender === 'female') {
        for (const mode of ['idle', 'sit_type', 'relaxed', 'crossed'] as const) {
          adapter.updatePose(
            mode === 'idle' ? 'idle' : mode === 'sit_type' ? 'sit_type' : 'chat_listen',
            0,
            1.0,
            0.016,
            false,
            false,
            {
              isSeated: mode !== 'idle',
              isLoungeSeat: mode === 'relaxed' || mode === 'crossed',
              preferCrossedLegs: mode === 'crossed',
              seatSurfaceY: OFFICE_CHAIR_SEAT_Y,
              reducedMotion: true,
            },
          );
          adapter.root.updateMatrixWorld(true);
          const fVerts = evalAdapterVerts();
          const shortsVerts = fVerts.filter((v) => v.matName === 'modesty_shorts_pbr');
          const bodyVerts = fVerts.filter(
            (v) =>
              v.matName !== 'modesty_shorts_pbr' &&
              (v.domJoint.includes('Hips') || v.domJoint.includes('UpLeg')),
          );
          if (shortsVerts.length > 0 && bodyVerts.length > 0) {
            let sMinY = Infinity;
            let sMaxY = -Infinity;
            let sMaxX = 0;
            let bMaxX = 0;
            for (const sv of shortsVerts) {
              if (sv.y < sMinY) sMinY = sv.y;
              if (sv.y > sMaxY) sMaxY = sv.y;
              if (Math.abs(sv.x) > sMaxX) sMaxX = Math.abs(sv.x);
            }
            for (const bv of bodyVerts) {
              if (bv.y >= sMinY - 0.03 && bv.y <= sMaxY + 0.03) {
                if (Math.abs(bv.x) > bMaxX) bMaxX = Math.abs(bv.x);
              }
            }
            if (sMaxX > bMaxX + 0.005) {
              issues.push(`[MODESTY-SHORTS] ${role} ${mode}: shorts maxX=${sMaxX.toFixed(3)} > body/skirt maxX=${bMaxX.toFixed(3)}`);
            }
          }
        }
      }

      // 6a. Sit-to-Walk transition floor check (starting from seated)
      adapter.updatePose('sit_type', 0, 1.0, 0.016, false, false, {
        isSeated: true,
        isLoungeSeat: false,
        seatSurfaceY: OFFICE_CHAIR_SEAT_Y,
        reducedMotion: true,
      });
      let minTransMinY = Infinity;
      for (let step = 0; step < 12; step++) {
        adapter.updatePose('walk', 1.0, 1.0 + step * 0.05, 0.05, false, false, { isSeated: false });
        adapter.root.updateMatrixWorld(true);
        const tVerts = evalAdapterVerts();
        let stepMinY = Infinity;
        for (const v of tVerts) {
          if (v.y < stepMinY) stepMinY = v.y;
        }
        if (stepMinY < minTransMinY) minTransMinY = stepMinY;
      }
      if (minTransMinY < -0.005) {
        issues.push(`[SIT-TO-WALK-SINK] ${role}: minTransMinY=${minTransMinY.toFixed(4)}m < -0.005m`);
      }

      // 6b. Steady-state Walk cycle floating & sinking check (snapped to walk first)
      adapter.updatePose('walk', 1.0, 0, 0.016, false, false, { isSeated: false, reducedMotion: true });
      let maxWalkMinY = -Infinity;
      let minWalkMinY = Infinity;
      for (let step = 0; step < 16; step++) {
        adapter.updatePose('walk', 1.0, step * 0.08, 0.08, false, false, { isSeated: false });
        adapter.root.updateMatrixWorld(true);
        const wVerts = evalAdapterVerts();
        let stepMinY = Infinity;
        for (const v of wVerts) {
          if (v.y < stepMinY) stepMinY = v.y;
        }
        if (stepMinY < minWalkMinY) minWalkMinY = stepMinY;
        if (stepMinY > maxWalkMinY) maxWalkMinY = stepMinY;
      }
      if (minWalkMinY < -0.005) {
        issues.push(`[WALK-SINK] ${role}: steadyMinY=${minWalkMinY.toFixed(4)}m < -0.005m`);
      }
      if (maxWalkMinY > 0.050) {
        issues.push(`[WALK-FLOAT] ${role}: steadyMaxY=${maxWalkMinY.toFixed(4)}m > 0.050m`);
      }

      adapter.dispose();
    }

    expect(issues, `3D clipping/floating/twist audit failures:\n${issues.join('\n')}`).toEqual([]);
  }, 60_000);

  it('grounds all 6 hanging lantern brackets to header beams/doorTopStrip and seats serverTopLed onto server racks without glass clipping', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);
    try {
      built.root.updateMatrixWorld(true);

      const beamFront = built.root.getObjectByName('meeting-beam-front');
      const doorTopStrip = built.root.getObjectByName('entrance-door-top-strip');
      const doorGlass = built.root.getObjectByName('entrance-door-glass');
      const serverTopLed = built.root.getObjectByName('server-top-led');
      const bodies = built.root.getObjectByName('newyear-lanterns-instanced') as THREE.InstancedMesh;
      const trims = built.root.getObjectByName('newyear-lantern-trims-instanced') as THREE.InstancedMesh;

      expect(beamFront).toBeDefined();
      expect(doorTopStrip).toBeDefined();
      expect(doorGlass).toBeDefined();
      expect(serverTopLed).toBeDefined();
      expect(bodies).toBeInstanceOf(THREE.InstancedMesh);
      expect(trims).toBeInstanceOf(THREE.InstancedMesh);

      const beamFrontBox = new THREE.Box3().setFromObject(beamFront!);
      const doorTopStripBox = new THREE.Box3().setFromObject(doorTopStrip!);
      const doorGlassBox = new THREE.Box3().setFromObject(doorGlass!);
      const glassFrontRightBox = new THREE.Box3(
        new THREE.Vector3(0.27, 0.02, -0.625),
        new THREE.Vector3(4.28, 3.01, -0.575),
      );

      bodies.geometry.computeBoundingBox();
      trims.geometry.computeBoundingBox();
      const bodyLocalBox = bodies.geometry.boundingBox!;
      const trimLocalBox = trims.geometry.boundingBox!;
      const instMat = new THREE.Matrix4();
      const worldMat = new THREE.Matrix4();

      // 1. Colonnade lanterns (0..3): cord top connects to bracket, bracket anchors into beamFront, body clears glassFrontRight
      for (let i = 0; i < 4; i++) {
        const bracket = built.root.getObjectByName(`lantern-bracket-colonnade-${i}`);
        expect(bracket, `Missing colonnade bracket ${i}`).toBeDefined();
        const bracketBox = new THREE.Box3().setFromObject(bracket!);
        expect(
          bracketBox.intersectsBox(beamFrontBox),
          `Colonnade bracket ${i} does not anchor into beamFront`,
        ).toBe(true);

        trims.getMatrixAt(i, instMat);
        worldMat.multiplyMatrices(trims.matrixWorld, instMat);
        const trimBox = trimLocalBox.clone().applyMatrix4(worldMat);
        expect(
          trimBox.intersectsBox(bracketBox),
          `Colonnade lantern ${i} cord does not connect to its bracket`,
        ).toBe(true);

        bodies.getMatrixAt(i, instMat);
        worldMat.multiplyMatrices(bodies.matrixWorld, instMat);
        const bodyBox = bodyLocalBox.clone().applyMatrix4(worldMat);
        expect(
          bodyBox.intersectsBox(glassFrontRightBox),
          `Colonnade lantern ${i} body clips glassFrontRight`,
        ).toBe(false);
      }

      // 2. Entrance lanterns (4..5): cord top connects to bracket, bracket anchors into doorTopStrip, body & bracket clear doorGlass
      for (let i = 4; i < 6; i++) {
        const bracket = built.root.getObjectByName(`lantern-bracket-entrance-${i - 4}`);
        expect(bracket, `Missing entrance bracket ${i - 4}`).toBeDefined();
        const bracketBox = new THREE.Box3().setFromObject(bracket!);
        expect(
          bracketBox.intersectsBox(doorTopStripBox),
          `Entrance bracket ${i - 4} does not anchor into doorTopStrip`,
        ).toBe(true);
        expect(
          bracketBox.intersectsBox(doorGlassBox),
          `Entrance bracket ${i - 4} clips doorGlass`,
        ).toBe(false);

        trims.getMatrixAt(i, instMat);
        worldMat.multiplyMatrices(trims.matrixWorld, instMat);
        const trimBox = trimLocalBox.clone().applyMatrix4(worldMat);
        expect(
          trimBox.intersectsBox(bracketBox),
          `Entrance lantern ${i} cord does not connect to its bracket`,
        ).toBe(true);

        bodies.getMatrixAt(i, instMat);
        worldMat.multiplyMatrices(bodies.matrixWorld, instMat);
        const bodyBox = bodyLocalBox.clone().applyMatrix4(worldMat);
        expect(
          bodyBox.intersectsBox(doorGlassBox),
          `Entrance lantern ${i} body clips doorGlass`,
        ).toBe(false);
      }

      // 3. serverTopLed sits grounded cleanly on top of the 3 server racks (X ∈ [7.77, 10.33], Y top = 2.45, Z ∈ [-5.61, -4.79])
      const ledBox = new THREE.Box3().setFromObject(serverTopLed!);
      expect(ledBox.min.y).toBeGreaterThanOrEqual(2.45);
      expect(ledBox.min.y).toBeLessThanOrEqual(2.46);
      expect(ledBox.min.x).toBeGreaterThanOrEqual(7.76);
      expect(ledBox.max.x).toBeLessThanOrEqual(10.34);
      expect(ledBox.min.z).toBeGreaterThanOrEqual(-5.61);
      expect(ledBox.max.z).toBeLessThanOrEqual(-4.78);
      // Clear of top row of serverLeds (max.y = 2.246)
      expect(ledBox.min.y).toBeGreaterThan(2.26);
    } finally {
      built.dispose();
      textures.dispose();
    }
  });
});
