## Summary

<!-- Briefly describe what changed and why. -->

## Related Issue / Context

<!-- Link relevant issue(s) or requirement spec(s). -->

## PM Acceptance Gates

The blocking `pr-acceptance` job in `.github/workflows/ci.yml` enforces all 4 gates below before merge or auto-merge. For documentation, workflow, or non-runtime PRs that do **not** modify protected paths (`src/components/`, `src/three/`, `src/styles/`, `src/App.tsx`, `src/services/`, `src/hooks/`, `public/models/`, `shared/`, `functions/`, `index.html`, `src/main.tsx`, `src/data/`, `src/utils/`, `src/config/`, `public/_headers`, `public/_routes.json`, `public/workflow-state.json`, `vite.config.ts`, `package.json`, `scripts/webgl-smoke.mjs`, `scripts/validate-character-glbs.mjs`), you may check the box and include `N/A — <short reason>` on the same line (see [`docs/product-acceptance-gates.md`](docs/product-acceptance-gates.md)).

- [ ] **Gate 1 — 5-Stage Transitions**: Verified `派活` → `分发` → `工作` → `上线` → `待机` phase transitions and sub-step selection (`intake_translate`, `pm_analysis`, `dev_dispatch`, `pr_review`, `qa_ci`, `gate_audit`, `deploy_release`) without state desync.
- [ ] **Gate 2 — Flicker-Free 3D Orbit**: Verified Three.js WebGL orbit drag, wheel zoom, camera presets, and camera reset render cleanly without black frames or `webglcontextlost`.
- [ ] **Gate 3 — Deadlock-Free Navigation**: Verified character corridor pathing, workstation/lounge transitions, and UI keyboard/focus navigation complete without getting stuck or clipping.
- [ ] **Gate 4 — Zero Console Errors**: Verified 0 browser `console.error`, 0 uncaught `pageerror`, and 0 horizontal overflow on desktop (`1280x800`) and mobile (`390x844`).

### N/A Rationale (if any gate above is marked N/A)

<!-- Explain briefly why any gate marked N/A does not apply to this PR (only permitted when protected paths are not modified). -->

## Verification

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run validate:characters` (flagship GLB size, triangle & Mixamo rig budgets)
- [ ] `npm run build` (entry JS `< 100 KiB` gzip)
- [ ] `npm run test:webgl` (SwiftShader headless WebGL & 4-gate smoke)
