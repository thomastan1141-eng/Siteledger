/** @deprecated Import from create-managed-account.ts */
export {
  ManagedAccountError,
  CreateClientAccountError,
  rejectUnexpectedCreateAccountFields,
  createManagedAccount,
  createClientAccount,
  listManagedAccounts,
  resolveAllocatedProjectLabels,
  parseManagedAccountRole,
} from "@/lib/server/create-managed-account";

export type { ProjectAllocationInput } from "@/lib/server/create-managed-account";
