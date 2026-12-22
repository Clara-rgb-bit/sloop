import * as THREE from 'three';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import type { CharacterPoseType } from './officeLayout';

/**
 * Strict physiological joint limits (radians) ensuring zero joint distortion,
 * inversion, detachment, or unnatural twisting.
 */
export const JOINT_LIMITS = {
  hipPitchMin: -1.55,
  hipPitchMax: 0.9,
  kneePitchMin: 0.0,
  kneePitchMax: 1.62,
  shoulderPitchMin: -1.45,
  shoulderPitchMax: 0.9,
  elbowPitchMin: -2.05,
  elbowPitchMax: 0.0,
  spinePitchMin: -0.22,
  spinePitchMax: 0.22,
} as const;

export function clampJoint(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

interface RoleAppearance {
  skinColor: number;
  hairColor: number;
  topColor: number;
  sleeveColor?: number;
  underShirtColor?: number;
  bottomColor: number;
  shoeColor: number;
  accentColor: number;
  heightScale: number;
  hairStyle: 'wavy_long' | 'short_neat' | 'bob' | 'curly' | 'ponytail' | 'cap' | 'hardhat';
  outfitLayer?: 'blazer' | 'hoodie' | 'vest' | 'blouse' | 'tactical' | 'sweater';
  prop: 'tablet' | 'headset' | 'clipboard' | 'scarf' | 'badge' | 'magnifier' | 'none';
  hasGlasses?: boolean;
  isSkirt?: boolean;
}

const ROLE_APPEARANCES: Record<HumanRoleKey, RoleAppearance> = {
  clara: {
    skinColor: 0xf1c6a8,
    hairColor: 0x6b4226,
    topColor: 0xf4f7fb, // Crisp white collared blouse
    bottomColor: 0x1a263a, // Tailored navy pencil skirt
    shoeColor: 0x111827,
    accentColor: 0x22d3ee,
    heightScale: 0.97,
    hairStyle: 'wavy_long',
    outfitLayer: 'blouse',
    prop: 'tablet',
    isSkirt: true,
  },
  pm: {
    skinColor: 0xecc0a0,
    hairColor: 0x1c1e26,
    topColor: 0x1d3b62, // Smart navy blazer
    underShirtColor: 0xf1f5f9, // Crisp white crew-neck tee
    bottomColor: 0x222a38,
    shoeColor: 0xe2e8f0,
    accentColor: 0x8b5cf6,
    heightScale: 1.02,
    hairStyle: 'short_neat',
    outfitLayer: 'blazer',
    prop: 'tablet',
  },
  'dev-lead': {
    skinColor: 0xe8b996,
    hairColor: 0x181a20,
    topColor: 0x1d354f, // Tech zip hoodie
    underShirtColor: 0x334155,
    bottomColor: 0x1b222e,
    shoeColor: 0x334155,
    accentColor: 0x22d3ee,
    heightScale: 1.03,
    hairStyle: 'short_neat',
    outfitLayer: 'hoodie',
    prop: 'headset',
    hasGlasses: true,
  },
  'qa-lead': {
    skinColor: 0xebc1a2,
    hairColor: 0x23252c,
    topColor: 0x293548, // Slate knit vest
    sleeveColor: 0xeef2f7, // Crisp white shirt sleeves underneath
    underShirtColor: 0xeef2f7,
    bottomColor: 0x1b2430,
    shoeColor: 0x1e293b,
    accentColor: 0x34d399,
    heightScale: 1.0,
    hairStyle: 'hardhat', // Iconic yellow QA safety helmet matching reference
    outfitLayer: 'vest',
    prop: 'clipboard',
    hasGlasses: true,
  },
  a11y: {
    skinColor: 0xe6b594,
    hairColor: 0x2a1f1a,
    topColor: 0x146368, // Deep teal knit sweater
    bottomColor: 0x1d2532,
    shoeColor: 0x1e293b,
    accentColor: 0x22d3ee,
    heightScale: 0.99,
    hairStyle: 'curly',
    outfitLayer: 'sweater',
    prop: 'scarf',
    hasGlasses: true,
  },
  perf: {
    skinColor: 0xf2c8aa,
    hairColor: 0x1b1d24,
    topColor: 0x242e3e, // Charcoal tailored blazer
    underShirtColor: 0x0f172a,
    bottomColor: 0x94a3b8, // Light grey tailored trousers
    shoeColor: 0xe2e8f0,
    accentColor: 0x22d3ee,
    heightScale: 0.96,
    hairStyle: 'bob',
    outfitLayer: 'blazer',
    prop: 'none',
  },
  sec: {
    skinColor: 0xe2b392,
    hairColor: 0x1a1c22,
    topColor: 0x14223b, // Dark navy tactical security uniform
    bottomColor: 0x0d1526,
    shoeColor: 0x090d14,
    accentColor: 0x8b5cf6,
    heightScale: 1.04,
    hairStyle: 'cap',
    outfitLayer: 'tactical',
    prop: 'badge',
  },
  'dev-eng': {
    skinColor: 0xf0c7aa,
    hairColor: 0x3b2a20,
    topColor: 0x64748b, // Casual grey pullover hoodie
    bottomColor: 0x1e293b,
    shoeColor: 0xdbeafe,
    accentColor: 0x38bdf8,
    heightScale: 0.96,
    hairStyle: 'ponytail',
    outfitLayer: 'hoodie',
    prop: 'none',
  },
  'qa-eng': {
    skinColor: 0xe8b896,
    hairColor: 0x1e1f26,
    topColor: 0x343d4b, // Dark charcoal crew pullover
    bottomColor: 0x1c2430,
    shoeColor: 0x111827,
    accentColor: 0x34d399,
    heightScale: 1.0,
    hairStyle: 'short_neat',
    outfitLayer: 'sweater',
    prop: 'magnifier', // Held magnifying glass matching reference
    hasGlasses: true,
  },
  ops: {
    skinColor: 0xe4b595,
    hairColor: 0x202229,
    topColor: 0x3a414f, // Utility dark hoodie
    bottomColor: 0x1c222e,
    shoeColor: 0x292524,
    accentColor: 0xf59e0b,
    heightScale: 1.02,
    hairStyle: 'short_neat',
    outfitLayer: 'hoodie',
    prop: 'headset',
  },
};

export interface ArticulatedHumanRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  spine: THREE.Group;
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
  headWorldAnchor: THREE.Object3D;
  /** Runtime animation state */
  stridePhase: number;
  standingPelvisY: number;
  dispose: () => void;
}

/**
 * Builds a semi-realistic 3D articulated human character with 7–7.5 head-to-body ratio,
 * clean anatomical silhouettes, spherical joint caps (zero detachment), and feet grounded at y = 0.
 */
export function buildArticulatedHuman(
  characterId: string,
  kind: 'permanent' | 'temp' | 'ambient',
  role: HumanRoleKey,
): ArticulatedHumanRig {
  const cfg = ROLE_APPEARANCES[role];
  const s = cfg.heightScale;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.skinColor, roughness: 0.65, metalness: 0.02 }),
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.hairColor, roughness: 0.72, metalness: 0.05 }),
  );
  const topMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.topColor, roughness: 0.72, metalness: 0.06 }),
  );
  const sleeveMat = cfg.sleeveColor
    ? trackMat(new THREE.MeshStandardMaterial({ color: cfg.sleeveColor, roughness: 0.68, metalness: 0.04 }))
    : topMat;
  const underShirtMat = cfg.underShirtColor
    ? trackMat(new THREE.MeshStandardMaterial({ color: cfg.underShirtColor, roughness: 0.66, metalness: 0.04 }))
    : null;
  const bottomMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.bottomColor, roughness: 0.78, metalness: 0.05 }),
  );
  const shoeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.shoeColor, roughness: 0.52, metalness: 0.12 }),
  );
  const soleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.82, metalness: 0.08 }),
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.accentColor,
      emissive: cfg.accentColor,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    }),
  );

  // Dimensions (standing height ~1.72m * s, head height ~0.23m * s -> 7.47 head-to-body ratio)
  const thighLen = 0.43 * s;
  const shinLen = 0.43 * s;
  const footH = 0.06 * s;
  const standingPelvisY = thighLen + shinLen + footH; // ~0.92m * s

  const root = new THREE.Group();
  root.name = `human-${characterId}`;
  root.userData = { characterId, kind, role };

  // Soft contact shadow disc grounded at y = 0.006
  const shadowDisc = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.32, 20)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    ),
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.006;
  root.add(shadowDisc);

  // Selection ring on floor
  const selectionRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.36, 0.44, 28)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: cfg.accentColor,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    ),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.012;
  selectionRing.visible = false;
  root.add(selectionRing);

  // Clara sync pulse ring
  let syncPulseRing: THREE.Mesh | null = null;
  if (role === 'clara') {
    syncPulseRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.42, 0.49, 32)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    syncPulseRing.rotation.x = -Math.PI / 2;
    syncPulseRing.position.y = 0.014;
    root.add(syncPulseRing);
  }

  // Pelvis root
  const pelvis = new THREE.Group();
  pelvis.position.y = standingPelvisY;
  root.add(pelvis);

  const pelvisMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.156 * s, 0.168 * s, 0.17 * s, 14)),
    bottomMat,
  );
  pelvisMesh.scale.set(1.15, 1, 0.82);
  pelvisMesh.castShadow = true;
  pelvis.add(pelvisMesh);

  // Subtle belt / waistband detail + metallic buckle
  const beltMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.158 * s, 0.158 * s, 0.036 * s, 14)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.42, metalness: 0.35 })),
  );
  beltMesh.scale.set(1.15, 1, 0.83);
  beltMesh.position.y = 0.072 * s;
  pelvis.add(beltMesh);

  if (cfg.outfitLayer === 'tactical' || cfg.outfitLayer === 'blouse' || cfg.outfitLayer === 'blazer') {
    const buckle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.048 * s, 0.032 * s, 0.016 * s)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 })),
    );
    buckle.position.set(0, 0.072 * s, 0.132 * s);
    pelvis.add(buckle);
  }

  // Optional tailored skirt for Clara
  if (cfg.isSkirt) {
    const skirt = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.16 * s, 0.178 * s, 0.36 * s, 14)),
      bottomMat,
    );
    skirt.scale.set(1.1, 1, 0.82);
    skirt.position.y = -0.15 * s;
    skirt.castShadow = true;
    pelvis.add(skirt);
  }

  // Spine & Chest (fuller tailored jacket/shirt silhouette)
  const spine = new THREE.Group();
  spine.position.y = 0.08 * s;
  pelvis.add(spine);

  const torsoMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.192 * s, 0.154 * s, 0.45 * s, 14)),
    topMat,
  );
  torsoMesh.scale.set(1.16, 1, 0.78);
  torsoMesh.position.y = 0.225 * s;
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  spine.add(torsoMesh);

  // Clean shirt collar / neckline ring + outfit layering details
  const collarMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.088 * s, 0.105 * s, 0.055 * s, 12)),
    underShirtMat ?? topMat,
  );
  collarMesh.position.y = 0.445 * s;
  spine.add(collarMesh);

  // Layered garment details by outfitLayer
  if (cfg.outfitLayer === 'blazer' && underShirtMat) {
    // Inner tee/shirt front panel + left/right tailored blazer lapels
    const innerFront = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.11 * s, 0.38 * s, 0.025 * s)),
      underShirtMat,
    );
    innerFront.position.set(0, 0.24 * s, 0.138 * s);
    spine.add(innerFront);
    const lapelGeo = trackGeo(new THREE.BoxGeometry(0.048 * s, 0.24 * s, 0.022 * s));
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(lapelGeo, topMat);
      lapel.position.set(side * 0.072 * s, 0.32 * s, 0.146 * s);
      lapel.rotation.z = side * 0.14;
      spine.add(lapel);
    }
  } else if (cfg.outfitLayer === 'hoodie') {
    // Folded hood resting around upper back collar + subtle front zipper/pocket line
    const hoodMesh = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.112 * s, 0.034 * s, 8, 16, Math.PI * 1.15)),
      topMat,
    );
    hoodMesh.rotation.x = Math.PI / 2 + 0.22;
    hoodMesh.rotation.z = Math.PI * 0.92;
    hoodMesh.position.set(0, 0.43 * s, -0.05 * s);
    spine.add(hoodMesh);
    const zipLine = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.014 * s, 0.38 * s, 0.012 * s)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.6 })),
    );
    zipLine.position.set(0, 0.22 * s, 0.148 * s);
    spine.add(zipLine);
  } else if (cfg.outfitLayer === 'vest' && underShirtMat) {
    // Crisp white shirt V-neck + collar points over knit vest
    const vNeck = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.095 * s, 0.14 * s, 0.024 * s)),
      underShirtMat,
    );
    vNeck.position.set(0, 0.38 * s, 0.138 * s);
    spine.add(vNeck);
  } else if (cfg.outfitLayer === 'tactical') {
    // Tactical shoulder epaulets + chest pocket flaps
    const epauletGeo = trackGeo(new THREE.BoxGeometry(0.08 * s, 0.018 * s, 0.045 * s));
    const tacticalTrimMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.5, metalness: 0.3 }),
    );
    for (const side of [-1, 1]) {
      const ep = new THREE.Mesh(epauletGeo, tacticalTrimMat);
      ep.position.set(side * 0.155 * s, 0.452 * s, 0);
      spine.add(ep);
    }
  }

  // Role-specific chest accent / collar / scarf / badge
  if (cfg.prop === 'scarf') {
    const scarfMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x22a6b3, roughness: 0.82, metalness: 0.04 }),
    );
    const scarf = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.108 * s, 0.036 * s, 8, 16)),
      scarfMat,
    );
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.435 * s;
    spine.add(scarf);
    // Draped front scarf tail
    const scarfTail = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.068 * s, 0.22 * s, 0.022 * s)),
      scarfMat,
    );
    scarfTail.position.set(0.06 * s, 0.32 * s, 0.146 * s);
    scarfTail.rotation.z = -0.1;
    spine.add(scarfTail);
  } else if (cfg.prop === 'badge') {
    const badge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.052 * s, 0.062 * s, 0.02 * s)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.85, roughness: 0.2 })),
    );
    badge.position.set(0.095 * s, 0.34 * s, 0.145 * s);
    spine.add(badge);
  }

  // Neck & Head
  const neck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.052 * s, 0.058 * s, 0.09 * s, 10)),
    skinMat,
  );
  neck.position.y = 0.47 * s;
  spine.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.52 * s;
  spine.add(head);

  const skull = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.112 * s, 16, 14)),
    skinMat,
  );
  skull.scale.set(0.92, 1.06, 0.96);
  skull.position.y = 0.1 * s;
  skull.castShadow = true;
  head.add(skull);

  // Subtle facial features (eyes, eyebrows, nose contour, mouth, ears) for clear close-up polish
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.0125 * s, 8, 8));
  const eyeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x162032 }));
  const browGeo = trackGeo(new THREE.BoxGeometry(0.028 * s, 0.006 * s, 0.008 * s));
  const earGeo = trackGeo(new THREE.SphereGeometry(0.022 * s, 8, 8));
  for (const side of [-1, 1]) {
    const ex = side * 0.035 * s;
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(ex, 0.108 * s, 0.099 * s);
    head.add(eye);

    const brow = new THREE.Mesh(browGeo, hairMat);
    brow.position.set(ex, 0.128 * s, 0.098 * s);
    brow.rotation.z = side * -0.06;
    head.add(brow);

    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.scale.set(0.55, 1.0, 0.72);
    ear.position.set(side * 0.103 * s, 0.098 * s, 0.004 * s);
    head.add(ear);
  }

  const nose = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.014 * s, 0.028 * s, 0.018 * s)),
    skinMat,
  );
  nose.position.set(0, 0.088 * s, 0.104 * s);
  head.add(nose);

  const mouth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.032 * s, 0.005 * s, 0.008 * s)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xb97b68, roughness: 0.7 })),
  );
  mouth.position.set(0, 0.056 * s, 0.099 * s);
  head.add(mouth);

  // Glasses for Dev Lead / Test Lead / A11y / QA Eng (with bridge bar)
  if (cfg.hasGlasses) {
    const glassRimMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.75 }),
    );
    const lensGeo = trackGeo(new THREE.TorusGeometry(0.023 * s, 0.0045 * s, 6, 12));
    for (const ex of [-0.035 * s, 0.035 * s]) {
      const lens = new THREE.Mesh(lensGeo, glassRimMat);
      lens.position.set(ex, 0.108 * s, 0.107 * s);
      head.add(lens);
    }
    const bridge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.022 * s, 0.0045 * s, 0.005 * s)),
      glassRimMat,
    );
    bridge.position.set(0, 0.11 * s, 0.108 * s);
    head.add(bridge);
  }

  // Hair & headwear silhouettes (all 10 roles distinct)
  const hairCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.118 * s, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62)),
    hairMat,
  );
  hairCap.scale.set(0.96, 1.06, 1.0);
  hairCap.position.set(0, 0.11 * s, -0.006 * s);
  hairCap.castShadow = true;
  head.add(hairCap);

  if (cfg.hairStyle === 'wavy_long') {
    const backHair = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.105 * s, 0.128 * s, 0.29 * s, 12)),
      hairMat,
    );
    backHair.position.set(0, -0.025 * s, -0.044 * s);
    backHair.scale.set(1.06, 1, 0.65);
    head.add(backHair);
    // Layered front side locks framing face
    const lockGeo = trackGeo(new THREE.CapsuleGeometry(0.028 * s, 0.14 * s, 6, 8));
    for (const side of [-1, 1]) {
      const lock = new THREE.Mesh(lockGeo, hairMat);
      lock.position.set(side * 0.095 * s, 0.035 * s, 0.038 * s);
      lock.rotation.z = side * -0.14;
      head.add(lock);
    }
  } else if (cfg.hairStyle === 'short_neat') {
    // Sculpted side-swept fringe/quiff
    const fringe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.155 * s, 0.042 * s, 0.075 * s)),
      hairMat,
    );
    fringe.position.set(0.008 * s, 0.175 * s, 0.056 * s);
    fringe.rotation.z = -0.1;
    head.add(fringe);
  } else if (cfg.hairStyle === 'curly') {
    // Textured multi-cluster curly crown (A11y)
    const curlGeo = trackGeo(new THREE.DodecahedronGeometry(0.052 * s, 1));
    const curlOffsets: [number, number, number][] = [
      [0, 0.215, 0.01],
      [-0.065, 0.195, 0.02],
      [0.065, 0.195, 0.02],
      [-0.085, 0.155, -0.03],
      [0.085, 0.155, -0.03],
      [0, 0.185, -0.07],
    ];
    for (const [cx, cy, cz] of curlOffsets) {
      const curl = new THREE.Mesh(curlGeo, hairMat);
      curl.position.set(cx * s, cy * s, cz * s);
      head.add(curl);
    }
  } else if (cfg.hairStyle === 'bob') {
    const bobHair = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.112 * s, 0.118 * s, 0.175 * s, 12)),
      hairMat,
    );
    bobHair.position.set(0, 0.04 * s, -0.026 * s);
    head.add(bobHair);
    const sideBobGeo = trackGeo(new THREE.CapsuleGeometry(0.025 * s, 0.095 * s, 5, 8));
    for (const side of [-1, 1]) {
      const sb = new THREE.Mesh(sideBobGeo, hairMat);
      sb.position.set(side * 0.092 * s, 0.055 * s, 0.025 * s);
      head.add(sb);
    }
  } else if (cfg.hairStyle === 'ponytail') {
    const pony = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.038 * s, 0.15 * s, 6, 8)),
      hairMat,
    );
    pony.position.set(0, 0.05 * s, -0.128 * s);
    pony.rotation.x = 0.38;
    head.add(pony);
    const tie = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.032 * s, 0.008 * s, 6, 12)),
      accentMat,
    );
    tie.position.set(0, 0.115 * s, -0.105 * s);
    head.add(tie);
  } else if (cfg.hairStyle === 'cap') {
    const capMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f1c33, roughness: 0.62, metalness: 0.12 }),
    );
    const capCrown = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.115 * s, 0.118 * s, 0.08 * s, 14)),
      capMat,
    );
    capCrown.position.set(0, 0.185 * s, 0);
    head.add(capCrown);
    const visor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.16 * s, 0.018 * s, 0.115 * s)),
      capMat,
    );
    visor.position.set(0, 0.155 * s, 0.095 * s);
    head.add(visor);
    const capEmblem = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.026 * s, 0.028 * s, 0.01 * s)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.85, roughness: 0.2 })),
    );
    capEmblem.position.set(0, 0.185 * s, 0.116 * s);
    head.add(capEmblem);
  } else if (cfg.hairStyle === 'hardhat') {
    const helmetMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.34, metalness: 0.12 }),
    );
    const dome = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.132 * s, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56)),
      helmetMat,
    );
    dome.position.set(0, 0.145 * s, 0);
    dome.castShadow = true;
    head.add(dome);
    const brim = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.145 * s, 0.152 * s, 0.018 * s, 16)),
      helmetMat,
    );
    brim.scale.set(1.0, 1.0, 1.18);
    brim.position.set(0, 0.15 * s, 0.022 * s);
    head.add(brim);
    const ridge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.036 * s, 0.026 * s, 0.18 * s)),
      helmetMat,
    );
    ridge.position.set(0, 0.275 * s, 0);
    head.add(ridge);
  }

  // Headset prop
  if (cfg.prop === 'headset') {
    const hsMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3, metalness: 0.7 }),
    );
    const band = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.122 * s, 0.012 * s, 6, 16, Math.PI)),
      hsMat,
    );
    band.position.set(0, 0.12 * s, 0);
    head.add(band);
    for (const side of [-1, 1]) {
      const cup = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.035 * s, 0.035 * s, 0.025 * s, 10)), hsMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side * 0.118 * s, 0.1 * s, 0);
      head.add(cup);
    }
  }

  // Head anchor for 2D nameplate/bubble projection
  const headWorldAnchor = new THREE.Object3D();
  headWorldAnchor.position.set(0, 0.32 * s, 0);
  head.add(headWorldAnchor);

  // Arms helper (fuller tailored sleeves + spherical shoulder & elbow caps to prevent detachment)
  const upperArmLen = 0.28 * s;
  const forearmLen = 0.25 * s;
  const jointCapGeo = trackGeo(new THREE.SphereGeometry(0.06 * s, 12, 10));
  const upperArmGeo = trackGeo(new THREE.CylinderGeometry(0.058 * s, 0.049 * s, upperArmLen, 12));
  const forearmGeo = trackGeo(new THREE.CylinderGeometry(0.048 * s, 0.039 * s, forearmLen, 12));
  const handGeo = trackGeo(new THREE.SphereGeometry(0.038 * s, 10, 8));

  function buildArm(side: -1 | 1): { shoulder: THREE.Group; elbow: THREE.Group } {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.228 * s, 0.405 * s, 0);
    spine.add(shoulder);

    const sCap = new THREE.Mesh(jointCapGeo, sleeveMat);
    shoulder.add(sCap);

    const uArm = new THREE.Mesh(upperArmGeo, sleeveMat);
    uArm.position.y = -upperArmLen / 2;
    uArm.castShadow = true;
    shoulder.add(uArm);

    const elbow = new THREE.Group();
    elbow.position.y = -upperArmLen;
    shoulder.add(elbow);

    const eCap = new THREE.Mesh(jointCapGeo, sleeveMat);
    eCap.scale.setScalar(0.8);
    elbow.add(eCap);

    const fArm = new THREE.Mesh(forearmGeo, sleeveMat);
    fArm.position.y = -forearmLen / 2;
    fArm.castShadow = true;
    elbow.add(fArm);

    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.scale.set(0.85, 1.12, 0.68);
    hand.position.y = -forearmLen - 0.018 * s;
    elbow.add(hand);

    // Held props on right hand
    if (side === 1 && cfg.prop === 'tablet') {
      const tab = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18 * s, 0.015 * s, 0.24 * s)),
        trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x0f172a,
            emissive: cfg.accentColor,
            emissiveIntensity: 0.55,
            roughness: 0.22,
          }),
        ),
      );
      tab.position.set(-0.04 * s, -forearmLen - 0.03 * s, 0.08 * s);
      tab.rotation.x = 0.3;
      elbow.add(tab);
    } else if (side === 1 && cfg.prop === 'clipboard') {
      const board = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18 * s, 0.016 * s, 0.24 * s)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 })),
      );
      board.position.set(-0.04 * s, -forearmLen - 0.03 * s, 0.08 * s);
      board.rotation.x = 0.25;
      elbow.add(board);
      // Clip + checklist accent bar on clipboard
      const clip = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.065 * s, 0.02 * s, 0.028 * s)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 })),
      );
      clip.position.set(-0.04 * s, -forearmLen - 0.018 * s, 0.18 * s);
      elbow.add(clip);
    } else if (side === 1 && cfg.prop === 'magnifier') {
      const handle = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.011 * s, 0.013 * s, 0.11 * s, 8)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.6 })),
      );
      handle.position.set(0, -forearmLen - 0.04 * s, 0.055 * s);
      handle.rotation.x = 0.85;
      elbow.add(handle);
      const rim = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.052 * s, 0.008 * s, 8, 16)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0xd9a05b, roughness: 0.28, metalness: 0.75 })),
      );
      rim.position.set(0, -forearmLen - 0.005 * s, 0.135 * s);
      rim.rotation.x = 0.25;
      elbow.add(rim);
    }

    return { shoulder, elbow };
  }

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Legs helper (natural fuller trouser silhouette + spherical hip & knee caps, flat grounded shoe)
  const hipCapGeo = trackGeo(new THREE.SphereGeometry(0.078 * s, 12, 10));
  const kneeCapGeo = trackGeo(new THREE.SphereGeometry(0.062 * s, 12, 10));
  const thighGeo = trackGeo(new THREE.CylinderGeometry(0.08 * s, 0.065 * s, thighLen, 12));
  const shinGeo = trackGeo(new THREE.CylinderGeometry(0.062 * s, 0.049 * s, shinLen, 12));
  const shoeGeo = trackGeo(new THREE.BoxGeometry(0.096 * s, footH, 0.21 * s));

  function buildLeg(side: -1 | 1): { hip: THREE.Group; knee: THREE.Group } {
    const hip = new THREE.Group();
    hip.position.set(side * 0.1 * s, -0.04 * s, 0);
    pelvis.add(hip);

    const hCap = new THREE.Mesh(hipCapGeo, bottomMat);
    hip.add(hCap);

    const thigh = new THREE.Mesh(thighGeo, bottomMat);
    thigh.position.y = -thighLen / 2;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -thighLen;
    hip.add(knee);

    const legLowerMat = cfg.isSkirt
      ? trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 })) // dark tights
      : bottomMat;

    const kCap = new THREE.Mesh(kneeCapGeo, legLowerMat);
    knee.add(kCap);

    const shin = new THREE.Mesh(shinGeo, legLowerMat);
    shin.position.y = -shinLen / 2;
    shin.castShadow = true;
    knee.add(shin);

    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    shoe.position.set(0, -shinLen - footH / 2 + 0.01 * s, 0.04 * s);
    shoe.castShadow = true;
    knee.add(shoe);

    const sole = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.1 * s, footH * 0.24, 0.216 * s)),
      soleMat,
    );
    sole.position.set(0, -shinLen - footH + footH * 0.12 + 0.01 * s, 0.04 * s);
    knee.add(sole);

    return { hip, knee };
  }

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    pelvis,
    spine,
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
    headWorldAnchor,
    stridePhase: Math.random() * Math.PI * 2,
    standingPelvisY,
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  const alpha = 1 - Math.exp(-lambda * Math.min(dt, 0.1));
  return current + (target - current) * alpha;
}

/**
 * Updates a character's hierarchical pose with damped interpolation and strict joint clamps.
 * Walking stride frequency is synchronized directly to world-space `moveSpeed` (zero foot sliding).
 */
export function updateArticulatedHumanPose(
  rig: ArticulatedHumanRig,
  pose: CharacterPoseType,
  moveSpeed: number,
  elapsedSec: number,
  dt: number,
  isSelected: boolean,
  isSyncPulsing: boolean,
): void {
  const blendRate = 10.5;
  const isWalking = moveSpeed > 0.08;

  // Target joint angles
  let pelvisY = rig.standingPelvisY;
  let pelvisZ = 0;
  let spinePitch = 0;
  let headYaw = 0;
  let lHip = 0;
  let rHip = 0;
  let lKnee = 0;
  let rKnee = 0;
  let lShoulder = 0;
  let rShoulder = 0;
  let lElbow = -0.15;
  let rElbow = -0.15;

  if (isWalking) {
    // Synchronize stride frequency directly to world velocity (stride cycle = ~1.15m per full 2*PI cycle)
    const strideFreq = (moveSpeed / 1.15) * Math.PI * 2;
    rig.stridePhase += strideFreq * dt;
    const amp = Math.min(0.55, moveSpeed * 0.28);

    const sinP = Math.sin(rig.stridePhase);
    const cosP = Math.cos(rig.stridePhase);

    lHip = -sinP * amp;
    rHip = sinP * amp;
    // Knees bend naturally during swing phase (never negative/inverted!)
    lKnee = Math.max(0.05, cosP * amp * 1.15 + 0.12);
    rKnee = Math.max(0.05, -cosP * amp * 1.15 + 0.12);

    // Opposite arm swing
    lShoulder = sinP * amp * 0.72;
    rShoulder = -sinP * amp * 0.72;
    lElbow = -0.32 - Math.max(0, sinP) * 0.25;
    rElbow = -0.32 - Math.max(0, -sinP) * 0.25;

    // Subtle vertical gait bob
    pelvisY = rig.standingPelvisY + Math.abs(sinP) * 0.022;
    spinePitch = 0.04;
  } else if (pose === 'sit_type') {
    // Clean seated posture on chair cushion (y = 0.48), feet planted at y = 0, forearms resting naturally over keyboard
    pelvisY = 0.5;
    pelvisZ = 0.12;
    lHip = -1.48;
    rHip = -1.48;
    lKnee = 1.48;
    rKnee = 1.48;
    spinePitch = 0.07;

    const typeWave = Math.sin(elapsedSec * 9.5 + rig.stridePhase) * 0.03;
    lShoulder = -0.44 + typeWave;
    rShoulder = -0.44 - typeWave;
    lElbow = -1.14 - typeWave;
    rElbow = -1.14 + typeWave;
    headYaw = Math.sin(elapsedSec * 0.8 + rig.stridePhase) * 0.08;
  } else if (pose === 'present_discuss') {
    // Expressive gesturing / presenting at dashboard or meeting table
    const breathe = Math.sin(elapsedSec * 2.1 + rig.stridePhase) * 0.01;
    pelvisY = rig.standingPelvisY + breathe;
    const gesture = Math.sin(elapsedSec * 2.6 + rig.stridePhase);
    rShoulder = -0.68 + gesture * 0.16;
    rElbow = -0.78 + gesture * 0.14;
    lShoulder = -0.25;
    lElbow = -0.55;
    headYaw = Math.sin(elapsedSec * 1.1 + rig.stridePhase) * 0.18;
  } else if (pose === 'patrol') {
    // Clara holding tablet while patrolling/checking in
    const breathe = Math.sin(elapsedSec * 2.3 + rig.stridePhase) * 0.01;
    pelvisY = rig.standingPelvisY + breathe;
    rShoulder = -0.45;
    rElbow = -0.95;
    lShoulder = -0.18;
    lElbow = -0.35;
    headYaw = Math.sin(elapsedSec * 1.3) * 0.2;
  } else {
    // Relaxed natural idle breathing
    const breathe = Math.sin(elapsedSec * 1.9 + rig.stridePhase) * 0.008;
    pelvisY = rig.standingPelvisY + breathe;
    lShoulder = 0.03;
    rShoulder = -0.03;
    lElbow = -0.18;
    rElbow = -0.18;
    headYaw = Math.sin(elapsedSec * 0.7 + rig.stridePhase) * 0.14;
  }

  // Apply strict physiological joint clamps + damped interpolation
  rig.pelvis.position.y = damp(rig.pelvis.position.y, pelvisY, blendRate, dt);
  rig.pelvis.position.z = damp(rig.pelvis.position.z, pelvisZ, blendRate, dt);
  rig.spine.rotation.x = damp(
    rig.spine.rotation.x,
    clampJoint(spinePitch, JOINT_LIMITS.spinePitchMin, JOINT_LIMITS.spinePitchMax),
    blendRate,
    dt,
  );
  rig.head.rotation.y = damp(rig.head.rotation.y, headYaw, blendRate, dt);

  rig.leftHip.rotation.x = damp(
    rig.leftHip.rotation.x,
    clampJoint(lHip, JOINT_LIMITS.hipPitchMin, JOINT_LIMITS.hipPitchMax),
    blendRate,
    dt,
  );
  rig.rightHip.rotation.x = damp(
    rig.rightHip.rotation.x,
    clampJoint(rHip, JOINT_LIMITS.hipPitchMin, JOINT_LIMITS.hipPitchMax),
    blendRate,
    dt,
  );
  rig.leftKnee.rotation.x = damp(
    rig.leftKnee.rotation.x,
    clampJoint(lKnee, JOINT_LIMITS.kneePitchMin, JOINT_LIMITS.kneePitchMax),
    blendRate,
    dt,
  );
  rig.rightKnee.rotation.x = damp(
    rig.rightKnee.rotation.x,
    clampJoint(rKnee, JOINT_LIMITS.kneePitchMin, JOINT_LIMITS.kneePitchMax),
    blendRate,
    dt,
  );

  rig.leftShoulder.rotation.x = damp(
    rig.leftShoulder.rotation.x,
    clampJoint(lShoulder, JOINT_LIMITS.shoulderPitchMin, JOINT_LIMITS.shoulderPitchMax),
    blendRate,
    dt,
  );
  rig.rightShoulder.rotation.x = damp(
    rig.rightShoulder.rotation.x,
    clampJoint(rShoulder, JOINT_LIMITS.shoulderPitchMin, JOINT_LIMITS.shoulderPitchMax),
    blendRate,
    dt,
  );
  rig.leftShoulder.rotation.z = damp(
    rig.leftShoulder.rotation.z,
    !isWalking && pose === 'sit_type' ? 0.06 : 0,
    blendRate,
    dt,
  );
  rig.rightShoulder.rotation.z = damp(
    rig.rightShoulder.rotation.z,
    !isWalking && pose === 'sit_type' ? -0.06 : 0,
    blendRate,
    dt,
  );
  rig.leftShoulder.rotation.y = damp(
    rig.leftShoulder.rotation.y,
    !isWalking && pose === 'sit_type' ? 0.16 : 0,
    blendRate,
    dt,
  );
  rig.rightShoulder.rotation.y = damp(
    rig.rightShoulder.rotation.y,
    !isWalking && pose === 'sit_type' ? -0.16 : 0,
    blendRate,
    dt,
  );
  rig.leftElbow.rotation.x = damp(
    rig.leftElbow.rotation.x,
    clampJoint(lElbow, JOINT_LIMITS.elbowPitchMin, JOINT_LIMITS.elbowPitchMax),
    blendRate,
    dt,
  );
  rig.rightElbow.rotation.x = damp(
    rig.rightElbow.rotation.x,
    clampJoint(rElbow, JOINT_LIMITS.elbowPitchMin, JOINT_LIMITS.elbowPitchMax),
    blendRate,
    dt,
  );

  // Selection & Clara Sync Pulse rings
  rig.selectionRing.visible = isSelected;
  if (isSelected) {
    const pulse = 1 + Math.sin(elapsedSec * 4.5) * 0.08;
    rig.selectionRing.scale.set(pulse, pulse, 1);
  }

  if (rig.syncPulseRing) {
    rig.syncPulseRing.visible = isSyncPulsing || isSelected;
    if (rig.syncPulseRing.visible) {
      const wave = (elapsedSec * 0.9) % 1;
      const scale = 0.9 + wave * 1.15;
      rig.syncPulseRing.scale.set(scale, scale, 1);
      (rig.syncPulseRing.material as THREE.MeshBasicMaterial).opacity =
        (1 - wave) * 0.65;
    }
  }
}
