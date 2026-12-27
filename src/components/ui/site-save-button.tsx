"use client";

import { cn } from "@/lib/utils";
import {
  InlineSaveFeedback,
  type InlineSaveFeedbackController,
} from "@/components/ui/inline-save-feedback";

export type SiteSaveUiState =
  | "saved"
  | "dirty"
  | "saving"
  | "error";

export function SiteSaveButton({
  state,
  onSave,
  className,
  feedback,
  type = "button",
  disabled: disabledProp = false,
}: {
  state: SiteSaveUiState;
  onSave?: () => void;
  className?: string;
  feedback: InlineSaveFeedbackController;
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  const disabled = disabledProp || state === "saving";
  const buttonLabel = state === "saving" ? "Saving..." : "Save";

  return (
    <InlineSaveFeedback visual={feedback.visual}>
      <button
        type={type}
        className={cn("sl-unified-save-btn", className)}
        data-state={state}
        disabled={disabled}
        onClick={() => {
          if (type === "submit") return;
          if (!disabled && onSave) onSave();
        }}
      >
        {buttonLabel}
      </button>
    </InlineSaveFeedback>
  );
}