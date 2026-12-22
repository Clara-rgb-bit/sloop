import * as THREE from 'three';
import type { HumanPosture, HumanRoleKey } from '../HumanCharacter3D';

export interface ArticulatedHumanRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  selectionRing: THREE.Mesh;
  syncPulseRing: THREE.Mesh | null;
  headHeight: number;
}

interface CharacterStyleSpec {
  skin: number;
  hair: number;
  top: number;
  accentTop?: number;
  bottom: number;
  shoes: number;
  hairStyle:
    | 'wavy-long'
    | 'short-parted'
    | 'ponytail'
    | 'curly'
    | 'bob'
    | 'cap'
    | 'hardhat';
  isSkirt?: boolean;
  hasGlasses?: boolean;
  hasHeadset?: boolean;
  hasScarf?: boolean;
  prop?: 'tablet' | 'clipboard' | 'magnifier' | 'none';
  ringColor: number;
}

const CHARACTER_STYLES: Record<HumanRoleKey, CharacterStyleSpec> = {
  clara: {
    skin: 0xf1c7ad,
    hair: 0x6b3e26,
    top: 0xf1f5f9,
    bottom: 0x1e2d45,
    shoes: 0x1e2430,
    hairStyle: 'wavy-long',
    isSkirt: true,
    prop: 'tablet',
    ringColor: 0x22d3ee,
  },
  pm: {
    skin: 0xefc3a8,
    hair: 0x1e2430,
    top: 0x243b5e,
    accentTop: 0xf1f5f9,
    bottom: 0x1d2432,
    shoes: 0xe2e8f0,
    hairStyle: 'short-parted',
    prop: 'tablet',
    ringColor: 0xa78bfa,
  },
  'dev-lead': {
    skin: 0xe6b89c,
    hair: 0x1a1e28,
    top: 0x2a3950,
    bottom: 0x1c212c,
    shoes: 0x1f2937,
    hairStyle: 'short-parted',
    hasGlasses: true,
    hasHeadset: true,
    prop: 'none',
    ringColor: 0x22d3ee,
  },
  'dev-eng': {
    skin: 0xf2cab2,
    hair: 0x2d2420,
    top: 0x64748b,
    bottom: 0x273040,
    shoes: 0xe2e8f0,
    hairStyle: 'ponytail',
    prop: 'none',
    ringColor: 0x38bdf8,
  },
  'qa-lead': {
    skin: 0xe8bc9f,
    hair: 0x23201e,
    top: 0x2c4263,
    accentTop: 0xf1f5f9,
    bottom: 0x232936,
    shoes: 0x334155,
    hairStyle: 'hardhat',
    prop: 'clipboard',
    ringColor: 0x34d399,
  },
  'qa-eng': {
    skin: 0xe6b99e,
    hair: 0x1d1e24,
    top: 0x333b48,
    bottom: 0x1f2530,
    shoes: 0x262c36,
    hairStyle: 'short-parted',
    hasGlasses: true,
    prop: 'magnifier',
    ringColor: 0x34d399,
  },
  ops: {
    skin: 0xe4b69b,
    hair: 0x1c1f26,
    top: 0x475569,
    bottom: 0x1e2430,
    shoes: 0x181c24,
    hairStyle: 'short-parted',
    hasHeadset: true,
    prop: 'none',
    ringColor: 0xf59e0b,
  },
  a11y: {
    skin: 0xedc0a4,
    hair: 0x2f221b,
    top: 0x1d6b75,
    bottom: 0x1f2937,
    shoes: 0x2b3340,
    hairStyle: 'curly',
    hasGlasses: true,
    hasScarf: true,
    prop: 'none',
    ringColor: 0x34d399,
  },
  perf: {
    skin: 0xf0c6ac,
    hair: 0x1d1e26,
    top: 0x262d3a,
    bottom: 0x64748b,
    shoes: 0xe2e8f0,
    hairStyle: 'bob',
    prop: 'none',
    ringColor: 0x22d3ee,
  },
  sec: {
    skin: 0xe5b79c,
    hair: 0x181b22,
    top: 0x1b2942,
    accentTop: 0x38bdf8,
    bottom: 0x151e30,
    shoes: 0x0f141e,
    hairStyle: 'cap',
    prop: 'none',
    ringColor: 0xa78bfa,
  },
};

function makeMat(
  color: number,
  roughness = 0.68,
  metalness = 0.05,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

export function buildHumanCharacter(
  role: HumanRoleKey,
  characterId: string,
  kind: 'loop' | 'temp' | 'ambient',
): ArticulatedHumanRig {
  const spec = CHARACTER_STYLES[role];
  const root = new THREE.Group();
  root.name = `character-${characterId}`;
  root.userData = { characterId, role, kind };

  const skinMat = makeMat(spec.skin, 0.56, 0.02);
  const hairMat = makeMat(spec.hair, 0.72, 0.08);
  const topMat = makeMat(spec.top, 0.72, 0.06);
  const bottomMat = makeMat(spec.bottom, 0.78, 0.05);
  const shoeMat = makeMat(spec.shoes, 0.52, 0.14);
  const darkDetailMat = makeMat(0x11151d, 0.35, 0.5);

  // Invisible generous hit cylinder for effortless 3D raycast clicking
  const hitMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 1.85, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitMesh.position.y = 0.92;
  hitMesh.userData = { characterId, role, kind, isCharacterHit: true };
  root.add(hitMesh);

  // Selection highlight ring on floor
  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.48, 28),
    new THREE.MeshBasicMaterial({
      color: spec.ringColor,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    }),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.025;
  root.add(selectionRing);

  // Clara pulsing sync ring
  let syncPulseRing: THREE.Mesh | null = null;
  if (role === 'clara') {
    syncPulseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.58, 32),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
      }),
    );
    syncPulseRing.rotation.x = -Math.PI / 2;
    syncPulseRing.position.y = 0.03;
    root.add(syncPulseRing);
  }

  // =========================================================================
  // HIERARCHICAL SKELETAL RIG (hips -> torso/head/arms & hips -> legs)
  // =========================================================================
  const hips = new THREE.Group();
  hips.position.y = 0.88;
  root.add(hips);

  // Pelvis / skirt base
  if (spec.isSkirt) {
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.21, 0.38, 14),
      bottomMat,
    );
    skirt.position.y = -0.14;
    skirt.castShadow = true;
    hips.add(skirt);
  } else {
    const pelvis = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.135, 0.1, 6, 12),
      bottomMat,
    );
    pelvis.rotation.z = Math.PI / 2;
    pelvis.position.y = -0.02;
    pelvis.castShadow = true;
    hips.add(pelvis);
  }

  // Torso
  const torso = new THREE.Group();
  torso.position.y = 0.05;
  hips.add(torso);

  const chest = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.165, 0.26, 8, 14),
    topMat,
  );
  chest.scale.set(1.12, 1.0, 0.78);
  chest.position.y = 0.24;
  chest.castShadow = true;
  torso.add(chest);

  // Inner shirt / security badge accent on chest front
  if (spec.accentTop) {
    const placket = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.34, 0.04),
      makeMat(spec.accentTop, 0.6),
    );
    placket.position.set(0, 0.26, 0.13);
    torso.add(placket);
  }

  // Optional scarf (Accessibility specialist)
  if (spec.hasScarf) {
    const scarf = new THREE.Mesh(
      new THREE.TorusGeometry(0.13, 0.045, 8, 18),
      makeMat(0x38bdf8, 0.8),
    );
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 0.47, 0.01);
    torso.add(scarf);
  }

  // Neck & Head
  const neck = new THREE.Group();
  neck.position.y = 0.48;
  torso.add(neck);

  const neckMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.065, 0.11, 10),
    skinMat,
  );
  neckMesh.position.y = 0.04;
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.position.y = 0.19;
  neck.add(head);

  const cranium = new THREE.Mesh(
    new THREE.SphereGeometry(0.145, 16, 14),
    skinMat,
  );
  cranium.scale.set(0.95, 1.06, 0.98);
  cranium.castShadow = true;
  head.add(cranium);

  // Subtle eyes so facing direction reads clearly
  const eyeMat = makeMat(0x111827, 0.2, 0.1);
  [-0.048, 0.048].forEach((ex) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), eyeMat);
    eye.position.set(ex, 0.015, 0.132);
    head.add(eye);
  });

  // Glasses
  if (spec.hasGlasses) {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.19, 0.048, 0.025),
      darkDetailMat,
    );
    frame.position.set(0, 0.02, 0.142);
    head.add(frame);
  }

  // Headset / Headphones
  if (spec.hasHeadset) {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.155, 0.016, 8, 16, Math.PI),
      darkDetailMat,
    );
    band.position.y = 0.03;
    head.add(band);
    [-0.15, 0.15].forEach((hx) => {
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, 0.032, 10),
        darkDetailMat,
      );
      cup.rotation.z = Math.PI / 2;
      cup.position.set(hx, 0.01, 0);
      head.add(cup);
    });
  }

  // Hairstyles / Hats
  if (spec.hairStyle === 'wavy-long') {
    const crown = new THREE.Mesh(
      new THREE.SphereGeometry(0.154, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.6),
      hairMat,
    );
    crown.position.y = 0.015;
    head.add(crown);
    const backHair = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.11, 0.24, 6, 10),
      hairMat,
    );
    backHair.position.set(0, -0.1, -0.075);
    backHair.castShadow = true;
    head.add(backHair);
  } else if (spec.hairStyle === 'ponytail') {
    const crown = new THREE.Mesh(
      new THREE.SphereGeometry(0.152, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat,
    );
    crown.position.y = 0.015;
    head.add(crown);
    const tail = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055, 0.18, 6, 8),
      hairMat,
    );
    tail.position.set(0, -0.05, -0.17);
    tail.rotation.x = 0.35;
    head.add(tail);
  } else if (spec.hairStyle === 'curly') {
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 10, 8),
        hairMat,
      );
      puff.position.set(
        Math.cos(angle) * 0.08,
        0.1 + (i % 2) * 0.03,
        Math.sin(angle) * 0.08 - 0.02,
      );
      head.add(puff);
    }
  } else if (spec.hairStyle === 'bob') {
    const bob = new THREE.Mesh(
      new THREE.SphereGeometry(0.158, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.72),
      hairMat,
    );
    bob.position.set(0, 0.01, -0.02);
    head.add(bob);
  } else if (spec.hairStyle === 'hardhat') {
    const hatMat = makeMat(0xfacc15, 0.32, 0.12);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      hatMat,
    );
    dome.position.y = 0.04;
    dome.castShadow = true;
    head.add(dome);
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.195, 0.195, 0.022, 16),
      hatMat,
    );
    brim.position.set(0, 0.045, 0.02);
    head.add(brim);
  } else if (spec.hairStyle === 'cap') {
    const capMat = makeMat(0x162238, 0.6, 0.1);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.155, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      capMat,
    );
    dome.position.y = 0.03;
    head.add(dome);
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.022, 0.12),
      capMat,
    );
    visor.position.set(0, 0.055, 0.15);
    head.add(visor);
  } else {
    const shortHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.152, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      hairMat,
    );
    shortHair.position.set(0, 0.018, -0.01);
    head.add(shortHair);
  }

  // Arms helper
  const buildArm = (
    side: -1 | 1,
    prop?: CharacterStyleSpec['prop'],
  ): { shoulder: THREE.Group; elbow: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.22, 0.42, 0);
    torso.add(shoulder);

    const upperArm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.052, 0.19, 6, 10),
      topMat,
    );
    upperArm.position.y = -0.12;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.25;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.044, 0.18, 6, 10),
      skinMat,
    );
    forearm.position.y = -0.11;
    forearm.castShadow = true;
    elbow.add(forearm);

    const hand = new THREE.Mesh(
      new THREE.SphereGeometry(0.044, 8, 8),
      skinMat,
    );
    hand.position.y = -0.23;
    elbow.add(hand);

    // Role props attached to right/left hand
    if (side === 1 && prop === 'tablet') {
      const tablet = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.28, 0.022),
        makeMat(0x1e293b, 0.3, 0.6),
      );
      tablet.position.set(-0.04, -0.25, 0.09);
      tablet.rotation.x = -0.55;
      elbow.add(tablet);
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.18, 0.24),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
      );
      glow.position.set(-0.04, -0.25, 0.104);
      glow.rotation.x = -0.55;
      elbow.add(glow);
    } else if (side === 1 && prop === 'clipboard') {
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.29, 0.02),
        makeMat(0x9a6b3d, 0.6),
      );
      board.position.set(-0.04, -0.25, 0.1);
      board.rotation.x = -0.5;
      elbow.add(board);
      const paper = new THREE.Mesh(
        new THREE.PlaneGeometry(0.18, 0.24),
        makeMat(0xf8fafc, 0.8),
      );
      paper.position.set(-0.04, -0.25, 0.112);
      paper.rotation.x = -0.5;
      elbow.add(paper);
    } else if (side === 1 && prop === 'magnifier') {
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.14, 8),
        darkDetailMat,
      );
      handle.position.set(0, -0.26, 0.06);
      handle.rotation.x = 0.8;
      elbow.add(handle);
      const lens = new THREE.Mesh(
        new THREE.TorusGeometry(0.065, 0.012, 8, 16),
        makeMat(0x38bdf8, 0.2, 0.6),
      );
      lens.position.set(0, -0.21, 0.15);
      elbow.add(lens);
    }

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1, spec.prop);

  // Legs helper
  const buildLeg = (side: -1 | 1): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.095, -0.05, 0);
    hips.add(hip);

    const thighMat = spec.isSkirt ? skinMat : bottomMat;
    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.066, 0.28, 6, 10),
      thighMat,
    );
    thigh.position.y = -0.19;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.39;
    hip.add(knee);

    const shin = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.054, 0.29, 6, 10),
      thighMat,
    );
    shin.position.y = -0.19;
    shin.castShadow = true;
    knee.add(shin);

    const shoe = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.08, 0.22),
      shoeMat,
    );
    shoe.position.set(0, -0.39, 0.05);
    shoe.castShadow = true;
    knee.add(shoe);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Propagate userData to all child meshes for accurate raycasting
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.userData = { ...obj.userData, characterId, role, kind };
    }
  });

  return {
    root,
    hips,
    torso,
    neck,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    selectionRing,
    syncPulseRing,
    headHeight: 1.78,
  };
}

/**
 * Updates skeletal joint rotations and hip height each frame for walking,
 * seated typing, presenting/gesturing, or standing idle animations.
 */
export function updateCharacterAnimation(
  rig: ArticulatedHumanRig,
  posture: HumanPosture,
  elapsedSec: number,
  phaseOffset: number,
  isSelected: boolean,
  isSyncPulsing: boolean,
): void {
  const t = elapsedSec + phaseOffset;

  // Selection ring feedback
  const ringMat = rig.selectionRing.material as THREE.MeshBasicMaterial;
  ringMat.opacity = isSelected ? 0.85 : 0.2;
  const ringScale = isSelected ? 1.15 + Math.sin(elapsedSec * 4) * 0.08 : 1.0;
  rig.selectionRing.scale.set(ringScale, ringScale, 1);

  // Clara sync pulse ring expansion
  if (rig.syncPulseRing) {
    const pulseMat = rig.syncPulseRing.material as THREE.MeshBasicMaterial;
    if (isSyncPulsing) {
      const cycle = (elapsedSec * 0.85) % 1;
      const s = 1.0 + cycle * 1.45;
      rig.syncPulseRing.scale.set(s, s, 1);
      pulseMat.opacity = (1 - cycle) * 0.72;
    } else {
      rig.syncPulseRing.scale.set(1, 1, 1);
      pulseMat.opacity = 0.25;
    }
  }

  if (posture === 'walking') {
    const stride = Math.sin(t * 7.2);
    const bob = Math.abs(Math.cos(t * 7.2)) * 0.045;
    rig.hips.position.y = 0.87 + bob;
    rig.torso.rotation.x = 0.06;
    rig.torso.rotation.y = stride * 0.08;
    rig.head.rotation.y = Math.sin(t * 1.6) * 0.08;

    // Alternating thigh & knee stride
    rig.leftHip.rotation.x = stride * 0.56;
    rig.leftKnee.rotation.x = Math.max(0, -stride * 0.72);
    rig.rightHip.rotation.x = -stride * 0.56;
    rig.rightKnee.rotation.x = Math.max(0, stride * 0.72);

    // Opposite arm swing
    rig.leftShoulder.rotation.x = -stride * 0.48;
    rig.leftElbow.rotation.x = -0.32 - Math.max(0, stride * 0.28);
    rig.rightShoulder.rotation.x = stride * 0.42;
    rig.rightElbow.rotation.x = -0.36 - Math.max(0, -stride * 0.25);
    return;
  }

  if (posture === 'seated') {
    // Seated properly on chair height (0.48) with 90-degree bent knees
    rig.hips.position.y = 0.54;
    rig.torso.rotation.x = 0.09 + Math.sin(t * 1.8) * 0.015;
    rig.torso.rotation.y = Math.sin(t * 0.9) * 0.04;
    rig.head.rotation.y = Math.sin(t * 1.3) * 0.14;
    rig.head.rotation.x = 0.08;

    rig.leftHip.rotation.x = -1.42;
    rig.leftKnee.rotation.x = 1.42;
    rig.rightHip.rotation.x = -1.42;
    rig.rightKnee.rotation.x = 1.42;

    // Forearms forward typing on keyboard
    const typeL = Math.sin(t * 11.5) * 0.06;
    const typeR = Math.cos(t * 12.2) * 0.06;
    rig.leftShoulder.rotation.x = -0.68;
    rig.leftElbow.rotation.x = -0.82 + typeL;
    rig.rightShoulder.rotation.x = -0.68;
    rig.rightElbow.rotation.x = -0.82 + typeR;
    return;
  }

  if (posture === 'gesturing') {
    rig.hips.position.y = 0.88 + Math.sin(t * 2.1) * 0.012;
    rig.torso.rotation.x = 0.02;
    rig.torso.rotation.y = Math.sin(t * 0.8) * 0.07;
    rig.head.rotation.y = Math.sin(t * 1.1) * 0.15;
    rig.head.rotation.x = -0.05;

    rig.leftHip.rotation.x = 0;
    rig.leftKnee.rotation.x = 0;
    rig.rightHip.rotation.x = 0;
    rig.rightKnee.rotation.x = 0;

    // Natural presenting / pointing gesture
    rig.leftShoulder.rotation.x = -0.35 + Math.sin(t * 1.8) * 0.1;
    rig.leftElbow.rotation.x = -0.58;
    rig.rightShoulder.rotation.x = -0.85 + Math.sin(t * 2.2) * 0.16;
    rig.rightElbow.rotation.x = -0.52 + Math.cos(t * 2.2) * 0.14;
    return;
  }

  // Standing idle with natural breathing & subtle head look-around
  rig.hips.position.y = 0.88 + Math.sin(t * 2.0) * 0.01;
  rig.torso.rotation.x = 0;
  rig.torso.rotation.y = Math.sin(t * 0.7) * 0.04;
  rig.head.rotation.y = Math.sin(t * 0.95) * 0.12;
  rig.head.rotation.x = 0;

  rig.leftHip.rotation.x = 0;
  rig.leftKnee.rotation.x = 0;
  rig.rightHip.rotation.x = 0;
  rig.rightKnee.rotation.x = 0;

  rig.leftShoulder.rotation.x = -0.08 + Math.sin(t * 1.6) * 0.03;
  rig.leftElbow.rotation.x = -0.18;
  rig.rightShoulder.rotation.x = -0.32 + Math.cos(t * 1.5) * 0.04;
  rig.rightElbow.rotation.x = -0.55;
}
