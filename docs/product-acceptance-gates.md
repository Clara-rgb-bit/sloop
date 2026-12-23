# Product Acceptance Gates (`Clara-rgb-bit/sloop`)

Every pull request targeting `main` should explicitly verify the 4 Product Manager acceptance gates below (or provide a clear `N/A` rationale when the change does not touch the affected surface).

The standalone advisory workflow `.github/workflows/pr-acceptance-check.yml` checks your PR description against these gates and posts a Markdown summary (plus non-blocking `::warning::` annotations for any missing items). It never blocks `.github/workflows/ci.yml` or `.github/workflows/auto-merge.yml`.

---

## The 4 PM Acceptance Gates

### 1. 5-Stage Transitions (`5-stage transitions`)
- **What it verifies**: The bottom lifecycle navigation bar (`派活` → `分发` → `工作` → `上线` → `待机`) and the active phase's sub-step selector (`intake_translate`, `pm_analysis`, `dev_dispatch`, `pr_review`, `qa_ci`, `gate_audit`, `deploy_release`) stay synchronized with the header phase badge, 3D choreography, and post-release wrap-up into break mode.
- **How to verify locally**:
  1. Run `npm test` (including `src/__tests__/VirtualOffice.test.tsx`).
  2. In `npm run dev` or `npm run preview`, click through all 5 phases (`派活`, `分发`, `工作`, `上线`, `待机`) and open the active sub-step popover to verify `pm_analysis`, `qa_ci`, and `gate_audit` are reachable.

### 2. Flicker-Free 3D Orbit (`flicker-free 3D orbit`)
- **What it verifies**: Dragging the 3D virtual office camera, scrolling to zoom, switching camera presets, and clicking reset never produce blank/black frames or `webglcontextlost` events.
- **How to verify locally**:
  1. Run `npm run build && npm run test:webgl`.
  2. Confirm desktop `1280x800` 4-step orbit drag, wheel zoom, camera preset switch, and camera reset all pass non-blank PNG verification.

### 3. Deadlock-Free Navigation (`deadlock-free navigation`)
- **What it verifies**: 3D characters navigate corridors, workstations, glass meeting room, and break lounge without deadlocks or furniture clipping, and UI keyboard navigation (`Tab`, `Escape`, `⌘K`, focus traps, sub-step popover) never traps or loses focus.
- **How to verify locally**:
  1. Run `npm test` (covers `Office3DLayout.test.ts`, `AccessibilityP1.test.tsx`, `AccessibilityP2.test.tsx`, and `VirtualOffice.test.tsx`).
  2. Manually verify keyboard focus movement across the 5-stage bar, sub-step popover, and drawers.

### 4. Zero Console Errors (`zero console errors`)
- **What it verifies**: Zero browser `console.error`, zero uncaught `pageerror`, zero `webglcontextlost`, zero Vitest `act(...)` warnings, and zero horizontal overflow on desktop (`1280x800`) and mobile (`390x844`).
- **How to verify locally**:
  1. Run `npm run typecheck && npm run lint && npm test && npm run build`.
  2. Run `npm run test:webgl` and confirm `0 errors` and `scrollWidth <= innerWidth` for both desktop and mobile viewports.

---

## Valid `N/A` Exemption Rules

For PRs that do not touch UI, 3D rendering, or browser runtime behavior (for example: documentation-only updates, GitHub workflow/template edits, or backend-only scripts), you may exempt unaffected gates by checking the box and including `N/A` **with a brief rationale** on the same line:

```markdown
- [x] **Gate 2 — Flicker-Free 3D Orbit**: N/A — documentation-only PR, no Three.js or UI changes.
```

Rules:
- Always provide a concrete reason after `N/A` (bare `N/A` without a reason triggers an advisory warning).
- Any PR modifying `src/components/`, `src/three/`, `src/styles/`, or `src/App.tsx` should verify all 4 gates rather than marking them `N/A`.
