# AI Office 暗黑交互式 Bento 展示台 (`Clara-rgb-bit/sloop`)

一个商业级 **AI Office 暗黑交互式 Bento 展示台** Web 应用（默认 `SHOW_GITHUB_UI=false`，保持中立演示界面），内置 **Three.js 实时 3D 虚拟办公室（WebGL + 2.5D 优雅降级）**，用于呈现 **8 个常驻 Loop（工号 `001`–`008`）+ 3 位临时协作者（工号 `009`–`011`）** 的多智能体研发编排拓扑、实时 PR 代码流审查与合并、活跃冲刺任务流、效能雷达与安全/无障碍门禁状态。

## 8 个常驻 Loop 与 3 位临时协作者（工号 `001`–`011`）

工作区团队由 **8 个常驻 Loop** 与 **3 位临时协作者**协同驱动（统一定义于 `shared/loopRoster.ts`，跨前端与 Cloudflare Pages Functions 共享；离线任务状态持久化于 `sloop_dashboard_tasks_v3`，用户本地草稿持久化于 `sloop_user_tasks_v1`，可选派发令牌存储于 `sloop_dispatch_token_v1`）：

| 工号 | 职级分组 | 角色名称 | ID / Role ID | 职责摘要 |
| --- | --- | --- | --- | --- |
| `001` | **统筹（Coordinator）** | Clara | `nOMWV1Hacco` | 个人秘书与全局统筹中枢，负责需求转译、主动巡检各工位进度、同步实时状态与杂活统筹 |
| `002` | **管理与统筹层（Management）** | 产品经理 | `yEfP99g5IZw` | 需求梳理、功能规划、用户故事拆解、原型协同与优先级排序 |
| `003` | **管理与统筹层（Management）** | 研发主管 | `bJ12_be9kYk` | 已合并研发与运维职责：架构设计、功能开发、Bug 修复、PR 评审与 CI/CD 部署运维 |
| `004` | **管理与统筹层（Management）** | 测试主管 | `KLtMgzvhtP8` | 已合并测试执行职责：测试策略、自动化用例编写与执行、缺陷闭环及发布验收 |
| `005` | **专项 Loop（Specialized）** | 美工 | `5lVbOYZ1IK4` | 3D 角色与办公空间建模、PBR 材质光影、视觉风格统一、图标贴图与前端 UI 精修 |
| `006` | **专项 Loop（Specialized）** | 无障碍体验官 | `Up1trh_F8Hw` | WCAG 2.1/2.2 AA 合规巡检、键盘导航、焦点管理与 ARIA 语义 |
| `007` | **专项 Loop（Specialized）** | 疯狂性能专家 | `6q03Q_Kh-H4` | LCP/INP、并发调度延迟与包体体积监控与优化 |
| `008` | **专项 Loop（Specialized）** | 前台 | `Z5RnqIOqgY4` | 入口接待前台与安全门禁守护：依赖漏洞、权限边界、CSP 与输入校验安全加固 |
| `009` | **临时协作者（Temporary）** | 研发工程师 | `dev-eng` | 临时研发协作者，在开发冲刺与评审阶段联动支援工程交付 |
| `010` | **临时协作者（Temporary）** | 测试工程师 | `qa-eng` | 临时测试协作者，在自动化测试与质量门禁阶段联动支援验收 |
| `011` | **临时协作者（Temporary）** | 运维工程师 | `ops` | 临时运维协作者，在构建发布与上线验证阶段联动支援部署 |

## 核心功能与视觉特性

- **暗黑商业设计语言**：深邃碳黑画布 `#09090B`、表面 `#111114` / `#18181B`、极细半透明边框、鼠标悬浮径向聚光灯微光（支持 `prefers-reduced-motion` 降级）、电光青 `#06B6D4` + 电光紫 `#8B5CF6` 点缀色及 `Geist` + `JetBrains Mono` 排版。
- **顶部极简商业导航栏（Top Command Navbar）**：`AI Office` 品牌标识、模块快捷跳转、实时健康脉冲徽章与 `+ 新建研发任务` 发光主 CTA；默认 `SHOW_GITHUB_UI=false` 隐藏面向用户的 GitHub 链接、仓库路径与机器人徽章（后台 `/api/workflow` 与 `/api/github` 实时同步保持开启）。
- **非对称 12 列 Bento 网格主舞台**：
  1. **Three.js 实时 3D 虚拟办公室 & 主控编排中枢（左上 2x2）**：8 位常驻角色（含 Clara 中央秘书工位与美工双屏数位板创意工位）+ 临时协作者实时联动，支持 4 组镜头预设、角色点击聚焦、Clara 全工位巡检、工作/茶歇模式切换与 2.5D 无 WebGL 降级；活跃 Loop `8/8`。
  2. **实时 PR 代码流（右侧高栏）**：多 PR 切换、终端风格红 `-` / 绿 `+` 语法高亮 Diff 预览、CI 状态徽章、可交互 `审查并合并` 与 `查看 PR 详情`。
  3. **当前活跃冲刺 / 研发任务流（左下宽栏）**：综合进度条、实时角色同步芯片（支持点击按 Loop 筛选）、阶段/优先级联动筛选与任务列表。
  4. **8 Loop 效能雷达（中下紧凑）**：电光青紫渐变发光 SVG 折线图、综合效能指数与平均健康度。
  5. **安全与无障碍门禁（右下紧凑）**：WCAG 2.1/2.2 AA 合规率、`0 阻断告警` 与专项巡检 Loop 状态。
- **全量交互闭环**：`TaskDetailDrawer` 暗黑玻璃态侧滑抽屉、`CreateTaskModal` 新建研发任务弹窗及 `localStorage` (`v3`) 持久化。

## 本地启动与验证命令

```bash
npm install
npm run dev                  # 启动本地开发服务器
npm run typecheck            # TypeScript 类型检查
npm run lint                 # ESLint 代码规范检查（覆盖 src/、shared/、functions/ 与 scripts/*.mjs）
npm test                     # Vitest + Testing Library 自动化测试
npm run validate:characters  # 校验 11 个旗舰角色 GLB 与 5 个家具 GLB（glam-velvet-sofa.glb、sheen-chair.glb、potted-plant.glb、coffee-mug.glb、mech-keyboard.glb；家具 ≤ 300 KiB / 15,000 面 / 256px 贴图，public/models/ 总计 ≤ 4.5 MiB）
npm run build                # 生产构建（入口 JS < 100 KiB gzip，入口 CSS < 70 KiB raw；默认 base: / 兼容 Cloudflare Pages）
npm run test:webgl           # SwiftShader 无头 WebGL、4 项 PM 验收门禁、多角度特写 3D 视觉检查与 SHOW_GITHUB_UI=false / AI Office 中立性校验
```

## Cloudflare Pages Deployment

本仓库托管于 **Cloudflare Pages**（`https://sloop-4tt.pages.dev/`，根路径 `/` + 边缘缓存 GitHub API 代理）：

| 配置项 | 推荐值 | 说明 |
| --- | --- | --- |
| **Build command** | `npm run build` | 执行 TypeScript 校验与 Vite 生产构建 |
| **Build output directory** | `dist` | 静态资源输出目录 |
| **Base path** | 默认 `/` | `vite.config.ts` 默认使用根路径 `base: '/'`；如需自定义部署路径，可显式设置环境变量 `VITE_BASE_PATH`（例如 `/custom/`） |
| **`GITHUB_TOKEN`（可选）** | 只读公共仓库 PAT | 在 Cloudflare Pages 项目的 **Settings → Environment variables** 中配置（Secret）。配置后边缘代理 `functions/api/github.ts` 将自动携带 `Authorization: Bearer <token>`，将 GitHub API 限流配额提升至 **5,000 req/hr**；未配置时仍可匿名运行 |

### 边缘缓存代理与路由说明

- **边缘代理（`functions/api/github.ts`）**：处理 `GET /api/github`，在 Cloudflare 边缘节点并行拉取仓库信息、Pull Requests、GitHub Actions 运行记录与最新提交，并通过 Cloudflare Cache API（`caches.default`）与 `Cache-Control: public, max-age=60, s-maxage=120` 在多访客间共享缓存。
- **实时工作流与 Pre-PR 信号（`functions/api/workflow.ts`）**：处理 `GET /api/workflow` 及可选鉴权写入 `POST /api/workflow`（别名 `POST /api/workflow/signal`），支持在 PR 尚未开启前通过带 `workflow-signal` 标签的 GitHub Issue 实时驱动 `intake_translate` / `pm_analysis` / `dev_dispatch` 阶段，详见 [`docs/workflow-signal.md`](docs/workflow-signal.md)。
- **路由与 SPA 兼容（`public/_routes.json`）**：仅将 `/api/*` 路由至 Pages Functions，静态资源与 Cloudflare Pages 内置 SPA 回退不会拦截 `/api/*`。
- **无缝降级**：在 Cloudflare Pages 或自定义域名访问时，前端优先请求同源 `/api/github`；若在本地 `vite dev` 或 `/api/github` 不可用时，会自动无缝回退至直连 GitHub REST API 与本地演示数据。

## GitHub Actions 阻断式门禁、串行自动合并与 Cloudflare Pages 自动部署

- **阻断式 CI 与 PM 验收门禁（`.github/workflows/ci.yml`）**：每次 PR（`opened` / `edited` / `synchronize` / `reopened` / `ready_for_review`）均运行 `pr-acceptance`、`verify`（含 `npm run validate:characters` 校验 11 个角色 GLB 与 5 个家具 GLB、`< 100 KiB` gzip JS 与 `< 70 KiB` raw CSS 检查）与 `webgl-smoke`（`npm run test:webgl`，含 `SHOW_GITHUB_UI=false` / `AI Office` 中立性与多角度特写 3D 视觉检查）。`scripts/validate-pr-acceptance.mjs --strict` 采用**默认阻断（fail-closed）文档/模板白名单**与**严格 1-to-1 勾选规则**（每项门禁必须有且仅有一行独立复选框）：仅当所有变更文件均位于 `README.md`、`LICENSE`、`docs/`、`.github/ISSUE_TEMPLATE/`、`.github/PULL_REQUEST_TEMPLATE.md` 时才允许标记 `N/A — <reason>`，其余所有路径（含运行时源码、`shared/`、`public/models/`、`.github/workflows/` 与 `scripts/`）均禁止 `N/A`（详见 [`docs/product-acceptance-gates.md`](docs/product-acceptance-gates.md)）。
- **串行自动合并与合并后 CI（`.github/workflows/auto-merge.yml`）**：监听 `CI` 工作流在 `pull_request` 事件上的 `completed` 结果，使用仓库级并发锁 `auto-merge-main`（`cancel-in-progress: false`）串行化合并，在不检出 PR 代码的前提下通过 GitHub API 严格校验以下条件后执行 Squash 合并并删除源分支：
  - PR 状态为 `OPEN` 且非草稿（`draft: false`）；
  - 目标分支为 `main`，且为同仓库 PR（拒绝 Fork）；
  - PR 作者位于白名单内（`google-labs-stitch[bot]` 或 `Clara-rgb-bit`）；
  - PR 当前 `head.sha` 与本次通过 `CI` 的提交 SHA 完全一致（并通过 `--match-head-commit` 防止竞态）；
  - 轮询 `mergeable` 状态并校验分支已与最新 `main` 同步（若落后则自动调用 GitHub API 更新分支并等待新一轮 CI）；
  - 合并成功后通过 `gh workflow run ci.yml --ref main`（`workflow_dispatch`）触发 `post-merge-ci`，对新生成的 `main` 提交 SHA 执行完整 `verify` + `webgl-smoke` 回归校验。
- **Cloudflare Pages 自动部署**：PR 合入 `main` 分支后，Cloudflare Pages 会自动拉取最新提交并构建发布至 `https://sloop-4tt.pages.dev/`。


