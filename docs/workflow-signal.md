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
- `400 Bad Request`: Invalid JSON body, disallowed `stage`, invalid `ttlMinutes`, or invalid/PII `requestedBy`.
- `401 Unauthorized`: Missing or invalid `Authorization: Bearer <secret>` header.
- `503 Service Unavailable`: `WORKFLOW_SIGNAL_SECRET` or `GITHUB_TOKEN` is not configured.
