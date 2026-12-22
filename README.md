# 可视化 Stitch Loop 看板 (`Clara-rgb-bit/sloop`)

一个现代、轻量、可直接运行的 **可视化 Stitch Loop 看板（Visual Stitch Loop Dashboard / Kanban Board）** Web 应用，用于直观演示 Stitch Loop 多角色自治研发工作流：从 **问题发现 → 方案评估 → 编码执行 → PR 评审与测试 → 已完成** 的全链路闭环。

## 项目背景与 Loop 角色模型

应用采用 **Obsidian Command Deck（黑曜石指挥中心）** 深色商业级视觉体系，内置贴合工作区真实配置的 **7 个 Stitch Loop** 角色与演示任务数据（自动持久化至 `localStorage` v2，支持一键重置）：

| 职级分组 | Loop 名称 | Loop ID | 自主级别 |
| --- | --- | --- | --- |
| **统筹（Coordinator）** | Clara | `nOMWV1Hacco` | `SUBMIT_ASSETS` |
| **管理与统筹层（Management）** | 产品经理 | `yEfP99g5IZw` | `CREATE_SUGGESTIONS` |
| **管理与统筹层（Management）** | 研发主管 | `bJ12_be9kYk` | `CREATE_ASSETS` |
| **管理与统筹层（Management）** | 测试主管 | `KLtMgzvhtP8` | `CREATE_SUGGESTIONS` |
| **专项 Loop（Specialized）** | Ensure Web Accessibility | `Up1trh_F8Hw` | `CREATE_ASSETS` |
| **专项 Loop（Specialized）** | Optimize System Performance | `6q03Q_Kh-H4` | `CREATE_ASSETS` |
| **专项 Loop（Specialized）** | Harden Application Security | `Z5RnqIOqgY4` | `CREATE_SUGGESTIONS` |

## 功能亮点

- **悬浮胶囊命令导航栏（Command Navbar）**：顶部悬浮玻璃态命令栏，展示仓库 `main` 与 GitHub Pages 在线状态徽章，集成支持 `⌘K` / `/` 快捷键聚焦的全局搜索框与主 CTA 按钮（`+ 新建研发任务`）。
- **可收起的指挥官 Hero 概览带**：实时汇总活跃 Loop 数（`7/7`）、进行中/已完成任务数、编码任务与 PR/CI 脉冲状态、团队平均健康度评分与自主级别分布；支持一键收起为紧凑遥测条，最大化 5 列看板视野。
- **Loop 角色架构与健康度视图**：按「统筹 / 管理与统筹层 / 专项 Loop」分组展示 7 个 Loop 的名称、ID、职责摘要、自主级别、健康度刻度（`-3` 至 `+3` 及状态标签）和关键业务指标；支持点击卡片一键筛选对应 Loop 的看板任务，并支持展开/收起架构视图。
- **5 列交互式研发流转看板（Kanban Board）**：
  - 完整呈现 `问题发现 / Discovery`、`方案评估 / Solutions`、`编码执行 / Coding`、`PR 评审与测试 / Review & QA`、`已完成 / Done` 五大研发阶段。
  - 支持鼠标拖拽流转与键盘友好的「上一阶段 / 下一阶段」箭头按钮流转。
  - 支持按所属 Loop、职级分组、优先级（P0–P3）及关键字（标题、Loop、分支、PR 编号）多维组合筛选。
  - 支持新建演示任务与重置演示数据，状态自动持久化至 `localStorage`（含反序列化结构校验）。
- **编码任务与 PR 交付流水线**：在底部流水线总览与右侧任务详情抽屉中清晰展示关联编码任务 ID、Git 分支、PR 状态与链接及各项 CI 检查结果（`typecheck`、`lint`、`unit-tests`、`a11y-audit`、`security-scan` 等）。
- **无障碍与响应式体验**：采用语义化 HTML5 结构、跳转到主内容链接、WCAG AA 对比度色板、弹窗/抽屉焦点管理、`Escape` 键关闭与 `aria-live` 状态播报。

## 目录结构

```text
.
├── .github/workflows/ci.yml           # GitHub Actions CI（typecheck / lint / test / build）
├── .github/workflows/deploy-pages.yml # GitHub Actions 自动部署至 GitHub Pages
├── index.html                         # 应用入口 HTML
├── package.json                       # 依赖与 npm 脚本
├── vite.config.ts                     # Vite 与 Vitest 配置
├── eslint.config.js                   # ESLint 9 Flat 配置
└── src/
    ├── App.tsx                   # 应用主容器与状态编排
    ├── main.tsx                  # React 挂载入口
    ├── styles/global.css         # 响应式与高对比度样式系统
    ├── types/stitch.ts           # Loop、任务、PR/CI 领域类型定义
    ├── data/seedData.ts          # 10 个 Loop 与 12 项演示任务种子数据
    ├── utils/
    │   ├── metrics.ts            # KPI 聚合与多维筛选纯函数
    │   └── storage.ts            # localStorage 安全持久化与 URL 校验
    ├── components/
    │   ├── Header.tsx            # 顶部导航与全局操作
    │   ├── OverviewMetrics.tsx   # 顶部概览指标卡
    │   ├── LoopDirectory.tsx     # Loop 角色架构与健康度分组视图
    │   ├── FilterBar.tsx         # 多维筛选与搜索栏
    │   ├── KanbanBoard.tsx       # 5 列研发流转看板
    │   ├── TaskCard.tsx          # 任务卡片（支持拖拽与键盘流转）
    │   ├── PipelineOverview.tsx  # 编码任务与 PR 流水线总览
    │   ├── TaskDetailDrawer.tsx  # 任务详情与 CI 检查明细抽屉
    │   └── CreateTaskModal.tsx   # 新增演示任务弹窗
    └── __tests__/
        └── App.test.tsx          # Vitest + Testing Library 集成测试
```

## 本地启动与测试命令

> 环境要求：Node.js 20+（推荐 Node.js 22）与 npm 10+

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器
npm run dev

# 3. 类型检查
npm run typecheck

# 4. 代码规范检查 (ESLint)
npm run lint

# 5. 运行自动化单元测试
npm test

# 6. 构建生产版本
npm run build
```

## GitHub Pages Deployment

本项目已配置 GitHub Actions 自动化部署工作流（`.github/workflows/deploy-pages.yml`），生产构建默认使用 `/sloop/` 作为资源基础路径（`base`），可直接发布至 GitHub Pages：

1. **启用 GitHub Pages**：前往仓库 **Settings → Pages**，在 **Build and deployment** 下将 **Source** 设置为 **GitHub Actions**。
2. **仓库可见性要求**：仓库必须设置为 **Public**（或使用支持私有仓库 GitHub Pages 的 GitHub 订阅计划）。
3. **默认分支说明**：工作流会在推送至 `main` 分支时自动触发部署。如果当前仓库的默认分支仍是初始分支（`stitch/init-stitch-loop-dashboard-jm0-3359628d-38cd-4846-8d43-19d8b054222a`），请先将其重命名为 `main`；也可以前往 **Actions → Deploy to GitHub Pages → Run workflow** 手动触发部署。
4. **部署后访问地址**：部署完成后，应用将发布在：
   - `https://clara-rgb-bit.github.io/sloop/`

