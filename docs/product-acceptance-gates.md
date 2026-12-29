# Stitch Loop Product Acceptance Gates (`Clara-rgb-bit/sloop`)

Every pull request targeting `main` must explicitly verify the 4 Product Manager acceptance gates below (or provide a clear `N/A` rationale when the change does not touch protected UI, 3D, model, data, routing, build, or shared runtime paths).

The blocking `pr-acceptance` job inside `.github/workflows/ci.yml` validates your PR description and changed file list via `scripts/validate-pr-acceptance.mjs --strict`, posts a Markdown summary, and emits `::error::` annotations on failure. Failing `pr-acceptance` fails `CI` and blocks `.github/workflows/auto-merge.yml` until the PR description is updated (`pull_request: [opened, edited, synchronize, reopened]`).

---

## The 4 PM Acceptance Gates

### 1. 5-Stage Transitions (`5-stage transitions`)
- **What it verifies**: The bottom lifecycle navigation bar (`派活` → `分发` → `工作` → `上线` → `待机`) and the active phase's sub-step selector (`intake_translate`, `pm_analysis`, `dev_dispatch`, `pr_review`, `qa_ci`, `gate_audit`, `deploy_release`) stay synchronized with the header phase badge, 3D choreography, and post-release wrap-up into break mode (`.is-break-mode`).
- **How to verify locally**:
  1. Run `npm test` (including `src/__tests__/VirtualOffice.test.tsx`).
  2. Run `npm run build && npm run test:webgl` (verifies all 5 lifecycle phases, `pm_analysis`, `qa_ci`, `gate_audit` sub-steps, and Break Mode in headless Chromium).

### 2. Flicker-Free 3D Orbit (`flicker-free 3D orbit`)
- **What it verifies**: Dragging the 3D virtual office camera, scrolling to zoom, switching camera presets, and clicking reset never produce blank/black frames or `webglcontextlost` events, and all 11 flagship Mixamo character GLBs (`clara.glb`, `dev-lead.glb`, `artist.glb`, `receptionist.glb`, `perf.glb`, `pm.glb`, `qa-lead.glb`, `a11y.glb`, `dev-eng.glb`, `qa-eng.glb`, `ops.glb`) plus furniture GLBs pass budgets and load cleanly.
- **Accepted visual invariants**:
  - **11/11 GLB rigs**: All 11 flagship Mixamo character GLBs load and bind cleanly (`data-glb-rigs="11/11"`).
  - **0 handheld mugs**: Characters never hold floating/handheld coffee mugs.
  - **No solo talking gestures**: Talking animations only trigger during active two-character handoffs or social dialogue, never solo.
  - **Seated hand grounding**: Seated characters' hands remain properly grounded on their desks/keyboards without clipping or floating.
  - **0 compact overhead badges**: Characters render without cluttered compact overhead status badges.
- **How to verify locally**:
  1. Run `npm run validate:characters` to verify all 11 flagship Mixamo GLBs under `public/models/characters/`.
  2. Run `npm run build && npm run test:webgl` and confirm desktop (`1280x800`) and mobile (`390x844`) non-blank unfiltered PNG verification, orbit/preset frame differences, and `data-glb-rigs` / `data-glb-furniture` readiness.

### 3. Deadlock-Free Navigation (`deadlock-free navigation`)
- **What it verifies**: 3D characters navigate corridors, workstations, glass meeting room, and break lounge without deadlocks or furniture clipping, and UI keyboard navigation (`Tab`, `Escape`, focus traps, sub-step popover) never traps or loses focus.
- **How to verify locally**:
  1. Run `npm test` (covers `Office3DLayout.test.ts`, `AccessibilityP1.test.tsx`, `AccessibilityP2.test.tsx`, and `VirtualOffice.test.tsx`).
  2. Run `npm run build && npm run test:webgl` to verify `Tab` and `Escape` navigation flows.

### 4. Zero Console Errors (`zero console errors`)
- **What it verifies**: Zero browser `console.error`, zero uncaught `pageerror`, zero `webglcontextlost`, zero failed network / HTTP 4xx-5xx asset requests (including `/models/`), zero Vitest `act(...)` warnings, entry JS bundle `< 100 KiB` gzip, and zero horizontal overflow on desktop (`1280x800`) and mobile (`390x844`).
- **How to verify locally**:
  1. Run `npm run typecheck && npm run lint && npm test && npm run validate:characters && npm run build`.
  2. Run `npm run test:webgl` and confirm `0 errors` and `scrollWidth <= innerWidth` for both desktop and mobile viewports.

---

## Valid `N/A` Exemption Rules

For PRs that do not touch UI, 3D rendering, 3D models, or shared runtime code (for example: documentation-only updates, GitHub workflow/template edits, or isolated scripts), you may exempt unaffected gates by checking the box and including `N/A` **with a brief rationale** on the same line:

```markdown
- [x] **Gate 2 — Flicker-Free 3D Orbit**: N/A — documentation-only PR, no Three.js or UI changes.
```

Rules (enforced as blocking checks in CI):
- Every gate checkbox must be checked (`- [x]`); unchecked `- [ ]` lines fail as `unchecked` even if they contain `N/A`.
- Always provide a concrete reason after `N/A` (bare `N/A` without a reason fails validation).
- Any PR modifying protected paths (`src/components/`, `src/three/`, `src/styles/`, `src/App.tsx`, `src/services/`, `src/hooks/`, `public/models/`, `shared/`, `functions/`, `index.html`, `src/main.tsx`, `src/data/`, `src/utils/`, `src/config/`, `public/_headers`, `public/_routes.json`, `public/workflow-state.json`, `vite.config.ts`, `package.json`, `scripts/webgl-smoke.mjs`, or `scripts/validate-character-glbs.mjs`) **must** verify all 4 gates — marking any gate `N/A` fails the blocking `pr-acceptance` CI job (`na_disallowed_for_paths`).
