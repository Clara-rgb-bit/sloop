import * as THREE from 'three';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  ROLE_APPEARANCES,
  getSharedCharPool,
  mergeStaticBoneGroup,
} from './character/characterMaterials';
import type { ArticulatedHumanRig } from './character/poseSolver';

export {
  JOINT_LIMITS,
  clampJoint,
  expDamp,
  smoothstep,
  updateArticulatedHumanPose,
} from './character/poseSolver';
export type {
  ArticulatedHumanRig,
  HumanPoseOptions,
} from './character/poseSolver';

function hashCharacterSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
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
  const pool = getSharedCharPool();

  // Temporary unmerged geometries & materials disposed immediately after bone-group merging
  const tempGeometries: THREE.BufferGeometry[] = [];
  const tempMaterials: THREE.Material[] = [];
  // Character-owned merged geometries & ring/special materials disposed on rig.dispose()
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    tempGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    tempMaterials.push(m);
    return m;
  };
  const trackOwnedMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.skinColor, roughness: 0.62, metalness: 0.02 }),
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.hairColor, roughness: 0.58, metalness: 0.08 }),
  );
  const topMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.topColor,
      roughness: cfg.fabricRoughness,
      metalness: 0.05,
    }),
  );
  const sleeveMat = cfg.sleeveColor
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.sleeveColor,
          roughness: 0.66,
          metalness: 0.04,
        }),
      )
    : topMat;
  const cuffMat = cfg.cuffColor
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.cuffColor,
          roughness: Math.min(0.92, cfg.fabricRoughness + 0.06),
          metalness: 0.05,
        }),
      )
    : sleeveMat;
  const underShirtMat = cfg.underShirtColor
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.underShirtColor,
          roughness: 0.66,
          metalness: 0.04,
        }),
      )
    : null;
  const trimMat = cfg.trimColor
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.trimColor,
          roughness: 0.52,
          metalness: 0.14,
        }),
      )
    : topMat;
  const bottomMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.bottomColor, roughness: 0.78, metalness: 0.05 }),
  );
  const shoeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.shoeColor, roughness: 0.42, metalness: 0.14 }),
  );
  const midsoleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.midsoleColor ?? 0x1e293b,
      roughness: 0.62,
      metalness: 0.06,
    }),
  );
  const soleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.84, metalness: 0.08 }),
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.accentColor,
      emissive: cfg.accentColor,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    }),
  );

  // Subtle build tailoring multipliers (slim / standard / athletic) for natural human variety
  const shoulderWScale =
    cfg.build === 'athletic' ? 1.06 : cfg.build === 'slim' ? 0.92 : 1.0;
  const waistWScale =
    cfg.build === 'athletic' ? 1.02 : cfg.build === 'slim' ? 0.89 : 0.98;
  const hipWScale =
    cfg.build === 'slim' ? 0.96 : cfg.build === 'athletic' ? 1.02 : 1.0;

  // Dimensions (standing height ~1.72m * s, head height ~0.23m * s -> 7.47 head-to-body ratio)
  const thighLen = 0.43 * s;
  const shinLen = 0.43 * s;
  const footH = 0.06 * s;
  const standingPelvisY = thighLen + shinLen + footH; // ~0.92m * s

  const root = new THREE.Group();
  root.name = `human-${characterId}`;
  root.userData = { characterId, kind, role };

  // Soft contact shadow disc grounded cleanly above floor (0.00) and rugs (0.014) — pooled across all rigs
  const shadowDisc = new THREE.Mesh(pool.shadowDiscGeo, pool.shadowDiscMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  shadowDisc.renderOrder = 1;
  root.add(shadowDisc);

  // Selection ring on floor (shared ring geometry, character-owned accent material)
  const selectionRing = new THREE.Mesh(
    pool.selectionRingGeo,
    trackOwnedMat(
      new THREE.MeshBasicMaterial({
        color: cfg.accentColor,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    ),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.026;
  selectionRing.renderOrder = 2;
  selectionRing.visible = false;
  root.add(selectionRing);

  // Clara sync pulse ring (shared ring geometry, Clara-owned animated-opacity material)
  let syncPulseRing: THREE.Mesh | null = null;
  if (role === 'clara') {
    syncPulseRing = new THREE.Mesh(
      pool.syncPulseRingGeo,
      trackOwnedMat(
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        }),
      ),
    );
    syncPulseRing.rotation.x = -Math.PI / 2;
    syncPulseRing.position.y = 0.03;
    syncPulseRing.renderOrder = 3;
    root.add(syncPulseRing);
  }

  // Pelvis root (contoured waist-to-hip silhouette)
  const pelvis = new THREE.Group();
  pelvis.position.y = standingPelvisY;
  root.add(pelvis);

  const pelvisMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.146 * s * waistWScale, 0.164 * s * hipWScale, 0.175 * s, 16)),
    bottomMat,
  );
  pelvisMesh.scale.set(1.14, 1, 0.8);
  pelvisMesh.castShadow = true;
  pelvis.add(pelvisMesh);

  // Subtle belt / waistband detail + metallic buckle
  const beltMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.15 * s * waistWScale, 0.152 * s * waistWScale, 0.036 * s, 16)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.38, metalness: 0.38 })),
  );
  beltMesh.scale.set(1.15, 1, 0.82);
  beltMesh.position.y = 0.072 * s;
  pelvis.add(beltMesh);

  if (cfg.outfitLayer === 'tactical' || cfg.outfitLayer === 'blouse' || cfg.outfitLayer === 'blazer') {
    const buckle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.044 * s, 0.03 * s, 0.016 * s)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xdbe4f0, roughness: 0.22, metalness: 0.88 })),
    );
    buckle.position.set(0, 0.072 * s, 0.128 * s * waistWScale);
    pelvis.add(buckle);
  }

  // Subtle tailored blazer / tactical jacket hem draping over upper hips
  if (cfg.outfitLayer === 'blazer' || cfg.outfitLayer === 'tactical') {
    const jacketHem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.154 * s * waistWScale, 0.17 * s * hipWScale, 0.125 * s, 16, 1, true)),
      topMat,
    );
    jacketHem.scale.set(1.16, 1, 0.83);
    jacketHem.position.y = 0.025 * s;
    jacketHem.castShadow = true;
    pelvis.add(jacketHem);
  }

  // Tactical side radio pouch on Security utility belt
  if (cfg.outfitLayer === 'tactical') {
    const pouch = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.042 * s, 0.072 * s, 0.056 * s)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.55, metalness: 0.2 })),
    );
    pouch.position.set(-0.175 * s * hipWScale, 0.055 * s, 0.02 * s);
    pelvis.add(pouch);
  }

  // Optional tailored high-waist pencil skirt for Clara
  if (cfg.isSkirt) {
    const skirt = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.156 * s * hipWScale, 0.148 * s * hipWScale, 0.37 * s, 16)),
      bottomMat,
    );
    skirt.scale.set(1.12, 1, 0.82);
    skirt.position.y = -0.155 * s;
    skirt.castShadow = true;
    pelvis.add(skirt);
    const skirtHem = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.146 * s * hipWScale, 0.008 * s, 6, 18)),
      bottomMat,
    );
    skirtHem.rotation.x = Math.PI / 2;
    skirtHem.scale.set(1.12, 0.82, 1);
    skirtHem.position.y = -0.335 * s;
    pelvis.add(skirtHem);
  }

  // Spine & Sculpted Chest (two-tier waist-to-chest taper + rounded clavicle/shoulder yoke)
  const spine = new THREE.Group();
  spine.position.y = 0.08 * s;
  pelvis.add(spine);

  const lowerTorso = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.16 * s * waistWScale, 0.144 * s * waistWScale, 0.21 * s, 16)),
    topMat,
  );
  lowerTorso.scale.set(1.14, 1, 0.77);
  lowerTorso.position.y = 0.105 * s;
  lowerTorso.castShadow = true;
  lowerTorso.receiveShadow = true;
  spine.add(lowerTorso);

  const upperChest = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.184 * s * shoulderWScale, 0.158 * s * waistWScale, 0.24 * s, 16)),
    topMat,
  );
  upperChest.scale.set(1.16, 1, 0.78);
  upperChest.position.y = 0.315 * s;
  upperChest.castShadow = true;
  upperChest.receiveShadow = true;
  spine.add(upperChest);

  // Smooth rounded shoulder/clavicle yoke bridging neck to shoulders (eliminates boxy flat top)
  const shoulderYoke = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.182 * s * shoulderWScale, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)),
    role === 'ops' ? trimMat : topMat,
  );
  shoulderYoke.scale.set(1.18, 0.38, 0.78);
  shoulderYoke.position.y = 0.415 * s;
  shoulderYoke.castShadow = true;
  spine.add(shoulderYoke);

  // Ribbed hem band for hoodies & knit sweaters
  if (cfg.outfitLayer === 'hoodie' || cfg.outfitLayer === 'sweater') {
    const ribHem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.148 * s * waistWScale, 0.146 * s * waistWScale, 0.045 * s, 16)),
      cuffMat,
    );
    ribHem.scale.set(1.15, 1, 0.79);
    ribHem.position.y = 0.02 * s;
    spine.add(ribHem);
  }

  // Clean shirt collar / neckline ring
  const collarMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.076 * s, 0.096 * s, 0.052 * s, 14)),
    underShirtMat ?? cuffMat,
  );
  collarMesh.position.y = 0.45 * s;
  spine.add(collarMesh);

  // Layered garment tailoring details by outfitLayer
  if (cfg.outfitLayer === 'blazer' && underShirtMat) {
    // Inner tee/mock-neck front panel + sculpted notched blazer lapels + pocket welt
    const innerFront = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.074 * s, 0.048 * s, 0.36 * s, 10, 1, false, -Math.PI * 0.38, Math.PI * 0.76)),
      underShirtMat,
    );
    innerFront.scale.set(1.25, 1, 0.9);
    innerFront.position.set(0, 0.25 * s, 0.088 * s);
    spine.add(innerFront);

    const lapelGeo = trackGeo(new THREE.BoxGeometry(0.044 * s, 0.25 * s, 0.018 * s));
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(lapelGeo, topMat);
      lapel.position.set(side * 0.068 * s * shoulderWScale, 0.315 * s, 0.136 * s);
      lapel.rotation.z = side * 0.18;
      lapel.rotation.y = side * -0.18;
      spine.add(lapel);
    }
    // Subtle chest pocket welt / pocket square trim
    const pocketWelt = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.046 * s, 0.014 * s, 0.01 * s)),
      trimMat,
    );
    pocketWelt.position.set(0.098 * s * shoulderWScale, 0.32 * s, 0.134 * s);
    spine.add(pocketWelt);
  } else if (cfg.outfitLayer === 'cropped_jacket' && underShirtMat) {
    // Stylish tailored cropped studio jacket over cream ribbed knit top + delicate rose-gold pendant
    const innerTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.145 * s * waistWScale, 0.35 * s, 0.022 * s)),
      underShirtMat,
    );
    innerTop.position.set(0, 0.245 * s, 0.126 * s);
    spine.add(innerTop);

    // Cropped open-front jacket lapels framing the cream knit top
    const lapelGeo = trackGeo(new THREE.BoxGeometry(0.068 * s, 0.29 * s, 0.024 * s));
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(lapelGeo, topMat);
      lapel.position.set(side * 0.088 * s * shoulderWScale, 0.275 * s, 0.128 * s);
      lapel.rotation.z = side * -0.09;
      spine.add(lapel);
    }

    // Subtle rose-gold waist belt accent separating cropped jacket & high-waisted skirt
    const roseGoldMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf5b895, roughness: 0.26, metalness: 0.82 }),
    );
    const beltBuckle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.044 * s, 0.024 * s, 0.016 * s)),
      roseGoldMat,
    );
    beltBuckle.position.set(0, 0.042 * s, 0.126 * s);
    spine.add(beltBuckle);

    // Delicate necklace chain + pearl-rose pendant
    const chain = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.064 * s, 0.0038 * s, 6, 16, Math.PI)),
      roseGoldMat,
    );
    chain.rotation.x = Math.PI * 0.62;
    chain.rotation.z = Math.PI;
    chain.position.set(0, 0.432 * s, 0.072 * s);
    spine.add(chain);

    const pendant = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.01 * s, 8, 8)),
      roseGoldMat,
    );
    pendant.position.set(0, 0.382 * s, 0.135 * s);
    spine.add(pendant);
  } else if (cfg.outfitLayer === 'blouse') {
    // Crisp folded blouse collar flaps + subtle front button placket
    const flapGeo = trackGeo(new THREE.BoxGeometry(0.054 * s, 0.036 * s, 0.014 * s));
    for (const side of [-1, 1]) {
      const flap = new THREE.Mesh(flapGeo, topMat);
      flap.position.set(side * 0.046 * s, 0.432 * s, 0.118 * s);
      flap.rotation.z = side * -0.42;
      flap.rotation.y = side * -0.22;
      spine.add(flap);
    }
    const placket = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.022 * s, 0.34 * s, 0.01 * s)),
      trimMat,
    );
    placket.position.set(0, 0.23 * s, 0.128 * s);
    spine.add(placket);
  } else if (cfg.outfitLayer === 'hoodie') {
    // Plush draped hood resting around upper back collar + drawstrings + kangaroo pocket
    const hoodMesh = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.108 * s, 0.036 * s, 10, 18, Math.PI * 1.2)),
      topMat,
    );
    hoodMesh.rotation.x = Math.PI / 2 + 0.24;
    hoodMesh.rotation.z = Math.PI * 0.9;
    hoodMesh.position.set(0, 0.438 * s, -0.046 * s);
    spine.add(hoodMesh);

    const drawCordGeo = trackGeo(new THREE.CylinderGeometry(0.004 * s, 0.004 * s, 0.11 * s, 6));
    const cordMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72 }),
    );
    for (const side of [-1, 1]) {
      const cord = new THREE.Mesh(drawCordGeo, cordMat);
      cord.position.set(side * 0.028 * s, 0.365 * s, 0.14 * s);
      cord.rotation.z = side * 0.06;
      spine.add(cord);
    }

    if (role === 'dev-lead' || role === 'ops') {
      const zipLine = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.012 * s, 0.39 * s, 0.012 * s)),
        trackMat(
          new THREE.MeshStandardMaterial({
            color: role === 'ops' ? 0xf59e0b : 0x0f172a,
            roughness: 0.35,
            metalness: 0.65,
          }),
        ),
      );
      zipLine.position.set(0, 0.22 * s, 0.142 * s);
      spine.add(zipLine);
    } else {
      // Pullover kangaroo pocket
      const pocket = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18 * s * waistWScale, 0.1 * s, 0.018 * s)),
        cuffMat,
      );
      pocket.position.set(0, 0.115 * s, 0.126 * s);
      spine.add(pocket);
    }
  } else if (cfg.outfitLayer === 'vest' && underShirtMat) {
    // Crisp white shirt V-neck + folded collar points over textured knit vest
    const vNeck = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.065 * s, 0.145 * s, 4)),
      underShirtMat,
    );
    vNeck.rotation.x = Math.PI;
    vNeck.scale.set(1.1, 1, 0.35);
    vNeck.position.set(0, 0.375 * s, 0.132 * s);
    spine.add(vNeck);
    const shirtFlapGeo = trackGeo(new THREE.BoxGeometry(0.048 * s, 0.034 * s, 0.014 * s));
    for (const side of [-1, 1]) {
      const sf = new THREE.Mesh(shirtFlapGeo, underShirtMat);
      sf.position.set(side * 0.044 * s, 0.435 * s, 0.12 * s);
      sf.rotation.z = side * -0.38;
      spine.add(sf);
    }
  } else if (cfg.outfitLayer === 'sweater' && underShirtMat) {
    // Subtle crisp shirt collar peeking above crew-neck sweater (QA Eng)
    const peekCollar = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.08 * s, 0.012 * s, 6, 16)),
      underShirtMat,
    );
    peekCollar.rotation.x = Math.PI / 2;
    peekCollar.position.y = 0.468 * s;
    spine.add(peekCollar);
  } else if (cfg.outfitLayer === 'tactical') {
    // Tactical shoulder epaulets + dual chest pocket flaps
    const epauletGeo = trackGeo(new THREE.BoxGeometry(0.082 * s, 0.016 * s, 0.044 * s));
    const pocketFlapGeo = trackGeo(new THREE.BoxGeometry(0.062 * s, 0.022 * s, 0.012 * s));
    for (const side of [-1, 1]) {
      const ep = new THREE.Mesh(epauletGeo, trimMat);
      ep.position.set(side * 0.155 * s * shoulderWScale, 0.45 * s, 0);
      ep.rotation.z = side * -0.1;
      spine.add(ep);

      const pf = new THREE.Mesh(pocketFlapGeo, trimMat);
      pf.position.set(side * 0.088 * s * shoulderWScale, 0.305 * s, 0.138 * s);
      spine.add(pf);
    }
  }

  // Role-specific chest accent / scarf / badge
  if (cfg.prop === 'scarf') {
    const scarfMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x22a6b3, roughness: 0.86, metalness: 0.03 }),
    );
    const scarf = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.104 * s, 0.034 * s, 10, 18)),
      scarfMat,
    );
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.44 * s;
    spine.add(scarf);
    // Layered draped front scarf tail
    const scarfTail = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.032 * s, 0.18 * s, 6, 10)),
      scarfMat,
    );
    scarfTail.scale.set(1.05, 1, 0.42);
    scarfTail.position.set(0.058 * s, 0.315 * s, 0.142 * s);
    scarfTail.rotation.z = -0.12;
    spine.add(scarfTail);
  } else if (cfg.prop === 'badge') {
    const badge = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.026 * s, 0.022 * s, 0.012 * s, 6)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.88, roughness: 0.2 })),
    );
    badge.rotation.x = Math.PI / 2;
    badge.position.set(0.092 * s * shoulderWScale, 0.345 * s, 0.142 * s);
    spine.add(badge);
  }

  // Neck & Head (smooth tapered neck + sculpted oval head + subtle facial contour)
  const neck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.048 * s, 0.058 * s, 0.095 * s, 12)),
    skinMat,
  );
  neck.position.y = 0.478 * s;
  spine.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.525 * s;
  spine.add(head);

  const skull = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.11 * s, 18, 16)),
    skinMat,
  );
  skull.scale.set(0.91, 1.07, 0.96);
  skull.position.y = 0.1 * s;
  skull.castShadow = true;
  head.add(skull);

  // Subtle sculpted facial features (eyes + catchlights, brows, sculpted nose, curved mouth, ears)
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.012 * s, 8, 8));
  const eyeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x162032, roughness: 0.18, metalness: 0.1 }));
  const catchlightGeo = trackGeo(new THREE.SphereGeometry(0.0038 * s, 6, 6));
  const catchlightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  const browGeo = trackGeo(new THREE.CapsuleGeometry(0.0036 * s, 0.022 * s, 4, 6));
  const earGeo = trackGeo(new THREE.SphereGeometry(0.021 * s, 8, 8));
  for (const side of [-1, 1]) {
    const ex = side * 0.034 * s;
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(ex, 0.108 * s, 0.097 * s);
    head.add(eye);

    const catchlight = new THREE.Mesh(catchlightGeo, catchlightMat);
    catchlight.position.set(ex + 0.004 * s, 0.112 * s, 0.107 * s);
    head.add(catchlight);

    const brow = new THREE.Mesh(browGeo, hairMat);
    brow.rotation.z = Math.PI / 2 + side * -0.08;
    brow.position.set(ex, 0.128 * s, 0.097 * s);
    head.add(brow);

    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.scale.set(0.52, 1.0, 0.72);
    ear.position.set(side * 0.1 * s, 0.096 * s, 0.002 * s);
    head.add(ear);
  }

  const nose = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.0065 * s, 0.018 * s, 4, 8)),
    skinMat,
  );
  nose.rotation.x = -0.14;
  nose.position.set(0, 0.088 * s, 0.102 * s);
  head.add(nose);

  const mouth = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.004 * s, 0.024 * s, 4, 8)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: cfg.isStylizedFeminine ? 0xe06c7e : cfg.isSkirt ? 0xd27a72 : 0xb97b68,
        roughness: cfg.isStylizedFeminine ? 0.38 : cfg.isSkirt ? 0.48 : 0.65,
      }),
    ),
  );
  mouth.rotation.z = Math.PI / 2;
  mouth.position.set(0, 0.056 * s, 0.097 * s);
  head.add(mouth);

  // Delicate feminine accents for the female designer/artist (subtle cheek blush + pearl stud earrings)
  if (cfg.isStylizedFeminine) {
    const blushMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf497a3,
        roughness: 0.78,
        transparent: true,
        opacity: 0.34,
      }),
    );
    const blushGeo = trackGeo(new THREE.SphereGeometry(0.017 * s, 8, 8));
    const earringMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.2, metalness: 0.85 }),
    );
    const earringGeo = trackGeo(new THREE.SphereGeometry(0.0075 * s, 8, 8));
    for (const side of [-1, 1]) {
      const blush = new THREE.Mesh(blushGeo, blushMat);
      blush.scale.set(1.15, 0.65, 0.35);
      blush.position.set(side * 0.054 * s, 0.084 * s, 0.086 * s);
      head.add(blush);

      const earring = new THREE.Mesh(earringGeo, earringMat);
      earring.position.set(side * 0.104 * s, 0.078 * s, 0.01 * s);
      head.add(earring);
    }
  }

  // Glasses for Dev Lead / Test Lead / A11y / QA Eng (frames + bridge + snug temple arms to ears)
  if (cfg.hasGlasses) {
    const glassRimMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.22, metalness: 0.8 }),
    );
    const lensGeo = trackGeo(new THREE.TorusGeometry(0.022 * s, 0.0038 * s, 6, 14));
    const templeGeo = trackGeo(new THREE.BoxGeometry(0.004 * s, 0.004 * s, 0.098 * s));
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(lensGeo, glassRimMat);
      lens.position.set(side * 0.034 * s, 0.108 * s, 0.105 * s);
      head.add(lens);

      const temple = new THREE.Mesh(templeGeo, glassRimMat);
      temple.position.set(side * 0.086 * s, 0.108 * s, 0.055 * s);
      temple.rotation.y = side * 0.24;
      head.add(temple);
    }
    const bridge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.022 * s, 0.0038 * s, 0.004 * s)),
      glassRimMat,
    );
    bridge.position.set(0, 0.11 * s, 0.106 * s);
    head.add(bridge);
  }

  // Sculptural multi-part hairstyles & snug headwear (zero floating, zero skull clipping)
  const hairCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.117 * s, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)),
    hairMat,
  );
  hairCap.scale.set(0.95, 1.08, 1.0);
  hairCap.position.set(0, 0.11 * s, -0.006 * s);
  hairCap.castShadow = true;
  head.add(hairCap);

  if (cfg.hairStyle === 'wavy_long') {
    // Layered wavy back hair + parted side-swept bangs + curved cheek-framing locks
    const backHairUpper = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.104 * s, 0.122 * s, 0.2 * s, 14)),
      hairMat,
    );
    backHairUpper.position.set(0, 0.015 * s, -0.044 * s);
    backHairUpper.scale.set(1.06, 1, 0.68);
    backHairUpper.castShadow = true;
    head.add(backHairUpper);

    const backHairWave = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.12 * s, 0.098 * s, 0.14 * s, 14)),
      hairMat,
    );
    backHairWave.position.set(0, -0.115 * s, -0.052 * s);
    backHairWave.scale.set(1.1, 1, 0.6);
    head.add(backHairWave);

    // Soft parted front bangs
    const bangGeo = trackGeo(new THREE.CapsuleGeometry(0.024 * s, 0.068 * s, 6, 10));
    for (const side of [-1, 1]) {
      const bang = new THREE.Mesh(bangGeo, hairMat);
      bang.position.set(side * 0.052 * s, 0.172 * s, 0.072 * s);
      bang.rotation.z = side * -0.58;
      bang.rotation.x = 0.25;
      head.add(bang);
    }

    // Layered front side locks framing face
    const lockGeo = trackGeo(new THREE.CapsuleGeometry(0.026 * s, 0.155 * s, 6, 10));
    for (const side of [-1, 1]) {
      const lock = new THREE.Mesh(lockGeo, hairMat);
      lock.position.set(side * 0.092 * s, 0.03 * s, 0.034 * s);
      lock.rotation.z = side * -0.14;
      head.add(lock);
    }
  } else if (cfg.hairStyle === 'chic_artist_waves') {
    // Tilt hairCap slightly backward so the hairline sits cleanly above the brows, keeping eyes & face 100% clear
    hairCap.rotation.x = -0.52;
    hairCap.position.set(0, 0.124 * s, -0.016 * s);

    // Stylish soft layered waves with warm honey-caramel highlights, curtain bangs & rose-gold hairpin
    const highlightHairMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xa6633d, roughness: 0.54, metalness: 0.08 }),
    );
    const clipMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.24, metalness: 0.78 }),
    );

    const backUpper = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.106 * s, 0.128 * s, 0.21 * s, 16)),
      hairMat,
    );
    backUpper.position.set(0, 0.01 * s, -0.044 * s);
    backUpper.scale.set(1.08, 1, 0.7);
    backUpper.castShadow = true;
    head.add(backUpper);

    const backWave = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.126 * s, 0.104 * s, 0.16 * s, 16)),
      hairMat,
    );
    backWave.position.set(0, -0.125 * s, -0.052 * s);
    backWave.scale.set(1.12, 1, 0.62);
    head.add(backWave);

    // Soft airy curtain bangs parting delicately above the brows to frame the temples
    const curtainGeo = trackGeo(new THREE.CapsuleGeometry(0.02 * s, 0.068 * s, 6, 10));
    for (const side of [-1, 1]) {
      const bang = new THREE.Mesh(curtainGeo, side === 1 ? highlightHairMat : hairMat);
      bang.position.set(side * 0.062 * s, 0.168 * s, 0.066 * s);
      bang.rotation.z = side * -0.62;
      bang.rotation.x = 0.16;
      head.add(bang);
    }

    // Layered cheek-framing front waves with subtle warm caramel highlights
    const waveLockGeo = trackGeo(new THREE.CapsuleGeometry(0.024 * s, 0.17 * s, 6, 10));
    for (const side of [-1, 1]) {
      const outerLock = new THREE.Mesh(waveLockGeo, hairMat);
      outerLock.position.set(side * 0.102 * s, 0.02 * s, 0.022 * s);
      outerLock.rotation.z = side * -0.1;
      head.add(outerLock);

      const innerHighlight = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.014 * s, 0.14 * s, 5, 8)),
        highlightHairMat,
      );
      innerHighlight.position.set(side * 0.095 * s, 0.028 * s, 0.038 * s);
      innerHighlight.rotation.z = side * -0.14;
      head.add(innerHighlight);
    }

    // Chic rose-gold designer hair clip tucked on the left temple
    const hairClip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.032 * s, 0.01 * s, 0.009 * s)),
      clipMat,
    );
    hairClip.position.set(-0.084 * s, 0.158 * s, 0.062 * s);
    hairClip.rotation.y = -0.45;
    hairClip.rotation.z = 0.25;
    head.add(hairClip);
  } else if (cfg.hairStyle === 'short_neat') {
    // Sculpted curved multi-part side-swept quiff & tapered temple hair (zero boxy blocks)
    const crownVolume = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.094 * s, 14, 10)),
      hairMat,
    );
    crownVolume.scale.set(1.08, 0.54, 1.05);
    crownVolume.position.set(0.008 * s, 0.194 * s, 0.012 * s);
    head.add(crownVolume);

    const sweepFringe = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.026 * s, 0.095 * s, 6, 10)),
      hairMat,
    );
    sweepFringe.rotation.z = Math.PI / 2 - 0.18;
    sweepFringe.rotation.y = 0.12;
    sweepFringe.position.set(0.014 * s, 0.182 * s, 0.068 * s);
    head.add(sweepFringe);

    const sideTaperGeo = trackGeo(new THREE.CapsuleGeometry(0.018 * s, 0.055 * s, 5, 8));
    for (const side of [-1, 1]) {
      const taper = new THREE.Mesh(sideTaperGeo, hairMat);
      taper.position.set(side * 0.096 * s, 0.128 * s, 0.004 * s);
      head.add(taper);
    }
  } else if (cfg.hairStyle === 'curly') {
    // Organic clustered curly crown hugging skull cleanly (A11y)
    const curlGeo = trackGeo(new THREE.DodecahedronGeometry(0.048 * s, 1));
    const curlOffsets: [number, number, number, number][] = [
      [0, 0.212, 0.01, 1.08],
      [-0.062, 0.196, 0.022, 1.0],
      [0.062, 0.196, 0.022, 1.0],
      [-0.088, 0.152, -0.018, 0.94],
      [0.088, 0.152, -0.018, 0.94],
      [-0.045, 0.184, -0.068, 0.96],
      [0.045, 0.184, -0.068, 0.96],
      [0, 0.155, -0.088, 0.92],
    ];
    for (const [cx, cy, cz, cs] of curlOffsets) {
      const curl = new THREE.Mesh(curlGeo, hairMat);
      curl.position.set(cx * s, cy * s, cz * s);
      curl.scale.setScalar(cs);
      head.add(curl);
    }
  } else if (cfg.hairStyle === 'bob') {
    // Sleek curved bob with rounded nape + cheek-hugging side panels + parted bangs
    const bobBack = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.116 * s, 14, 12)),
      hairMat,
    );
    bobBack.scale.set(1.0, 0.96, 0.88);
    bobBack.position.set(0, 0.072 * s, -0.022 * s);
    head.add(bobBack);

    const sideBobGeo = trackGeo(new THREE.CapsuleGeometry(0.026 * s, 0.105 * s, 6, 10));
    for (const side of [-1, 1]) {
      const sb = new THREE.Mesh(sideBobGeo, hairMat);
      sb.position.set(side * 0.092 * s, 0.068 * s, 0.026 * s);
      sb.rotation.z = side * 0.1;
      head.add(sb);
    }
    const bobBang = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.02 * s, 0.086 * s, 5, 8)),
      hairMat,
    );
    bobBang.rotation.z = Math.PI / 2 - 0.14;
    bobBang.position.set(-0.012 * s, 0.176 * s, 0.072 * s);
    head.add(bobBang);
  } else if (cfg.hairStyle === 'ponytail') {
    // Swept-back crown + soft side wisps + sleek accent tie + curved flowing two-part ponytail
    const wispGeo = trackGeo(new THREE.CapsuleGeometry(0.016 * s, 0.065 * s, 5, 8));
    for (const side of [-1, 1]) {
      const wisp = new THREE.Mesh(wispGeo, hairMat);
      wisp.position.set(side * 0.086 * s, 0.105 * s, 0.052 * s);
      wisp.rotation.z = side * -0.18;
      head.add(wisp);
    }
    const tie = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.03 * s, 0.008 * s, 6, 12)),
      accentMat,
    );
    tie.position.set(0, 0.122 * s, -0.106 * s);
    head.add(tie);

    const ponyUpper = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.036 * s, 0.11 * s, 6, 10)),
      hairMat,
    );
    ponyUpper.position.set(0, 0.075 * s, -0.132 * s);
    ponyUpper.rotation.x = 0.44;
    head.add(ponyUpper);

    const ponyTip = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.034 * s, 0.1 * s, 10)),
      hairMat,
    );
    ponyTip.rotation.x = Math.PI + 0.16;
    ponyTip.position.set(0, -0.025 * s, -0.164 * s);
    head.add(ponyTip);
  } else if (cfg.hairStyle === 'reception_updo') {
    // Elegant front-desk chignon updo with soft side-swept bangs, cheek-framing strands, and gold hair pin accent
    const backSweep = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.114 * s, 16, 12)),
      hairMat,
    );
    backSweep.scale.set(0.98, 0.96, 0.92);
    backSweep.position.set(0, 0.088 * s, -0.022 * s);
    head.add(backSweep);

    // Sculpted low chignon bun at nape
    const chignon = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.062 * s, 14, 12)),
      hairMat,
    );
    chignon.scale.set(1.08, 0.88, 0.92);
    chignon.position.set(0, 0.062 * s, -0.116 * s);
    chignon.castShadow = true;
    head.add(chignon);

    // Refined gold hairband / chignon ring accent
    const chignonRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.056 * s, 0.007 * s, 8, 16)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.24, metalness: 0.86 })),
    );
    chignonRing.position.set(0, 0.072 * s, -0.104 * s);
    head.add(chignonRing);

    // Soft side-swept bangs
    const sideBang = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.022 * s, 0.082 * s, 6, 10)),
      hairMat,
    );
    sideBang.rotation.z = Math.PI / 2 - 0.24;
    sideBang.rotation.y = 0.18;
    sideBang.position.set(0.018 * s, 0.175 * s, 0.074 * s);
    head.add(sideBang);

    // Delicate face-framing side wisps
    const wispGeo = trackGeo(new THREE.CapsuleGeometry(0.018 * s, 0.085 * s, 6, 8));
    for (const side of [-1, 1]) {
      const wisp = new THREE.Mesh(wispGeo, hairMat);
      wisp.position.set(side * 0.09 * s, 0.086 * s, 0.044 * s);
      wisp.rotation.z = side * -0.14;
      head.add(wisp);
    }
  } else if (cfg.hairStyle === 'cap') {
    // Snug security cap with domed crown, curved visor & metallic gold emblem
    const capMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f1c33, roughness: 0.58, metalness: 0.14 }),
    );
    const capCrown = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.119 * s, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56)),
      capMat,
    );
    capCrown.scale.set(0.98, 0.88, 1.02);
    capCrown.position.set(0, 0.148 * s, 0);
    head.add(capCrown);

    const capBand = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.116 * s, 0.118 * s, 0.032 * s, 16)),
      capMat,
    );
    capBand.position.set(0, 0.156 * s, 0);
    head.add(capBand);

    const visor = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.115 * s, 0.118 * s, 0.014 * s, 16, 1, false, -Math.PI * 0.42, Math.PI * 0.84)),
      capMat,
    );
    visor.scale.set(0.95, 1, 1.15);
    visor.position.set(0, 0.144 * s, 0.068 * s);
    visor.rotation.x = 0.1;
    head.add(visor);

    const capEmblem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.015 * s, 0.013 * s, 0.008 * s, 6)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.88, roughness: 0.2 })),
    );
    capEmblem.rotation.x = Math.PI / 2;
    capEmblem.position.set(0, 0.184 * s, 0.114 * s);
    head.add(capEmblem);
  } else if (cfg.hairStyle === 'hardhat') {
    // Snug contoured QA safety helmet with rounded brim & sculpted reinforcement ridge
    const helmetMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.32, metalness: 0.14 }),
    );
    const dome = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.13 * s, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56)),
      helmetMat,
    );
    dome.position.set(0, 0.144 * s, 0);
    dome.castShadow = true;
    head.add(dome);
    const brim = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.14 * s, 0.148 * s, 0.016 * s, 18)),
      helmetMat,
    );
    brim.scale.set(1.0, 1.0, 1.16);
    brim.position.set(0, 0.148 * s, 0.02 * s);
    head.add(brim);
    const ridge = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.015 * s, 0.14 * s, 6, 8)),
      helmetMat,
    );
    ridge.rotation.x = Math.PI / 2;
    ridge.position.set(0, 0.27 * s, 0);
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

  // Head anchor for 2D nameplate/bubble projection (clears tall headwear cleanly)
  const headWorldAnchor = new THREE.Object3D();
  headWorldAnchor.position.set(0, 0.34 * s, 0);
  head.add(headWorldAnchor);

  // Arms helper (tapered tailored sleeves + wrist cuffs + spherical shoulder & elbow caps)
  const upperArmLen = 0.28 * s;
  const forearmLen = 0.25 * s;
  const jointCapGeo = trackGeo(new THREE.SphereGeometry(0.056 * s, 12, 10));
  const upperArmGeo = trackGeo(new THREE.CylinderGeometry(0.055 * s, 0.046 * s, upperArmLen, 12));
  const forearmGeo = trackGeo(new THREE.CylinderGeometry(0.045 * s, 0.035 * s, forearmLen, 12));
  const wristCuffGeo = trackGeo(new THREE.CylinderGeometry(0.039 * s, 0.037 * s, 0.034 * s, 12));
  const handGeo = trackGeo(new THREE.SphereGeometry(0.035 * s, 10, 8));

  function buildArm(side: -1 | 1): { shoulder: THREE.Group; elbow: THREE.Group } {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.216 * s * shoulderWScale, 0.402 * s, 0);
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

    const cuff = new THREE.Mesh(wristCuffGeo, cuffMat);
    cuff.position.y = -forearmLen + 0.017 * s;
    elbow.add(cuff);

    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.scale.set(0.82, 1.15, 0.65);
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

  // Subtle held ceramic coffee mug prop on right hand (shared pooled geometry & material across all rigs)
  const coffeeMug = new THREE.Group();
  coffeeMug.position.set(0.01 * s, -forearmLen - 0.035 * s, 0.055 * s);
  coffeeMug.rotation.x = 0.25;
  coffeeMug.scale.setScalar(s);
  const mugMesh = new THREE.Mesh(pool.coffeeMugGeo, pool.coffeeMugMat);
  mugMesh.userData = { characterId, kind, role };
  coffeeMug.add(mugMesh);
  coffeeMug.visible = false;
  rightArm.elbow.add(coffeeMug);

  // Legs helper (tapered trouser silhouette + spherical hip & knee caps + sculpted rounded footwear)
  const hipCapGeo = trackGeo(new THREE.SphereGeometry(0.074 * s, 12, 10));
  const kneeCapGeo = trackGeo(new THREE.SphereGeometry(0.058 * s, 12, 10));
  const thighGeo = trackGeo(new THREE.CylinderGeometry(0.076 * s, 0.06 * s, thighLen, 12));
  const shinGeo = trackGeo(new THREE.CylinderGeometry(0.058 * s, 0.044 * s, shinLen, 12));
  const ankleHemGeo = trackGeo(new THREE.CylinderGeometry(0.049 * s, 0.048 * s, 0.026 * s, 12));
  const shoeUpperGeo = trackGeo(new THREE.CapsuleGeometry(0.044 * s, 0.1 * s, 6, 10));
  const shoeHeelGeo = trackGeo(new THREE.CylinderGeometry(0.042 * s, 0.045 * s, footH * 0.72, 12));
  const shoeMidsoleGeo = trackGeo(new THREE.CapsuleGeometry(0.046 * s, 0.105 * s, 5, 10));

  function buildLeg(side: -1 | 1): { hip: THREE.Group; knee: THREE.Group } {
    const hip = new THREE.Group();
    hip.position.set(side * 0.096 * s * hipWScale, -0.04 * s, 0);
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

    if (!cfg.isSkirt) {
      const ankleHem = new THREE.Mesh(ankleHemGeo, bottomMat);
      ankleHem.position.y = -shinLen + 0.018 * s;
      knee.add(ankleHem);
    }

    // Sculpted rounded footwear (toe-box + heel counter + contrast midsole + grounded outsole)
    const shoeUpper = new THREE.Mesh(shoeUpperGeo, shoeMat);
    shoeUpper.rotation.x = Math.PI / 2;
    shoeUpper.scale.set(1.02, 1.0, 0.62);
    shoeUpper.position.set(0, -shinLen - footH * 0.44 + 0.01 * s, 0.048 * s);
    shoeUpper.castShadow = true;
    knee.add(shoeUpper);

    const shoeHeel = new THREE.Mesh(shoeHeelGeo, shoeMat);
    shoeHeel.position.set(0, -shinLen - footH * 0.36 + 0.01 * s, -0.008 * s);
    knee.add(shoeHeel);

    const midsole = new THREE.Mesh(shoeMidsoleGeo, midsoleMat);
    midsole.rotation.x = Math.PI / 2;
    midsole.scale.set(1.06, 1.04, 0.24);
    midsole.position.set(0, -shinLen - footH * 0.78 + 0.01 * s, 0.044 * s);
    knee.add(midsole);

    const sole = new THREE.Mesh(shoeMidsoleGeo, soleMat);
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(1.08, 1.05, 0.14);
    sole.position.set(0, -shinLen - footH * 0.92 + 0.01 * s, 0.044 * s);
    knee.add(sole);

    return { hip, knee };
  }

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Merge static sub-meshes within each of the 11 articulated bone groups to slash draw calls
  // while preserving every role's silhouette, hair, facial details, and joint hierarchy.
  // Restrict shadow casting to the 5 primary coarse body groups (pelvis, spine, head, left/right thighs).
  const charMeta = { characterId, kind, role };
  mergeStaticBoneGroup(pelvis, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
    receiveShadow: true,
  });
  mergeStaticBoneGroup(spine, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
    receiveShadow: true,
  });
  mergeStaticBoneGroup(head, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
  });
  mergeStaticBoneGroup(leftArm.shoulder, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(leftArm.elbow, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(rightArm.shoulder, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(rightArm.elbow, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(leftLeg.hip, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
  });
  mergeStaticBoneGroup(leftLeg.knee, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(rightLeg.hip, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
  });
  mergeStaticBoneGroup(rightLeg.knee, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });

  // Dispose temporary unmerged geometries and unused temporary materials immediately
  const retainedMaterials = new Set(ownedMaterials);
  tempGeometries.forEach((g) => g.dispose());
  tempMaterials.forEach((m) => {
    if (!retainedMaterials.has(m)) {
      m.dispose();
    }
  });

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
    coffeeMug,
    stridePhase: hashCharacterSeed(characterId) * Math.PI * 2,
    microSeed: hashCharacterSeed(characterId),
    walkWeight: 0,
    sitWeight: 0,
    standingPelvisY,
    role,
    dispose() {
      // Only dispose character-owned merged geometries and materials; never dispose shared pool resources
      ownedGeometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
    },
  };
}
