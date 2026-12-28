# SiteLedger Purchases Enhancement — Report 1.1.0

## 1. Executive Summary

Purchases 模块新增 **Furniture** 与 **Expense Summary** 导航分类；四类产品分类新增默认 **SGD**；已授权 **Client** 可新增/编辑公开采购资料（不含内部 Cost）；列表增加 **Created by / Updated by**；Expense Summary 动态汇总四分类 Total SGD 并支持 Quotation & VO 与自定义支出。Firestore / Storage Rules 已更新以支持 Client 写入与 `summary` 文档（**需部署后生产环境生效**）。

## 2. 修改文件清单

| 文件 |
|------|
| `src/lib/types.ts` |
| `src/lib/paths.ts` |
| `src/lib/cache/cached-data.ts` |
| `src/lib/purchases-persist-draft.ts` |
| `src/lib/services/purchases.ts` |
| `src/lib/services/purchase-expense-summary.ts` |
| `src/components/progress/purchases-panel.tsx` |
| `src/components/progress/purchases-expense-summary.tsx` |
| `src/lib/purchases-print-pdf/layout-v4.ts` |
| `firestore.rules` |
| `storage.rules` |
| `tests/purchases/purchase-permissions-audit.test.ts` |

## 3. Furniture 完整复制确认

- `FURNITURE` 与 `KITCHEN_APPLIANCES` 共用同一套表格、表单、Cost、照片、PDF、拖放与草稿逻辑。
- 仅分类标签与 `category` 字段为 `FURNITURE`；照明规格列仅 `LIGHTING` 显示。
- 独立 `category` 过滤，不复制业务数据。

## 4. Client Permission Matrix

| 能力 | Client | Manager/Editor |
|------|--------|----------------|
| 查看采购 | Yes | Yes |
| 新增/编辑公开字段 | Yes | Yes |
| 上传/删除照片 | Yes | Yes |
| 内部 Cost 查看/写入 | No | Yes |
| Delete / Duplicate | No | Yes |
| 汇率修改 | No | Yes (Creator) |
| Expense Summary 保存 | Yes | Yes |

规则：`firestore.rules` purchases create/update + client 不可改 `createdBy*`；`private/cost` 仍为 Manager；`storage.rules` 采购照片写入增加 `isClientOnProject`。

## 5. Created by / Updated by

- 字段：`createdBy`, `createdByName`, `createdAt`；`updatedBy`, `updatedByName`, `updatedAt`（创建后为空直至首次成功修改）。
- 创建不写 `updatedAt`；`updatePurchase` 在确有公开字段变更且 `touchAudit !== false` 时更新审计；汇率批量重算 `touchAudit: false`。
- Duplicate 走 `createPurchase`，新 Created by，Updated by 为空。

## 6. Expense Summary

- 四分类金额：`cachedListAllPurchases` + `summarizeCategory(...).totalSGD` 实时计算，不入库。
- 持久化：`companies/{ws}/projects/{id}/summary/expense` — `quotationVoSgd`、`customLines[]`。
- TOTAL = 四分类 + Quotation & VO + 具名自定义行。

## 7. Firebase 目录与权限

| 路径 | 说明 |
|------|------|
| `purchases/*` + `category: FURNITURE` | 逻辑分类 furniture |
| `summary/expense` | Expense Summary 手动项 |

## 8. 多用户编辑保护

- 采购项仍为文档级 `updateDoc`（最后写入优先）；无事务合并。
- Client `updatePurchase` 不写入 `unitCost` / `private/cost`。
- 无变更 `updatePurchase` 早返回，不更新 Updated by。

## 9. T01–T37 测试结果

| ID | 结果 |
|----|------|
| T01–T05 | UNVERIFIED（未跑浏览器） |
| T06 | PASS（`defaultForm` 默认 SGD，代码审查） |
| T07–T08 | PASS（Edit/Duplicate 沿用 `existing.currency`，代码审查） |
| T09–T16 | UNVERIFIED（需 Auth + Rules 模拟器/手工） |
| T17–T24 | UNVERIFIED |
| T25–T33 | UNVERIFIED |
| T34–T37 | UNVERIFIED |
| 单元测试 `purchase-permissions-audit.test.ts` | PASS |
| 单元测试 cache/backdrop 回归 | PASS |

## 10. 关键非源码测试证据

- `npx vitest run tests/purchases/purchase-permissions-audit.test.ts tests/cache/purchases-calendar-cache.test.ts tests/hooks/backdrop-pointer-dismiss.test.ts` — 6 passed

## 11. 未解决问题

- 并发同文档编辑仍为 Last-Write-Wins；未实现乐观锁。
- 生产 Rules/Storage 未部署前，Client 写入可能在生产被拒绝。

## 12. Firebase Deployment Requirements

部署（审核通过后）：

```bash
npx firebase deploy --only firestore:rules,storage
```

无需新索引（`summary` 单文档读取）。

## 13. Git

见同目录 `GIT.txt`（提交后填写）。