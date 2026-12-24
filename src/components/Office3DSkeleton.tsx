import {
  PERMANENT_LOOP_ROSTER,
  TEMP_COLLABORATOR_ROSTER,
} from '../../shared/loopRoster';

const TOTAL_OFFICE_CHARACTERS =
  PERMANENT_LOOP_ROSTER.length + TEMP_COLLABORATOR_ROSTER.length;

/**
 * Lightweight obsidian-themed loading skeleton shown while the lazy-loaded
 * Three.js WebGL 3D Virtual Office chunk downloads asynchronously.
 */
export function Office3DSkeleton() {
  return (
    <div
      className="office-3d-skeleton"
      data-testid="office-3d-skeleton"
      role="status"
      aria-live="polite"
      aria-label="正在加载 3D 虚拟办公室引擎"
    >
      <div className="office-3d-skeleton-grid" aria-hidden="true" />
      <div className="office-3d-skeleton-glow" aria-hidden="true" />
      <div className="office-3d-skeleton-content">
        <span className="office-3d-skeleton-orb" aria-hidden="true" />
        <span className="office-3d-skeleton-title mono-value">
          LOADING 3D OFFICE ENGINE
        </span>
        <span className="office-3d-skeleton-sub">
          正在按需加载 Three.js 场景与 {TOTAL_OFFICE_CHARACTERS} 位角色编排...
        </span>
      </div>
    </div>
  );
}
