import * as THREE from 'three';
import type { HumanRoleKey } from '../HumanCharacter3D';
import type {
  CameraPreset,
  CharacterPoseType,
  CharacterStation3D,
} from '../../three/officeLayout';
import type { SpeechBeatRole } from '../../three/handoffDialogue';
import type { LifecyclePhaseId } from '../../three/lifecycleChoreography';

export interface Office3DCharacterInput {
  id: string;
  kind: 'permanent' | 'temp' | 'ambient';
  roleKey: HumanRoleKey;
  displayName: string;
  accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  station: CharacterStation3D;
  bubble?: string;
  isSelected: boolean;
  /** True only when character is actively speaking or performing a live collaboration action */
  isSpeaking?: boolean;
  /** True when character has an active synced per-role task with live stage + progress % */
  isWorkingRole?: boolean;
  /** Sequential Q&A beat role when displaying a transient handoff speech bubble */
  speechBeatRole?: SpeechBeatRole;
  hasCoffeeCup?: boolean;
  /** True if this character's current station is a seated chair (used for seated celebration beat) */
  isSeatedStation?: boolean;
  isClara?: boolean;
  isSyncPulsing?: boolean;
  taskCount?: number;
  dispatchedByLoopId?: string;
}

export interface ProjectedOverlayItem {
  id: string;
  kind: 'permanent' | 'temp' | 'ambient';
  dispatchedByLoopId?: string;
  displayName: string;
  accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  bubble?: string;
  /** True when expanded into full nameplate (+ optional speech bubble) on hover, selection, or active speaking */
  isExpanded: boolean;
  showBubble: boolean;
  isSelected: boolean;
  isHovered?: boolean;
  isSpeaking?: boolean;
  isWorkingRole?: boolean;
  isClara?: boolean;
  taskCount?: number;
  screenX: number;
  screenY: number;
  visible: boolean;
}

export function getResponsiveFov(aspect: number): number {
  if (aspect < 0.85) return 52;
  if (aspect < 1.15) return 44;
  return 36;
}

export function getResponsivePresetCamera(
  preset: CameraPreset,
  aspect: number,
): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const pos = new THREE.Vector3(
    preset.position.x,
    preset.position.y,
    preset.position.z,
  );
  const target = new THREE.Vector3(
    preset.target.x,
    preset.target.y,
    preset.target.z,
  );

  // Pull overview camera back gracefully on portrait / mobile viewports so the full 22m studio fits cleanly
  if (preset.id === 'overview' && aspect < 1.1) {
    const scale = aspect < 0.85 ? 1.28 : 1.16;
    const offset = pos.clone().sub(target).multiplyScalar(scale);
    pos.copy(target).add(offset);
  }
  return { pos, target };
}

export interface OverlayRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface LayoutOverlayScratch {
  sorted: ProjectedOverlayItem[];
  placed: OverlayRect[];
  out: ProjectedOverlayItem[];
}

export interface TagDomStyleCache {
  x: number;
  y: number;
  initialized: boolean;
  lastTransform: string;
  lastVisible: boolean | null;
  lastEl: HTMLButtonElement | null;
  lastIsSpeaking?: boolean | null;
  lastShowBubble?: boolean | null;
}

/**
 * Resolves whether a character's speaking indicator and speech bubble should be displayed.
 * When a conversation talking pose (`chat_talk` / `present_discuss`) is downgraded to solo `idle`
 * because `!hasConversationPartner`, suppresses the conversation speaking bubble & `isSpeaking`
 * state while preserving genuine non-conversation solo status/thought bubbles.
 */
export function resolveEffectiveSpeakingOverlay(
  rawPose: CharacterPoseType,
  hasConversationPartner: boolean,
  inputIsSpeaking: boolean,
  hasBubble: boolean,
): { isSpeaking: boolean; showBubble: boolean; suppressedSoloConversation: boolean } {
  const isDowngradedTalk =
    !hasConversationPartner && (rawPose === 'chat_talk' || rawPose === 'present_discuss');
  const suppressedSoloConversation = isDowngradedTalk && inputIsSpeaking;
  return {
    isSpeaking: inputIsSpeaking && !isDowngradedTalk,
    showBubble: hasBubble && !suppressedSoloConversation,
    suppressedSoloConversation,
  };
}

/**
 * Dirty-checked DOM updater for speaking class and bubble visibility on projected 3D tags.
 * Keeps solo-downgraded conversation bubbles suppressed even when the tag remains visible
 * due to hover, selection, or active-role status.
 */
export function syncOverlaySpeakingDom(
  el: HTMLButtonElement,
  state: TagDomStyleCache,
  isSpeaking: boolean,
  showBubble: boolean,
): void {
  if (state.lastIsSpeaking !== isSpeaking) {
    el.classList.toggle('is-speaking', isSpeaking);
    state.lastIsSpeaking = isSpeaking;
  }
  if (state.lastShowBubble !== showBubble) {
    const bubbleEl = el.querySelector<HTMLElement>('.office-3d-bubble');
    if (bubbleEl) {
      bubbleEl.style.display = showBubble ? '' : 'none';
    }
    state.lastShowBubble = showBubble;
  }
}

const EXPANDED_COMPACT_OVERLAY_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, -28],
  [0, 30],
  [-24, -28],
  [24, -28],
  [0, -54],
];

const BUBBLE_COMPACT_OVERLAY_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, -56],
  [-86, -30],
  [86, -30],
  [0, -112],
  [0, 58],
  [-86, 30],
  [86, 30],
  [0, 114],
];

const EXPANDED_DESKTOP_OVERLAY_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, -28],
  [0, 32],
  [0, -56],
  [0, 60],
  [0, 92],
  [0, 124],
  [-32, -28],
  [32, -28],
  [-32, 32],
  [32, 32],
];

const BUBBLE_DESKTOP_OVERLAY_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, -64],
  [-116, -34],
  [116, -34],
  [0, -128],
  [-116, -98],
  [116, -98],
  [-180, 0],
  [180, 0],
  [0, 66],
  [-116, 34],
  [116, 34],
  [0, 132],
];

function overlayPriority(it: ProjectedOverlayItem): number {
  return (
    (it.isHovered ? 16 : 0) +
    (it.isSelected ? 12 : 0) +
    (it.isSpeaking ? 8 : 0) +
    (it.isWorkingRole ? 6 : 0) +
    (it.isClara ? 4 : 0) +
    ((it.taskCount ?? 0) > 0 ? 1 : 0)
  );
}

function compareOverlayItems(a: ProjectedOverlayItem, b: ProjectedOverlayItem): number {
  const diff = overlayPriority(b) - overlayPriority(a);
  if (diff !== 0) return diff;
  return a.screenY - b.screenY;
}

function hasOverlapWithPlaced(
  left: number,
  right: number,
  top: number,
  bottom: number,
  placed: OverlayRect[],
  placedCount: number,
): boolean {
  for (let i = 0; i < placedCount; i++) {
    const other = placed[i];
    if (left < other.right && right > other.left && top < other.bottom && bottom > other.top) {
      return true;
    }
  }
  return false;
}

/**
 * Dirty-checked DOM style writer for projected 3D overlay tags.
 * Skips redundant style & attribute assignments when coordinates and visibility are unchanged,
 * while preserving WCAG 2.2 culled-tag `visibility: hidden` and `tabIndex = -1`.
 */
export function applyOverlayTagStyle(
  el: HTMLButtonElement,
  state: TagDomStyleCache,
  x: number,
  y: number,
  visible: boolean,
): boolean {
  const elChanged = state.lastEl !== el;
  let wroteAny = false;

  if (!visible) {
    if (elChanged || state.lastVisible !== false) {
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      el.style.pointerEvents = 'none';
      el.tabIndex = -1;
      state.lastVisible = false;
      state.lastEl = el;
      wroteAny = true;
    }
    return wroteAny;
  }

  const nextTransform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
  if (elChanged || state.lastTransform !== nextTransform) {
    el.style.transform = nextTransform;
    state.lastTransform = nextTransform;
    wroteAny = true;
  }
  if (elChanged || state.lastVisible !== true) {
    el.style.opacity = '1';
    el.style.visibility = 'visible';
    el.style.pointerEvents = 'auto';
    el.tabIndex = 0;
    state.lastVisible = true;
    wroteAny = true;
  }
  state.lastEl = el;
  return wroteAny;
}

/**
 * Returns a stable per-character ref callback cached in `callbacks` so React only invokes
 * `ref(null)` on real button unmounts (preventing 1-frame tag invisibility flickers on
 * parent rerenders) while handling React StrictMode double-invocations cleanly.
 */
export function getCachedTagRefCallback(
  id: string,
  callbacks: Map<string, (el: HTMLButtonElement | null) => void>,
  domRefs: Map<string, HTMLButtonElement>,
  screenPosRefs: Map<string, TagDomStyleCache>,
): (el: HTMLButtonElement | null) => void {
  let cb = callbacks.get(id);
  if (!cb) {
    cb = (el: HTMLButtonElement | null) => {
      if (el) {
        // Re-store callback so React StrictMode ref(el)->ref(null)->ref(el) preserves identity
        callbacks.set(id, cb!);
        domRefs.set(id, el);
        let cached = screenPosRefs.get(id);
        if (!cached) {
          cached = {
            x: 0,
            y: 0,
            initialized: false,
            lastTransform: '',
            lastVisible: null,
            lastEl: null,
          };
          screenPosRefs.set(id, cached);
        }
        if (cached.lastEl !== el) {
          // Reset dirty cache when React mounts a fresh button element
          cached.lastEl = null;
          cached.lastTransform = '';
          cached.lastVisible = null;
          cached.lastIsSpeaking = null;
          cached.lastShowBubble = null;
          if (cached.initialized) {
            applyOverlayTagStyle(el, cached, cached.x, cached.y, true);
          } else {
            applyOverlayTagStyle(el, cached, 0, 0, false);
          }
        }
      } else {
        domRefs.delete(id);
        screenPosRefs.delete(id);
        callbacks.delete(id);
      }
    };
    callbacks.set(id, cb);
  }
  return cb;
}

/**
 * Builds a deterministic structural signature for character station sync so `syncCharacters`
 * skips `deconflictTargetStations` and per-rig target checks when stations & lifecyclePhase
 * have not changed.
 */
export function buildCharactersStationSignature(
  list: Office3DCharacterInput[],
  lifecyclePhase: LifecyclePhaseId,
): string {
  let sig = `${lifecyclePhase}|${list.length}`;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const st = c.station;
    sig += `|${c.id}:${c.kind}:${c.roleKey}:${st.x.toFixed(3)},${st.z.toFixed(3)},${st.pose},${st.facingY.toFixed(3)}`;
  }
  return sig;
}

/**
 * Clamps projected expanded HUD nameplates and speech bubbles strictly inside the canvas safe
 * area and runs an exact bottom-anchored 2D bounding-box collision-avoidance pass so expanded
 * nameplates and speech bubbles never overlap or clip off-screen on desktop or mobile.
 * Non-expanded items are omitted so idle characters render no overhead badge.
 *
 * When `scratch` is provided (from the 60fps RAF loop), reuses scratch arrays & rect objects
 * to avoid per-frame allocations. When omitted, stays pure and never mutates input items.
 */
export function layoutProjectedOverlays(
  items: ProjectedOverlayItem[],
  width: number,
  height: number,
  hasRightDrawerOpen = false,
  scratch?: LayoutOverlayScratch,
  keepOutRects?: ReadonlyArray<OverlayRect>,
  wideRightDrawer = false,
): ProjectedOverlayItem[] {
  const isCompact = width < 560;
  const topSafe = isCompact ? 76 : 56;
  const bottomSafe = isCompact ? (hasRightDrawerOpen ? 236 : 56) : 62;
  const leftSafe = isCompact ? 10 : 12;
  const rightSafe = !isCompact && hasRightDrawerOpen
    ? wideRightDrawer
      ? 456
      : 316
    : isCompact
      ? 10
      : 12;

  const sorted = scratch ? scratch.sorted : [];
  sorted.length = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.visible || !it.isExpanded) continue;
    const nextShowBubble = isCompact
      ? Boolean(
          it.showBubble &&
            (it.isSelected || it.isHovered || it.isSpeaking || it.isWorkingRole),
        )
      : Boolean(it.showBubble);
    if (scratch) {
      it.showBubble = nextShowBubble;
      sorted.push(it);
    } else {
      sorted.push({ ...it, showBubble: nextShowBubble });
    }
  }
  sorted.sort(compareOverlayItems);

  const placed = scratch ? scratch.placed : [];
  let placedCount = 0;
  const keepOutCount = keepOutRects ? keepOutRects.length : 0;
  for (let k = 0; k < keepOutCount; k++) {
    const kr = keepOutRects![k];
    let slot = placed[placedCount];
    if (!slot) {
      slot = { left: 0, right: 0, top: 0, bottom: 0 };
      placed[placedCount] = slot;
    }
    slot.left = kr.left;
    slot.right = kr.right;
    slot.top = kr.top;
    slot.bottom = kr.bottom;
    placedCount++;
  }
  const result = scratch ? scratch.out : [];
  result.length = 0;

  for (let i = 0; i < sorted.length; i++) {
    const it = sorted[i];
    const nameCharW = isCompact ? 9.5 : 11;
    const pillW = Math.min(
      isCompact ? 124 : 156,
      36 + it.displayName.length * nameCharW + (typeof it.taskCount === 'number' ? 22 : 0),
    );
    const bubbleW =
      it.showBubble && it.bubble
        ? Math.min(isCompact ? 164 : 212, 26 + it.bubble.length * (isCompact ? 9.5 : 10.5))
        : 0;
    const boxW = Math.max(pillW, bubbleW) + 8;
    const boxH = it.showBubble ? (isCompact ? 52 : 60) : (isCompact ? 26 : 30);

    const halfW = boxW * 0.5;
    const minX = halfW + leftSafe;
    const maxX = Math.max(minX, width - halfW - rightSafe);
    const minY = topSafe + boxH;
    const maxY = Math.max(minY, height - bottomSafe);

    const baseX = Math.max(minX, Math.min(maxX, it.screenX));
    const baseY = Math.max(minY, Math.min(maxY, it.screenY));

    const offsets = it.showBubble
      ? isCompact
        ? BUBBLE_COMPACT_OVERLAY_OFFSETS
        : BUBBLE_DESKTOP_OVERLAY_OFFSETS
      : isCompact
        ? EXPANDED_COMPACT_OVERLAY_OFFSETS
        : EXPANDED_DESKTOP_OVERLAY_OFFSETS;

    let chosenX = baseX;
    let chosenY = baseY;
    let foundClean = false;

    for (let j = 0; j < offsets.length; j++) {
      const off = offsets[j];
      const cx = Math.max(minX, Math.min(maxX, baseX + off[0]));
      const cy = Math.max(minY, Math.min(maxY, baseY + off[1]));
      if (!hasOverlapWithPlaced(cx - halfW, cx + halfW, cy - boxH, cy, placed, placedCount)) {
        chosenX = cx;
        chosenY = cy;
        foundClean = true;
        break;
      }
    }

    // If still colliding with a fixed HUD keep-out rect, push cleanly below it
    if (!foundClean && keepOutCount > 0) {
      let maxKeepOutBottom = -Infinity;
      for (let k = 0; k < keepOutCount; k++) {
        const kr = placed[k];
        if (
          baseX + halfW > kr.left &&
          baseX - halfW < kr.right &&
          baseY > kr.top &&
          baseY - boxH < kr.bottom
        ) {
          if (kr.bottom > maxKeepOutBottom) {
            maxKeepOutBottom = kr.bottom;
          }
        }
      }
      if (maxKeepOutBottom > -Infinity) {
        const belowY = Math.max(minY, Math.min(maxY, maxKeepOutBottom + boxH + 6));
        if (
          !hasOverlapWithPlaced(
            baseX - halfW,
            baseX + halfW,
            belowY - boxH,
            belowY,
            placed,
            placedCount,
          )
        ) {
          chosenX = baseX;
          chosenY = belowY;
          foundClean = true;
        } else if (it.isSelected || it.isHovered) {
          chosenX = baseX;
          chosenY = belowY;
        }
      }
    }

    // If a secondary expanded item still collides, skip it cleanly
    if (!foundClean && !it.isSelected && !it.isHovered) {
      continue;
    }

    let rect = placed[placedCount];
    if (!rect) {
      rect = { left: 0, right: 0, top: 0, bottom: 0 };
      placed[placedCount] = rect;
    }
    rect.left = chosenX - halfW;
    rect.right = chosenX + halfW;
    rect.top = chosenY - boxH;
    rect.bottom = chosenY;
    placedCount++;

    const roundedX = Math.round(chosenX);
    const roundedY = Math.round(chosenY);
    if (scratch) {
      it.screenX = roundedX;
      it.screenY = roundedY;
      result.push(it);
    } else {
      result.push({
        ...it,
        screenX: roundedX,
        screenY: roundedY,
      });
    }
  }

  return result;
}

export const WEBGL_CONTEXT_RESTORE_TIMEOUT_MS = 5000;

/**
 * Rock-steady camera, shadow, and lighting constants tuned to eliminate Z-fighting,
 * shadow shimmering, and specular strobing while dragging/orbiting the 3D studio.
 */
export const OFFICE_RENDER_STABILITY = {
  cameraNear: 0.5,
  cameraFar: 120,
  toneMappingExposure: 1.04,
  environmentIntensity: 0.3,
  shadowMapSize: 1024,
  shadowNear: 9.5,
  shadowFar: 32.5,
  shadowExtentX: 12.2,
  shadowExtentY: 9.4,
  shadowBias: -0.00025,
  shadowNormalBias: 0.04,
  pointLightCount: 4,
} as const;
