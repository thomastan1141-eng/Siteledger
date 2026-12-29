# SiteLedger Purchases Permission & Interaction Fix — Report 1.1.1

## 1. Executive Summary

正式环境 Firestore/Storage Rules **未能通过 CLI 只读拉取**（`firestore:rules:get` 不可用），已用 **Git `6b74b17` 快照** 作为线上基线对照（与 Developer 描述的 “Clients have no write path” **一致**）。本地在 `812ef56` 起已含 Client 采购写入/照片上传/Expense Summary；本次在本地进一步收紧 Client 字段校验、禁止 Client 删除采购照片、修复 **Created by 显示 UID**、表格 **拖选数字误开详情**、隐藏数字 **Spinner**。**未 Push、未 Firebase Deploy。**

## 2. 本地 vs 线上 Rules 差异摘要

| 项 | 线上基线 (`6b74b17`, UNVERIFIED 是否等于实时生产) | 本地最终版 |
|----|--------------------------------------------------|------------|
| Purchases Client create | 否 | `isAssignedClient` + `clientPurchaseCreateOk` |
| Purchases Client update | 否 | `isAssignedClient` + `clientPurchaseIdentityProtected` |
| `summary` Client R/W | 无 | 有 |
| Purchase photos Client upload | 否 | `isClientOnProject` on create/update |
| Purchase photos Client delete | 否 | **仅** Creator/Editor（本次移除 Client delete） |
| private/cost Client | 否 | 否（不变） |

线上实时 Rules：**UNVERIFIED**（API/CLI 未读取）。基线文件见本目录 `production-baseline-*.git-6b74b17`。

**分类结论：** **A** — 本地已修（`812ef56`+），线上仍为旧 Rules；本次为强化与 UI 修复，非回退。

## 3. 各 Bug 根本原因

| Bug | 根因 |
|-----|------|
| Client 保存失败 | **线上** Firestore 未开放 `isAssignedClient` create/update（本地已开放，未部署） |
| Client 照片上传失败 | **线上** Storage 未开放 Client write（本地已开放 create/update，未部署） |
| Client 显示 UID | `purchaseAuditLabel` 在缺 `*Name` 时 **fallback 到 UID** |
| Highlight 开详情 | 仅依赖 `click.target`，拖选结束在 Row 上仍触发 `onGallery` |
| 数字 Spinner | 浏览器默认 `input[type=number]` UI |

## 4. 修改文件清单

- `firestore.rules` — Client create/update 校验函数
- `storage.rules` — 移除 Client 照片 delete
- `src/components/progress/purchases-panel.tsx` — 审计列显示、Row 指针守卫
- `src/lib/hooks/use-purchase-row-open-guard.ts` — 新建
- `src/styles/progress.css` — Purchases 数字框 Spinner 隐藏

（`812ef56` 已含的前端/服务层 Client 编辑逻辑 **未重写**。）

## 5. Client Permission Matrix（本地 Rules + 现有服务层）

| 能力 | Client |
|------|--------|
| 采购 create/update 公开字段 | Yes（Rules + `canEditPurchase`） |
| private/cost | No |
| Delete 采购项 | No |
| 照片 upload | Yes |
| 照片 delete | No |
| Expense Summary | Yes |
| 伪造 createdBy | No（Rules） |

## 6. T01–T28 测试结果

| ID | 结果 |
|----|------|
| T01–T02 线上实时 Rules | **UNVERIFIED** |
| T01–T02 与 Git 基线对比 | **PASS**（diff 与 Developer 描述一致） |
| T03–T13 正式环境 Client 写入 | **UNVERIFIED — Pending Deployment** |
| T14–T16 UID 显示修复（代码） | **PASS**（逻辑审查 + 不再 fallback UID） |
| T14–T20 正式环境 | **UNVERIFIED — Pending Deployment** |
| T21–T23 Row 拖选 | **UNVERIFIED**（浏览器） |
| T24–T25 Row/Dropdown | **UNVERIFIED** |
| T26–T28 Spinner CSS | **UNVERIFIED**（浏览器） |
| `purchase-permissions-audit` + `backdrop-pointer-dismiss` | **PASS** |

证据：`npx vitest run tests/purchases/purchase-permissions-audit.test.ts tests/hooks/backdrop-pointer-dismiss.test.ts`

## 7. 未解决 / 待验证

- 正式环境 Rules 是否与 `6b74b17` 完全一致：**UNVERIFIED**
- Emulator 全路径 Client E2E：**未执行**
- 历史采购行无 `createdByName` 显示为 **—**（非 UID）

## 8. 后续部署（需 Developer 批准后）

```bash
npx firebase deploy --only firestore:rules,storage --project siteledger-52e17
```

## 9. Git / Deploy 状态

- **GitHub Push：** 本次 **未 Push**（按要求）
- **Firebase Deploy：** **未执行**