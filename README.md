# Stitch Loop · 暗黑交互式 Bento 展示台 (`Clara-rgb-bit/sloop`)

一个商业级 **暗黑交互式 Bento 展示台（Dark Interactive Bento Showcase）** Web 应用，用于呈现 **7 个真实 Stitch Loop** 的多智能体研发编排拓扑、实时 PR 代码流审查与合并、活跃冲刺任务流、效能雷达与安全/无障碍门禁状态。

## 7 个真实 Loop 角色模型

工作区团队已精简为 **7 个 Loop**（原执行层已合并至管理与统筹层，状态持久化升级至 `sloop_dashboard_tasks_v3`）：

| 职级分组 | Loop 名称 | Loop ID | 职责摘要 |
| --- | --- | --- | --- |
| **统筹（Coordinator）** | Clara | `nOMWV1Hacco` | 个人贴身秘书，负责日常事务跟进、信息整理、进度提醒与协调支持 |
| **管理与统筹层（Management）** | 产品经理 | `yEfP99g5IZw` | 需求梳理、功能规划、用户故事拆解、原型协同与优先级排序 |
| **管理与统筹层（Management）** | 研发主管 | `bJ12_be9kYk` | 已合并研发与运维职责：架构设计、功能开发、Bug 修复、PR 评审与 CI/CD 部署运维 |
| **管理与统筹层（Management）** | 测试主管 | `KLtMgzvhtP8` | 已合并测试执行职责：测试策略、自动化用例编写与执行、缺陷闭环及发布验收 |
| **专项 Loop（Specialized）** | Ensure Web Accessibility | `Up1trh_F8Hw` | WCAG 2.1/2.2 AA 合规巡检、键盘导航、焦点管理与 ARIA 语义 |
| **专项 Loop（Specialized）** | Optimize System Performance | `6q03Q_Kh-H4` | LCP/INP、并发调度延迟与包体体积监控与优化 |
| **专项 Loop（Specialized）** | Harden Application Security | `Z5RnqIOqgY4` | 依赖漏洞、权限边界、CSP 与输入校验安全加固 |

## 核心功能与视觉特性

- **暗黑商业设计语言**：深邃碳黑画布 `#09090B`、表面 `#111114` / `#18181B`、极细半透明边框、鼠标悬浮径向聚光灯微光（支持 `prefers-reduced-motion` 降级）、电光青 `#06B6D4` + 电光紫 `#8B5CF6` 点缀色及 `Geist` + `JetBrains Mono` 排版。
- **顶部极简商业导航栏（Top Command Navbar）**：品牌标识、模块快捷跳转、`⌘K 快速命令` 触发器（支持 `⌘K` / `Ctrl+K` / `/`）、`98.4% 在线` 实时脉冲徽章与 `+ 新建研发任务` 发光主 CTA。
- **非对称 12 列 Bento 网格主舞台**：
  1. **Clara · 主控编排中枢（左上 2x2）**：7-Loop 交互式 SVG 星图连线，点击任意节点联动筛选任务并展示 Loop 职责、健康度、自主级别与核心指标；底部展示吞吐量、并发调度延迟、闭环成功率与活跃 Loop `7/7`。
  2. **实时 PR 代码流（右侧高栏）**：多 PR 切换、终端风格红 `-` / 绿 `+` 语法高亮 Diff 预览、CI 状态徽章、可交互 `审查并合并` 与 `查看 PR 详情`。
  3. **当前活跃冲刺 / 研发任务流（左下宽栏）**：综合进度条、阶段/优先级/Loop 联动筛选与任务列表。
  4. **7 Loop 效能雷达（中下紧凑）**：电光青紫渐变发光 SVG 折线图、综合效能指数与平均健康度。
  5. **安全与无障碍门禁（右下紧凑）**：WCAG 2.1 AA 合规率、`0 阻断告警` 与专项巡检 Loop 状态。
- **全量交互闭环**：`⌘K` 命令面板、`TaskDetailDrawer` 暗黑玻璃态侧滑抽屉、`CreateTaskModal` 新建研发任务弹窗及 `localStorage` (`v3`) 持久化。

## 本地启动与验证命令

```bash
npm install
npm run dev        # 启动本地开发服务器
npm run typecheck  # TypeScript 类型检查
npm run lint       # ESLint 代码规范检查
npm test           # Vitest + Testing Library 自动化测试
npm run build      # 生产构建（base: /sloop/ 兼容 GitHub Pages）
```
