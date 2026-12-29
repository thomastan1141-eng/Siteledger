# SiteLedger

面向室内设计 / 装修工作室的**项目进度与客户协同**平台。团队在一个工作区内创建多个项目，记录阶段时间线、工地日记、照片与视频、采购清单与月度工作日历；业主（客户）通过同一套应用登录，查看经授权的进度、图库与旅程时间线。

生产环境 Firebase 项目：`siteledger-52e17`  
生产站点（Firebase App Hosting）：[https://siteledger-app--siteledger-52e17.asia-southeast1.hosted.app](https://siteledger-app--siteledger-52e17.asia-southeast1.hosted.app)

---

## 目录

- [功能概览](#功能概览)
- [技术栈](#技术栈)
- [系统架构](#系统架构)
- [权限与角色](#权限与角色)
- [项目内模块](#项目内模块)
- [本地开发](#本地开发)
- [环境变量](#环境变量)
- [脚本与测试](#脚本与测试)
- [部署](#部署)
- [数据与安全规则](#数据与安全规则)
- [仓库结构](#仓库结构)
- [开发约定](#开发约定)

---

## 功能概览

### 账户与工作区

| 能力 | 说明 |
|------|------|
| 注册 / 登录 | Firebase Email/Password；邮箱验证；可选自助注册开关 |
| 入职（Onboarding） | 验证邮箱后创建工作区（Workspace）、OWNER 成员关系与用户档案 |
| 会话与安全 | 可信设备持久化、会话超时、`/set-password` 强制改密流程 |
| 账户管理 | 指定管理员可创建/停用托管账户（Management / Accounts） |
| 工作区 | 多项目归属同一 `workspaceId`；项目数据按 **projectId + 解析后的 workspaceId** 隔离 |

### 项目（Project）

| 能力 | 说明 |
|------|------|
| 创建 / 列表 / 回收站 | 支持软删除、恢复与定时清理（Cron API） |
| 项目总览（Overview） | 封面、3D 浏览图/外链、阶段摘要、12 周时间线、月历入口、最新媒体 |
| 项目设置（Settings） | 客户名、地址、经理、合同/预测日期、状态、内部备注、发布与下载开关 |
| 项目协同（Access） | 创建者将**已存在且已验证邮箱**的用户以 CLIENT / COLLEAGUE 身份加入项目 |

### 进度与计划

| 能力 | 说明 |
|------|------|
| **Project Schedule** | 自开工至交付的阶段条（拖拽/缩放日期、颜色、排序、增删阶段）；**本地草稿 + 手动 Save + 60 秒自动保存 + 离开页保存** |
| **Work Calendar** | 按月编辑每日工地计划（富文本、格式刷、从 Schedule 生成内容）；独立保存逻辑 |
| **Manage Stages** | 对话框批量预设/自定义阶段（深链 `/projects/[id]/schedule` 亦可进入） |
| **Print PDF** | 项目 Schedule、Work Calendar（选月）、Purchases 清单导出 PDF（客户端 `pdf-lib` 生成） |

### 内容与媒体

| 能力 | 说明 |
|------|------|
| **Journal / Journey** | 按日更新；客户只见 `client_visible` 条目（客户侧标签为 Journey） |
| **Media** | 照片走 Firebase Storage；视频走 **Bunny Stream**（TUS 上传、Webhook、受控播放） |
| 分页与缓存 | 媒体 / 日记分页；客户端内存与会话缓存（`src/lib/cache/`） |
| 缩略图 | 照片缩略图与回填脚本 |

### 采购（Purchases）

| 能力 | 说明 |
|------|------|
| 分类 | 灯具 / 厨房电器 / 卫浴等（`PurchaseCategory`） |
| 行项与照片 | 规格、位置、RMB/SGD、私有成本子文档（仅创建者或 `editPurchases`） |
| 汇率 | 项目级 RMB→SGD 设置 |
| 保存 | 工具栏草稿持久化（与 Schedule 独立）；**内联 Save 反馈**（按钮下文字） |

### 其他

| 能力 | 说明 |
|------|------|
| 3D 总览 | Matterport 等外链 + 分版本文件夹的 3D 静帧、发布与 Overview 主图 |
| 存储页 | 工作区级存储浏览（Staff） |
| Portal / 客户路由 | 遗留 `/client/*` 重定向至统一应用；`portal-client` 提示客户可见项目 |
| 独立任务 / 通用文档库 | **当前代码中未实现** |

---

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | Next.js 16（App Router）、React 19、TypeScript、Tailwind CSS 4 |
| 状态与工具 | Zustand、date-fns、lucide-react、clsx / tailwind-merge |
| 认证与数据 | Firebase Auth、Cloud Firestore、Firebase Storage |
| 服务端 | Next.js Route Handlers + `firebase-admin` |
| 视频 | Bunny Stream（`tus-js-client`）；密钥经 App Hosting Secrets |
| PDF | `pdf-lib`、`@pdf-lib/fontkit`；中英文字体资源在 `public/` |
| 图片处理 | `sharp`（缩略图、脚本） |
| 测试 | Vitest、Firebase Rules 模拟器 |
| 托管 | **Firebase App Hosting**（`apphosting.yaml`）；规则与索引经 `firebase.json` 部署 |

**说明：** 仓库内**无** Firebase Cloud Functions；业务逻辑在 Next API 与客户端 SDK。

---

## 系统架构

```text
浏览器（Next.js）
  ├── Firebase Auth / Firestore / Storage（客户端 SDK）
  └── /api/*（firebase-admin、Bunny、权限解析）

Firebase App Hosting → Next 生产构建
Firestore Rules + Indexes、Storage Rules
Bunny Stream（仅视频字节；元数据在 Firestore）
```

### 多项目数据原则（强制）

所有项目级功能必须：

```text
current projectId + 从 Project 解析出的 workspaceId
  → 只读写该 Project 自己的数据
```

不得硬编码项目名或 `defaultWorkspaceId` 猜测共享项目数据。新业务模块默认对新 Project 零配置可用。

---

## 权限与角色

### 谁算「有项目权限」

- 项目**创建者**（`project.createdBy`），或  
- `companies/{workspaceId}/projects/{projectId}/members/{uid}` 中 **ACTIVE** 成员。

全局 `users/{uid}.role` 为**遗留字段**，**不得**作为授权依据；Firestore Rules 与 API 以成员文档与权限映射为准。

### 同事（COLLEAGUE）预设

| 预设 | 典型能力 |
|------|----------|
| VIEW_ONLY / VIEWER | 只读进度与可见内容 |
| UPDATE_PROGRESS | 可更新进度、日记、媒体等（无采购/设置/Access 管理） |
| EDITOR | 接近创建者能力；**不可** `manageProjectAccess` |

有效权限由服务端解析为 `effectivePermissions`（见 `src/lib/permissions.ts`）。

### 客户（CLIENT）

- 与员工使用同一应用；项目内隐藏 **Settings**；Journal 显示为 **Journey**。
- 仅可见：`clientVisible` 阶段/媒体、客户可见日记、采购公开字段等。
- **不可**写入进度、上传媒体、管理 Access。

### 分享项目

- `POST /api/access/share`：**仅创建者**；目标用户须已在 Auth 中存在且邮箱已验证。
- `POST /api/access/unshare` 移除成员。
- 邀请链接创建/接受、Access「代建账户」类 API 在代码中为**禁用（410）**路径。

---

## 项目内模块

进入 `/projects/[id]` 后主导航（Project Chrome）：

| Tab | 路径 / 说明 |
|-----|-------------|
| Overview | 3D、Schedule 区段、嵌入式 Work Calendar |
| Journal | 日记与媒体时间线（分页） |
| Media | 照片/视频网格（分页、尺寸切换） |
| Purchases | `/projects/[id]/purchases` |
| Settings | 项目元数据与删除（客户不可见） |

### 保存与用户反馈

- **Schedule**：`usePersistedDraft` + `flushScheduleDraft`（增量字段写入）；Save 按钮宽 200px、主色、**按钮下方内联反馈**（`useInlineSaveFeedback`）。
- **Purchases 工具栏**：独立草稿与 flush；同样内联 Save 反馈。
- **Work Calendar**：独立 dirty 跟踪与保存（勿与 Schedule 草稿混用）。
- **Settings / 3D 链接 / 账户行内编辑等**：提交即写 Firebase；成功/失败内联文字反馈。

右上角 **SaveToast** 仍保留，供非 Save 类通知；各 Save 入口已改用内联反馈。

### Print PDF

- Schedule：`src/lib/work-print-pdf/`
- Calendar：`print-work-calendar`（月份选择器）
- Purchases：`src/lib/purchases-print-pdf/`

---

## 本地开发

### 1. 安装依赖

```bash
npm install
```

### 2. Firebase 与 Bunny

1. 使用已有 Firebase 项目或新建项目。  
2. 启用 **Authentication → Email/Password**。  
3. 创建 **Firestore**、**Storage**。  
4. 本地复制 Web 配置到 `.env.local`（见下方变量表）。  
5. 视频上传需配置 Bunny Stream 密钥（生产经 App Hosting Secrets）。  
6. 服务端 API 需要 Firebase Admin：本地使用服务账号 JSON（**不要提交仓库**），见 `.gitignore`。

### 3. 部署安全规则（与生产一致时）

```bash
npx firebase login
npx firebase use siteledger-52e17   # 或你的项目 ID
npx firebase deploy --only firestore:rules,firestore:indexes,storage
```

### 4. 首次管理员（仅自建环境）

若不走完整 Onboarding，可手动在 Firestore 写入（路径以当前 `paths.ts` 为准，历史上为 `companies/{tenant}/users/{uid}`）。**生产 SiteLedger 以 Onboarding API 为准。**

### 5. 启动

```bash
npm run dev
```

打开 [http://localhost:3000](http://localhost:3000)。

### 6. 生产构建自检

```bash
npm run typecheck
npm run test:unit
npm run build
```

---

## 环境变量

### 客户端（`.env.local`，前缀 `NEXT_PUBLIC_`）

| 变量 | 说明 |
|------|------|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase Web API Key |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Auth 域 |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | 项目 ID |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Storage 桶 |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | FCM Sender ID |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Web App ID |
| `NEXT_PUBLIC_SIGNUP_ENABLED` | 是否开放自助注册（`true`/`false`） |
| `NEXT_PUBLIC_ACCOUNT_CREATION_ENABLED` | 账户管理模块是否启用 |
| `NEXT_PUBLIC_ACCOUNT_CREATOR_EMAIL` | 允许使用账户管理的邮箱 |

### 服务端 / App Hosting

| 变量 | 说明 |
|------|------|
| `SIGNUP_ENABLED` | 服务端注册开关 |
| `ACCOUNT_CREATION_ENABLED` | 服务端账户创建开关 |
| `BUNNY_STREAM_LIBRARY_ID` | Bunny 库 ID |
| `BUNNY_STREAM_API_KEY` 等 | Bunny 密钥（Secret） |
| `CRON_SECRET` | `api/cron/purge-trashed` 鉴权 |
| Firebase Admin | `GOOGLE_APPLICATION_CREDENTIALS` 或托管环境默认凭据 |

完整生产公共配置见仓库根目录 `apphosting.yaml`（密钥名引用 Secret Manager，不含密钥明文）。

---

## 脚本与测试

| 命令 | 作用 |
|------|------|
| `npm run dev` | 开发服务器 |
| `npm run build` / `start` | 生产构建与启动 |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test:unit` | Vitest：`tests/access`、`tests/cache`、`tests/schedule` |
| `npm run test:rules` | Firestore + Storage 规则（需 Firebase 模拟器） |

### 维护脚本（需显式传参，禁止硬编码项目）

| 脚本 | 说明 |
|------|------|
| `npm run backfill:project-status` | 项目状态回填 |
| `npm run backfill:media-lifecycle` | 媒体生命周期回填 |
| `npm run backfill:thumbnails` | 缩略图回填（需 workspaceId / projectId） |
| `npm run report:access-migration` | Access 迁移报告 |

PDF 样张生成脚本位于 `scripts/`（如 `work-pdf-samples.ts`、`sample-purchases-schedule-pdf.ts`），供本地验证版式。

---

## 部署

### Firebase（规则与索引）

```bash
npx firebase deploy --only firestore:rules,firestore:indexes,storage
```

`firebase.json` **未**配置传统 Hosting；Web 应用走 **App Hosting**。

### Firebase App Hosting

- Backend：`siteledger-app`（区域 `asia-southeast1`）。  
- 仓库已连接 GitHub：`thomastan1141-eng/Siteledger`。  
- 推送 `master` 后可创建指定提交的 Rollout，例如：

```bash
npx firebase apphosting:rollouts:create siteledger-app -g <commit-sha> -f
```

### 演示模式

`src/lib/demo.ts` 中 `AUTH_BYPASS` **生产必须为 `false`**。

---

## 数据与安全规则

### Firestore 主要路径（租户 `companies/{workspaceId}/`）

| 路径 | 用途 |
|------|------|
| `projects/{projectId}` | 项目主文档 |
| `projects/{id}/schedule/{id}` | 阶段 |
| `projects/{id}/dailyPlans/{id}` | 月历每日计划 |
| `projects/{id}/updates/{id}` | 日记 |
| `projects/{id}/media/{id}` | 媒体元数据 |
| `projects/{id}/purchases/{id}` | 采购 |
| `projects/{id}/purchases/{id}/private/cost` | 私有成本 |
| `projects/{id}/members/{uid}` | 项目成员与权限 |

顶层还有 `users/{uid}`、`workspaces/{id}` 等。规则文件：`firestore.rules`、`storage.rules`；索引：`firestore.indexes.json`。

---

## 仓库结构

```text
src/
  app/                    # App Router 页面与 api/
  components/             # UI：progress/*、accounts/*、ui/*
  lib/
    cache/                # 客户端缓存层
    hooks/                # usePersistedDraft、use-media-page 等
    services/             # Firestore 业务封装
    work-print-pdf/       # 工期 PDF
    purchases-print-pdf/  # 采购 PDF
    server/               # 服务端解析、列表分页
    permissions.ts        # 同事权限预设
  styles/                 # progress.css、tokens
tests/                    # access / cache / schedule 单元测试
public/                   # 静态资源与 PDF 字体
scripts/                  # 回填与 PDF 样张
firebase.json             # Firestore + Storage（无 functions）
apphosting.yaml           # App Hosting 环境与 Secret 引用
AGENTS.md                 # Agent / Next 与 Firebase 变更策略
```

更细的系统说明见仓库内 `SITELEDGER_SYSTEM_REPORT.md`（只读参考，非部署手册）。

---

## 开发约定

1. **Firebase 结构变更**：未经明确批准不得修改集合/字段、Rules、Indexes（见 `AGENTS.md`）。  
2. **多项目**：新功能必须对所有当前与未来 Project 可用，禁止单项目分支逻辑。  
3. **Save 按钮 UI**：统一 `SiteSaveButton` + `useInlineSaveFeedback`；宽 200px、主色 Save / Saving...。  
4. **提交**：勿将 `.env*`、服务账号 JSON、本地报告 ZIP 提交入仓。

---

## 许可与联系

私有项目（`package.json`：`private: true`）。对外发布与许可以仓库所有者为准。