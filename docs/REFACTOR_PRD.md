# KidoEdu BE 重构 PRD（架构、问题、路线图、优先级 1 详细计划）

> 版本：v1.0 ｜ 日期：2026-11-09 ｜ 状态：开发依据（Development Basis）
> 本文档是 `back-end`（NestJS 电商/教育平台后端）整体重构的唯一开发依据。
> 原则：**先保运行，再做结构；每步可验证、可回滚；不做无关大改。**

---

## 1. 项目概览（现状）

### 1.1 技术栈
| 层 | 技术 |
|---|---|
| 框架 | NestJS 10（CommonJS，SWC 构建，`moduleResolution: nodenext`） |
| ORM | TypeORM 0.3（PostgreSQL + Redis + MongoDB 三数据源） |
| 队列 | BullMQ（email 队列） |
| 实时 | Socket.IO（tracking 模块） |
| 存储 | MinIO / 本地 uploads |
| 支付 | MoMo、VNPAY、VietinBank（含证书/私钥） |
| 部署 | Docker + PM2（ecosystem.config.js），脚本在 scripts/ |
| 测试 | Jest（node --experimental-vm-modules，SWC transform） |
| 质量 | ESLint 9 + Prettier |

### 1.2 模块清单（src/，47 个目录/文件组）
- **认证授权**：auth、role、permission、users、admin
- **商品域**：products、product-variant、product-image、categories、search、promotions、banners
- **交易域**：cart、orders、momo、vnpay、policyservice、policy、feedback
- **库存物流域**：inventory-batch、inventory-daily-snapshot、inventory-issues、inventory-receipt、inventory-transactions、inventory-transfer、supplier、warehouse
- **互动/运营**：chatbot、customer-service、tracking、prizes、participants、statistics、tts、gpt、email、settings、upload
- **基础**：main.ts、app.module.ts、data-source.ts、multer.config.ts、migrations/（10 个）

---

## 2. 现状架构（As-Is）

### 2.1 分层
```
Controller（HTTP 入口）
   → Service（业务逻辑 + 事务 + 定价/促销/库存计算）
      → TypeORM Entity/Repository（三数据源）
      → 外部：Redis / MinIO / BullMQ / 支付网关 / Socket.IO
```

### 2.2 数据流（典型下单）
```
Client → orders.controller → orders.service
  → inventory-*（扣减/批次）→ promotions（折扣）→ policy（退货规则）
  → momo/vnpay（支付）→ email.queue（异步通知）
```

### 2.3 鉴权模型
- JWT + `@Roles` / `@Permissions` 装饰器 + auth guard + role/permission 模块。
- `admin` 模块管理后台用户，`users` 模块管理终端用户，两套并存。

---

## 3. 问题清单（按严重度）

### 3.1 严重（影响安全/可靠性）
| # | 问题 | 证据 |
|---|---|---|
| P0-1 | **密钥进仓库**：`certs/private.key`、`.env`（含 JWT/支付/DB/SMTP/MinIO 凭据）被 git 跟踪 | `git ls-files` 显示两者已跟踪 |
| P0-2 | 超大 service：`cart.service.ts` 1955 行、orders/inventory 系列 service 同样臃肿，定价/促销/库存逻辑耦合 | 文件行数扫描 |

### 3.2 高（架构/维护性）
| # | 问题 | 证据 |
|---|---|---|
| P1-1 | **命名不一致**：`admin-activity-log.entity.ts` vs `admin-activity.controller/service/module.ts`，同类文件三种命名 | 目录扫描 |
| P1-2 | **路径助手重复**：`normalizePath`/`toPublicPath`/`toAbsoluteUploadPath` 等同类函数散落在 4+ 个文件（cart、product.controller、main.ts 等） | grep 匹配 |
| P1-3 | **域内命名混乱**：inventory-* 5 个兄弟目录 + inventory-batch 单列，service/entity 名不统一（batch vs batches） | 目录扫描 |
| P1-4 | 测试几乎为零：仅 `app.controller.spec.ts` 一个 hello-world 测试 | `npm test` 输出 |
| P1-5 | 根目录杂物：`package.json.bak`、`package-lock.json.bak`、`crypto-polyfill.ts`（已由 scripts/ 版本替代） | 根目录扫描 |

### 3.3 中（一致性/风险）
| # | 问题 |
|---|---|
| P2-1 | `chatbot.service.ts`（526 行）跨 orders/products 直接读多表，边界不清 |
| P2-2 | 每个模块自定义 repository.ts + entity，TypeORM repository 模式不统一 |
| P2-3 | multer.config.ts 与 upload 模块职责重叠 |
| P2-4 | `scripts/` 与根目录脚本混放（本次已归位） |

---

## 4. 目标架构（To-Be）

```
src/
├── common/                # 跨域共享：guards、decorators、filters、utils、constants
│   └── utils/path.helper.ts
├── core/                  # 全局基础设施：config、database、redis、queue、storage
├── modules/               # 业务域（每域一个目录，域内 = controller/service/dto/entity/repository/module）
│   ├── identity/          # auth + users + admin + role + permission
│   ├── catalog/           # products + product-variant + product-image + categories + search
│   ├── promotion/         # promotions + banners
│   ├── trade/             # cart + orders + policy
│   ├── payment/           # momo + vnpay + vietinbank
│   ├── inventory/         # inventory-* 全系列 + supplier + warehouse
│   ├── engagement/        # chatbot + customer-service + feedback + tracking + tts + gpt
│   ├── ops/               # statistics + settings + upload + email
│   └── gamification/      # prizes + participants
└── migrations/
```

**渐进迁移策略**：不一次性搬家。按 §5 路线图逐域迁移，每域迁移 = 移动文件 + 改 import + build + test + 提交。

---

## 5. 重构路线图（Roadmap）

| 阶段 | 内容 | 优先级 | 状态 |
|---|---|---|---|
| **R1 安全与基线** | 秘钥出仓库（.gitignore + git rm --cached）、轮换已泄露凭据、补 .env.example 说明 | P0 | 🔴 未开始（需人工轮换凭据） |
| **R2 本次已执行** | 根目录清理、路径助手收敛、admin-activity 命名统一、补测试 | P1 | 🟢 本文档配套执行 |
| **R3 拆超大 service** | cart.service（1955 行）按"定价/促销计算/购物车 CRUD/结算"拆 4 个 service | P1 | 🔴 |
| **R4 测试补强** | orders/inventory/payments 核心链路单测 + 关键 e2e | P1 | 🔴 |
| **R5 目录重组** | 按 §4 迁移到 modules/（逐域） | P2 | 🔴 |
| **R6 横切统一** | repository 模式、异常过滤器、DTO 校验全局化 | P2 | 🔴 |
| **R7 清理** | multer/upload 合并、死代码扫描（tsc --noUnusedLocals 试验） | P3 | 🔴 |

---

## 6. 优先级 1 详细计划（本次执行，开发依据）

### 6.1 目标
在**不改变任何业务行为**的前提下，完成三件低风险高价值的结构改进，并建立测试基线。

### 6.2 任务明细

#### T1：公共路径助手（解决 P1-2）
- 新增 `src/common/utils/path.helper.ts`，导出统一实现：
  - `toPublicPath(p)`：去掉反斜杠、剥离 `/uploads` 前缀 → `/…`
  - `toAbsoluteUploadPath(root, p)`：public 路径 → 绝对文件路径
- **兼容策略**：新助手作为唯一实现；现有调用点（cart.service、product.controller、main.ts）改为 import 它（保留原函数名 re-export，零行为变化）。
- **验收**：`npm run build` 通过；相关调用点行为不变。

#### T2：admin-activity 命名统一（解决 P1-1）
- 统一为 `admin-activity-log.*`（保留 log 后缀，与实体含义一致）：
  - `admin-activity.controller.ts` → `admin-activity-log.controller.ts`
  - `admin-activity.service.ts` → `admin-activity-log.service.ts`
  - `admin-activity.module.ts` → `admin-activity-log.module.ts`
- 同步更新 `app.module.ts` 的 import 路径。
- **验收**：build 通过、grep 无残留旧名引用。

#### T3：测试基线（解决 P1-4 起步）
- 为 `path.helper` 补纯函数单测（路径归一化边界：反斜杠、前缀、空值）。
- **验收**：`npm test` 全绿，覆盖率可见。

#### T4：根目录清理（解决 P1-5，已完成）
- 删除 `package.json.bak`、`package-lock.json.bak`、根目录 `crypto-polyfill.ts`（由 `scripts/crypto-polyfill.ts` 取代，PM2 引用已同步）。
- `backup_postgres.sh`、`deploy-be.sh` 归入 `scripts/`。

### 6.3 明确不做（本轮范围外）
- 不动业务逻辑、不拆 cart.service（R3 专项）、不迁移目录（R5 专项）。
- 不改数据库结构、不改 API 路径与响应格式。
- 不删任何"疑似未用"文件（须先由 tsc/运行时验证，列入 R7）。

### 6.4 验证矩阵
| 检查 | 命令 | 通过标准 |
|---|---|---|
| 编译 | `npm run build` | 0 error |
| 单测 | `npm test` | 全部通过 |
| 类型扫描 | `tsc --noEmit` | 0 error |
| 命名残留 | grep 旧文件名 | 无引用 |

---

## 7. 风险与回滚
| 风险 | 缓解 |
|---|---|
| 重命名 import 断链 | 只改文件名与 import 字符串，build 全量验证 |
| 路径助手行为差异 | 采用 re-export 兼容层，单测锁行为 |
| 用户未提交改动被误伤 | 不回滚、不触碰无关 diff；重命名仅限未修改文件 |
| 秘钥已泄露 | git rm --cached 不够，必须轮换所有凭据（R1，人工执行） |

## 8. 附录
- 扫描产物：`.mimo-analysis/`（all-files.txt、big-services.txt、hidden-files.txt、cart-imports.txt）
- 入口链路：`main.ts`（全局管道/守卫）→ `app.module.ts`（47 模块注册）→ 各 `*.module.ts`
- 队列：`email/email.queue.module.ts` + BullMQ worker
- 实时：`tracking/tracking.module.ts` + Socket.IO 网关
