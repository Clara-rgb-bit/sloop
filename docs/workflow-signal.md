# Pre-PR Live Workflow Signal Convention (`workflow-signal`)

`https://sloop-4tt.pages.dev/` polls `/api/workflow` (`functions/api/workflow.ts`) to drive the live 3D Virtual Office workflow stage. Because GitHub Pull Requests and Actions runs only exist once coding opens a PR, `/api/workflow` also polls for an open GitHub Issue in `Clara-rgb-bit/sloop` that carries a lightweight **pre-PR workflow signal**.

Updating or commenting on a GitHub Issue does **not** trigger Cloudflare Pages rebuilds and uses the existing `api.github.com` origin already permitted by `public/_headers` CSP.

---

## 1. GitHub Issue Convention

- **Repository**: `Clara-rgb-bit/sloop`
- **Discovery**:
  1. Primary: Latest **open** issue with label `workflow-signal` (`sort=updated&direction=desc`).
  2. Fallback: If no open issue has the `workflow-signal` label, the latest **open** non-PR issue whose title starts with `[workflow-signal]` (case-insensitive).
- **Body & Comments**:
  - `/api/workflow` extracts a structured JSON signal block from a Markdown fenced code block (```` ```json ... ``` ```` or ```` ```workflow-signal ... ``` ````) or a raw JSON object body.
  - If the issue has comments, the **newest comment** containing a structured JSON signal block overrides the issue body (unless the issue body explicitly sets a newer `updatedAt` timestamp).
  - Posting a comment with `{"stage": "idle"}` or closing the issue clears the pre-PR signal immediately.

### JSON Signal Schema

```json
{
  "stage": "intake_translate",
  "task": "Add pre-PR workflow signal",
  "summary": "Clara translating user request into structured task spec",
  "requestedBy": "Clara-rgb-bit",
  "updatedAt": "2026-12-22T09:30:00Z",
  "ttlMinutes": 30
}
```

| Field | Required | Validation & Behavior |
| --- | --- | --- |
| `stage` | Yes | Strictly allowlisted to `"intake_translate"`, `"pm_analysis"`, or `"dev_dispatch"` for active signals (plus `"idle"` to clear via comment or `POST`). Any other value is ignored. |
| `task` | No | Short string; sanitized (control chars & angle brackets stripped) and truncated to 120 chars. |
| `summary` | No | Short string; sanitized and truncated to 140 chars. Displayed in the live broadcast bar and tooltip. |
| `requestedBy` | No | GitHub username handle (optional leading `@`, normalized without `@`). Emails and arbitrary strings/PII are rejected. |
| `updatedAt` | No | ISO-8601 timestamp. Falls back to the comment's or issue's `updated_at` timestamp. |
| `ttlMinutes` | No | Positive number in minutes. Defaults to `30`, capped at `120`. |

---

## 2. Precedence & TTL Expiry Rules

1. **Active Open PRs & Running CI win**: Any open PR (`dev_dispatch` for draft PRs, `qa_ci` for running/failing CI, `pr_review` for ready PRs) or any in-progress/queued GitHub Actions run always takes precedence over a pre-PR signal.
2. **Fresh Pre-PR Signal vs `deploy_release` / `idle`**:
   - When there are no active open PRs or running CI runs, a fresh (non-expired) pre-PR signal takes precedence over `idle` (tea-break).
   - It also takes precedence over a recent `deploy_release` if the signal's timestamp is newer than the most recent merged PR's `merged_at` (or if no merged PR exists).
3. **Automatic TTL Expiry**:
   - If `now - signalTimestamp > ttlMinutes * 60_000`, the signal is ignored and `/api/workflow` falls back cleanly to normal PR/CI/commit derivation (`deploy_release` / `idle`) so the dashboard never gets stuck.
4. **Graceful Fallback**:
   - If the GitHub Issues/Comments API fails, is rate-limited, returns no matching issue, or contains malformed JSON, `/api/workflow` silently ignores the signal and continues normal derivation.

---

## 3. Optional Authenticated Write Endpoint (`POST`)

Both `POST /api/workflow` and `POST /api/workflow/signal` support updating or clearing the `workflow-signal` GitHub issue from automation or bots.

### Required Cloudflare Pages Environment Variables (Secrets)

- `WORKFLOW_SIGNAL_SECRET`: Shared Bearer secret for authenticating `POST` requests (verified via constant-time comparison).
- `GITHUB_TOKEN`: GitHub token with `issues: write` permission on `Clara-rgb-bit/sloop`.

If either variable is missing, `POST` returns `503 Service Unavailable`.

### Example Request

```bash
curl -X POST https://sloop-4tt.pages.dev/api/workflow/signal \
  -H "Authorization: Bearer ${WORKFLOW_SIGNAL_SECRET}" \
  -H "Content-Type: application/json" \
  -d '{
    "stage": "pm_analysis",
    "task": "Pre-PR live workflow status",
    "summary": "PM decomposing acceptance criteria and edge cases",
    "requestedBy": "Clara-rgb-bit",
    "ttlMinutes": 30
  }'
```

To clear the active signal (closes the open `workflow-signal` issue):

```bash
curl -X POST https://sloop-4tt.pages.dev/api/workflow/signal \
  -H "Authorization: Bearer ${WORKFLOW_SIGNAL_SECRET}" \
  -H "Content-Type: application/json" \
  -d '{"stage": "idle"}'
```

### Status Codes

- `201 Created`: Created a new open `workflow-signal` issue.
- `200 OK`: Updated or closed the existing `workflow-signal` issue (or `noop` when clearing with no open issue). Also invalidates the edge cache for `GET /api/workflow`.
- `400 Bad Request`: Invalid JSON body, disallowed `stage`, invalid `ttlMinutes`, invalid `roles`/`handoff`/`gateway`, or invalid/PII `requestedBy`.
- `401 Unauthorized`: Missing or invalid `Authorization: Bearer <secret>` header.
- `503 Service Unavailable`: `WORKFLOW_SIGNAL_SECRET` or `GITHUB_TOKEN` is not configured.

---

## 4. Per-Role Task Sync (`roles`), Handoff Protocol (`handoff`) & Gateway Telemetry (`gateway`)

All status labels and progress percentages are computed **strictly deterministically** in `functions/api/workflow.ts` (zero LLM calls at runtime). All new fields are optional and preserve 100% backward compatibility with the top-level `/api/workflow` contract.

### Canonical Role IDs

| Canonical Role ID | Mapped Loop ID | Display Name | Accepted Input Aliases |
| --- | --- | --- | --- |
| `clara` | `nOMWV1Hacco` | Clara | `nOMWV1Hacco` |
| `pm` | `yEfP99g5IZw` | 产品经理 | `yEfP99g5IZw` |
| `dev-lead` | `bJ12_be9kYk` | 研发主管 | `dev`, `dev_lead`, `bJ12_be9kYk` |
| `qa-lead` | `KLtMgzvhtP8` | 测试主管 | `qa`, `qa_lead`, `test_lead`, `KLtMgzvhtP8` |
| `artist` | `5lVbOYZ1IK4` | 美工 | `artist`, `art`, `designer`, `5lVbOYZ1IK4` |
| `a11y` | `Up1trh_F8Hw` | 无障碍体验官 | `accessibility`, `Up1trh_F8Hw` |
| `perf` | `6q03Q_Kh-H4` | 疯狂性能专家 | `performance`, `6q03Q_Kh-H4` |
| `security` | `Z5RnqIOqgY4` | 前台 | `sec`, `Z5RnqIOqgY4` |
| `dev-eng` | — | 研发工程师 | `temp-dev-engineer` |
| `qa-eng` | — | 测试工程师 | `temp-test-engineer` |
| `ops` | — | 运维工程师 | `temp-ops-engineer` |

### Deterministic Stage-to-Percentage Mapping

When explicit `progress` (integer `0`–`100`) is omitted from a role signal, `/api/workflow` maps `stage` deterministically:

| Role Stage | Default Progress | Example Role-Specific Chinese Labels |
| --- | --- | --- |
| `idle` | `0%` | `待命` |
| `accepted` / `received` | `15%` | `已接单` |
| `working` / `developing` / `designing` / `testing` / `analyzing` | `50%` | Dev: `开发中`, QA: `测试中`, PM: `需求分析`, Clara: `派活调度`, Artist: `美术打磨`, Security: `安全巡检`, A11y: `无障碍审计`, Perf: `性能优化` |
| `review` / `ci` | `75%` | Dev: `PR 审查` / `CI 验证`, QA: `回归验证`, PM: `规格评审`, Security: `漏洞复核`, A11y: `WCAG 复核`, Perf: `性能压测` |
| `handed_off` / `done` | `100%` | `已交接` / `已交付` / `验收通过` / `安全放行` / `合规放行` |

### Per-Role Task Sync Example (`POST /api/workflow/signal`)

```bash
curl -X POST https://sloop-4tt.pages.dev/api/workflow/signal \
  -H "Authorization: Bearer ${WORKFLOW_SIGNAL_SECRET}" \
  -H "Content-Type: application/json" \
  -d '{
    "roles": {
      "dev-lead": {
        "taskId": "SL-512",
        "taskTitle": "实现按角色任务同步与交接进度条",
        "stage": "developing",
        "statusText": "正在编写 Worker 协议与单测",
        "prNumber": 142,
        "ttlMinutes": 45
      }
    }
  }'
```

### Atomic Handoff Event (`handoff`)

Posting a `handoff` object atomically transitions `from` back to `idle` (`0%`) and activates `to` at `15%` (`accepted`) with `from` set to the sender role ID (carrying `taskId`, `taskTitle`, and `prNumber` if provided or inherited from the sender):

```bash
curl -X POST https://sloop-4tt.pages.dev/api/workflow/signal \
  -H "Authorization: Bearer ${WORKFLOW_SIGNAL_SECRET}" \
  -H "Content-Type: application/json" \
  -d '{
    "handoff": {
      "from": "pm",
      "to": "dev-lead",
      "taskId": "SL-512",
      "taskTitle": "实现按角色任务同步与交接进度条",
      "statusText": "需求规格已确认，转交研发主管实现"
    }
  }'
```

### GitHub PR / CI Auto-Fallback Rules

- Each role entry expires automatically after `ttlMinutes` (`now > expiresAt`) so stale roles never stay stuck.
- If a role has a linked `prNumber` (or an active open PR exists on GitHub):
  - **Open non-draft PR**: advances progress to at least `75%` (`review` / `PR 审查`).
  - **Passing CI checks on open PR**: advances progress to at least `95%`.
  - **Merged PR**: advances to `100%` (`done`) during the 15-minute release window, then settles cleanly to `idle` (`0%`).

### Gateway / Specialized Loop Telemetry (`gateway`)

Security (`前台`) and Accessibility (`无障碍体验官`) loops, CI jobs, and Clara's patrol dispatches can push real gateway telemetry without overwriting active role states:

- **Required Patrol Sync Fields**: Every scheduled patrol call to `push_workflow_signal` (via `/api/mcp` or `POST /api/workflow/signal`) **must** populate all three sections of `gateway` so `SecurityGatewayCard` never regresses to pending placeholders:
  - `gateway.wcag`: `{ status, complianceRate, summary }`
  - `gateway.security`: `{ status, highVulnCount, criticalVulnCount, blockingAlerts, summary }`
  - `gateway.loops`: `{ a11y: { status, value }, perf: { status, value }, security: { status, value } }`
- **Closed-Issue Gateway Fallback (`GET /api/workflow`)**:
  - Because `auto-merge.yml` closes transient open `workflow-signal` issues after PR merges, `GET /api/workflow` automatically scans up to **10** recent **closed** trusted `workflow-signal` issues (`state=closed&labels=workflow-signal&sort=updated&direction=desc&per_page=10`, ignoring pull requests and untrusted authors) whenever no open `workflow-signal` issue exists or when the open issue omits or only partially populates `gateway`.
  - If the active open issue already contains a complete `gateway` (`wcag`, `security`, and `loops`), closed issues are **not** queried.
  - If the active open issue contains a partial `gateway` update, its fields are merged over the newest closed-issue fallback snapshot via `mergeGatewayTelemetry`.
- **Persistence Across `idle` & New Signal Creation (`POST /api/workflow/signal`)**:
  - Posting `{"stage": "idle"}` closes open `workflow-signal` issues while preserving any existing `gateway` block inside the closed issue body.
  - Creating a new open `workflow-signal` issue without `payload.gateway` (or with a partial `gateway`) automatically carries forward the latest persisted `gateway` snapshot from closed trusted `workflow-signal` issues.

```bash
curl -X POST https://sloop-4tt.pages.dev/api/workflow/signal \
  -H "Authorization: Bearer ${WORKFLOW_SIGNAL_SECRET}" \
  -H "Content-Type: application/json" \
  -d '{
    "gateway": {
      "wcag": {
        "status": "pass",
        "complianceRate": 99.2,
        "summary": "WCAG 2.2 AA 全部通过"
      },
      "security": {
        "status": "pass",
        "highVulnCount": 0,
        "criticalVulnCount": 0,
        "blockingAlerts": 0,
        "summary": "0 高危漏洞 · 安全放行"
      },
      "loops": {
        "a11y": { "status": "pass", "value": "99.2% 通过" },
        "perf": { "status": "pass", "value": "LCP 0.8s" },
        "security": { "status": "pass", "value": "0 高危" }
      }
    }
  }'
```

---

## 5. Remote MCP Endpoint (`/api/mcp`)

`functions/api/mcp.ts` exposes a standard **Remote MCP (JSON-RPC 2.0 over HTTP)** endpoint so Custom MCP integrations (e.g. Stitch / Clara) can call workflow tools directly without storing secrets in conversation or memory.

- **Server URL**: `https://sloop-4tt.pages.dev/api/mcp`
- **Authentication**: `Authorization: Bearer <WORKFLOW_SIGNAL_SECRET>` (constant-time verified; returns `401` if missing/invalid, `503` if `WORKFLOW_SIGNAL_SECRET` is not configured). Write tools (`push_workflow_signal`, `handoff_role`) also require `GITHUB_TOKEN` to be configured on Cloudflare Pages.
- **HTTP Methods**:
  - `POST /api/mcp`: JSON-RPC 2.0 requests and notifications (`200` for responses, `202` for `notifications/initialized`, `400` for invalid JSON / invalid JSON-RPC envelope).
  - `GET /api/mcp`: Authenticated probe returns `405 Method Not Allowed` (`Allow: POST, OPTIONS`), signaling JSON-RPC over POST without SSE streams.
  - `OPTIONS /api/mcp`: Returns `204 No Content` (`Allow: POST, OPTIONS`).
- **Supported JSON-RPC Methods**:
  - `initialize` → returns `protocolVersion`, `capabilities: { tools: {} }`, and `serverInfo: { name: "sloop-workflow-mcp", version: "1.0.0" }`.
  - `notifications/initialized` → returns `202 Accepted`.
  - `ping` → returns `{}`.
  - `tools/list` → returns JSON Schema definitions for all tools below.
  - `tools/call` → executes a tool and returns `{ content: [{ type: "text", text: "..." }], isError }`.

### Available MCP Tools

| Tool Name | Purpose | Underlying Endpoint |
| --- | --- | --- |
| `push_workflow_signal` | Push pre-PR `stage` (`intake_translate`, `pm_analysis`, `dev_dispatch`, `idle`), `task`, `summary`, `ttlMinutes`, `requestedBy`, `roles`, `handoff`, `gateway` telemetry, and/or `queuedTasks` (alias `scheduledQueue`, max 12 items). | `POST /api/workflow/signal` |
| `handoff_role` | Atomically hand off a task from `from` role to `to` role (`taskId`, `taskTitle`, `statusText`, `prNumber`, `ttlMinutes`, plus optional `stage`/`summary`). | `POST /api/workflow/signal` |
| `get_workflow_status` | Read live `/api/workflow` state (overall stage, active owners, per-role task states, last handoff, gateway telemetry, and Clara `queuedTasks`). | `GET /api/workflow` |
| `update_task_issue` | Update lifecycle labels (`stitch-in-progress`, `stitch-blocked` only) and/or post a progress comment on an open, trusted `stitch-task` Issue. | GitHub Issues API |

### Example `tools/call` Request

```bash
curl -X POST https://sloop-4tt.pages.dev/api/mcp \
  -H "Authorization: Bearer ${WORKFLOW_SIGNAL_SECRET}" \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "handoff_role",
      "arguments": {
        "from": "pm",
        "to": "dev-lead",
        "taskId": "SL-512",
        "taskTitle": "Add remote MCP endpoint",
        "statusText": "Spec ready for implementation",
        "ttlMinutes": 45
      }
    }
  }'
```

---

## 6. Authenticated Web Task Dispatch (`POST /api/workflow/dispatch`) & Closed-Loop `stitch-task` Lifecycle

`functions/api/workflow/dispatch.ts` enables authenticated users in the web UI (`CreateTaskModal`) to dispatch real tasks directly as GitHub Issues in `Clara-rgb-bit/sloop` while keeping anonymous visitors safely in local browser draft mode.

### Environment Variables (Cloudflare Pages)

- `TASK_DISPATCH_SECRET` (optional) or `WORKFLOW_SIGNAL_SECRET`: Shared Bearer secret for authenticating `POST /api/workflow/dispatch` (`TASK_DISPATCH_SECRET` takes precedence when configured).
- `GITHUB_TOKEN`: GitHub token with **`Issues: Read & Write`** permission on `Clara-rgb-bit/sloop`.

### Request & Response Contract

- **Endpoint**: `POST /api/workflow/dispatch` (`OPTIONS` returns `204` with `Allow: POST, OPTIONS` and `Cache-Control: no-store`)
- **Authentication**: `Authorization: Bearer <TASK_DISPATCH_SECRET | WORKFLOW_SIGNAL_SECRET>`
- **Request Body**:
  - `title` *(required, 1–120 chars)*: Task title (control chars & markdown injection stripped).
  - `description` *(optional, max 2000 chars)*: Task background or acceptance criteria.
  - `priority` *(optional, default `'P1'`)*: `'P0' | 'P1' | 'P2' | 'P3'`.
  - `altitude` *(optional, default `'MEDIUM'`)*: `'HIGH' | 'MEDIUM' | 'LOW'`.
  - `loopId` *(optional, 1–32 chars)*: Alphanumeric / `_` / `-` Loop identifier.
  - `targetRole` *(optional, max 40 chars)*: Canonical role ID or role label.
  - `requestedBy` *(optional)*: GitHub username handle (emails/PII rejected).
- **Label Separation**: Created task issues carry **only** `labels: ["stitch-task"]` and title `[Task][<priority>] <title>`. They never carry `workflow-signal` or `[workflow-signal]`, and `.github/workflows/auto-merge.yml` explicitly excludes `stitch-task` issues from stale-signal cleanup.
- **Live Signal Push**: Immediately after issue creation, the endpoint performs a best-effort internal `POST /api/workflow/signal` (`intake_translate` + Clara `accepted` at 15%) when `WORKFLOW_SIGNAL_SECRET` is configured. Signal push failures are non-fatal (`201 Created` with `signalUpdated: false` and `warning`).

### Status Codes

- `201 Created`: `{ ok: true, issueNumber, issueUrl, title, labels, signalUpdated, warning? }`
- `400 Bad Request` (`error: 'invalid_payload'`): Malformed JSON or failed field validation.
- `401 Unauthorized` (`error: 'unauthorized'`): Missing or invalid Bearer token.
- `403 Forbidden` (`error: 'github_permission_denied'`): `GITHUB_TOKEN` lacks `Issues: Read & Write` permission on `Clara-rgb-bit/sloop`.
- `502 Bad Gateway` (`error: 'github_upstream_error'`): Upstream GitHub API or network failure.
- `503 Service Unavailable` (`error: 'service_unavailable'`): Missing `TASK_DISPATCH_SECRET`/`WORKFLOW_SIGNAL_SECRET` or `GITHUB_TOKEN`.

### Closed-Loop `stitch-task` Lifecycle

1. **Web Dispatch (`stitch-task`)**: Authenticated user submits via `POST /api/workflow/dispatch` → creates open GitHub Issue labeled `stitch-task` and pushes `intake_translate` live signal.
2. **Clara Patrol Claim (`update_task_issue`)**: Clara patrol discovers open `stitch-task` issues and claims them via MCP `update_task_issue` (strictly allowlisted to `stitch-in-progress` and `stitch-blocked`, plus optional progress comment).
3. **Implementation & PR**: Implementing PR references `Closes #<issue_number>` in the PR body.
4. **Auto-Merge & Auto-Close**: Once CI passes, `.github/workflows/auto-merge.yml` squash-merges the PR (which automatically closes `#<issue_number>` via GitHub's `Closes #N` keyword) while never touching other open `stitch-task` issues.
5. **Release & Settle**: `/api/workflow` transitions through `deploy_release` (15-minute window) and settles cleanly back to `idle`.



