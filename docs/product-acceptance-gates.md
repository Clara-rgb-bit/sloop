# AI Office Product Acceptance Gates (`Clara-rgb-bit/sloop`)

Every pull request targeting `main` must explicitly verify the 4 Product Manager acceptance gates below (or provide a clear `N/A` rationale **only** when every changed file falls inside the fail-closed documentation/template allowlist).

The blocking `pr-acceptance` job inside `.github/workflows/ci.yml` validates your PR description and changed file list via `scripts/validate-pr-acceptance.mjs --strict`, posts a Markdown summary, and emits `::error::` annotations on failure. Failing `pr-acceptance` fails `CI` and blocks `.github/workflows/auto-merge.yml` until the PR description is updated (`pull_request: [opened, edited, synchronize, reopened, ready_for_review]`).

---

## The 4 PM Acceptance Gates

### 1. 5-Stage Transitions (`5-stage transitions`)
- **What it verifies**: The bottom lifecycle navigation bar (`派活` → `分发` → `工作` → `上线` → `待机`) and the active phase's sub-step selector (`intake_translate`, `pm_analysis`, `dev_dispatch`, `pr_review`, `qa_ci`, `gate_audit`, `deploy_release`) stay synchronized with the header phase badge, 3D choreography, and post-release wrap-up into break mode (`.is-break-mode`).
- **How to verify locally**:
  1. Run `npm test` (including `src/__tests__/VirtualOffice.test.tsx`).
  2. Run `npm run build && npm run test:webgl` (verifies all 5 lifecycle phases, `pm_analysis`, `qa_ci`, `gate_audit` sub-steps, and Break Mode in headless Chromium).

### 2. Flicker-Free 3D Orbit (`flicker-free 3D orbit`)
- **What it verifies**: Dragging the 3D virtual office camera, scrolling to zoom, switching camera presets, and clicking reset never produce blank/black frames or `webglcontextlost` events; all 11 flagship Mixamo character GLBs (`clara.glb`, `dev-lead.glb`, `artist.glb`, `receptionist.glb`, `perf.glb`, `pm.glb`, `qa-lead.glb`, `a11y.glb`, `dev-eng.glb`, `qa-eng.glb`, `ops.glb`) and all 5 required furniture GLBs (`glam-velvet-sofa.glb`, `sheen-chair.glb`, `potted-plant.glb`, `coffee-mug.glb`, `mech-keyboard.glb`) pass budgets and load cleanly.
- **3D asset budgets (`npm run validate:characters`)**:
  - **Character GLBs (`public/models/characters/`)**: `<= 750 KiB` per character, `<= 45,000` triangles, Mixamo rig (`>= 44` joints), embedded WebP textures (`<= 1024px` baseColor, `<= 512px` normal / metallicRoughness).
  - **Furniture GLBs (`public/models/furniture/`)**: `<= 300 KiB` per furniture asset, `<= 15,000` triangles, `<= 256px` embedded WebP textures, no `KHR_materials_variants`.
  - **Total `public/models/` budget**: `<= 4.5 MiB` across all character and furniture assets.
- **Accepted visual invariants & multi-angle close-up checks**:
  - **11/11 GLB rigs**: All 11 flagship Mixamo character GLBs load and bind cleanly (`data-glb-rigs="11/11"`).
  - **0 handheld mugs**: Characters never hold floating/handheld coffee mugs.
  - **No solo talking gestures**: Talking animations only trigger during active two-character handoffs or social dialogue, never solo.
  - **Seated hand grounding**: Seated characters' hands remain properly grounded on their desks/keyboards without clipping or floating.
  - **0 compact overhead badges**: Characters render without cluttered compact overhead status badges.
  - **Mandatory multi-angle close-up 3D visual checks**: Any PR modifying 3D characters, furniture, lighting, or scene layout must capture and inspect multi-angle close-up WebGL screenshots (front, side, rear, and seated/desk angles) to verify proportions, grounding, and zero clipping.
- **How to verify locally**:
  1. Run `npm run validate:characters` to verify all 11 flagship Mixamo character GLBs under `public/models/characters/` and all 5 required furniture GLBs under `public/models/furniture/` within the `4.5 MiB` total budget.
  2. Run `npm run build && npm run test:webgl` and confirm desktop (`1280x800`) and mobile (`390x844`) non-blank unfiltered PNG verification, orbit/preset frame differences, multi-angle close-up 3D visual checks, and `data-glb-rigs` / `data-glb-furniture` readiness.

### 3. Deadlock-Free Navigation (`deadlock-free navigation`)
- **What it verifies**: 3D characters navigate corridors, workstations, glass meeting room, and break lounge without deadlocks or furniture clipping, and UI keyboard navigation (`Tab`, `Escape`, focus traps, sub-step popover) never traps or loses focus.
- **How to verify locally**:
  1. Run `npm test` (covers `Office3DLayout.test.ts`, `AccessibilityP1.test.tsx`, `AccessibilityP2.test.tsx`, and `VirtualOffice.test.tsx`).
  2. Run `npm run build && npm run test:webgl` to verify `Tab` and `Escape` navigation flows.

### 4. Zero Console Errors (`zero console errors`)
- **What it verifies**: Zero browser `console.error`, zero uncaught `pageerror`, zero `webglcontextlost`, zero failed network / HTTP 4xx-5xx asset requests (including `/models/`), zero Vitest `act(...)` warnings, entry JS bundle `< 100 KiB` gzip (`LIMIT_BYTES=102400`), entry CSS bundle `< 70 KiB` raw (`CSS_LIMIT_BYTES=71680`), `SHOW_GITHUB_UI=false` / `AI Office` demo neutrality (page title `AI Office`, zero GitHub links, repo slugs, or bot badges in the default demo UI), and zero horizontal overflow on desktop (`1280x800`) and mobile (`390x844`).
- **How to verify locally**:
  1. Run `npm run typecheck && npm run lint && npm test && npm run validate:characters && npm run build`.
  2. Run `npm run test:webgl` and confirm `0 errors`, `assertGitHubUiNeutrality` pass (`SHOW_GITHUB_UI=false` / `AI Office`), and `scrollWidth <= innerWidth` for both desktop and mobile viewports.

---

## Valid `N/A` Exemption Rules (Fail-Closed Allowlist & 1-to-1 Matching)

`scripts/validate-pr-acceptance.mjs` enforces a **fail-closed documentation/template allowlist**. You may mark unaffected gates `N/A` **with a brief rationale** on the same line **only** when **every** changed file in the PR is inside:
- `README.md`
- `LICENSE`
- `docs/`
- `.github/ISSUE_TEMPLATE/`
- `.github/PULL_REQUEST_TEMPLATE.md`

```markdown
- [x] **Gate 2 — Flicker-Free 3D Orbit**: N/A — documentation-only PR, no Three.js or UI changes.
```

Rules (enforced as blocking checks in CI):
- **One checkbox per gate (strict 1-to-1 matching)**: `## PM Acceptance Gates` must contain **exactly one** dedicated checkbox line per gate. A single checkbox line matching keywords for 2 or more gates fails as `ambiguous_gate_line`, and multiple checkbox lines matching the same gate fail as `duplicate_gate_entry`.
- **Checked before `N/A`**: Every gate checkbox must be checked (`- [x]`); unchecked `- [ ]` lines fail as `unchecked` even if they contain `N/A`.
- **Rationale required**: Always provide a concrete reason after `N/A` (bare `N/A` without a reason fails as `na_missing_rationale`).
- **Fail-closed default protection**: Any PR modifying **any** file outside the 5 allowlisted documentation/template paths above (including runtime `src/`, `src/config/`, `src/types/`, `public/models/`, `shared/`, `functions/`, `.github/workflows/`, `scripts/validate-pr-acceptance.mjs`, `scripts/webgl-smoke.mjs`, `scripts/validate-character-glbs.mjs`, 3D asset scripts, `vite.config.ts`, `package.json`, or any newly added directory) **must** verify all 4 gates — marking any gate `N/A` fails the blocking `pr-acceptance` CI job (`na_disallowed_for_paths`).
