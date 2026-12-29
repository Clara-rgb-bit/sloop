## Summary

<!-- Briefly describe what changed and why. -->

## Related Issue / Context

<!-- Link relevant issue(s) or requirement spec(s). -->

## PM Acceptance Gates

The blocking `pr-acceptance` job in `.github/workflows/ci.yml` enforces all 4 gates below before merge or auto-merge using **strict 1-to-1 matching** (exactly one dedicated checkbox line per gate; multi-gate lines and duplicate gate entries fail CI). `N/A — <short reason>` is permitted **only** when every changed file falls inside the fail-closed documentation/template allowlist (`README.md`, `LICENSE`, `docs/`, `.github/ISSUE_TEMPLATE/`, `.github/PULL_REQUEST_TEMPLATE.md`); any other path (including runtime code, `shared/`, `public/models/`, `.github/workflows/`, and `scripts/`) disallows `N/A` (see [`docs/product-acceptance-gates.md`](docs/product-acceptance-gates.md)).

- [ ] **Gate 1 — 5-Stage Transitions**: Verified `派活` → `分发` → `工作` → `上线` → `待机` phase transitions and sub-step selection (`intake_translate`, `pm_analysis`, `dev_dispatch`, `pr_review`, `qa_ci`, `gate_audit`, `deploy_release`) without state desync.
- [ ] **Gate 2 — Flicker-Free 3D Orbit**: Verified Three.js WebGL orbit drag, wheel zoom, camera presets, camera reset, 11 flagship character GLBs + 5 furniture GLBs (`glam-velvet-sofa.glb`, `sheen-chair.glb`, `potted-plant.glb`, `coffee-mug.glb`, `mech-keyboard.glb`), and mandatory multi-angle close-up 3D visual checks render cleanly without black frames or `webglcontextlost`.
- [ ] **Gate 3 — Deadlock-Free Navigation**: Verified character corridor pathing, workstation/lounge transitions, and UI keyboard/focus navigation complete without getting stuck or clipping.
- [ ] **Gate 4 — Zero Console Errors**: Verified 0 browser `console.error`, 0 uncaught `pageerror`, `< 100 KiB` gzip entry JS, `< 70 KiB` raw entry CSS, `SHOW_GITHUB_UI=false` / `AI Office` demo neutrality, and 0 horizontal overflow on desktop (`1280x800`) and mobile (`390x844`).

### N/A Rationale (if any gate above is marked N/A)

<!-- Explain briefly why any gate marked N/A does not apply to this PR (only permitted when all changed files are in README.md, LICENSE, docs/, .github/ISSUE_TEMPLATE/, or .github/PULL_REQUEST_TEMPLATE.md). -->

## Verification

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run validate:characters` (11 flagship character GLBs + 5 furniture GLBs: `300 KiB`, `15,000` triangles, `256px` textures, `4.5 MiB` total `public/models/` budget)
- [ ] `npm run build` (entry JS `< 100 KiB` gzip, entry CSS `< 70 KiB` raw)
- [ ] `npm run test:webgl` (SwiftShader headless WebGL, 4-gate smoke, `SHOW_GITHUB_UI=false` / `AI Office` neutrality, and multi-angle close-up 3D checks)
