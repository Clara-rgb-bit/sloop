import { render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  buildArticulatedHuman,
  updateArticulatedHumanPose,
} from '../three/humanCharacterBuilder';
import {
  CAMERA_PRESETS,
  COLLABORATOR_STATIONS_3D,
  computeCorridorPath,
  PERMANENT_STATIONS_3D,
} from '../three/officeLayout';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { createOfficeScreenTextures } from '../three/screenTextures';
import { isWebGLAvailable } from '../three/webglSupport';

describe('Three.js 3D Virtual Office Scene & Articulated Human Rigs', () => {
  it('builds all 8 architectural studio zones with dynamic arcs and ambient updates', () => {
    const textures = createOfficeScreenTextures({
      stage: 'dev_dispatch',
      stageLabel: '研发派发',
      requirementId: 'SL-408',
      prNumber: 14,
      ciLabel: 'CI PASS',
      ciTone: 'emerald',
      tick: 0,
    });
    const built = buildOfficeScene(textures);
    expect(built.root.children.length).toBeGreaterThanOrEqual(8);

    // Dynamic handoff arc, Clara tether, and ambient animations update cleanly without throwing
    built.updateHandoffArc(
      new THREE.Vector3(-2, 1.4, -2),
      new THREE.Vector3(2, 1.4, 1),
      0x22d3ee,
    );
    built.updateClaraTether(
      new THREE.Vector3(0, 1.3, 0),
      new THREE.Vector3(3, 1.3, 2),
    );
    built.updateAmbient(1.5, true, true);

    built.dispose();
    textures.dispose();
  });

  it('builds all 10 articulated 3D human character rigs with hierarchical joints and animates postures', () => {
    const allRoles: HumanRoleKey[] = [
      'clara',
      'pm',
      'dev-lead',
      'dev-eng',
      'qa-lead',
      'qa-eng',
      'ops',
      'a11y',
      'perf',
      'sec',
    ];

    for (const role of allRoles) {
      const rig = buildArticulatedHuman(`id-${role}`, 'permanent', role);
      expect(rig.pelvis.parent).toBe(rig.root);
      expect(rig.spine.parent).toBe(rig.pelvis);
      expect(rig.leftElbow.parent).toBe(rig.leftShoulder);
      expect(rig.rightElbow.parent).toBe(rig.rightShoulder);
      expect(rig.leftKnee.parent).toBe(rig.leftHip);
      expect(rig.rightKnee.parent).toBe(rig.rightHip);

      // Walking posture drives smooth damped stride
      updateArticulatedHumanPose(rig, 'walk', 1.85, 0.5, 0.05, false, false);
      expect(Number.isFinite(rig.leftHip.rotation.x)).toBe(true);

      // Seated posture lowers pelvis cleanly and bends knees without inversion
      for (let i = 0; i < 12; i++) {
        updateArticulatedHumanPose(rig, 'sit_type', 0, i * 0.08, 0.05, true, false);
      }
      expect(rig.pelvis.position.y).toBeLessThan(0.6);
      expect(rig.leftHip.rotation.x).toBeLessThan(-1.2);
      expect(rig.leftKnee.rotation.x).toBeGreaterThan(1.2);

      // Present & patrol postures execute cleanly
      updateArticulatedHumanPose(rig, 'present_discuss', 0, 1.2, 0.05, false, role === 'clara');
      updateArticulatedHumanPose(rig, 'patrol', 0, 1.8, 0.05, false, role === 'clara');

      rig.dispose();
    }
  });

  it('routes corridor waypoints around obstacles and exposes all 4 camera presets', () => {
    const acrossConf = computeCorridorPath({ x: -3.0, z: -2.0 }, { x: 8.5, z: -2.5 });
    expect(acrossConf.length).toBeGreaterThan(1);
    expect(acrossConf[acrossConf.length - 1]).toEqual({ x: 8.5, z: -2.5 });

    expect(CAMERA_PRESETS).toHaveLength(4);
    expect(Object.keys(PERMANENT_STATIONS_3D)).toHaveLength(7);
    expect(Object.keys(COLLABORATOR_STATIONS_3D)).toHaveLength(3);
  });

  it('detects non-WebGL jsdom cleanly and renders graceful fallback without errors', () => {
    expect(isWebGLAvailable()).toBe(false);

    render(<App />);

    const stage = screen.getByTestId('virtual-office-stage');
    expect(stage).toHaveAttribute('data-render-mode', 'fallback2d');
    expect(stage).toHaveAttribute('data-renderer', 'svg-fallback');
  });
});
