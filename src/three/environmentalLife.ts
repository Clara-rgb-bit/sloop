import * as THREE from 'three';

/**
 * Zero-allocation lightweight environmental life for the 3D Virtual Office:
 * - Rising coffee steam wisps (1 InstancedMesh, 12 soft translucent quads)
 * - Gentle sunlit dust motes (1 InstancedMesh, 22 warm low-opacity motes)
 * - Real-time local office wall clock (1 Mesh with procedural CanvasTexture, redrawn only on minute change)
 *
 * Total draw call delta: +3 draw calls. Zero per-frame heap allocations.
 */

export const COFFEE_STEAM_COUNT = 12;
export const SUNLIT_DUST_COUNT = 22;

export interface ClockHandAngles {
  /** Radians clockwise from 12 o'clock (0 = 12:00, PI/2 = 3:00) */
  hourRad: number;
  /** Radians clockwise from 12 o'clock (0 = :00, PI/2 = :15) */
  minuteRad: number;
}

/**
 * Computes clockwise clock-hand angles (radians from 12 o'clock) for a local time.
 */
export function computeClockHandAngles(
  hours: number,
  minutes: number,
  seconds = 0,
): ClockHandAngles {
  const safeMin = ((minutes % 60) + 60) % 60 + Math.max(0, Math.min(59, seconds)) / 60;
  const safeHour = (((hours % 12) + 12) % 12) + safeMin / 60;
  return {
    hourRad: (safeHour / 12) * Math.PI * 2,
    minuteRad: (safeMin / 60) * Math.PI * 2,
  };
}

interface SteamWispSeed {
  originX: number;
  originY: number;
  originZ: number;
  phase: number;
  speed: number;
  riseHeight: number;
  swayRadius: number;
  baseScale: number;
}

interface DustMoteSeed {
  baseX: number;
  baseY: number;
  baseZ: number;
  phaseX: number;
  phaseY: number;
  phaseZ: number;
  freqX: number;
  freqY: number;
  ampX: number;
  ampY: number;
  ampZ: number;
  baseScale: number;
}

function createSoftRadialTexture(
  innerColor: string,
  outerColor: string,
  size = 32,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.55, innerColor);
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function drawWallClockCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  hours: number,
  minutes: number,
): void {
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.46;

  ctx.clearRect(0, 0, size, size);

  // Outer brushed dark titanium bezel
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 3, 0, Math.PI * 2);
  ctx.fillStyle = '#1e293b';
  ctx.fill();

  // Inner obsidian dial face
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 2, 0, Math.PI * 2);
  ctx.fillStyle = '#0b1120';
  ctx.fill();

  // Subtle cyan rim ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 3, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 12 minimalist hour ticks
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const isMajor = i % 3 === 0;
    const innerR = radius * (isMajor ? 0.72 : 0.8);
    const outerR = radius * 0.9;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
    ctx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
    ctx.strokeStyle = isMajor ? '#f8fafc' : 'rgba(148, 163, 184, 0.6)';
    ctx.lineWidth = isMajor ? 2.4 : 1.2;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  const { hourRad, minuteRad } = computeClockHandAngles(hours, minutes, 0);

  // Hour hand (warm amber-gold)
  const hAngle = hourRad - Math.PI / 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(hAngle) * (radius * 0.48), cy + Math.sin(hAngle) * (radius * 0.48));
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Minute hand (crisp icy cyan-white)
  const mAngle = minuteRad - Math.PI / 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(mAngle) * (radius * 0.7), cy + Math.sin(mAngle) * (radius * 0.7));
  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Center pin
  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#38bdf8';
  ctx.fill();
}

export interface EnvironmentalLifeRig {
  readonly root: THREE.Group;
  readonly steamMesh: THREE.InstancedMesh;
  readonly dustMesh: THREE.InstancedMesh;
  readonly wallClockMesh: THREE.Mesh;
  /** Updates particles & clock with zero per-frame allocations. */
  update(elapsedSec: number, reducedMotion: boolean, nowDate?: Date): void;
  dispose(): void;
}

export function createEnvironmentalLife(): EnvironmentalLifeRig {
  const root = new THREE.Group();
  root.name = 'office-environmental-life';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  // Shared zero-alloc scratch transform used for all InstancedMesh matrix updates
  const dummy = new THREE.Object3D();

  // =========================================================================
  // 1. RISING COFFEE STEAM WISPS (1 InstancedMesh, 12 soft translucent quads)
  //    6 wisps above lounge coffee table (-7.85, 0.46, 1.0)
  //    6 wisps above east pantry hot-water/coffee station (10.32, 0.82, -0.55)
  // =========================================================================
  const steamGeo = new THREE.PlaneGeometry(0.11, 0.14);
  geometries.push(steamGeo);
  const steamTex = createSoftRadialTexture(
    'rgba(241, 245, 249, 0.85)',
    'rgba(241, 245, 249, 0.0)',
    32,
  );
  if (steamTex) textures.push(steamTex);

  const steamMat = new THREE.MeshBasicMaterial({
    color: 0xf1f5f9,
    ...(steamTex ? { map: steamTex } : {}),
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  materials.push(steamMat);

  const steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, COFFEE_STEAM_COUNT);
  steamMesh.name = 'coffee-steam-wisps';
  steamMesh.frustumCulled = false;
  steamMesh.renderOrder = 4;
  root.add(steamMesh);

  const steamSeeds: SteamWispSeed[] = [];
  for (let i = 0; i < COFFEE_STEAM_COUNT; i++) {
    const isLounge = i < 6;
    const localIdx = isLounge ? i : i - 6;
    const angle = (localIdx / 6) * Math.PI * 2;
    const radial = isLounge
      ? 0.06 + (localIdx % 3) * 0.05
      : 0.02 + (localIdx % 3) * 0.015;
    steamSeeds.push({
      originX: (isLounge ? -7.85 : 10.12) + Math.cos(angle) * radial,
      originY: isLounge ? 0.5 : 0.84,
      originZ: (isLounge ? 1.0 : -0.61) + Math.sin(angle) * radial,
      phase: localIdx / 6,
      speed: 0.22 + (localIdx % 3) * 0.045,
      riseHeight: 0.52 + (localIdx % 2) * 0.14,
      swayRadius: isLounge
        ? 0.045 + (localIdx % 3) * 0.015
        : 0.025 + (localIdx % 3) * 0.01,
      baseScale: 0.72 + (localIdx % 3) * 0.22,
    });
  }

  // =========================================================================
  // 2. SUNLIT DUST MOTES (1 InstancedMesh, 22 warm low-opacity motes)
  //    Drifting gently near sunlit left lounge / windows & central glass light shafts
  // =========================================================================
  const dustGeo = new THREE.PlaneGeometry(0.042, 0.042);
  geometries.push(dustGeo);
  const dustTex = createSoftRadialTexture(
    'rgba(254, 240, 199, 0.95)',
    'rgba(254, 240, 199, 0.0)',
    24,
  );
  if (dustTex) textures.push(dustTex);

  const dustMat = new THREE.MeshBasicMaterial({
    color: 0xffe8b5,
    ...(dustTex ? { map: dustTex } : {}),
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  materials.push(dustMat);

  const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, SUNLIT_DUST_COUNT);
  dustMesh.name = 'sunlit-dust-motes';
  dustMesh.frustumCulled = false;
  dustMesh.renderOrder = 4;
  root.add(dustMesh);

  const dustSeeds: DustMoteSeed[] = [];
  for (let i = 0; i < SUNLIT_DUST_COUNT; i++) {
    // Golden-ratio quasi-random placement in sunlit lounge + glass corridor shafts
    const fracA = ((i * 0.61803398875) % 1);
    const fracB = (((i + 3) * 0.38196601125) % 1);
    const fracC = (((i + 7) * 0.75487766625) % 1);
    const inLounge = i < 15;
    dustSeeds.push({
      baseX: inLounge ? -10.1 + fracA * 4.8 : -1.8 + fracA * 5.8,
      baseY: 0.75 + fracB * 2.25,
      baseZ: inLounge ? -1.4 + fracC * 5.2 : -3.8 + fracC * 4.2,
      phaseX: i * 1.13,
      phaseY: i * 1.79,
      phaseZ: i * 0.87,
      freqX: 0.19 + (i % 5) * 0.04,
      freqY: 0.23 + (i % 4) * 0.035,
      ampX: 0.16 + (i % 3) * 0.07,
      ampY: 0.11 + (i % 3) * 0.05,
      ampZ: 0.14 + (i % 4) * 0.04,
      baseScale: 0.65 + (i % 4) * 0.2,
    });
  }

  // =========================================================================
  // 3. REAL-TIME OFFICE WALL CLOCK (1 Mesh, back wall above snack shelf)
  //    Redraws its 128x128 CanvasTexture ONLY when local minute changes (0 per-frame alloc)
  // =========================================================================
  let clockCtx: CanvasRenderingContext2D | null = null;
  let clockTex: THREE.CanvasTexture | null = null;
  const CLOCK_SIZE = 128;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = CLOCK_SIZE;
    canvas.height = CLOCK_SIZE;
    clockCtx = canvas.getContext('2d');
    if (clockCtx) {
      const now = new Date();
      drawWallClockCanvas(clockCtx, CLOCK_SIZE, now.getHours(), now.getMinutes());
      clockTex = new THREE.CanvasTexture(canvas);
      clockTex.colorSpace = THREE.SRGBColorSpace;
      clockTex.needsUpdate = true;
      textures.push(clockTex);
    }
  }

  const clockGeo = new THREE.CircleGeometry(0.32, 24);
  geometries.push(clockGeo);
  const clockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    ...(clockTex ? { map: clockTex } : { color: 0x0f172a }),
    emissive: new THREE.Color(0x0f172a),
    emissiveIntensity: 0.35,
    roughness: 0.38,
    metalness: 0.15,
  });
  materials.push(clockMat);

  const wallClockMesh = new THREE.Mesh(clockGeo, clockMat);
  wallClockMesh.name = 'office-wall-clock';
  // Mounted cleanly on back wall above the snack shelf (-2.55, 2.55, -6.34) facing +Z
  wallClockMesh.position.set(-2.55, 2.55, -6.34);
  root.add(wallClockMesh);

  let lastClockMinuteKey = -1;
  let lastClockCheckElapsed = -10;
  let initializedStatic = false;

  const updateSteamAndDust = (t: number) => {
    // Update rising coffee steam wisps
    for (let i = 0; i < COFFEE_STEAM_COUNT; i++) {
      const s = steamSeeds[i];
      const u = (s.phase + t * s.speed) % 1;
      // Smooth fade-in and fade-out via scale envelope so wisps loop seamlessly
      const envelope = Math.sin(u * Math.PI);
      const scale = s.baseScale * (0.45 + 0.85 * u) * envelope;
      const swayAngle = u * Math.PI * 2 + s.phase * 6.28;

      dummy.position.set(
        s.originX + Math.cos(swayAngle) * s.swayRadius * u,
        s.originY + u * s.riseHeight,
        s.originZ + Math.sin(swayAngle) * s.swayRadius * u,
      );
      // Slight gentle billow rotation facing isometric front-left camera
      dummy.rotation.set(0, -0.35 + Math.sin(swayAngle) * 0.25, u * 0.4);
      dummy.scale.set(scale, scale * 1.25, 1);
      dummy.updateMatrix();
      steamMesh.setMatrixAt(i, dummy.matrix);
    }
    steamMesh.instanceMatrix.needsUpdate = true;

    // Update sunlit dust motes
    for (let i = 0; i < SUNLIT_DUST_COUNT; i++) {
      const d = dustSeeds[i];
      const twinkle = 0.65 + 0.35 * Math.sin(t * 0.9 + d.phaseY);
      const scale = d.baseScale * twinkle;

      dummy.position.set(
        d.baseX + Math.sin(t * d.freqX + d.phaseX) * d.ampX,
        d.baseY + Math.sin(t * d.freqY + d.phaseY) * d.ampY,
        d.baseZ + Math.cos(t * d.freqX * 0.85 + d.phaseZ) * d.ampZ,
      );
      dummy.rotation.set(0, -0.35, 0);
      dummy.scale.set(scale, scale, 1);
      dummy.updateMatrix();
      dustMesh.setMatrixAt(i, dummy.matrix);
    }
    dustMesh.instanceMatrix.needsUpdate = true;
  };

  // Seed initial matrices at t = 0 so frame 0 renders cleanly even if paused
  updateSteamAndDust(0);

  return {
    root,
    steamMesh,
    dustMesh,
    wallClockMesh,

    update(elapsedSec: number, reducedMotion: boolean, nowDate?: Date) {
      if (reducedMotion) {
        if (!initializedStatic) {
          updateSteamAndDust(0.35);
          initializedStatic = true;
        }
      } else {
        initializedStatic = false;
        updateSteamAndDust(elapsedSec);
      }

      // Check local wall clock at most once per ~5s (or when explicit `nowDate` passed in tests)
      if (
        clockCtx &&
        clockTex &&
        (nowDate !== undefined || Math.abs(elapsedSec - lastClockCheckElapsed) >= 5.0)
      ) {
        lastClockCheckElapsed = elapsedSec;
        const d = nowDate ?? new Date();
        const minuteKey = d.getHours() * 60 + d.getMinutes();
        if (minuteKey !== lastClockMinuteKey) {
          lastClockMinuteKey = minuteKey;
          drawWallClockCanvas(clockCtx, CLOCK_SIZE, d.getHours(), d.getMinutes());
          clockTex.needsUpdate = true;
        }
      }
    },

    dispose() {
      steamMesh.dispose();
      dustMesh.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
