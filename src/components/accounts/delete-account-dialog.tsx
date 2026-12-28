"use client";

import { FormEvent, useState } from "react";
import {
  SiteButton,
  SiteField,
  SiteInput,
} from "@/components/progress/primitives";
import type { ManagedAccountSummary } from "@/lib/services/admin-users";
import { useBackdropPointerDismiss } from "@/lib/hooks/use-backdrop-pointer-dismiss";

type Props = {
  account: ManagedAccountSummary;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: (confirmEmail: string) => Promise<void>;
};

export function DeleteAccountDialog({
  account,
  busy,
  error,
  onCancel,
  onConfirm,
}: Props) {
  const [confirmEmail, setConfirmEmail] = useState("");
  const backdropDismiss = useBackdropPointerDismiss(() => {
    if (!busy) onCancel();
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    await onConfirm(confirmEmail.trim());
  }

  return (
    <form
      onSubmit={onSubmit}
      className="site-sheet-backdrop"
      style={{ display: "grid", placeItems: "center" }}
      {...backdropDismiss}
    >
      <div
        className="site-sheet"
        style={{ maxWidth: 460, padding: 20 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="site-section-title">Delete account</h3>
        <p className="site-section-desc" style={{ marginBottom: 12 }}>
          {account.email}
        </p>
        <p className="site-section-desc">
          此操作删除登录账号，保留项目、照片和文件。
        </p>
        <SiteField label="Type the full email to confirm">
          <SiteInput
            type="email"
            autoComplete="off"
            value={confirmEmail}
            onChange={(e) => setConfirmEmail(e.target.value)}
            placeholder={account.email}
            required
            disabled={busy}
          />
        </SiteField>
        {error ? (
          <p style={{ color: "var(--site-danger)", fontSize: 14, marginTop: 8 }}>
            {error}
          </p>
        ) : null}
        <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
          <SiteButton
            type="submit"
            variant="accent"
            disabled={
              busy || confirmEmail.trim().toLowerCase() !== account.email.toLowerCase()
            }
          >
            {busy ? "Deleting…" : "Delete account"}
          </SiteButton>
          <SiteButton type="button" variant="ghost" disabled={busy} onClick={onCancel}>
            Cancel
          </SiteButton>
        </div>
      </div>
    </form>
  );
}
