import { isAccountCreatorEmail } from "@/lib/account-creator";
import {
  isAccountCreationEnabled,
  isAdminProvisionedClient,
} from "@/lib/account-creation";
import type { AppUser } from "@/lib/types";

export function canAccessAccountManagement(
  email: string | null | undefined,
  emailVerified: boolean,
): boolean {
  return (
    isAccountCreationEnabled() &&
    emailVerified &&
    isAccountCreatorEmail(email)
  );
}

export function isManagedProvisionedProfile(
  profile: AppUser | null | undefined,
): boolean {
  return profile?.accountSource === "admin_created";
}

export function managedAccountMayCreateProjects(
  profile: AppUser | null | undefined,
): boolean {
  return !isManagedProvisionedProfile(profile);
}

export { isAdminProvisionedClient };
