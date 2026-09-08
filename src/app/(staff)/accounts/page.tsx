import { redirect } from "next/navigation";

/** @deprecated use /management */
export default function AccountsRedirectPage() {
  redirect("/management");
}
