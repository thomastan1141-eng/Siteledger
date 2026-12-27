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
  label = "Save",
  feedback,
}: {
  state: SiteSaveUiState;
  onSave?: () => void;
  className?: string;
  label?: string;
  feedback: InlineSaveFeedbackController;
}) {
  const disabled = state === "saving";
  const buttonLabel = state === "saving" ? "Saving..." : label;

  return (
    <InlineSaveFeedback visual={feedback.visual}>
      <button
        type="button"
        className={cn("sl-unified-save-btn", className)}
        data-state={state}
        disabled={disabled}
        onClick={() => {
          if (!disabled && onSave) onSave();
        }}
      >
        {buttonLabel}
      </button>
    </InlineSaveFeedback>
  );
}