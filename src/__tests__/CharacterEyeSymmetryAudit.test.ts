import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const ALL_11_CHARACTER_GLBS = [
  'clara.glb',
  'pm.glb',
  'dev-lead.glb',
  'qa-lead.glb',
  'artist.glb',
  'a11y.glb',
  'perf.glb',
  'receptionist.glb',
  'dev-eng.glb',
  'qa-eng.glb',
  'ops.glb',
] as const;

const EYE_UV_U_THRESHOLD = 895 / 1024;

describe('Post-Queue Pass 2 — 11-Character Bilateral Eye Symmetry & HD UV Audit', () => {
  it('enforces strict left/right eye symmetry, 100% mixamorigHead skinning, and equal HD UV texel area across all 11 real GLBs', async () => {
    const dracoSpecifier = 'draco3dgltf';
    const pathSpecifier = 'node:path';
    const [draco3d, pathMod] = (await Promise.all([
      import(/* @vite-ignore */ dracoSpecifier),
      import(/* @vite-ignore */ pathSpecifier),
    ])) as [
      { createDecoderModule(): Promise<unknown> },
      { resolve(...paths: string[]): string },
    ];

    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
      });

    const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';

    for (const file of ALL_11_CHARACTER_GLBS) {
      const doc = await io.read(pathMod.resolve(cwd, 'public/models/characters', file));
      const root = doc.getRoot();
      const extras = root.getExtras() as { pass2EyeOptimized?: boolean } | null;
      expect(extras?.pass2EyeOptimized, `${file} missing pass2EyeOptimized marker`).toBe(true);

      // Build scene transform hierarchy to evaluate bind-pose world positions
      const nodeMap = new Map<unknown, THREE.Object3D>();
      const makeObj = (n: ReturnType<typeof root.listNodes>[number]): THREE.Object3D => {
        const existing = nodeMap.get(n);
        if (existing) return existing;
        const o = new THREE.Object3D();
        o.name = n.getName();
        o.position.fromArray(n.getTranslation());
        o.quaternion.fromArray(n.getRotation());
        o.scale.fromArray(n.getScale());
        nodeMap.set(n, o);
        for (const c of n.listChildren()) o.add(makeObj(c));
        return o;
      };
      const scene = new THREE.Group();
      for (const s of root.listScenes()) {
        for (const n of s.listChildren()) scene.add(makeObj(n));
      }
      scene.updateMatrixWorld(true);

      const meshNode = root.listNodes().find((n) => n.getMesh())!;
      const meshWorld = nodeMap.get(meshNode)!.matrixWorld;
      const skin = meshNode.getSkin()!;
      const joints = skin.listJoints();
      const headIdx = joints.findIndex((j) => j.getName().replace(/:/g, '') === 'mixamorigHead');
      expect(headIdx, `${file} missing mixamorigHead joint`).toBeGreaterThanOrEqual(0);

      const prim = meshNode.getMesh()!.listPrimitives()[0];
      const pos = prim.getAttribute('POSITION')!;
      const uv = prim.getAttribute('TEXCOORD_0')!;
      const jnt = prim.getAttribute('JOINTS_0')!;
      const wgt = prim.getAttribute('WEIGHTS_0')!;
      const idx = prim.getIndices()!;

      const v = new THREE.Vector3();
      const uBuf: [number, number] = [0, 0];
      const jBuf: [number, number, number, number] = [0, 0, 0, 0];
      const wBuf: [number, number, number, number] = [0, 0, 0, 0];

      let leftCount = 0;
      let rightCount = 0;
      const leftSum = new THREE.Vector3();
      const rightSum = new THREE.Vector3();
      const eyeVertIndices = new Set<number>();

      for (let i = 0; i < pos.getCount(); i++) {
        uv.getElement(i, uBuf);
        if (uBuf[0] >= EYE_UV_U_THRESHOLD) {
          eyeVertIndices.add(i);
          v.fromArray(pos.getElement(i, [0, 0, 0])).applyMatrix4(meshWorld);
          jnt.getElement(i, jBuf);
          wgt.getElement(i, wBuf);

          // Every eye vertex must be skinned 100% to mixamorigHead
          expect(jBuf[0], `${file} eye vertex ${i} not bound to mixamorigHead`).toBe(headIdx);
          expect(wBuf[0], `${file} eye vertex ${i} head weight`).toBeCloseTo(1, 3);

          if (v.x > 0) {
            leftCount++;
            leftSum.add(v);
          } else {
            rightCount++;
            rightSum.add(v);
          }
        }
      }

      // Strict bilateral vertex count & centroid symmetry (< 0.5 mm tolerance)
      expect(leftCount, `${file} left eye vertex count`).toBeGreaterThanOrEqual(60);
      expect(rightCount, `${file} right eye must match left eye vertex count`).toBe(leftCount);

      const leftCenter = leftSum.divideScalar(leftCount);
      const rightCenter = rightSum.divideScalar(rightCount);

      expect(Math.abs(leftCenter.x + rightCenter.x), `${file} X bilateral symmetry`).toBeLessThan(0.0005);
      expect(Math.abs(leftCenter.y - rightCenter.y), `${file} Y bilateral symmetry`).toBeLessThan(0.0005);
      expect(Math.abs(leftCenter.z - rightCenter.z), `${file} Z bilateral symmetry`).toBeLessThan(0.0005);

      // Verify left & right eyes have identical, high-resolution UV texel areas (>= 10,000 px² each)
      let uvAreaL = 0;
      let uvAreaR = 0;
      const u0: [number, number] = [0, 0];
      const u1: [number, number] = [0, 0];
      const u2: [number, number] = [0, 0];
      const idxArr = idx.getArray()!;
      for (let t = 0; t < idxArr.length; t += 3) {
        const i0 = idxArr[t];
        const i1 = idxArr[t + 1];
        const i2 = idxArr[t + 2];
        if (!eyeVertIndices.has(i0) || !eyeVertIndices.has(i1) || !eyeVertIndices.has(i2)) continue;
        uv.getElement(i0, u0);
        uv.getElement(i1, u1);
        uv.getElement(i2, u2);
        const area =
          0.5 *
          Math.abs((u1[0] - u0[0]) * (u2[1] - u0[1]) - (u2[0] - u0[0]) * (u1[1] - u0[1])) *
          1024 *
          1024;
        v.fromArray(pos.getElement(i0, [0, 0, 0])).applyMatrix4(meshWorld);
        if (v.x > 0) uvAreaL += area;
        else uvAreaR += area;
      }

      expect(uvAreaL, `${file} left eye HD UV area (px^2)`).toBeGreaterThanOrEqual(10_000);
      expect(uvAreaR, `${file} right eye HD UV area (px^2)`).toBeGreaterThanOrEqual(10_000);
      const ratio = uvAreaL / Math.max(1, uvAreaR);
      expect(ratio, `${file} left/right eye UV area ratio`).toBeCloseTo(1.0, 2);
    }
  }, 25_000);
});
