import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  buildHumanCharacter,
  updateCharacterAnimation,
} from '../components/office3d/buildHumanCharacter';
import { buildOfficeScene } from '../components/office3d/buildOfficeScene';
import {
  buildCorridorWaypoints,
  CAMERA_CONSTRAINTS,
  PERMANENT_STAGE_POSES_3D,
  TEMP_COLLABORATOR_POSES_3D,
} from '../components/office3d/officeLayout';
import { isWebGLSupported } from '../components/office3d/ThreeOfficeCanvas';

describe('Three.js 3D Virtual Office Scene & Articulated Human Rigs', () => {
  it('builds all 8 architectural studio zones with dynamic arcs and conference sync ring', () => {
    const built = buildOfficeScene();
    const zoneNames = built.root.children.map((child) => child.name);

    expect(zoneNames).toContain('zone-floor-and-walls');
    expect(zoneNames).toContain('zone-lounge');
    expect(zoneNames).toContain('zone-command-wall');
    expect(zoneNames).toContain('zone-dev-qa-island');
    expect(zoneNames).toContain('zone-glass-conference');
    expect(zoneNames).toContain('zone-accessibility-station');
    expect(zoneNames).toContain('zone-performance-wall');
    expect(zoneNames).toContain('zone-server-and-security');

    // Dynamic elements update cleanly without throwing
    built.setConferenceActive(true);
    built.setHandoffArc({ x: -1, y: 1.4, z: -2 }, { x: 2, y: 1.4, z: 1 });
    expect(built.handoffLine.visible).toBe(true);
    built.setClaraTether({ x: 0, y: 1.4, z: 0 }, { x: 3, y: 1.4, z: 2 });
    expect(built.claraTetherLine.visible).toBe(true);
    built.updateDynamicElements(1.5, 3);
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
      const rig = buildHumanCharacter(role, `id-${role}`, 'loop');
      expect(rig.hips.parent).toBe(rig.root);
      expect(rig.torso.parent).toBe(rig.hips);
      expect(rig.head.parent).toBe(rig.neck);
      expect(rig.leftElbow.parent).toBe(rig.leftShoulder);
      expect(rig.rightElbow.parent).toBe(rig.rightShoulder);
      expect(rig.leftKnee.parent).toBe(rig.leftHip);
      expect(rig.rightKnee.parent).toBe(rig.rightHip);

      // Walking posture drives alternating leg stride
      updateCharacterAnimation(rig, 'walking', 0.5, 0, false, false);
      expect(rig.leftHip.rotation.x).toBeCloseTo(-rig.rightHip.rotation.x, 4);

      // Seated posture lowers hips and bends knees ~90 degrees
      updateCharacterAnimation(rig, 'seated', 0.5, 0, true, false);
      expect(rig.hips.position.y).toBeLessThan(0.6);
      expect(rig.leftHip.rotation.x).toBeLessThan(-1.2);
      expect(rig.leftKnee.rotation.x).toBeGreaterThan(1.2);

      // Gesturing & standing postures execute cleanly
      updateCharacterAnimation(rig, 'gesturing', 1.2, 0, false, role === 'clara');
      updateCharacterAnimation(rig, 'standing', 1.8, 0, false, role === 'clara');
    }
  });

  it('routes corridor waypoints around the conference room and keeps camera constraints safe', () => {
    const acrossConf = buildCorridorWaypoints(
      { x: -3.0, y: 0, z: -2.0 },
      { x: 8.5, y: 0, z: -2.5 },
    );
    expect(acrossConf.length).toBeGreaterThan(1);
    expect(acrossConf[acrossConf.length - 1]).toEqual({ x: 8.5, y: 0, z: -2.5 });

    // Camera never clips under floor or behind L-shaped back walls
    expect(CAMERA_CONSTRAINTS.minPolarAngle).toBeGreaterThan(0);
    expect(CAMERA_CONSTRAINTS.maxPolarAngle).toBeLessThan(Math.PI / 2);
    expect(Object.keys(PERMANENT_STAGE_POSES_3D)).toHaveLength(7);
    expect(Object.keys(TEMP_COLLABORATOR_POSES_3D)).toHaveLength(3);
  });

  it('detects non-WebGL jsdom cleanly, renders graceful fallback, and exposes the Reset Camera button', async () => {
    expect(isWebGLSupported()).toBe(false);

    const user = userEvent.setup();
    render(<App />);

    const stage = screen.getByTestId('virtual-office-stage');
    expect(stage).toHaveAttribute('data-render-mode', 'fallback2d');

    const resetBtn = screen.getByTestId('office-reset-camera-btn');
    expect(resetBtn).toHaveTextContent('复位视角');
    await user.click(resetBtn);
    expect(resetBtn).toBeInTheDocument();
  });
});
