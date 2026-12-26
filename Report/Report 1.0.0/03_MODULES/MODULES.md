# Modules index

See `00_MASTER/MASTER_ID_REGISTRY.csv` (MOD-001–MOD-015). Each module is project-scoped via resolved `workspaceId` + `projectId` (never hardcoded tenant).

| Module | Staff UI | Client UI | Primary data |
|--------|----------|-----------|--------------|
| Projects | `/projects` | `/client` hub | `companies/.../projects` |
| Media | `/media`, project tabs | gallery/videos | `media`, Storage, Bunny |
| Journal | project update | timeline | `updates` |
| Schedule | project schedule | timeline | `schedule`, `dailyPlans` |
| Purchases | project purchases | purchases | `purchases` |
| Access | `/access` | — | `members`, Auth |
| Management | `/management` | — | Auth + `users`, grants |

Evidence snapshot: `21_SOURCE_CODE/src/app/(staff)/`, `21_SOURCE_CODE/src/app/(client)/`.